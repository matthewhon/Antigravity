/**
 * YouTube Media & Toggleable Playlist Pages Manager for Barnabas Website Studio.
 *
 * Provides pure, unit-testable reconciliation for:
 * - Homepage minimal mode (`recent_single`) vs `featured_grid` vs `custom`
 * - Turning Sermons Archive (`/sermons`), Playlists Hub (`/playlists`), Shorts (`/shorts`),
 *   and individual Playlist Pages (`/playlists/:slug`) ON or OFF without losing page edits
 * - Keeping header navigation (`Watch ▾` dropdown or flat links), footer links, and
 *   floating welcome mat quick-links automatically in sync with enabled pages
 * - Compacting synced videos + playlists for immutable `published_sites/{churchId}` snapshots
 * - End-to-end Firestore persistence & optional live snapshot refresh (for scheduled sync)
 */
import crypto from 'crypto';
import { getDb } from './firebase';
import { fetchYoutubeChannelData } from './siteExtractor';
import { purgeCloudflareSiteCache } from './siteDomainService';
import { normalizePageSlug, normalizeYoutubeSettings } from '../shared/siteValidation';
import { isHomeNavItem } from '../shared/siteNavigation';
import type {
  ChurchSiteConfig,
  SiteNavChildItem,
  SiteNavItem,
  SitePage,
  SiteSermon,
  SiteYoutubePlaylist,
  SiteYoutubeSettings,
} from '../types/siteBuilder';

function makeBlockId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(4).toString('hex')}`;
}

export function getManagedPlaylistPageId(playlist: Pick<SiteYoutubePlaylist, 'slug' | 'playlistId'>): string {
  const cleanSlug = (playlist.slug || playlist.playlistId)
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
  return `yt_pl_${cleanSlug || playlist.playlistId.slice(-8)}`;
}

export function getManagedPlaylistSlug(playlist: Pick<SiteYoutubePlaylist, 'slug' | 'playlistId'>): string {
  return normalizePageSlug(`/playlists/${playlist.slug || playlist.playlistId.toLowerCase()}`);
}

export function buildManagedYoutubePage(params: {
  kind: 'youtube_sermons' | 'youtube_playlists_hub' | 'youtube_shorts' | 'youtube_playlist';
  churchName: string;
  playlist?: SiteYoutubePlaylist;
  enabled: boolean;
  now?: string;
}): SitePage {
  const now = params.now || new Date().toISOString();
  const church = params.churchName || 'Our Church';

  if (params.kind === 'youtube_sermons') {
    return {
      id: 'sermons',
      slug: '/sermons',
      title: `Sermons | ${church}`,
      navLabel: 'Sermons',
      metaDescription: `Watch recent sermons and Bible messages from ${church}.`,
      enabled: params.enabled,
      managedSource: { kind: 'youtube_sermons' },
      showInNav: params.enabled,
      navOrder: 2,
      draftBlocks: [
        {
          id: makeBlockId('sermons_archive'),
          type: 'tool_sermons',
          visible: true,
          eyebrow: 'Watch Online',
          heading: 'Sermon Archive',
          subheading: 'Every Sunday message is synced automatically from our YouTube channel.',
          variant: 'default',
          data: {
            layout: 'archive',
            maxItems: 24,
            excludeShorts: true,
            showSeriesFilter: true,
          },
        },
      ],
      publishedBlocks: [],
      updatedAt: now,
    };
  }

  if (params.kind === 'youtube_playlists_hub') {
    return {
      id: 'playlists',
      slug: '/playlists',
      title: `Sermon Series & Playlists | ${church}`,
      navLabel: 'Playlists',
      metaDescription: `Browse sermon series, teaching playlists, and video collections from ${church}.`,
      enabled: params.enabled,
      managedSource: { kind: 'youtube_playlists_hub' },
      showInNav: params.enabled,
      navOrder: 2.2,
      draftBlocks: [
        {
          id: makeBlockId('yt_playlists_hub'),
          type: 'tool_youtube_playlists',
          visible: true,
          eyebrow: 'Watch by Series',
          heading: 'Series & Playlists',
          subheading: 'Explore sermon series, Bible studies, and ministry video collections.',
          variant: 'default',
          data: {
            displayMode: 'series_grid',
            playlistIds: [],
            maxVideosPerPlaylist: 12,
            showVideoCount: true,
            showDescription: true,
          },
        },
      ],
      publishedBlocks: [],
      updatedAt: now,
    };
  }

  if (params.kind === 'youtube_shorts') {
    return {
      id: 'shorts',
      slug: '/shorts',
      title: `Shorts & Clips | ${church}`,
      navLabel: 'Shorts',
      metaDescription: `Short Bible encouragements, sermon highlights, and ministry clips from ${church}.`,
      enabled: params.enabled,
      managedSource: { kind: 'youtube_shorts' },
      showInNav: params.enabled,
      navOrder: 2.4,
      draftBlocks: [
        {
          id: makeBlockId('yt_shorts_page'),
          type: 'tool_youtube_shorts',
          visible: true,
          eyebrow: 'Quick Encouragement',
          heading: 'Shorts & Sermon Clips',
          subheading: 'Bite-sized moments of Scripture, worship, and weekly highlights.',
          variant: 'default',
          data: {
            layout: 'portrait_grid',
            maxItems: 16,
          },
        },
      ],
      publishedBlocks: [],
      updatedAt: now,
    };
  }

  // Dedicated per-playlist page
  const pl = params.playlist!;
  const slug = getManagedPlaylistSlug(pl);
  const pageId = getManagedPlaylistPageId(pl);
  return {
    id: pageId,
    slug,
    title: `${pl.title} | ${church}`,
    navLabel: pl.title.slice(0, 32),
    metaDescription: pl.description || `Watch videos in the ${pl.title} playlist from ${church}.`,
    enabled: params.enabled,
    managedSource: { kind: 'youtube_playlist', playlistId: pl.playlistId },
    showInNav: params.enabled && pl.showInNav !== false,
    navOrder: 2.6,
    draftBlocks: [
      {
        id: makeBlockId('yt_single_pl'),
        type: 'tool_youtube_playlists',
        visible: true,
        eyebrow: 'Playlist Series',
        heading: pl.title,
        subheading: pl.description || `Watch every message in the ${pl.title} series.`,
        variant: 'default',
        data: {
          displayMode: 'single_playlist',
          playlistId: pl.playlistId,
          maxVideosPerPlaylist: 30,
          showVideoCount: true,
          showDescription: true,
        },
      },
    ],
    publishedBlocks: [],
    updatedAt: now,
  };
}

const YOUTUBE_MANAGED_HREFS = new Set(['/sermons', '/playlists', '/shorts']);

function isYoutubeManagedHref(href?: string, extraManagedHrefs?: Set<string>): boolean {
  const h = String(href || '').trim();
  return YOUTUBE_MANAGED_HREFS.has(h) || h.startsWith('/playlists/') || Boolean(extraManagedHrefs?.has(h));
}

function isYoutubeManagedNavItem(item: SiteNavItem, extraManagedHrefs?: Set<string>): boolean {
  // If the user placed non-YouTube children inside this dropdown, preserve it as a custom dropdown
  if (
    Array.isArray(item.children) &&
    item.children.some(c => !isYoutubeManagedHref(c.href, extraManagedHrefs))
  ) {
    return false;
  }
  if (item.id === 'nav_watch' || item.id === 'nav_sermons' || item.id === 'nav_playlists' || item.id === 'nav_shorts') {
    return true;
  }
  if (item.id.startsWith('nav_yt_pl_')) return true;
  if (isYoutubeManagedHref(item.href, extraManagedHrefs)) return true;
  return false;
}

/**
 * Pure reconciler that applies YouTube settings + per-playlist flags to `config`, `pages`,
 * `navigation`, `footerColumns`, and `floatingWidget` deterministically.
 */
export function reconcileYoutubePagesAndNav(params: {
  config: ChurchSiteConfig;
  pages: SitePage[];
  playlists: SiteYoutubePlaylist[];
  settings: Partial<SiteYoutubeSettings>;
  playlistPatchMap?: Record<string, Partial<Pick<SiteYoutubePlaylist, 'hidden' | 'featured' | 'pageEnabled' | 'showInNav'>>>;
  now?: string;
}): {
  config: ChurchSiteConfig;
  pages: SitePage[];
  playlists: SiteYoutubePlaylist[];
  touchedPageIds: string[];
} {
  const now = params.now || new Date().toISOString();
  const churchName = params.config.brand?.churchName || 'Our Church';
  const normalized = normalizeYoutubeSettings({
    ...(params.config.youtubeSettings || {}),
    ...params.settings,
  });

  // 1. Apply any per-playlist flag patches & sync pageEnabled with enabledPlaylistPageIds
  const enabledPlSet = new Set(normalized.enabledPlaylistPageIds);
  const patchMap = params.playlistPatchMap || {};

  const updatedPlaylists: SiteYoutubePlaylist[] = params.playlists.map(pl => {
    const patch = patchMap[pl.playlistId] || {};
    let pageEnabled =
      typeof patch.pageEnabled === 'boolean'
        ? patch.pageEnabled
        : enabledPlSet.has(pl.playlistId);
    if (patch.hidden === true) {
      pageEnabled = false;
    }
    if (pageEnabled) enabledPlSet.add(pl.playlistId);
    else enabledPlSet.delete(pl.playlistId);

    return {
      ...pl,
      ...(typeof patch.hidden === 'boolean' ? { hidden: patch.hidden } : {}),
      ...(typeof patch.featured === 'boolean' ? { featured: patch.featured } : {}),
      ...(typeof patch.showInNav === 'boolean' ? { showInNav: patch.showInNav } : {}),
      pageEnabled,
    };
  });

  // Keep enabledPlaylistPageIds synced to valid playlists
  const finalSettings: SiteYoutubeSettings = {
    ...normalized,
    enabledPlaylistPageIds: Array.from(enabledPlSet),
  };

  // 2. Reconcile managed YouTube pages (never deletes user edits — toggles `enabled`)
  const pagesCopy: SitePage[] = params.pages.map(p => ({ ...p }));
  const touchedPageIds = new Set<string>();

  const findPage = (pred: (p: SitePage) => boolean) => pagesCopy.find(pred);

  const upsertManagedPage = (
    pred: (p: SitePage) => boolean,
    kind: 'youtube_sermons' | 'youtube_playlists_hub' | 'youtube_shorts' | 'youtube_playlist',
    enabled: boolean,
    playlist?: SiteYoutubePlaylist
  ) => {
    const existing = findPage(pred);
    if (existing) {
      const nextShowInNav =
        kind === 'youtube_playlist'
          ? enabled && playlist?.showInNav !== false
          : enabled;
      if (existing.enabled !== enabled || !existing.managedSource || existing.showInNav !== nextShowInNav) {
        existing.enabled = enabled;
        existing.showInNav = nextShowInNav;
        existing.managedSource = existing.managedSource || {
          kind,
          ...(playlist ? { playlistId: playlist.playlistId } : {}),
        };
        existing.updatedAt = now;
        touchedPageIds.add(existing.id);
      }
    } else if (enabled) {
      const created = buildManagedYoutubePage({ kind, churchName, playlist, enabled: true, now });
      pagesCopy.push(created);
      touchedPageIds.add(created.id);
    }
  };

  upsertManagedPage(
    p => p.id === 'sermons' || p.slug === '/sermons' || p.managedSource?.kind === 'youtube_sermons',
    'youtube_sermons',
    finalSettings.enableSermonsPage
  );
  upsertManagedPage(
    p => p.id === 'playlists' || p.slug === '/playlists' || p.managedSource?.kind === 'youtube_playlists_hub',
    'youtube_playlists_hub',
    finalSettings.enablePlaylistsHubPage
  );
  upsertManagedPage(
    p => p.id === 'shorts' || p.slug === '/shorts' || p.managedSource?.kind === 'youtube_shorts',
    'youtube_shorts',
    finalSettings.enableShortsPage
  );

  // Per-playlist dedicated pages
  const activePlaylistIds = new Set(updatedPlaylists.map(p => p.playlistId));
  for (const pl of updatedPlaylists) {
    const expectedSlug = getManagedPlaylistSlug(pl);
    upsertManagedPage(
      p =>
        (p.managedSource?.kind === 'youtube_playlist' && p.managedSource.playlistId === pl.playlistId) ||
        p.slug === expectedSlug,
      'youtube_playlist',
      Boolean(pl.pageEnabled && !pl.hidden),
      pl
    );
  }
  // Disable orphaned managed playlist pages whose playlist was removed or disabled
  for (const p of pagesCopy) {
    if (
      p.managedSource?.kind === 'youtube_playlist' &&
      p.managedSource.playlistId &&
      (!activePlaylistIds.has(p.managedSource.playlistId) || !enabledPlSet.has(p.managedSource.playlistId))
    ) {
      if (p.enabled !== false) {
        p.enabled = false;
        p.showInNav = false;
        p.updatedAt = now;
        touchedPageIds.add(p.id);
      }
    }
  }

  // Resolve actual slugs/labels of managed YouTube pages (preserving any user-renamed page name or slug)
  const sermonsPage = pagesCopy.find(
    p => p.id === 'sermons' || p.managedSource?.kind === 'youtube_sermons' || p.slug === '/sermons'
  );
  const playlistsHubPage = pagesCopy.find(
    p => p.id === 'playlists' || p.managedSource?.kind === 'youtube_playlists_hub' || p.slug === '/playlists'
  );
  const shortsPage = pagesCopy.find(
    p => p.id === 'shorts' || p.managedSource?.kind === 'youtube_shorts' || p.slug === '/shorts'
  );
  const playlistPageById = new Map<string, SitePage>();
  for (const p of pagesCopy) {
    if (p.managedSource?.kind === 'youtube_playlist' && p.managedSource.playlistId) {
      playlistPageById.set(p.managedSource.playlistId, p);
    }
  }

  const sermonsSlug = sermonsPage?.slug || '/sermons';
  const sermonsLabel = String(sermonsPage?.navLabel || 'Sermons').trim() || 'Sermons';
  const playlistsSlug = playlistsHubPage?.slug || '/playlists';
  const playlistsLabel =
    playlistsHubPage?.navLabel && playlistsHubPage.navLabel !== 'Playlists'
      ? playlistsHubPage.navLabel
      : 'Playlists & Series';
  const shortsSlug = shortsPage?.slug || '/shorts';
  const shortsLabel = String(shortsPage?.navLabel || 'Shorts').trim() || 'Shorts';

  const allManagedYtHrefs = new Set<string>([
    ...YOUTUBE_MANAGED_HREFS,
    sermonsSlug,
    playlistsSlug,
    shortsSlug,
  ]);
  for (const p of pagesCopy) {
    if (p.managedSource?.kind && p.slug) {
      allManagedYtHrefs.add(p.slug);
    }
  }

  const firstEnabledPlaylist = updatedPlaylists.find(pl => pl.pageEnabled && !pl.hidden);
  const firstEnabledPlaylistHref = firstEnabledPlaylist
    ? playlistPageById.get(firstEnabledPlaylist.playlistId)?.slug || getManagedPlaylistSlug(firstEnabledPlaylist)
    : '';

  // 3. Reconcile Homepage `tool_sermons` block according to `homepageMode` + active destination CTA
  const primaryWatchHref = finalSettings.enableSermonsPage
    ? sermonsSlug
    : finalSettings.enablePlaylistsHubPage
    ? playlistsSlug
    : finalSettings.enableShortsPage
    ? shortsSlug
    : firstEnabledPlaylistHref;

  const homePage = pagesCopy.find(p => p.id === 'home' || p.slug === '/');
  if (homePage && Array.isArray(homePage.draftBlocks)) {
    let homeChanged = false;
    const nextBlocks = homePage.draftBlocks.map(blk => {
      if (blk.type !== 'tool_sermons') return blk;
      const prevData = blk.data || {};
      const nextData = { ...prevData };

      if (finalSettings.homepageMode === 'recent_single') {
        nextData.layout = 'latest_single';
        nextData.maxItems = 1;
        nextData.excludeShorts = true;
        nextData.viewAllHref = primaryWatchHref;
        if (finalSettings.defaultSermonsPlaylistId) {
          nextData.playlistId = finalSettings.defaultSermonsPlaylistId;
        } else if (nextData.playlistId === params.config.youtubeSettings?.defaultSermonsPlaylistId) {
          delete nextData.playlistId;
        }
        homeChanged = true;
        return {
          ...blk,
          heading: blk.heading === 'Latest Messages' ? 'Latest Sermon' : blk.heading,
          data: nextData,
        };
      }

      if (finalSettings.homepageMode === 'featured_grid') {
        nextData.layout = 'featured_grid';
        nextData.maxItems = Math.max(4, Number(prevData.maxItems || 4));
        nextData.excludeShorts = true;
        nextData.viewAllHref = primaryWatchHref;
        if (finalSettings.defaultSermonsPlaylistId) {
          nextData.playlistId = finalSettings.defaultSermonsPlaylistId;
        } else if (nextData.playlistId === params.config.youtubeSettings?.defaultSermonsPlaylistId) {
          delete nextData.playlistId;
        }
        homeChanged = true;
        return {
          ...blk,
          heading: blk.heading === 'Latest Sermon' ? 'Latest Messages' : blk.heading,
          data: nextData,
        };
      }

      // Custom mode: only prevent dead `viewAllHref` links pointing to disabled YouTube pages
      const curHref = String(prevData.viewAllHref || '');
      if (
        ((curHref === '/sermons' || curHref === sermonsSlug) && !finalSettings.enableSermonsPage) ||
        ((curHref === '/playlists' || curHref === playlistsSlug) && !finalSettings.enablePlaylistsHubPage) ||
        ((curHref === '/shorts' || curHref === shortsSlug) && !finalSettings.enableShortsPage)
      ) {
        nextData.viewAllHref = primaryWatchHref;
        homeChanged = true;
        return { ...blk, data: nextData };
      }

      return blk;
    });

    // Also keep hero secondary CTA from pointing to a disabled YouTube page
    const patchedHomeBlocks = nextBlocks.map(blk => {
      if (blk.type !== 'hero') return blk;
      const sec = blk.data?.secondaryCta;
      if (sec && allManagedYtHrefs.has(sec.href)) {
        const isDisabled =
          ((sec.href === '/sermons' || sec.href === sermonsSlug) && !finalSettings.enableSermonsPage) ||
          ((sec.href === '/playlists' || sec.href === playlistsSlug) && !finalSettings.enablePlaylistsHubPage) ||
          ((sec.href === '/shorts' || sec.href === shortsSlug) && !finalSettings.enableShortsPage);
        if (isDisabled) {
          homeChanged = true;
          return {
            ...blk,
            data: {
              ...blk.data,
              secondaryCta: primaryWatchHref
                ? { ...sec, href: primaryWatchHref }
                : { ...sec, href: '#latest-sermon' },
            },
          };
        }
      }
      return blk;
    });

    if (homeChanged) {
      homePage.draftBlocks = patchedHomeBlocks;
      homePage.updatedAt = now;
      touchedPageIds.add(homePage.id);
    }
  }

  // 4. Rebuild YouTube entries in Header Navigation
  const ytNavEntries: SiteNavChildItem[] = [];
  if (finalSettings.enableSermonsPage) {
    ytNavEntries.push({ id: 'nav_sermons', label: sermonsLabel, href: sermonsSlug });
  }
  if (finalSettings.enablePlaylistsHubPage) {
    ytNavEntries.push({ id: 'nav_playlists', label: playlistsLabel, href: playlistsSlug });
  }
  if (finalSettings.enableShortsPage) {
    ytNavEntries.push({ id: 'nav_shorts', label: shortsLabel, href: shortsSlug });
  }
  for (const pl of updatedPlaylists) {
    if (pl.pageEnabled && !pl.hidden && pl.showInNav !== false) {
      const plPage = playlistPageById.get(pl.playlistId);
      ytNavEntries.push({
        id: `nav_yt_pl_${pl.playlistId}`,
        label: String(plPage?.navLabel || pl.title).slice(0, 32),
        href: plPage?.slug || getManagedPlaylistSlug(pl),
      });
    }
  }

  const activeYtHrefSet = new Set(ytNavEntries.map(e => e.href));
  const prevNav = Array.isArray(params.config.navigation) ? params.config.navigation : [];
  const firstYtIndex = prevNav.findIndex(item => isYoutubeManagedNavItem(item, allManagedYtHrefs));

  // Preserve custom dropdowns where the user manually placed YouTube links,
  // pruning any disabled YouTube child links so no broken links remain.
  const customPlacedYtHrefs = new Set<string>();
  const nonYtNav = prevNav
    .filter(item => !isYoutubeManagedNavItem(item, allManagedYtHrefs))
    .map(item => {
      if (!Array.isArray(item.children) || item.children.length === 0) return item;
      const nextChildren = item.children.filter(c => {
        if (!isYoutubeManagedHref(c.href, allManagedYtHrefs)) return true;
        if (activeYtHrefSet.has(c.href)) {
          customPlacedYtHrefs.add(c.href);
          return true;
        }
        return false;
      });
      if (nextChildren.length === item.children.length) return item;
      const updated: SiteNavItem = { ...item };
      if (nextChildren.length > 0 || item.isFolder) updated.children = nextChildren;
      else delete updated.children;
      return updated;
    });

  const remainingYtNavEntries = ytNavEntries.filter(e => !customPlacedYtHrefs.has(e.href));

  const newYtNavItems: SiteNavItem[] = [];
  if (remainingYtNavEntries.length === 1) {
    newYtNavItems.push({ ...remainingYtNavEntries[0] });
  } else if (remainingYtNavEntries.length >= 2) {
    if (finalSettings.navGrouping === 'watch_dropdown') {
      newYtNavItems.push({
        id: 'nav_watch',
        label: 'Watch',
        href: remainingYtNavEntries[0].href,
        children: remainingYtNavEntries.slice(0, 10),
      });
    } else {
      for (const entry of remainingYtNavEntries.slice(0, 6)) {
        newYtNavItems.push({ ...entry });
      }
    }
  }

  const defaultInsertIdx = nonYtNav.length > 0 && isHomeNavItem(nonYtNav[0]) ? 2 : 1;
  const insertAt =
    firstYtIndex >= 0
      ? Math.min(firstYtIndex, nonYtNav.length)
      : Math.min(defaultInsertIdx, nonYtNav.length);
  const nextNavigation = [...nonYtNav];
  nextNavigation.splice(insertAt, 0, ...newYtNavItems);

  // 5. Reconcile Footer "Explore" column links for YouTube pages
  const nextFooterColumns = Array.isArray(params.config.footerColumns)
    ? params.config.footerColumns.map((col, idx) => {
        if (idx !== 0) return col;
        const cleaned = (col.links || []).filter(
          l => !isYoutubeManagedHref(l.href, allManagedYtHrefs)
        );
        const toInsert: Array<{ label: string; href: string }> = [];
        if (finalSettings.enableSermonsPage) toInsert.push({ label: sermonsLabel, href: sermonsSlug });
        if (finalSettings.enablePlaylistsHubPage) toInsert.push({ label: playlistsLabel, href: playlistsSlug });
        if (finalSettings.enableShortsPage) toInsert.push({ label: shortsLabel, href: shortsSlug });
        if (toInsert.length > 0) {
          cleaned.splice(Math.min(1, cleaned.length), 0, ...toInsert);
        }
        return { ...col, links: cleaned };
      })
    : params.config.footerColumns;

  // 6. Reconcile Floating Welcome Mat quick links
  let nextFloatingWidget = params.config.floatingWidget;
  if (nextFloatingWidget && Array.isArray(nextFloatingWidget.quickLinks)) {
    const updatedQuickLinks = nextFloatingWidget.quickLinks
      .map(q => {
        if (isYoutubeManagedHref(q.href, allManagedYtHrefs)) {
          if (!primaryWatchHref) return null;
          return { ...q, href: primaryWatchHref };
        }
        return q;
      })
      .filter(Boolean) as NonNullable<typeof nextFloatingWidget.quickLinks>;
    nextFloatingWidget = { ...nextFloatingWidget, quickLinks: updatedQuickLinks };
  }

  pagesCopy.sort((a, b) => (a.navOrder ?? 99) - (b.navOrder ?? 99));

  const nextConfig: ChurchSiteConfig = {
    ...params.config,
    youtubeSettings: finalSettings,
    navigation: nextNavigation,
    footerColumns: nextFooterColumns,
    floatingWidget: nextFloatingWidget,
    updatedAt: now,
  };

  return {
    config: nextConfig,
    pages: pagesCopy,
    playlists: updatedPlaylists,
    touchedPageIds: Array.from(touchedPageIds),
  };
}

/**
 * Compacts synced videos + playlists for immutable `published_sites/{churchId}` snapshots
 * to stay well beneath Firestore's 1 MiB document size ceiling while retaining full coverage
 * for recent sermons, Shorts, pinned/highlighted videos, and active playlists.
 */
export function compactSnapshotYoutubeData(
  sermons: SiteSermon[],
  playlists: SiteYoutubePlaylist[],
  highlightedVideoIds: string[] = []
): { sermons: SiteSermon[]; youtubePlaylists: SiteYoutubePlaylist[] } {
  const byId = new Map<string, SiteSermon>();
  for (const s of sermons) {
    if (s?.videoId) byId.set(s.videoId, s);
  }

  const visiblePlaylists = playlists
    .filter(p => !p.hidden)
    .slice(0, 30)
    .map(p => ({
      ...p,
      description: p.description ? p.description.slice(0, 260) : undefined,
      videoIds: (p.videoIds || []).slice(0, 24),
    }));

  const selectedIds = new Set<string>();

  // 1. Pinned / highlighted videos first
  for (const vid of highlightedVideoIds) {
    if (vid && byId.has(vid)) selectedIds.add(vid);
  }

  // 2. Top 45 recent long-form sermons
  const longForm = sermons.filter(s => !s.isShort).slice(0, 45);
  for (const s of longForm) selectedIds.add(s.videoId);

  // 3. Top 24 recent Shorts
  const shorts = sermons.filter(s => s.isShort).slice(0, 24);
  for (const s of shorts) selectedIds.add(s.videoId);

  // 4. Videos belonging to enabled / visible playlists (up to cap of 150 total)
  const MAX_SNAPSHOT_VIDEOS = 150;
  for (const pl of visiblePlaylists) {
    for (const vid of pl.videoIds) {
      if (selectedIds.size >= MAX_SNAPSHOT_VIDEOS) break;
      if (byId.has(vid)) selectedIds.add(vid);
    }
    if (selectedIds.size >= MAX_SNAPSHOT_VIDEOS) break;
  }

  const compactSermons: SiteSermon[] = Array.from(selectedIds)
    .map(vid => byId.get(vid)!)
    .filter(Boolean)
    .map(s => ({
      ...s,
      description: s.description ? s.description.slice(0, 280) : undefined,
    }))
    .sort((a, b) => String(b.publishedAt || '').localeCompare(String(a.publishedAt || '')));

  return {
    sermons: compactSermons,
    youtubePlaylists: visiblePlaylists,
  };
}

async function commitBatchedWrites(
  ops: Array<(batch: FirebaseFirestore.WriteBatch) => void>
): Promise<void> {
  const db = getDb();
  const CHUNK_SIZE = 380;
  for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
    const batch = db.batch();
    for (const op of ops.slice(i, i + CHUNK_SIZE)) {
      op(batch);
    }
    await batch.commit();
  }
}

/**
 * Syncs a church's YouTube channel (long-form sermons, Shorts, and Playlists) into Firestore,
 * preserving existing per-playlist Studio toggles and optionally hot-updating the live
 * `published_sites/{churchId}` snapshot + purging Cloudflare edge cache.
 */
export async function syncChurchYoutubeMedia(params: {
  churchId: string;
  youtubeChannelUrl: string;
  refreshPublishedSnapshot?: boolean;
}): Promise<{
  channelId: string | null;
  sermons: SiteSermon[];
  playlists: SiteYoutubePlaylist[];
  stats: { longFormCount: number; shortsCount: number; playlistCount: number };
  liveSnapshotUpdated: boolean;
}> {
  const { churchId, youtubeChannelUrl, refreshPublishedSnapshot = false } = params;
  const db = getDb();
  const siteRef = db.collection('church_sites').doc(churchId);

  const [siteSnap, existingPlaylistsSnap] = await Promise.all([
    siteRef.get(),
    siteRef.collection('youtube_playlists').get().catch(() => null),
  ]);

  const existingConfig = siteSnap.exists ? (siteSnap.data() as ChurchSiteConfig) : null;
  const existingPlaylistFlags = new Map<
    string,
    Pick<SiteYoutubePlaylist, 'hidden' | 'featured' | 'pageEnabled' | 'showInNav'>
  >();
  for (const doc of existingPlaylistsSnap?.docs || []) {
    const d = doc.data() as SiteYoutubePlaylist;
    existingPlaylistFlags.set(doc.id, {
      hidden: d.hidden,
      featured: d.featured,
      pageEnabled: d.pageEnabled,
      showInNav: d.showInNav,
    });
  }

  const priorityPlaylistIds = existingConfig?.youtubeSettings?.enabledPlaylistPageIds || [];
  const fetched = await fetchYoutubeChannelData(youtubeChannelUrl, {
    maxLongForm: 45,
    maxShorts: 24,
    maxPlaylists: 20,
    maxVideosPerPlaylist: 20,
    priorityPlaylistIds,
  });

  const mergedPlaylists: SiteYoutubePlaylist[] = fetched.playlists.map(pl => {
    const prev = existingPlaylistFlags.get(pl.playlistId);
    const enabledFromSettings = priorityPlaylistIds.includes(pl.playlistId);
    return {
      ...pl,
      hidden: prev?.hidden ?? false,
      featured: prev?.featured ?? false,
      pageEnabled: prev?.pageEnabled ?? enabledFromSettings,
      showInNav: prev?.showInNav ?? true,
    };
  });

  const now = new Date().toISOString();
  const ops: Array<(batch: FirebaseFirestore.WriteBatch) => void> = [];

  for (const sermon of fetched.sermons) {
    ops.push(b => b.set(siteRef.collection('sermons').doc(sermon.id), sermon, { merge: true }));
  }
  for (const pl of mergedPlaylists) {
    ops.push(b => b.set(siteRef.collection('youtube_playlists').doc(pl.playlistId), pl, { merge: true }));
  }

  const nextSettings = normalizeYoutubeSettings({
    ...(existingConfig?.youtubeSettings || {}),
    lastSyncedAt: now,
  });

  ops.push(b =>
    b.set(
      siteRef,
      {
        churchInfo: {
          ...(existingConfig?.churchInfo || {}),
          youtubeChannelUrl,
          ...(fetched.channelId ? { youtubeChannelId: fetched.channelId } : {}),
        },
        youtubeSettings: nextSettings,
        updatedAt: now,
      },
      { merge: true }
    )
  );

  await commitBatchedWrites(ops);

  // Reload complete sermon + playlist catalog (preserving any manually resolved pinned videos or imported playlists)
  const [allSermonsSnap, allPlaylistsSnap] = await Promise.all([
    siteRef.collection('sermons').orderBy('publishedAt', 'desc').limit(180).get().catch(() => null),
    siteRef.collection('youtube_playlists').get().catch(() => null),
  ]);

  const allSermons: SiteSermon[] = (allSermonsSnap?.docs || []).map(d => ({
    id: d.id,
    ...(d.data() as any),
  }));
  const allPlaylists: SiteYoutubePlaylist[] = (allPlaylistsSnap?.docs || [])
    .map(d => ({ id: d.id, ...(d.data() as any) }))
    .sort((a, b) => Number(Boolean(b.featured)) - Number(Boolean(a.featured)) || (b.itemCount || 0) - (a.itemCount || 0));

  let liveSnapshotUpdated = false;
  if (refreshPublishedSnapshot) {
    const pubRef = db.collection('published_sites').doc(churchId);
    const pubSnap = await pubRef.get();
    if (pubSnap.exists) {
      const pubData = pubSnap.data() as any;
      const pinnedIds: string[] = [];
      if (pubData?.youtubeSettings?.highlightedVideoId) {
        pinnedIds.push(pubData.youtubeSettings.highlightedVideoId);
      }
      for (const page of pubData?.pages || []) {
        for (const blk of page?.blocks || []) {
          if (blk?.type === 'tool_youtube_featured' && blk?.data?.videoId) {
            pinnedIds.push(String(blk.data.videoId));
          }
        }
      }

      const compacted = compactSnapshotYoutubeData(allSermons, allPlaylists, pinnedIds);
      await pubRef.set(
        {
          sermons: compacted.sermons,
          youtubePlaylists: compacted.youtubePlaylists,
          youtubeSettings: {
            ...(pubData.youtubeSettings || nextSettings),
            lastSyncedAt: now,
          },
        },
        { merge: true }
      );
      await purgeCloudflareSiteCache(churchId).catch(() => false);
      liveSnapshotUpdated = true;
    }
  }

  return {
    channelId: fetched.channelId,
    sermons: allSermons,
    playlists: allPlaylists,
    stats: fetched.stats,
    liveSnapshotUpdated,
  };
}
