/**
 * Immutable Snapshot Publisher & Instant Version Rollback Engine.
 *
 * Guarantees Sunday-morning stability:
 * - Edits always go to draft documents (`pages/{pageId}.draftBlocks`).
 * - Publishing compiles all pages, branding, theme, redirects, and sermons into a SINGLE
 *   immutable `published_sites/{churchId}` document + versioned history under
 *   `church_sites/{churchId}/snapshots/v{N}` (retaining the latest 10 versions).
 * - Public traffic reads 1 pre-compiled document (cached at Cloudflare edge), never live drafts.
 */
import { getDb } from './firebase';
import {
  claimTenantSubdomain,
  purgeCloudflareSiteCache,
} from './siteDomainService';
import { getSitePlatformConfig } from './sitePlatformConfig';
import { compactSnapshotYoutubeData } from './siteYoutubeManager';
import { normalizeYoutubeSettings } from '../shared/siteValidation';
import type {
  ChurchSiteConfig,
  SitePage,
  SitePublishedSnapshot,
  SiteSermon,
  SiteYoutubePlaylist,
} from '../types/siteBuilder';

const MAX_RETAINED_SNAPSHOTS = 10;

export async function publishChurchSite(
  churchId: string,
  publishedByUid?: string
): Promise<{
  snapshot: SitePublishedSnapshot;
  liveUrl: string;
  cachePurged: boolean;
}> {
  const db = getDb();
  const siteRef = db.collection('church_sites').doc(churchId);
  const siteSnap = await siteRef.get();
  if (!siteSnap.exists) {
    throw new Error('No website configuration found for this church. Run the AI Scanner or create a site first.');
  }

  const config = siteSnap.data() as ChurchSiteConfig;
  const [pagesSnap, sermonsSnap, playlistsSnap] = await Promise.all([
    siteRef.collection('pages').get(),
    siteRef.collection('sermons').orderBy('publishedAt', 'desc').limit(180).get().catch(() => null),
    siteRef.collection('youtube_playlists').get().catch(() => null),
  ]);

  const allPages: SitePage[] = pagesSnap.docs
    .map(d => ({ id: d.id, ...(d.data() as any) }))
    .sort((a, b) => (a.navOrder ?? 99) - (b.navOrder ?? 99));

  const enabledPages = allPages.filter(p => p.id === 'home' || p.slug === '/' || p.enabled !== false);

  if (enabledPages.length === 0) {
    throw new Error('Cannot publish a site with zero enabled pages.');
  }

  const allSermons: SiteSermon[] = (sermonsSnap?.docs || []).map(d => ({
    id: d.id,
    ...(d.data() as any),
  }));

  const allPlaylists: SiteYoutubePlaylist[] = (playlistsSnap?.docs || [])
    .map(d => ({ id: d.id, ...(d.data() as any) }))
    .sort((a, b) => Number(Boolean(b.featured)) - Number(Boolean(a.featured)) || (b.itemCount || 0) - (a.itemCount || 0));

  const youtubeSettings = normalizeYoutubeSettings(config.youtubeSettings);

  // Collect pinned / highlighted video IDs so they are always retained in the compact snapshot
  const pinnedVideoIds: string[] = [];
  if (youtubeSettings.highlightedVideoId) pinnedVideoIds.push(youtubeSettings.highlightedVideoId);
  for (const p of enabledPages) {
    for (const blk of p.draftBlocks || []) {
      if (blk.type === 'tool_youtube_featured' && blk.data?.videoId) {
        pinnedVideoIds.push(String(blk.data.videoId));
      }
    }
  }

  const { sermons, youtubePlaylists } = compactSnapshotYoutubeData(allSermons, allPlaylists, pinnedVideoIds);

  // Ensure subdomain is registered in `site_domains`
  let subdomain = config.subdomain;
  try {
    subdomain = await claimTenantSubdomain(churchId, config.subdomain || `church-${churchId.slice(0, 8)}`);
  } catch {
    // Keep existing subdomain if already claimed by this church
  }

  const nextVersion = (config.publishedVersion || 0) + 1;
  const now = new Date().toISOString();

  const snapshot: SitePublishedSnapshot = {
    version: nextVersion,
    churchId,
    publishedAt: now,
    publishedByUid,
    subdomain,
    themeId: config.themeId,
    brand: config.brand,
    churchInfo: config.churchInfo,
    youtubeSettings,
    navigation: config.navigation,
    ...(config.hideHeaderCta ? { hideHeaderCta: true } : {}),
    ...(config.headerTopBar ? { headerTopBar: config.headerTopBar } : {}),
    footerColumns: config.footerColumns,
    ...(config.footerSocial ? { footerSocial: config.footerSocial } : {}),
    floatingWidget: config.floatingWidget,
    ...(config.announcementBar ? { announcementBar: config.announcementBar } : {}),
    ...(config.customCode ? { customCode: config.customCode } : {}),
    redirects: config.redirects || [],
    seo: config.seo,
    pages: enabledPages.map(p => ({
      id: p.id,
      slug: p.slug,
      title: p.title,
      navLabel: p.navLabel,
      metaDescription: p.metaDescription,
      enabled: true,
      ...(p.managedSource ? { managedSource: p.managedSource } : {}),
      showInNav: p.showInNav,
      navOrder: p.navOrder,
      blocks: (Array.isArray(p.draftBlocks) ? p.draftBlocks : []).map(blk => {
        if (blk.type === 'tool_youtube_live' && blk.data && 'previewForceLive' in blk.data) {
          const { previewForceLive: _omit, ...restData } = blk.data;
          return { ...blk, data: restData };
        }
        return blk;
      }),
    })),
    sermons,
    youtubePlaylists,
  };

  // Atomic batch: write active snapshot, immutable versioned copy, update page publishedBlocks, and mark site live
  const batch = db.batch();
  batch.set(db.collection('published_sites').doc(churchId), snapshot);
  batch.set(siteRef.collection('snapshots').doc(`v${nextVersion}`), snapshot);
  batch.set(
    siteRef,
    {
      status: 'published',
      subdomain,
      publishedVersion: nextVersion,
      publishedAt: now,
      updatedAt: now,
    },
    { merge: true }
  );

  for (const page of allPages) {
    batch.set(
      siteRef.collection('pages').doc(page.id),
      { publishedBlocks: page.draftBlocks || [], updatedAt: now },
      { merge: true }
    );
  }

  await batch.commit();

  // Prune old snapshots beyond MAX_RETAINED_SNAPSHOTS (best-effort)
  try {
    const oldSnaps = await siteRef
      .collection('snapshots')
      .orderBy('version', 'desc')
      .offset(MAX_RETAINED_SNAPSHOTS)
      .get();
    if (!oldSnaps.empty) {
      const delBatch = db.batch();
      oldSnaps.docs.forEach(d => delBatch.delete(d.ref));
      await delBatch.commit();
    }
  } catch {
    // Non-fatal
  }

  const platformCfg = await getSitePlatformConfig();
  const purgeHosts = new Set<string>();
  if (subdomain && platformCfg.subdomainBase) {
    purgeHosts.add(`${subdomain}.${platformCfg.subdomainBase}`);
  }
  for (const dom of config.domains || []) {
    if (dom.status === 'active' && dom.hostname) {
      purgeHosts.add(dom.hostname);
    }
  }
  const purgeUrlSet = new Set<string>();
  for (const host of purgeHosts) {
    purgeUrlSet.add(`https://${host}/`);
    purgeUrlSet.add(`https://${host}/sitemap.xml`);
    for (const p of snapshot.pages) {
      const slug = p.slug === '/' ? '/' : p.slug.startsWith('/') ? p.slug : `/${p.slug}`;
      purgeUrlSet.add(`https://${host}${slug}`);
    }
    for (const r of snapshot.redirects || []) {
      const from = r.fromPath === '/' ? '/' : r.fromPath?.startsWith('/') ? r.fromPath : `/${r.fromPath || ''}`;
      if (from && from !== '/') purgeUrlSet.add(`https://${host}${from}`);
    }
  }

  const cachePurged = await purgeCloudflareSiteCache(churchId, Array.from(purgeUrlSet));
  const activeCustom = (config.domains || []).find(d => d.status === 'active');
  const liveUrl = activeCustom
    ? `https://${activeCustom.hostname}`
    : platformCfg.cloudflareConfigured
    ? `https://${subdomain}.${platformCfg.subdomainBase}`
    : `${platformCfg.rendererBaseUrl}/s/${subdomain}`;

  return { snapshot, liveUrl, cachePurged };
}

export async function listPublishedSnapshots(
  churchId: string
): Promise<Array<{ version: number; publishedAt: string; themeId: string; pageCount: number }>> {
  const db = getDb();
  const snap = await db
    .collection('church_sites')
    .doc(churchId)
    .collection('snapshots')
    .orderBy('version', 'desc')
    .limit(MAX_RETAINED_SNAPSHOTS)
    .get();

  return snap.docs.map(d => {
    const data = d.data() as SitePublishedSnapshot;
    return {
      version: data.version,
      publishedAt: data.publishedAt,
      themeId: data.themeId,
      pageCount: Array.isArray(data.pages) ? data.pages.length : 0,
    };
  });
}

/**
 * 1-Click Instant Rollback: restores a previous immutable published snapshot to live
 * AND optionally restores its blocks to drafts.
 */
export async function rollbackChurchSite(
  churchId: string,
  targetVersion: number,
  restoreDrafts = false
): Promise<{ snapshot: SitePublishedSnapshot; cachePurged: boolean }> {
  const db = getDb();
  const siteRef = db.collection('church_sites').doc(churchId);
  const snapDoc = await siteRef.collection('snapshots').doc(`v${targetVersion}`).get();
  if (!snapDoc.exists) {
    throw new Error(`Published snapshot v${targetVersion} not found.`);
  }

  const restored = snapDoc.data() as SitePublishedSnapshot;
  const now = new Date().toISOString();

  const batch = db.batch();
  batch.set(db.collection('published_sites').doc(churchId), {
    ...restored,
    publishedAt: now,
  });
  batch.set(
    siteRef,
    {
      status: 'published',
      themeId: restored.themeId,
      publishedVersion: restored.version,
      publishedAt: now,
      updatedAt: now,
    },
    { merge: true }
  );

  if (restoreDrafts) {
    for (const page of restored.pages) {
      batch.set(
        siteRef.collection('pages').doc(page.id),
        {
          draftBlocks: page.blocks,
          publishedBlocks: page.blocks,
          title: page.title,
          slug: page.slug,
          updatedAt: now,
        },
        { merge: true }
      );
    }
  }

  await batch.commit();
  const [siteSnapAfter, platformCfg] = await Promise.all([
    siteRef.get(),
    getSitePlatformConfig(),
  ]);
  const cfgAfter = siteSnapAfter.data() as ChurchSiteConfig | undefined;
  const purgeHosts = new Set<string>();
  if (restored.subdomain && platformCfg.subdomainBase) {
    purgeHosts.add(`${restored.subdomain}.${platformCfg.subdomainBase}`);
  }
  for (const dom of cfgAfter?.domains || []) {
    if (dom.status === 'active' && dom.hostname) purgeHosts.add(dom.hostname);
  }
  const purgeUrlSet = new Set<string>();
  for (const host of purgeHosts) {
    purgeUrlSet.add(`https://${host}/`);
    purgeUrlSet.add(`https://${host}/sitemap.xml`);
    for (const p of restored.pages || []) {
      const slug = p.slug === '/' ? '/' : p.slug.startsWith('/') ? p.slug : `/${p.slug}`;
      purgeUrlSet.add(`https://${host}${slug}`);
    }
    for (const r of restored.redirects || []) {
      const from = r.fromPath === '/' ? '/' : r.fromPath?.startsWith('/') ? r.fromPath : `/${r.fromPath || ''}`;
      if (from && from !== '/') purgeUrlSet.add(`https://${host}${from}`);
    }
  }
  const cachePurged = await purgeCloudflareSiteCache(churchId, Array.from(purgeUrlSet));
  return { snapshot: restored, cachePurged };
}
