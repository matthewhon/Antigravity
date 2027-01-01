/**
 * Express API routes for the AI Church Website Scanner, WYSIWYG Site Builder,
 * Multi-Tenant Domain Management, and Edge-Cached Public Site Delivery.
 */
import crypto from 'crypto';
import express, { Express, Request, Response } from 'express';
import { FieldValue } from 'firebase-admin/firestore';
import { getDb } from './firebase';
import { requireChurchRole, requireSystemAdmin } from './authMiddleware';
import { createServerLogger } from '../services/logService';
import { enrollContactInFormWorkflows } from './workflowFormEnrollment';
import { assertPublicDns, crawlChurchWebsite } from './siteCrawler';
import { importDiscoveredMedia } from './siteMediaImporter';
import {
  extractStructuredChurchSite,
  fetchSingleYoutubeVideo,
  fetchYoutubeChannelData,
  fetchYoutubePlaylistByUrl,
} from './siteExtractor';
import { assembleChurchSiteDraft, discoverChurchBarnabasTools } from './siteAssembler';
import {
  computeMissingTenantPageSuggestions,
  generateAiTenantPage,
} from './sitePageBuilder';
import {
  planAndBuildReviewChanges,
  reviewChurchWebsite,
} from './siteReviewer';
import {
  compactSnapshotYoutubeData,
  reconcileYoutubePagesAndNav,
  syncChurchYoutubeMedia,
} from './siteYoutubeManager';
import { detectYoutubeChannelLiveStatus } from './siteYoutubeLive';
import { sanitizeYoutubeChannelInput } from '../shared/siteToolHelpers';
import { publishChurchSite, listPublishedSnapshots, rollbackChurchSite } from './sitePublisher';
import {
  addTenantCustomDomain,
  verifyTenantCustomDomain,
  removeTenantCustomDomain,
  claimTenantSubdomain,
  testCloudflareConfig,
} from './siteDomainService';
import { getSitePlatformConfig, normalizeServiceUrl } from './sitePlatformConfig';
import { generateGeminiContent } from './geminiProxy';
import {
  isValidBlockType,
  isValidThemeId,
  normalizeAnnouncementBar,
  normalizeCustomHostname,
  normalizeFooterSocial,
  normalizeHeaderTopBar,
  normalizePageSlug,
  normalizeSiteCustomCode,
  normalizeYoutubeSettings,
  sanitizeServiceTimes,
  sanitizeSiteBlocks,
  sanitizeSiteColorOverrides,
  sanitizeSocialLinks,
  validateExternalCrawlUrl,
} from '../shared/siteValidation';
import {
  sanitizeFooterColumns,
  sanitizeSiteNavigation,
  setPageInNavigation,
} from '../shared/siteNavigation';
import {
  applyPageNameAndSlugUpdate,
  sanitizeEditablePageSlug,
  validateEditablePageSlug,
} from '../shared/sitePageSettings';
import {
  MAX_SAVED_SECTION_DESCRIPTION_LENGTH,
  MAX_SAVED_SECTION_NAME_LENGTH,
  MAX_SAVED_SECTIONS_PER_CHURCH,
  sanitizeSavedSectionDoc,
  transferSectionBetweenPages,
  validateSavedSectionInput,
} from '../shared/siteSections';
import { parsePodcastRssXml } from '../shared/siteToolHelpers';
import { fetchFromPco } from './publicApi';
import type {
  ChurchSiteConfig,
  SiteBlockType,
  SitePage,
  SitePublishedSnapshot,
  SiteReviewReport,
  SiteSavedSection,
  SiteScanJob,
  SiteScanOptions,
  SiteSectionInsertPosition,
  SiteSectionTransferMode,
  SiteSermon,
  SiteYoutubePlaylist,
} from '../types/siteBuilder';

async function updateScanJob(jobId: string, patch: Partial<SiteScanJob>): Promise<void> {
  const db = getDb();
  await db.collection('site_scan_jobs').doc(jobId).set(
    {
      ...patch,
      updatedAt: new Date().toISOString(),
    },
    { merge: true }
  );
}

/**
 * Executes the full end-to-end AI scan pipeline asynchronously and writes step-by-step
 * progress into `site_scan_jobs/{jobId}` for real-time Studio UI feedback.
 */
async function executeScanPipeline(
  jobId: string,
  churchId: string,
  sourceUrl: string,
  requestedTheme?: string,
  scanOptions?: SiteScanOptions
): Promise<void> {
  const db = getDb();
  try {
    await updateScanJob(jobId, {
      status: 'crawling',
      progress: 12,
      currentStepMessage: `Crawling ${sourceUrl}...`,
    });

    const crawl = await crawlChurchWebsite(sourceUrl, async (msg, discoveredUrls) => {
      await updateScanJob(jobId, {
        status: 'crawling',
        progress: 24,
        currentStepMessage: msg,
        discoveredUrls,
      });
    });

    const tools = await discoverChurchBarnabasTools(churchId);

    await updateScanJob(jobId, {
      status: 'extracting',
      progress: 42,
      currentStepMessage: `AI is analyzing ${crawl.pages.length} pages for service times, ministries, staff, beliefs & widgets...`,
      stats: {
        pagesCrawled: crawl.pages.length,
        pagesBuilt: 0,
        imagesImported: 0,
        sermonsImported: 0,
        staffFound: 0,
        ministriesFound: 0,
        beliefsFound: 0,
        toolsBound: [],
      },
    });

    const extracted = await extractStructuredChurchSite(crawl, tools.churchNameFromDb || '');

    // Step 3: Import & re-host discovered images to Firebase Storage
    await updateScanJob(jobId, {
      status: 'importing_media',
      progress: 60,
      currentStepMessage: 'Optimizing and hosting church logo and photos...',
    });

    const mediaCandidates: Array<{ url: string; category: 'logo' | 'hero' | 'gallery' }> = [];
    if (extracted.logoUrl) mediaCandidates.push({ url: extracted.logoUrl, category: 'logo' });
    for (const u of extracted.heroImageUrls) mediaCandidates.push({ url: u, category: 'hero' });
    for (const m of extracted.ministries) {
      if (m.sourceImageUrl) mediaCandidates.push({ url: m.sourceImageUrl, category: 'gallery' });
    }
    for (const s of extracted.staff) {
      if (s.sourceImageUrl) mediaCandidates.push({ url: s.sourceImageUrl, category: 'gallery' });
    }
    for (const cp of extracted.customPages || []) {
      for (const u of cp.imageUrls || []) {
        mediaCandidates.push({ url: u, category: 'gallery' });
      }
    }
    for (const u of extracted.galleryImageUrls) mediaCandidates.push({ url: u, category: 'gallery' });

    const hostedMediaMap = await importDiscoveredMedia(churchId, mediaCandidates);

    // Step 4: Auto-import YouTube sermons, Shorts & playlists (prioritizing church's existing YouTube Integration setting)
    await updateScanJob(jobId, {
      status: 'importing_sermons',
      progress: 76,
      currentStepMessage: 'Importing sermons, Shorts, and playlists from your YouTube channel...',
    });

    const ytSource = tools.churchYoutubeChannel || extracted.youtubeChannelUrl || '';
    const ytData = ytSource
      ? await fetchYoutubeChannelData(ytSource, { maxLongForm: 45, maxShorts: 24, maxPlaylists: 20 })
      : {
          channelId: null,
          sermons: [] as SiteSermon[],
          playlists: [] as SiteYoutubePlaylist[],
          stats: { longFormCount: 0, shortsCount: 0, playlistCount: 0 },
        };
    const { channelId: youtubeChannelId, playlists } = ytData;
    const sermons = [...ytData.sermons];

    // If an embedded featured YouTube video was discovered on the crawled site, resolve its metadata too
    if (
      extracted.featuredYoutubeVideoId &&
      !sermons.some(s => s.videoId === extracted.featuredYoutubeVideoId)
    ) {
      const featuredVid = await fetchSingleYoutubeVideo(extracted.featuredYoutubeVideoId).catch(() => null);
      if (featuredVid) sermons.push(featuredVid);
    }

    // Step 5: Assemble multi-page draft site + auto-bind ALL live Barnabas website tools
    await updateScanJob(jobId, {
      status: 'binding_tools',
      progress: 88,
      currentStepMessage: 'Connecting your Planning Center events, groups, forms, bulletin, notes & live tools...',
    });

    const siteRef = db.collection('church_sites').doc(churchId);
    const [existingSnap, existingPagesSnap] = await Promise.all([
      siteRef.get(),
      siteRef.collection('pages').get().catch(() => null),
    ]);
    const existingConfig = existingSnap.exists ? (existingSnap.data() as ChurchSiteConfig) : null;

    const { config, pages, toolsBound } = await assembleChurchSiteDraft({
      churchId,
      sourceUrl: crawl.rootUrl,
      extracted,
      hostedMediaMap,
      sermons,
      playlists,
      youtubeChannelId,
      tools,
      themeId: requestedTheme && isValidThemeId(requestedTheme) ? requestedTheme : undefined,
      existingConfig,
      options: scanOptions,
    });

    await updateScanJob(jobId, {
      status: 'assembling',
      progress: 94,
      currentStepMessage: `Saving your ${pages.length}-page website draft and preview link...`,
    });

    // Write config, pages, imported sermons, and playlists in safe batches
    const assembledPageIds = new Set(pages.map(p => p.id));
    const pruneOps: Array<(b: FirebaseFirestore.WriteBatch) => void> =
      scanOptions?.preserveCustomPages === false && existingPagesSnap
        ? existingPagesSnap.docs
            .filter(d => !assembledPageIds.has(d.id))
            .map(d => (b: FirebaseFirestore.WriteBatch) => b.delete(d.ref))
        : [];

    const writeOps: Array<(b: FirebaseFirestore.WriteBatch) => void> = [
      b => b.set(siteRef, config, { merge: true }),
      ...pages.map(page => (b: FirebaseFirestore.WriteBatch) => b.set(siteRef.collection('pages').doc(page.id), page)),
      ...pruneOps,
      ...sermons.map(
        sermon => (b: FirebaseFirestore.WriteBatch) =>
          b.set(siteRef.collection('sermons').doc(sermon.id), sermon, { merge: true })
      ),
      ...playlists.map(
        pl => (b: FirebaseFirestore.WriteBatch) =>
          b.set(siteRef.collection('youtube_playlists').doc(pl.playlistId), pl, { merge: true })
      ),
    ];
    for (let i = 0; i < writeOps.length; i += 380) {
      const batch = db.batch();
      for (const op of writeOps.slice(i, i + 380)) op(batch);
      await batch.commit();
    }

    // Ensure preview token lookup doc exists for fast O(1) public preview
    await db.collection('site_preview_tokens').doc(config.previewToken).set({
      churchId,
      updatedAt: new Date().toISOString(),
    });

    await updateScanJob(jobId, {
      status: 'completed',
      progress: 100,
      currentStepMessage: `Your ${pages.length}-page church website is ready to edit and preview!`,
      previewToken: config.previewToken,
      completedAt: new Date().toISOString(),
      stats: {
        pagesCrawled: crawl.pages.length,
        pagesBuilt: pages.length,
        imagesImported: hostedMediaMap.size,
        sermonsImported: ytData.stats.longFormCount,
        shortsImported: ytData.stats.shortsCount,
        playlistsImported: ytData.stats.playlistCount,
        staffFound: extracted.staff.length,
        ministriesFound: extracted.ministries.length,
        beliefsFound: extracted.beliefs.length,
        toolsBound,
      },
    });
  } catch (err: any) {
    console.error(`[SiteScanner] Job ${jobId} failed:`, err);
    await updateScanJob(jobId, {
      status: 'failed',
      progress: 100,
      currentStepMessage: 'Website scan encountered an error.',
      error: err?.message || 'Unknown scanning error',
    });
  }
}

export function registerSiteBuilderRoutes(app: Express): void {
  const json = express.json({ limit: '5mb' });
  const requireWebsiteAccess = requireChurchRole('Website');

  // ── 1. Trigger AI Church Website Scan ─────────────────────────────
  app.post('/api/site-builder/scan', json, requireWebsiteAccess, async (req: Request, res: Response) => {
    try {
      const { churchId, sourceUrl, themeId, options } = req.body || {};
      const validated = validateExternalCrawlUrl(sourceUrl);
      if (!validated.ok || !validated.url) {
        return res.status(400).json({ error: validated.error || 'Invalid URL' });
      }

      const scanOptions: SiteScanOptions = {
        buildSmartPages: options?.buildSmartPages !== false,
        preserveCustomPages: options?.preserveCustomPages !== false,
      };

      const db = getDb();
      const jobId = `scan_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
      const now = new Date().toISOString();

      const initialJob: SiteScanJob = {
        id: jobId,
        churchId,
        sourceUrl: validated.url.toString(),
        status: 'queued',
        progress: 5,
        currentStepMessage: 'Starting AI church website scan...',
        discoveredUrls: [],
        stats: {
          pagesCrawled: 0,
          pagesBuilt: 0,
          imagesImported: 0,
          sermonsImported: 0,
          staffFound: 0,
          ministriesFound: 0,
          beliefsFound: 0,
          toolsBound: [],
        },
        createdAt: now,
        updatedAt: now,
      };

      await db.collection('site_scan_jobs').doc(jobId).set(initialJob);

      // Fire background pipeline (non-blocking HTTP response so Cloud Run never times out)
      setImmediate(() => {
        executeScanPipeline(jobId, churchId, validated.url.toString(), themeId, scanOptions).catch(err =>
          console.error('[SiteScanner] Uncaught pipeline error:', err)
        );
      });

      return res.json({ jobId, job: initialJob });
    } catch (e: any) {
      return res.status(500).json({ error: e?.message || 'Failed to start website scan' });
    }
  });

  // ── 2. Poll Scan Job Progress ─────────────────────────────────────
  app.get('/api/site-builder/scan/:jobId', requireWebsiteAccess, async (req: Request, res: Response) => {
    try {
      const churchId = String(req.query.churchId || '');
      const snap = await getDb().collection('site_scan_jobs').doc(String(req.params.jobId)).get();
      if (!snap.exists || snap.data()?.churchId !== churchId) {
        return res.status(404).json({ error: 'Scan job not found' });
      }
      return res.json(snap.data());
    } catch (e: any) {
      return res.status(500).json({ error: e?.message || 'Failed to fetch scan status' });
    }
  });

  // ── 3. Initialize Blank Starter Site (Without External URL Scan) ──
  app.post('/api/site-builder/init-starter', json, requireWebsiteAccess, async (req: Request, res: Response) => {
    try {
      const { churchId, themeId } = req.body || {};
      const db = getDb();
      const tools = await discoverChurchBarnabasTools(churchId);
      const churchName = tools.churchNameFromDb || 'Our Church';

      const { config, pages } = await assembleChurchSiteDraft({
        churchId,
        extracted: {
          churchName,
          address: { street: '', city: '', state: '', zip: '' },
          serviceTimes: [
            { day: 'Sundays', time: '9:00 AM & 11:00 AM', label: 'Worship Service' },
            { day: 'Wednesdays', time: '7:00 PM', label: 'Bible Study & Youth' },
          ],
          ministries: [],
          staff: [],
          beliefs: [],
          groups: [],
          socialLinks: {},
          heroImageUrls: [],
          galleryImageUrls: [],
          legacyRedirects: [],
        },
        hostedMediaMap: new Map(),
        sermons: [],
        tools,
        themeId: isValidThemeId(themeId) ? themeId : 'beacon',
      });

      const siteRef = db.collection('church_sites').doc(churchId);
      const batch = db.batch();
      batch.set(siteRef, config);
      for (const p of pages) {
        batch.set(siteRef.collection('pages').doc(p.id), p);
      }
      batch.set(db.collection('site_preview_tokens').doc(config.previewToken), {
        churchId,
        updatedAt: new Date().toISOString(),
      });
      await batch.commit();

      return res.json({ config, pages, tools });
    } catch (e: any) {
      return res.status(500).json({ error: e?.message || 'Failed to create starter site' });
    }
  });

  // ── 4. Load Complete Studio Workspace State ───────────────────────
  app.get('/api/site-builder/site', requireWebsiteAccess, async (req: Request, res: Response) => {
    try {
      const churchId = String(req.query.churchId || '');
      const db = getDb();
      const siteRef = db.collection('church_sites').doc(churchId);
      const [siteSnap, pagesSnap, sermonsSnap, playlistsSnap, savedSectionsSnap, tools, snapshots] =
        await Promise.all([
          siteRef.get(),
          siteRef.collection('pages').get(),
          siteRef.collection('sermons').orderBy('publishedAt', 'desc').limit(150).get().catch(() => null),
          siteRef.collection('youtube_playlists').get().catch(() => null),
          siteRef
            .collection('saved_sections')
            .orderBy('updatedAt', 'desc')
            .limit(MAX_SAVED_SECTIONS_PER_CHURCH)
            .get()
            .catch(() => null),
          discoverChurchBarnabasTools(churchId),
          listPublishedSnapshots(churchId).catch(() => []),
        ]);

      const pages: SitePage[] = pagesSnap.docs
        .map(d => ({ id: d.id, ...(d.data() as any) }))
        .sort((a, b) => (a.navOrder ?? 99) - (b.navOrder ?? 99));

      const sermons: SiteSermon[] = (sermonsSnap?.docs || []).map(d => ({
        id: d.id,
        ...(d.data() as any),
      }));

      const youtubePlaylists: SiteYoutubePlaylist[] = (playlistsSnap?.docs || [])
        .map(d => ({ id: d.id, ...(d.data() as any) }))
        .sort(
          (a, b) =>
            Number(Boolean(b.featured)) - Number(Boolean(a.featured)) ||
            (b.itemCount || 0) - (a.itemCount || 0)
        );

      const savedSections: SiteSavedSection[] = (savedSectionsSnap?.docs || [])
        .map(d => sanitizeSavedSectionDoc({ id: d.id, ...(d.data() as any) }))
        .filter((s): s is SiteSavedSection => Boolean(s));

      const rawConfig = siteSnap.exists ? (siteSnap.data() as ChurchSiteConfig) : null;
      const hydratedConfig = rawConfig
        ? {
            ...rawConfig,
            churchInfo: {
              ...rawConfig.churchInfo,
              ...(!rawConfig.churchInfo?.youtubeChannelUrl && tools.churchYoutubeChannel
                ? { youtubeChannelUrl: tools.churchYoutubeChannel }
                : {}),
            },
            youtubeSettings: normalizeYoutubeSettings(rawConfig.youtubeSettings),
          }
        : null;

      const platformCfg = await getSitePlatformConfig();

      return res.json({
        exists: siteSnap.exists,
        config: hydratedConfig,
        pages,
        sermons,
        youtubePlaylists,
        savedSections,
        tools,
        snapshots,
        platformMeta: {
          subdomainBase: platformCfg.subdomainBase,
          cnameTarget: platformCfg.cnameTarget,
          rendererBaseUrl: platformCfg.rendererBaseUrl,
          cloudflareConfigured: platformCfg.cloudflareConfigured,
        },
      });
    } catch (e: any) {
      return res.status(500).json({ error: e?.message || 'Failed to load website studio' });
    }
  });

  // ── 5. Update Site Configuration (Theme, Brand, Nav, Info, SEO, Subdomain) ──
  app.put('/api/site-builder/config', json, requireWebsiteAccess, async (req: Request, res: Response) => {
    try {
      const { churchId, patch } = req.body || {};
      if (!patch || typeof patch !== 'object') {
        return res.status(400).json({ error: 'Missing patch payload' });
      }

      const db = getDb();
      const siteRef = db.collection('church_sites').doc(churchId);
      const safePatch: Record<string, any> = {
        updatedAt: new Date().toISOString(),
      };

      if (patch.themeId && isValidThemeId(patch.themeId)) safePatch.themeId = patch.themeId;
      if (patch.brand && typeof patch.brand === 'object') {
        const cleanOverrides = sanitizeSiteColorOverrides(patch.brand.colorOverrides);
        const nextBrand = { ...patch.brand };
        if (cleanOverrides) {
          nextBrand.colorOverrides = cleanOverrides;
        } else {
          delete nextBrand.colorOverrides;
        }
        safePatch.brand = nextBrand;
      }
      if (patch.churchInfo && typeof patch.churchInfo === 'object') {
        safePatch.churchInfo = {
          ...patch.churchInfo,
          ...(Array.isArray(patch.churchInfo.serviceTimes)
            ? { serviceTimes: sanitizeServiceTimes(patch.churchInfo.serviceTimes) }
            : {}),
          ...(patch.churchInfo.socialLinks && typeof patch.churchInfo.socialLinks === 'object'
            ? { socialLinks: sanitizeSocialLinks(patch.churchInfo.socialLinks) }
            : {}),
        };
      }
      if (patch.youtubeSettings && typeof patch.youtubeSettings === 'object') {
        safePatch.youtubeSettings = normalizeYoutubeSettings(patch.youtubeSettings);
      }
      if (Array.isArray(patch.navigation)) safePatch.navigation = sanitizeSiteNavigation(patch.navigation);
      if (Array.isArray(patch.footerColumns)) safePatch.footerColumns = sanitizeFooterColumns(patch.footerColumns);
      if (patch.footerSocial && typeof patch.footerSocial === 'object') {
        safePatch.footerSocial = normalizeFooterSocial(patch.footerSocial);
      }
      if (typeof patch.hideHeaderCta === 'boolean') safePatch.hideHeaderCta = patch.hideHeaderCta;
      if (patch.headerTopBar && typeof patch.headerTopBar === 'object') {
        safePatch.headerTopBar = normalizeHeaderTopBar(patch.headerTopBar);
      }
      if (typeof patch.customNavigationManaged === 'boolean') {
        safePatch.customNavigationManaged = patch.customNavigationManaged;
      }
      if (patch.floatingWidget && typeof patch.floatingWidget === 'object') {
        safePatch.floatingWidget = patch.floatingWidget;
      }
      if (patch.announcementBar && typeof patch.announcementBar === 'object') {
        safePatch.announcementBar = normalizeAnnouncementBar(patch.announcementBar);
      }
      if (patch.customCode && typeof patch.customCode === 'object') {
        safePatch.customCode = normalizeSiteCustomCode(patch.customCode);
      }
      if (Array.isArray(patch.redirects)) safePatch.redirects = patch.redirects;
      if (patch.seo && typeof patch.seo === 'object') safePatch.seo = patch.seo;

      if (typeof patch.subdomain === 'string' && patch.subdomain.trim()) {
        safePatch.subdomain = await claimTenantSubdomain(churchId, patch.subdomain);
      }

      await siteRef.set(safePatch, { merge: true });
      const updated = (await siteRef.get()).data();
      return res.json({ config: updated });
    } catch (e: any) {
      return res.status(400).json({ error: e?.message || 'Failed to save site configuration' });
    }
  });

  // ── 6. Save Draft Page Blocks & Metadata ──────────────────────────
  app.put('/api/site-builder/pages/:pageId', json, requireWebsiteAccess, async (req: Request, res: Response) => {
    try {
      const { churchId, page } = req.body || {};
      const pageId = String(req.params.pageId || '').trim();
      if (!pageId || !page) return res.status(400).json({ error: 'Missing pageId or page data' });

      const db = getDb();
      const siteRef = db.collection('church_sites').doc(churchId);
      const now = new Date().toISOString();

      const sanitizedBlocks = sanitizeSiteBlocks(page.draftBlocks || []);
      const updateDoc: Partial<SitePage> = {
        id: pageId,
        slug: pageId === 'home' ? '/' : normalizePageSlug(page.slug || `/${pageId}`),
        title: String(page.title || 'Page').slice(0, 140),
        navLabel: String(page.navLabel || page.title || 'Page').slice(0, 40),
        metaDescription: typeof page.metaDescription === 'string' ? page.metaDescription.slice(0, 320) : '',
        enabled: pageId === 'home' ? true : page.enabled !== false,
        ...(page.managedSource && typeof page.managedSource === 'object' ? { managedSource: page.managedSource } : {}),
        showInNav: pageId === 'home' ? Boolean(page.showInNav) : page.showInNav !== false,
        navOrder: typeof page.navOrder === 'number' ? page.navOrder : 50,
        draftBlocks: sanitizedBlocks,
        updatedAt: now,
      };

      await siteRef.collection('pages').doc(pageId).set(updateDoc, { merge: true });
      await siteRef.set({ updatedAt: now }, { merge: true });

      return res.json({ page: updateDoc });
    } catch (e: any) {
      return res.status(500).json({ error: e?.message || 'Failed to save page' });
    }
  });

  // ── 6b. Update Page Name, SEO Title, Meta Description & URL Slug (Atomic Sync) ──
  app.patch('/api/site-builder/pages/:pageId/settings', json, requireWebsiteAccess, async (req: Request, res: Response) => {
    try {
      const {
        churchId,
        navLabel,
        title,
        slug,
        metaDescription,
        updateInternalLinks = true,
        updateMatchingNavLabels = true,
        createRedirect = true,
      } = req.body || {};
      const pageId = String(req.params.pageId || '').trim();
      if (!pageId) return res.status(400).json({ error: 'Missing pageId' });

      const db = getDb();
      const siteRef = db.collection('church_sites').doc(churchId);
      const [siteSnap, pagesSnap] = await Promise.all([
        siteRef.get(),
        siteRef.collection('pages').get(),
      ]);

      if (!siteSnap.exists) {
        return res.status(404).json({ error: 'Website configuration not found.' });
      }

      const currentConfig = siteSnap.data() as ChurchSiteConfig;
      const currentPages: SitePage[] = pagesSnap.docs
        .map(d => ({ id: d.id, ...(d.data() as any) }))
        .sort((a, b) => (a.navOrder ?? 99) - (b.navOrder ?? 99));

      if (!currentPages.some(p => p.id === pageId)) {
        return res.status(404).json({ error: 'Page not found.' });
      }

      const result = applyPageNameAndSlugUpdate({
        config: currentConfig,
        pages: currentPages,
        pageId,
        input: {
          navLabel: typeof navLabel === 'string' ? navLabel : '',
          ...(typeof title === 'string' ? { title } : {}),
          ...(typeof slug === 'string' ? { slug } : {}),
          ...(typeof metaDescription === 'string' ? { metaDescription } : {}),
          updateInternalLinks: Boolean(updateInternalLinks),
          updateMatchingNavLabels: Boolean(updateMatchingNavLabels),
          createRedirect: Boolean(createRedirect),
        },
        redirectIdFactory: () => `redir_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      });

      if (!result.ok) {
        return res.status(400).json({ error: result.error, field: result.field });
      }

      const pageById = new Map(result.pages.map(p => [p.id, p]));
      const writeOps: Array<(b: FirebaseFirestore.WriteBatch) => void> = [
        b =>
          b.set(
            siteRef,
            {
              navigation: result.config.navigation,
              ...(result.config.footerColumns !== undefined
                ? { footerColumns: result.config.footerColumns }
                : {}),
              ...(result.config.floatingWidget !== undefined
                ? { floatingWidget: result.config.floatingWidget }
                : {}),
              ...(result.config.announcementBar !== undefined
                ? { announcementBar: result.config.announcementBar }
                : {}),
              redirects: result.config.redirects || [],
              updatedAt: result.config.updatedAt,
            },
            { merge: true }
          ),
      ];

      for (const touchedId of result.touchedPageIds) {
        const docData = pageById.get(touchedId);
        if (docData) {
          writeOps.push(b => b.set(siteRef.collection('pages').doc(touchedId), docData, { merge: true }));
        }
      }

      for (let i = 0; i < writeOps.length; i += 380) {
        const batch = db.batch();
        for (const op of writeOps.slice(i, i + 380)) op(batch);
        await batch.commit();
      }

      return res.json({
        page: result.updatedPage,
        pages: result.pages,
        config: result.config,
        summary: result.summary,
      });
    } catch (e: any) {
      return res.status(500).json({ error: e?.message || 'Failed to update page settings' });
    }
  });

  app.post('/api/site-builder/pages', json, requireWebsiteAccess, async (req: Request, res: Response) => {
    try {
      const { churchId, title, slug } = req.body || {};
      const cleanTitle = String(title || 'New Page').trim().slice(0, 100) || 'New Page';
      const cleanNavLabel = cleanTitle.slice(0, 40);

      const db = getDb();
      const siteRef = db.collection('church_sites').doc(churchId);
      const [siteSnap, pagesSnap] = await Promise.all([
        siteRef.get(),
        siteRef.collection('pages').get(),
      ]);
      const existingConfig = siteSnap.exists ? (siteSnap.data() as ChurchSiteConfig) : null;
      const existingPages = pagesSnap.docs.map(d => ({ id: d.id, ...(d.data() as any) })) as SitePage[];
      const usedSlugs = new Set(existingPages.map(p => normalizePageSlug(p.slug)));
      const usedIds = new Set(existingPages.map(p => p.id));

      let cleanSlug = sanitizeEditablePageSlug(slug || cleanTitle.replace(/\//g, ' '));
      if (cleanSlug === '/' || normalizePageSlug(cleanSlug) === '/') cleanSlug = '/new-page';
      if (usedSlugs.has(cleanSlug)) {
        let suffix = 2;
        while (usedSlugs.has(`${cleanSlug}-${suffix}`)) suffix++;
        cleanSlug = `${cleanSlug}-${suffix}`;
      }

      let pageId =
        cleanSlug.replace(/^\//, '').replace(/[^a-z0-9_-]/g, '_').slice(0, 48) ||
        `page_${Date.now()}`;
      if (usedIds.has(pageId)) {
        pageId = `${pageId}_${crypto.randomBytes(2).toString('hex')}`;
      }

      const now = new Date().toISOString();
      const newPage: SitePage = {
        id: pageId,
        slug: cleanSlug,
        title: cleanTitle,
        navLabel: cleanNavLabel,
        metaDescription: '',
        enabled: true,
        showInNav: true,
        navOrder: 20 + existingPages.length,
        draftBlocks: [
          {
            id: `text_${crypto.randomBytes(4).toString('hex')}`,
            type: 'rich_text',
            visible: true,
            heading: cleanTitle,
            variant: 'default',
            data: { html: '<p>Start writing or add sections from the left panel.</p>' },
          },
        ],
        publishedBlocks: [],
        updatedAt: now,
      };

      const nextNav = existingConfig
        ? setPageInNavigation(existingConfig.navigation, newPage, true, [...existingPages, newPage])
        : undefined;
      const cleanedRedirects =
        existingConfig && Array.isArray(existingConfig.redirects)
          ? existingConfig.redirects.filter(r => normalizePageSlug(r.fromPath) !== cleanSlug)
          : undefined;

      const batch = db.batch();
      batch.set(siteRef.collection('pages').doc(pageId), newPage);
      if (nextNav || cleanedRedirects) {
        batch.set(
          siteRef,
          {
            ...(nextNav ? { navigation: nextNav } : {}),
            ...(cleanedRedirects ? { redirects: cleanedRedirects } : {}),
            updatedAt: now,
          },
          { merge: true }
        );
      }
      await batch.commit();
      return res.json({
        page: newPage,
        ...(nextNav ? { navigation: nextNav } : {}),
        ...(cleanedRedirects ? { redirects: cleanedRedirects } : {}),
      });
    } catch (e: any) {
      return res.status(500).json({ error: e?.message || 'Failed to create page' });
    }
  });

  app.delete('/api/site-builder/pages/:pageId', requireWebsiteAccess, async (req: Request, res: Response) => {
    try {
      const churchId = String(req.query.churchId || '');
      const pageId = String(req.params.pageId || '');
      if (pageId === 'home') {
        return res.status(400).json({ error: 'The Home page cannot be deleted.' });
      }
      const db = getDb();
      const siteRef = db.collection('church_sites').doc(churchId);
      const pageRef = siteRef.collection('pages').doc(pageId);
      const [siteSnap, pageSnap] = await Promise.all([siteRef.get(), pageRef.get()]);
      const existingConfig = siteSnap.exists ? (siteSnap.data() as ChurchSiteConfig) : null;
      const deletedPage = pageSnap.exists ? ({ id: pageSnap.id, ...(pageSnap.data() as any) } as SitePage) : null;
      const nextNav =
        existingConfig && deletedPage
          ? setPageInNavigation(existingConfig.navigation, deletedPage, false)
          : undefined;

      const batch = db.batch();
      batch.delete(pageRef);
      if (nextNav) {
        batch.set(siteRef, { navigation: nextNav, updatedAt: new Date().toISOString() }, { merge: true });
      }
      await batch.commit();
      return res.json({ success: true, ...(nextNav ? { navigation: nextNav } : {}) });
    } catch (e: any) {
      return res.status(500).json({ error: e?.message || 'Failed to delete page' });
    }
  });

  // ── 6c. Reusable Saved Sections Library ───────────────────────────
  app.get('/api/site-builder/saved-sections', requireWebsiteAccess, async (req: Request, res: Response) => {
    try {
      const churchId = String(req.query.churchId || '');
      const db = getDb();
      const snap = await db
        .collection('church_sites')
        .doc(churchId)
        .collection('saved_sections')
        .orderBy('updatedAt', 'desc')
        .limit(MAX_SAVED_SECTIONS_PER_CHURCH)
        .get();

      const savedSections: SiteSavedSection[] = snap.docs
        .map(d => sanitizeSavedSectionDoc({ id: d.id, ...(d.data() as any) }))
        .filter((s): s is SiteSavedSection => Boolean(s));

      return res.json({ savedSections });
    } catch (e: any) {
      return res.status(500).json({ error: e?.message || 'Failed to load saved sections' });
    }
  });

  app.post('/api/site-builder/saved-sections', json, requireWebsiteAccess, async (req: Request, res: Response) => {
    try {
      const { churchId, name, description, block, sourcePageId, sourcePageTitle, sourcePageSlug } =
        req.body || {};

      const validated = validateSavedSectionInput({ name, description, block });
      if (!validated.ok) {
        return res.status(400).json({ error: validated.error, field: validated.field });
      }

      const db = getDb();
      const colRef = db.collection('church_sites').doc(churchId).collection('saved_sections');
      const existingSnap = await colRef.select().get();
      if (existingSnap.size >= MAX_SAVED_SECTIONS_PER_CHURCH) {
        return res.status(400).json({
          error: `You can save up to ${MAX_SAVED_SECTIONS_PER_CHURCH} sections. Delete an unused saved section to add a new one.`,
        });
      }

      const sectionId = `sec_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
      const now = new Date().toISOString();

      const savedSection: SiteSavedSection = {
        id: sectionId,
        name: validated.name,
        ...(validated.description ? { description: validated.description } : {}),
        blockType: validated.block.type,
        block: validated.block,
        ...(typeof sourcePageId === 'string' && sourcePageId.trim()
          ? { sourcePageId: sourcePageId.trim().slice(0, 80) }
          : {}),
        ...(typeof sourcePageTitle === 'string' && sourcePageTitle.trim()
          ? { sourcePageTitle: sourcePageTitle.trim().slice(0, 100) }
          : {}),
        ...(typeof sourcePageSlug === 'string' && sourcePageSlug.trim()
          ? { sourcePageSlug: sourcePageSlug.trim().slice(0, 120) }
          : {}),
        createdAt: now,
        updatedAt: now,
      };

      await colRef.doc(sectionId).set(savedSection);
      return res.json({ savedSection });
    } catch (e: any) {
      return res.status(500).json({ error: e?.message || 'Failed to save section' });
    }
  });

  app.patch('/api/site-builder/saved-sections/:sectionId', json, requireWebsiteAccess, async (req: Request, res: Response) => {
    try {
      const { churchId, name, description } = req.body || {};
      const sectionId = String(req.params.sectionId || '').trim();
      if (!sectionId) return res.status(400).json({ error: 'Missing sectionId' });

      const cleanName = String(name ?? '').trim().slice(0, MAX_SAVED_SECTION_NAME_LENGTH);
      if (!cleanName) {
        return res.status(400).json({ error: 'Enter a name for this saved section.', field: 'name' });
      }

      const db = getDb();
      const docRef = db
        .collection('church_sites')
        .doc(churchId)
        .collection('saved_sections')
        .doc(sectionId);
      const snap = await docRef.get();
      if (!snap.exists) {
        return res.status(404).json({ error: 'Saved section not found.' });
      }

      const now = new Date().toISOString();
      const patch: Record<string, any> = {
        name: cleanName,
        updatedAt: now,
      };
      if (typeof description === 'string') {
        const cleanDesc = description.trim().slice(0, MAX_SAVED_SECTION_DESCRIPTION_LENGTH);
        patch.description = cleanDesc ? cleanDesc : FieldValue.delete();
      }

      await docRef.update(patch);
      const updatedSnap = await docRef.get();
      const savedSection = sanitizeSavedSectionDoc({ id: updatedSnap.id, ...(updatedSnap.data() as any) });
      return res.json({ savedSection });
    } catch (e: any) {
      return res.status(500).json({ error: e?.message || 'Failed to update saved section' });
    }
  });

  app.delete('/api/site-builder/saved-sections/:sectionId', requireWebsiteAccess, async (req: Request, res: Response) => {
    try {
      const churchId = String(req.query.churchId || '');
      const sectionId = String(req.params.sectionId || '').trim();
      if (!sectionId) return res.status(400).json({ error: 'Missing sectionId' });

      await getDb()
        .collection('church_sites')
        .doc(churchId)
        .collection('saved_sections')
        .doc(sectionId)
        .delete();

      return res.json({ success: true, id: sectionId });
    } catch (e: any) {
      return res.status(500).json({ error: e?.message || 'Failed to delete saved section' });
    }
  });

  // ── 6d. Atomic Cross-Page Section Transfer (Move or Copy) ─────────
  app.post('/api/site-builder/sections/transfer', json, requireWebsiteAccess, async (req: Request, res: Response) => {
    try {
      const {
        churchId,
        sourcePageId,
        blockId,
        targetPageId,
        createNewPage,
        mode = 'move',
        position = 'bottom',
      } = req.body || {};

      const cleanSourcePageId = String(sourcePageId || '').trim();
      const cleanBlockId = String(blockId || '').trim();
      if (!cleanSourcePageId || !cleanBlockId) {
        return res.status(400).json({ error: 'Missing source page or section identifier.' });
      }

      const transferMode: SiteSectionTransferMode = mode === 'copy' ? 'copy' : 'move';
      const insertPosition: SiteSectionInsertPosition =
        position === 'top' || position === 'after_hero' ? position : 'bottom';

      const db = getDb();
      const siteRef = db.collection('church_sites').doc(churchId);
      const sourceRef = siteRef.collection('pages').doc(cleanSourcePageId);
      const sourceSnap = await sourceRef.get();
      if (!sourceSnap.exists) {
        return res.status(404).json({ error: 'Source page not found.' });
      }
      const sourcePage: SitePage = { id: sourceSnap.id, ...(sourceSnap.data() as any) };

      const now = new Date().toISOString();
      const blockIdFactory = (type: SiteBlockType) =>
        `${type.replace(/^tool_/, '').slice(0, 12)}_${Date.now().toString(36)}_${crypto
          .randomBytes(3)
          .toString('hex')}`;

      if (createNewPage && typeof createNewPage === 'object') {
        const cleanTitle = String(createNewPage.title || '').trim().slice(0, 100);
        if (!cleanTitle) {
          return res.status(400).json({ error: 'Enter a name for the new page.', field: 'title' });
        }

        const [siteSnap, pagesSnap] = await Promise.all([
          siteRef.get(),
          siteRef.collection('pages').get(),
        ]);
        const existingConfig = siteSnap.exists ? (siteSnap.data() as ChurchSiteConfig) : null;
        const existingPages = pagesSnap.docs.map(d => ({
          id: d.id,
          ...(d.data() as any),
        })) as SitePage[];
        const usedSlugs = new Set(existingPages.map(p => normalizePageSlug(p.slug)));
        const usedIds = new Set(existingPages.map(p => p.id));

        let cleanSlug: string;
        if (typeof createNewPage.slug === 'string' && createNewPage.slug.trim()) {
          const slugCheck = validateEditablePageSlug(
            createNewPage.slug,
            { id: '__new_page__', slug: '' },
            existingPages
          );
          if (!slugCheck.ok) {
            return res.status(400).json({ error: slugCheck.error, field: 'slug' });
          }
          cleanSlug = slugCheck.slug;
        } else {
          cleanSlug = sanitizeEditablePageSlug(cleanTitle.replace(/\//g, ' '));
          if (cleanSlug === '/' || normalizePageSlug(cleanSlug) === '/') cleanSlug = '/new-page';
          const reservedCheck = validateEditablePageSlug(
            cleanSlug,
            { id: '__new_page__', slug: '' },
            []
          );
          if (!reservedCheck.ok) {
            cleanSlug = `${cleanSlug}-page`;
          }
          if (usedSlugs.has(cleanSlug)) {
            let suffix = 2;
            while (usedSlugs.has(`${cleanSlug}-${suffix}`)) suffix += 1;
            cleanSlug = `${cleanSlug}-${suffix}`;
          }
        }

        let newPageId =
          cleanSlug.replace(/^\//, '').replace(/[^a-z0-9_-]/g, '_').slice(0, 48) ||
          `page_${Date.now()}`;
        if (usedIds.has(newPageId) || newPageId === 'home') {
          newPageId = `${newPageId}_${crypto.randomBytes(2).toString('hex')}`;
        }

        const showInNav = createNewPage.showInNav !== false;
        const blankNewPage: SitePage = {
          id: newPageId,
          slug: cleanSlug,
          title: cleanTitle,
          navLabel: cleanTitle.slice(0, 40),
          metaDescription: '',
          enabled: true,
          showInNav,
          navOrder: 20 + existingPages.length,
          draftBlocks: [],
          publishedBlocks: [],
          updatedAt: now,
        };

        const transfer = transferSectionBetweenPages({
          sourcePage,
          targetPage: blankNewPage,
          blockId: cleanBlockId,
          mode: transferMode,
          position: 'bottom',
          nowIso: now,
          idFactory: blockIdFactory,
        });
        if (!transfer.ok) {
          return res.status(400).json({ error: transfer.error });
        }

        const nextNav =
          existingConfig && showInNav
            ? setPageInNavigation(existingConfig.navigation, transfer.targetPage, true, [
                ...existingPages,
                transfer.targetPage,
              ])
            : undefined;
        const cleanedRedirects =
          existingConfig && Array.isArray(existingConfig.redirects)
            ? existingConfig.redirects.filter(r => normalizePageSlug(r.fromPath) !== cleanSlug)
            : undefined;

        const batch = db.batch();
        batch.set(siteRef.collection('pages').doc(transfer.targetPage.id), transfer.targetPage);
        if (transfer.sourcePageChanged) {
          batch.set(
            sourceRef,
            { draftBlocks: transfer.sourcePage.draftBlocks, updatedAt: now },
            { merge: true }
          );
        }
        batch.set(
          siteRef,
          {
            ...(nextNav ? { navigation: nextNav } : {}),
            ...(cleanedRedirects ? { redirects: cleanedRedirects } : {}),
            updatedAt: now,
          },
          { merge: true }
        );
        await batch.commit();

        return res.json({
          sourcePage: transfer.sourcePage,
          targetPage: transfer.targetPage,
          transferredBlock: transfer.transferredBlock,
          sourcePageChanged: transfer.sourcePageChanged,
          createdPage: true,
          ...(nextNav ? { navigation: nextNav } : {}),
          ...(cleanedRedirects ? { redirects: cleanedRedirects } : {}),
        });
      }

      const cleanTargetPageId = String(targetPageId || '').trim();
      if (!cleanTargetPageId) {
        return res.status(400).json({ error: 'Choose a destination page.' });
      }
      if (cleanTargetPageId === cleanSourcePageId) {
        return res.status(400).json({ error: 'Choose a different destination page.' });
      }

      const targetRef = siteRef.collection('pages').doc(cleanTargetPageId);
      const targetSnap = await targetRef.get();
      if (!targetSnap.exists) {
        return res.status(404).json({ error: 'Destination page not found.' });
      }
      const targetPage: SitePage = { id: targetSnap.id, ...(targetSnap.data() as any) };

      const transfer = transferSectionBetweenPages({
        sourcePage,
        targetPage,
        blockId: cleanBlockId,
        mode: transferMode,
        position: insertPosition,
        nowIso: now,
        idFactory: blockIdFactory,
      });
      if (!transfer.ok) {
        return res.status(400).json({ error: transfer.error });
      }

      const batch = db.batch();
      batch.set(
        targetRef,
        { draftBlocks: transfer.targetPage.draftBlocks, updatedAt: now },
        { merge: true }
      );
      if (transfer.sourcePageChanged) {
        batch.set(
          sourceRef,
          { draftBlocks: transfer.sourcePage.draftBlocks, updatedAt: now },
          { merge: true }
        );
      }
      batch.set(siteRef, { updatedAt: now }, { merge: true });
      await batch.commit();

      return res.json({
        sourcePage: transfer.sourcePage,
        targetPage: transfer.targetPage,
        transferredBlock: transfer.transferredBlock,
        sourcePageChanged: transfer.sourcePageChanged,
        createdPage: false,
      });
    } catch (e: any) {
      return res.status(500).json({ error: e?.message || 'Failed to transfer section' });
    }
  });

  // ── 7. Publish Immutable Snapshot & 1-Click Rollback ──────────────
  app.post('/api/site-builder/publish', json, requireWebsiteAccess, async (req: Request, res: Response) => {
    try {
      const { churchId } = req.body || {};
      const uid = (req as any).authUser?.uid;
      const result = await publishChurchSite(churchId, uid);
      return res.json(result);
    } catch (e: any) {
      return res.status(400).json({ error: e?.message || 'Failed to publish site' });
    }
  });

  app.post('/api/site-builder/rollback/:version', json, requireWebsiteAccess, async (req: Request, res: Response) => {
    try {
      const { churchId, restoreDrafts } = req.body || {};
      const version = Number(req.params.version);
      if (!Number.isInteger(version) || version < 1) {
        return res.status(400).json({ error: 'Invalid version number' });
      }
      const result = await rollbackChurchSite(churchId, version, Boolean(restoreDrafts));
      return res.json(result);
    } catch (e: any) {
      return res.status(400).json({ error: e?.message || 'Failed to roll back version' });
    }
  });

  // ── 8. YouTube Sermons, Shorts & Playlists Sync + Page Toggles ────
  app.post('/api/site-builder/sermons/sync', json, requireWebsiteAccess, async (req: Request, res: Response) => {
    try {
      const { churchId, youtubeChannelUrl, refreshPublishedSnapshot = true } = req.body || {};
      const db = getDb();
      const siteRef = db.collection('church_sites').doc(churchId);
      const [siteSnap, tools] = await Promise.all([
        siteRef.get(),
        discoverChurchBarnabasTools(churchId),
      ]);
      const channelSource =
        youtubeChannelUrl ||
        siteSnap.data()?.churchInfo?.youtubeChannelUrl ||
        tools.churchYoutubeChannel ||
        '';

      if (!channelSource) {
        return res.status(400).json({
          error: 'No YouTube channel found. Configure it in YouTube Integration settings or paste a channel URL here.',
        });
      }

      const result = await syncChurchYoutubeMedia({
        churchId,
        youtubeChannelUrl: channelSource,
        refreshPublishedSnapshot: Boolean(refreshPublishedSnapshot),
      });

      return res.json({
        channelId: result.channelId,
        count: result.sermons.length,
        longFormCount: result.stats.longFormCount,
        shortsCount: result.stats.shortsCount,
        playlistCount: result.stats.playlistCount,
        sermons: result.sermons,
        youtubePlaylists: result.playlists,
        liveSnapshotUpdated: result.liveSnapshotUpdated,
      });
    } catch (e: any) {
      return res.status(500).json({ error: e?.message || 'Failed to sync YouTube content' });
    }
  });

  // Update Homepage Mode + Toggle Sermons / Playlists Hub / Shorts / Per-Playlist Pages & Auto-Reconcile Nav
  app.put('/api/site-builder/youtube-settings', json, requireWebsiteAccess, async (req: Request, res: Response) => {
    try {
      const { churchId, settings = {}, playlistPatchMap = {} } = req.body || {};
      const db = getDb();
      const siteRef = db.collection('church_sites').doc(churchId);
      const [siteSnap, pagesSnap, playlistsSnap] = await Promise.all([
        siteRef.get(),
        siteRef.collection('pages').get(),
        siteRef.collection('youtube_playlists').get().catch(() => null),
      ]);

      if (!siteSnap.exists) {
        return res.status(404).json({ error: 'Website configuration not found.' });
      }

      const currentConfig = siteSnap.data() as ChurchSiteConfig;
      const currentPages: SitePage[] = pagesSnap.docs.map(d => ({ id: d.id, ...(d.data() as any) }));
      const currentPlaylists: SiteYoutubePlaylist[] = (playlistsSnap?.docs || []).map(d => ({
        id: d.id,
        ...(d.data() as any),
      }));

      const reconciled = reconcileYoutubePagesAndNav({
        config: currentConfig,
        pages: currentPages,
        playlists: currentPlaylists,
        settings,
        playlistPatchMap,
      });

      const batch = db.batch();
      batch.set(
        siteRef,
        {
          youtubeSettings: reconciled.config.youtubeSettings,
          navigation: reconciled.config.navigation,
          footerColumns: reconciled.config.footerColumns,
          floatingWidget: reconciled.config.floatingWidget,
          updatedAt: reconciled.config.updatedAt,
        },
        { merge: true }
      );

      const pageById = new Map(reconciled.pages.map(p => [p.id, p]));
      for (const pageId of reconciled.touchedPageIds) {
        const pageDoc = pageById.get(pageId);
        if (pageDoc) {
          batch.set(siteRef.collection('pages').doc(pageId), pageDoc, { merge: true });
        }
      }

      for (const pl of reconciled.playlists) {
        batch.set(
          siteRef.collection('youtube_playlists').doc(pl.playlistId),
          {
            hidden: Boolean(pl.hidden),
            featured: Boolean(pl.featured),
            pageEnabled: Boolean(pl.pageEnabled),
            showInNav: pl.showInNav !== false,
          },
          { merge: true }
        );
      }

      await batch.commit();

      return res.json({
        config: reconciled.config,
        pages: reconciled.pages,
        youtubePlaylists: reconciled.playlists.sort(
          (a, b) =>
            Number(Boolean(b.featured)) - Number(Boolean(a.featured)) ||
            (b.itemCount || 0) - (a.itemCount || 0)
        ),
      });
    } catch (e: any) {
      return res.status(500).json({ error: e?.message || 'Failed to update YouTube page settings' });
    }
  });

  // Resolve any pasted YouTube video URL/ID (for Highlighted / Pinned Sermon blocks)
  app.post('/api/site-builder/youtube/resolve-video', json, requireWebsiteAccess, async (req: Request, res: Response) => {
    try {
      const { churchId, urlOrId } = req.body || {};
      const video = await fetchSingleYoutubeVideo(String(urlOrId || ''));
      if (!video) {
        return res.status(400).json({ error: 'Please enter a valid YouTube video URL or 11-character video ID.' });
      }
      const db = getDb();
      await db
        .collection('church_sites')
        .doc(churchId)
        .collection('sermons')
        .doc(video.id)
        .set(video, { merge: true });

      return res.json({ video });
    } catch (e: any) {
      return res.status(500).json({ error: e?.message || 'Failed to resolve YouTube video' });
    }
  });

  // Import a specific YouTube playlist by URL/ID (works with API key OR public Atom RSS)
  app.post('/api/site-builder/youtube/import-playlist', json, requireWebsiteAccess, async (req: Request, res: Response) => {
    try {
      const { churchId, urlOrId } = req.body || {};
      const imported = await fetchYoutubePlaylistByUrl(String(urlOrId || ''));
      if (!imported) {
        return res.status(400).json({
          error: 'Could not import that playlist. Check that the URL contains ?list=... and the playlist is public.',
        });
      }

      const db = getDb();
      const siteRef = db.collection('church_sites').doc(churchId);
      const batch = db.batch();
      batch.set(
        siteRef.collection('youtube_playlists').doc(imported.playlist.playlistId),
        { ...imported.playlist, hidden: false, showInNav: true },
        { merge: true }
      );
      for (const v of imported.videos) {
        batch.set(siteRef.collection('sermons').doc(v.id), v, { merge: true });
      }
      await batch.commit();

      return res.json({ playlist: imported.playlist, videos: imported.videos });
    } catch (e: any) {
      return res.status(500).json({ error: e?.message || 'Failed to import YouTube playlist' });
    }
  });

  // ── 8b. Unified Church Media Library (Files, Photo Albums & Scanned Imports) ──
  app.get('/api/site-builder/media', requireWebsiteAccess, async (req: Request, res: Response) => {
    try {
      const churchId = String(req.query.churchId || '').trim();
      if (!churchId) return res.status(400).json({ error: 'Missing churchId' });

      const db = getDb();
      const [filesSnap, legacySnap, albumsSnap] = await Promise.all([
        db.collection('tenantFiles').where('churchId', '==', churchId).get().catch(() => null),
        db.collection('tenant_files').where('churchId', '==', churchId).get().catch(() => null),
        db.collection('photoAlbums').where('churchId', '==', churchId).get().catch(() => null),
      ]);

      const albumTitleById = new Map<string, string>();
      for (const doc of albumsSnap?.docs || []) {
        const d: any = doc.data() || {};
        if (d.title) albumTitleById.set(doc.id, String(d.title));
      }

      const IMAGE_EXT_RE = /\.(jpe?g|png|gif|webp|avif|svg|bmp|tiff?)$/i;
      const isImageRecord = (d: any): boolean => {
        const mime = String(d.mimeType || '').toLowerCase();
        const name = String(d.originalName || d.name || '');
        if (mime.startsWith('image/')) return true;
        if (mime.startsWith('video/') || mime.startsWith('audio/') || mime === 'application/pdf') {
          return false;
        }
        return IMAGE_EXT_RE.test(name);
      };

      const toTimestamp = (val: any): number => {
        if (typeof val === 'number' && Number.isFinite(val)) return val;
        if (typeof val === 'string') {
          const parsed = Date.parse(val);
          if (Number.isFinite(parsed)) return parsed;
        }
        if (val && typeof val.toMillis === 'function') {
          try {
            return val.toMillis();
          } catch {
            return 0;
          }
        }
        return 0;
      };

      const byUrl = new Map<
        string,
        {
          id: string;
          name: string;
          url: string;
          thumbnailUrl: string;
          folder?: string;
          albumId?: string;
          albumName?: string;
          eventName?: string;
          tags?: string[];
          createdAt: number;
        }
      >();

      const ingestDoc = (docId: string, d: any) => {
        if (!d) return;
        if (d.approvalStatus === 'rejected' || d.approvalStatus === 'pending') return;
        const url = String(d.publicUrl || d.url || '').trim();
        if (!url || !/^https?:\/\//i.test(url)) return;
        if (!isImageRecord(d)) return;

        const name = String(d.originalName || d.name || 'Image').trim() || 'Image';
        const thumbRaw = String(d.thumbnailUrl || '').trim();
        const thumbnailUrl = /^https?:\/\//i.test(thumbRaw) ? thumbRaw : url;
        const albumId = d.albumId ? String(d.albumId) : undefined;
        const albumName = albumId ? albumTitleById.get(albumId) : undefined;
        const folder = d.folder ? String(d.folder).trim() : undefined;
        const eventName = d.eventName ? String(d.eventName).trim() : undefined;
        const tags = Array.isArray(d.tags) ? d.tags.map((t: any) => String(t)).filter(Boolean) : undefined;
        const createdAt = toTimestamp(d.createdAt);

        const existing = byUrl.get(url);
        if (!existing || createdAt > existing.createdAt) {
          byUrl.set(url, {
            id: docId,
            name,
            url,
            thumbnailUrl,
            ...(folder ? { folder } : {}),
            ...(albumId ? { albumId } : {}),
            ...(albumName ? { albumName } : {}),
            ...(eventName ? { eventName } : {}),
            ...(tags && tags.length > 0 ? { tags } : {}),
            createdAt,
          });
        }
      };

      for (const doc of filesSnap?.docs || []) ingestDoc(doc.id, doc.data());
      for (const doc of legacySnap?.docs || []) ingestDoc(`legacy_${doc.id}`, doc.data());

      const images = Array.from(byUrl.values())
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, 500);

      return res.json({ images });
    } catch (e: any) {
      return res.status(500).json({ error: e?.message || 'Failed to load church media library' });
    }
  });

  // ── 9. Custom Domain Management (Cloudflare for SaaS) ─────────────
  app.post('/api/site-builder/domains', json, requireWebsiteAccess, async (req: Request, res: Response) => {
    try {
      const { churchId, hostname } = req.body || {};
      const entry = await addTenantCustomDomain(churchId, hostname);
      return res.json({ domain: entry });
    } catch (e: any) {
      return res.status(400).json({ error: e?.message || 'Failed to add custom domain' });
    }
  });

  app.post('/api/site-builder/domains/verify', json, requireWebsiteAccess, async (req: Request, res: Response) => {
    try {
      const { churchId, hostname } = req.body || {};
      const entry = await verifyTenantCustomDomain(churchId, hostname);
      return res.json({ domain: entry });
    } catch (e: any) {
      return res.status(400).json({ error: e?.message || 'Failed to verify custom domain' });
    }
  });

  app.delete('/api/site-builder/domains/:hostname', requireWebsiteAccess, async (req: Request, res: Response) => {
    try {
      const churchId = String(req.query.churchId || '');
      await removeTenantCustomDomain(churchId, String(req.params.hostname || ''));
      return res.json({ success: true });
    } catch (e: any) {
      return res.status(400).json({ error: e?.message || 'Failed to remove domain' });
    }
  });

  // ── 10. In-Editor AI Section Copy Polish & AI Tenant Page Builder ─
  app.get('/api/site-builder/ai-page-suggestions', requireWebsiteAccess, async (req: Request, res: Response) => {
    try {
      const churchId = String(req.query.churchId || '');
      const db = getDb();
      const siteRef = db.collection('church_sites').doc(churchId);
      const [siteSnap, pagesSnap, sermonsSnap, playlistsSnap, tools] = await Promise.all([
        siteRef.get(),
        siteRef.collection('pages').get(),
        siteRef.collection('sermons').orderBy('publishedAt', 'desc').limit(80).get().catch(() => null),
        siteRef.collection('youtube_playlists').get().catch(() => null),
        discoverChurchBarnabasTools(churchId),
      ]);

      const config = siteSnap.exists ? (siteSnap.data() as ChurchSiteConfig) : null;
      const existingPages: SitePage[] = pagesSnap.docs.map(d => ({ id: d.id, ...(d.data() as any) }));
      const sermons: SiteSermon[] = (sermonsSnap?.docs || []).map(d => ({ id: d.id, ...(d.data() as any) }));
      const playlists: SiteYoutubePlaylist[] = (playlistsSnap?.docs || []).map(d => ({ id: d.id, ...(d.data() as any) }));

      const suggestions = computeMissingTenantPageSuggestions({
        churchName: config?.brand?.churchName || tools.churchNameFromDb || 'Our Church',
        existingPages,
        tools,
        sermons,
        playlists,
        config,
      });

      return res.json({ suggestions, tools });
    } catch (e: any) {
      return res.status(500).json({ error: e?.message || 'Failed to compute AI page suggestions' });
    }
  });

  app.post('/api/site-builder/ai-build-page', json, requireWebsiteAccess, async (req: Request, res: Response) => {
    try {
      const {
        churchId,
        prompt = '',
        sourceUrl = '',
        importMode,
        title,
        slug,
        preferredWidgets = [],
        targetMode = 'create',
      } = req.body || {};

      const trimmedPrompt = String(prompt || '').trim();
      const trimmedUrl = String(sourceUrl || '').trim();
      if (!trimmedPrompt && !trimmedUrl) {
        return res.status(400).json({ error: 'Describe the page you want to build or enter a URL to import.' });
      }
      if (trimmedUrl) {
        const validated = validateExternalCrawlUrl(trimmedUrl);
        if (!validated.ok) {
          return res.status(400).json({ error: validated.error || 'Invalid reference URL' });
        }
      }

      const validImportMode = trimmedUrl
        ? importMode === 'modernize'
          ? 'modernize'
          : 'faithful'
        : undefined;

      const validPreferred: SiteBlockType[] = Array.isArray(preferredWidgets)
        ? preferredWidgets.filter((w: any) => typeof w === 'string' && isValidBlockType(w))
        : [];

      const db = getDb();
      const siteRef = db.collection('church_sites').doc(churchId);
      const [siteSnap, pagesSnap, sermonsSnap, playlistsSnap, tools] = await Promise.all([
        siteRef.get(),
        siteRef.collection('pages').get(),
        siteRef.collection('sermons').orderBy('publishedAt', 'desc').limit(80).get().catch(() => null),
        siteRef.collection('youtube_playlists').get().catch(() => null),
        discoverChurchBarnabasTools(churchId),
      ]);

      const config = siteSnap.exists ? (siteSnap.data() as ChurchSiteConfig) : null;
      const existingPages: SitePage[] = pagesSnap.docs.map(d => ({ id: d.id, ...(d.data() as any) }));
      const sermons: SiteSermon[] = (sermonsSnap?.docs || []).map(d => ({ id: d.id, ...(d.data() as any) }));
      const playlists: SiteYoutubePlaylist[] = (playlistsSnap?.docs || []).map(d => ({ id: d.id, ...(d.data() as any) }));

      const built = await generateAiTenantPage({
        churchId,
        prompt: trimmedPrompt,
        sourceUrl: trimmedUrl || undefined,
        importMode: validImportMode,
        requestedTitle: typeof title === 'string' && title.trim() ? title.trim() : undefined,
        requestedSlug: typeof slug === 'string' && slug.trim() ? slug.trim() : undefined,
        preferredWidgets: validPreferred,
        allowExistingSlug: targetMode !== 'create',
        config,
        existingPages,
        tools,
        sermons,
        playlists,
      });

      return res.json(built);
    } catch (e: any) {
      return res.status(500).json({ error: e?.message || 'AI page generation failed' });
    }
  });

  app.post('/api/site-builder/ai-build-page/commit', json, requireWebsiteAccess, async (req: Request, res: Response) => {
    try {
      const {
        churchId,
        mode = 'create', // 'create' | 'append' | 'replace'
        targetPageId,
        page,
        showInNav = true,
      } = req.body || {};

      if (!page || typeof page !== 'object') {
        return res.status(400).json({ error: 'Missing generated page payload' });
      }

      const sanitizedBlocks = sanitizeSiteBlocks(Array.isArray(page.draftBlocks) ? page.draftBlocks : []);
      if (sanitizedBlocks.length === 0) {
        return res.status(400).json({ error: 'Select at least one section to save.' });
      }

      const db = getDb();
      const siteRef = db.collection('church_sites').doc(churchId);
      const now = new Date().toISOString();

      if (mode === 'append' || mode === 'replace') {
        const pid = String(targetPageId || '').trim();
        if (!pid) return res.status(400).json({ error: 'Missing targetPageId' });
        const pageRef = siteRef.collection('pages').doc(pid);
        const snap = await pageRef.get();
        if (!snap.exists) return res.status(404).json({ error: 'Target page not found' });
        const existing = { id: snap.id, ...(snap.data() as any) } as SitePage;
        const nextBlocks =
          mode === 'append'
            ? [...(Array.isArray(existing.draftBlocks) ? existing.draftBlocks : []), ...sanitizedBlocks]
            : sanitizedBlocks;

        const updatedPage: SitePage = {
          ...existing,
          draftBlocks: nextBlocks,
          updatedAt: now,
        };
        await Promise.all([
          pageRef.set({ draftBlocks: nextBlocks, updatedAt: now }, { merge: true }),
          siteRef.set({ updatedAt: now }, { merge: true }),
        ]);
        return res.json({ page: updatedPage });
      }

      // Create new page
      const [siteSnap, pagesSnap] = await Promise.all([
        siteRef.get(),
        siteRef.collection('pages').get(),
      ]);
      const existingConfig = siteSnap.exists ? (siteSnap.data() as ChurchSiteConfig) : null;
      const existingPages = pagesSnap.docs.map(d => ({ id: d.id, ...(d.data() as any) })) as SitePage[];
      const usedSlugs = new Set(existingPages.map(p => normalizePageSlug(p.slug)));
      const usedIds = new Set(existingPages.map(p => p.id));

      const cleanTitle = String(page.title || 'New Page').trim().slice(0, 140) || 'New Page';
      const cleanNavLabel = String(page.navLabel || cleanTitle.split('|')[0]).trim().slice(0, 40) || 'New Page';
      let cleanSlug = normalizePageSlug(page.slug || cleanNavLabel.replace(/\s+/g, '-'));
      if (cleanSlug === '/') cleanSlug = '/new-page';
      if (usedSlugs.has(cleanSlug)) {
        let suffix = 2;
        while (usedSlugs.has(`${cleanSlug}-${suffix}`)) suffix++;
        cleanSlug = `${cleanSlug}-${suffix}`;
      }

      let pageId = cleanSlug.replace(/^\//, '').replace(/[^a-z0-9_-]/g, '_').slice(0, 48) || `page_${Date.now()}`;
      if (usedIds.has(pageId)) {
        pageId = `${pageId}_${crypto.randomBytes(2).toString('hex')}`;
      }

      const newPage: SitePage = {
        id: pageId,
        slug: cleanSlug,
        title: cleanTitle,
        navLabel: cleanNavLabel,
        metaDescription: typeof page.metaDescription === 'string' ? page.metaDescription.slice(0, 320) : '',
        enabled: true,
        showInNav: Boolean(showInNav),
        navOrder: 18 + existingPages.length,
        draftBlocks: sanitizedBlocks,
        publishedBlocks: [],
        updatedAt: now,
      };

      const nextNav =
        existingConfig && showInNav
          ? setPageInNavigation(existingConfig.navigation, newPage, true, [...existingPages, newPage])
          : undefined;

      const batch = db.batch();
      batch.set(siteRef.collection('pages').doc(pageId), newPage);
      batch.set(
        siteRef,
        {
          ...(nextNav ? { navigation: nextNav } : {}),
          updatedAt: now,
        },
        { merge: true }
      );
      await batch.commit();

      return res.json({ page: newPage, ...(nextNav ? { navigation: nextNav } : {}) });
    } catch (e: any) {
      return res.status(500).json({ error: e?.message || 'Failed to save AI-built page' });
    }
  });

  app.post('/api/site-builder/ai-rewrite', json, requireWebsiteAccess, async (req: Request, res: Response) => {
    try {
      const { churchName, fieldLabel, currentText, instruction } = req.body || {};
      if (!instruction && !currentText) {
        return res.status(400).json({ error: 'Provide currentText or instruction' });
      }
      const result = await generateGeminiContent({
        model: 'gemini-2.5-flash',
        systemInstruction:
          'You are a warm, clear church communications copywriter. Return ONLY the rewritten text with no quotes or markdown wrapping.',
        prompt: `Church: ${churchName || 'Local Church'}
Field: ${fieldLabel || 'Website copy'}
Current text: ${currentText || '(empty)'}
Request: ${instruction || 'Make this warmer, clearer, and more welcoming for first-time church visitors.'}`,
      });
      return res.json({ text: result.text.trim() });
    } catch (e: any) {
      return res.status(500).json({ error: e?.message || 'AI rewrite failed' });
    }
  });

  // ── 10b. AI Website Reviewer & Automated Builder ──────────────────
  app.get('/api/site-builder/ai-review', requireWebsiteAccess, async (req: Request, res: Response) => {
    try {
      const churchId = String(req.query.churchId || '').trim();
      if (!churchId) return res.status(400).json({ error: 'Missing churchId' });
      const db = getDb();
      const reviewSnap = await db
        .collection('church_sites')
        .doc(churchId)
        .collection('reviews')
        .doc('latest')
        .get();
      if (!reviewSnap.exists) {
        return res.json({ review: null });
      }
      return res.json({ review: reviewSnap.data() as SiteReviewReport });
    } catch (e: any) {
      return res.status(500).json({ error: e?.message || 'Failed to load website review' });
    }
  });

  app.post('/api/site-builder/ai-review', json, requireWebsiteAccess, async (req: Request, res: Response) => {
    try {
      const { churchId, focus = '' } = req.body || {};
      if (!churchId) return res.status(400).json({ error: 'Missing churchId' });

      const db = getDb();
      const siteRef = db.collection('church_sites').doc(churchId);
      const [siteSnap, pagesSnap, sermonsSnap, playlistsSnap, tools] = await Promise.all([
        siteRef.get(),
        siteRef.collection('pages').get(),
        siteRef.collection('sermons').orderBy('publishedAt', 'desc').limit(100).get().catch(() => null),
        siteRef.collection('youtube_playlists').get().catch(() => null),
        discoverChurchBarnabasTools(churchId),
      ]);

      if (!siteSnap.exists) {
        return res.status(404).json({ error: 'Create or scan a website before running an AI review.' });
      }

      const config = siteSnap.data() as ChurchSiteConfig;
      const pages: SitePage[] = pagesSnap.docs
        .map(d => ({ id: d.id, ...(d.data() as any) }))
        .sort((a, b) => (a.navOrder ?? 99) - (b.navOrder ?? 99));
      const sermons: SiteSermon[] = (sermonsSnap?.docs || []).map(d => ({ id: d.id, ...(d.data() as any) }));
      const playlists: SiteYoutubePlaylist[] = (playlistsSnap?.docs || []).map(d => ({ id: d.id, ...(d.data() as any) }));

      const review = await reviewChurchWebsite({
        churchId,
        config,
        pages,
        tools,
        sermons,
        playlists,
        focus: typeof focus === 'string' ? focus.trim().slice(0, 240) : undefined,
      });

      await siteRef.collection('reviews').doc('latest').set(review);
      return res.json({ review });
    } catch (e: any) {
      return res.status(500).json({ error: e?.message || 'AI website review failed' });
    }
  });

  app.post('/api/site-builder/ai-review/build', json, requireWebsiteAccess, async (req: Request, res: Response) => {
    try {
      const {
        churchId,
        recommendationIds = [],
        instruction = '',
        history = [],
      } = req.body || {};

      if (!churchId) return res.status(400).json({ error: 'Missing churchId' });
      const cleanIds = Array.isArray(recommendationIds)
        ? recommendationIds.map((x: any) => String(x || '').trim()).filter(Boolean)
        : [];
      const cleanInstruction = typeof instruction === 'string' ? instruction.trim().slice(0, 1200) : '';
      if (cleanIds.length === 0 && !cleanInstruction) {
        return res.status(400).json({
          error: 'Select at least one recommendation or describe what you want AI to build.',
        });
      }

      const db = getDb();
      const siteRef = db.collection('church_sites').doc(churchId);
      const [siteSnap, pagesSnap, sermonsSnap, playlistsSnap, reviewSnap, tools] = await Promise.all([
        siteRef.get(),
        siteRef.collection('pages').get(),
        siteRef.collection('sermons').orderBy('publishedAt', 'desc').limit(100).get().catch(() => null),
        siteRef.collection('youtube_playlists').get().catch(() => null),
        siteRef.collection('reviews').doc('latest').get().catch(() => null),
        discoverChurchBarnabasTools(churchId),
      ]);

      if (!siteSnap.exists) {
        return res.status(404).json({ error: 'Website configuration not found.' });
      }

      const config = siteSnap.data() as ChurchSiteConfig;
      const pages: SitePage[] = pagesSnap.docs
        .map(d => ({ id: d.id, ...(d.data() as any) }))
        .sort((a, b) => (a.navOrder ?? 99) - (b.navOrder ?? 99));
      const sermons: SiteSermon[] = (sermonsSnap?.docs || []).map(d => ({ id: d.id, ...(d.data() as any) }));
      const playlists: SiteYoutubePlaylist[] = (playlistsSnap?.docs || []).map(d => ({ id: d.id, ...(d.data() as any) }));
      const latestReview = reviewSnap?.exists ? (reviewSnap.data() as SiteReviewReport) : null;

      const cleanHistory = Array.isArray(history)
        ? history
            .filter(
              (m: any) =>
                m &&
                (m.role === 'user' || m.role === 'assistant') &&
                typeof m.text === 'string' &&
                m.text.trim()
            )
            .slice(-8)
            .map((m: any) => ({ role: m.role as 'user' | 'assistant', text: m.text.trim().slice(0, 400) }))
        : [];

      const { result, mutatedConfig, mutatedPageIds, updatedPagesList, updatedReview } =
        await planAndBuildReviewChanges({
          churchId,
          config,
          pages,
          tools,
          sermons,
          playlists,
          review: latestReview,
          recommendationIds: cleanIds,
          instruction: cleanInstruction,
          history: cleanHistory,
        });

      // Persist all mutated pages, updated site config, and updated review report atomically
      const batch = db.batch();
      batch.set(siteRef, mutatedConfig, { merge: true });
      const pageById = new Map(updatedPagesList.map(p => [p.id, p]));
      for (const pid of mutatedPageIds) {
        const p = pageById.get(pid);
        if (p) {
          batch.set(siteRef.collection('pages').doc(pid), p);
        }
      }
      if (updatedReview) {
        batch.set(siteRef.collection('reviews').doc('latest'), updatedReview);
      }
      await batch.commit();

      return res.json(result);
    } catch (e: any) {
      return res.status(500).json({ error: e?.message || 'AI build execution failed' });
    }
  });

  // ══════════════════════════════════════════════════════════════════
  // PUBLIC READ & SUBMISSION ENDPOINTS (Admin SDK only — zero public Firestore rules)
  // ══════════════════════════════════════════════════════════════════

  // Shareable Draft Preview (`/site-preview/:token`)
  app.get('/api/public/site/preview/:token', async (req: Request, res: Response) => {
    try {
      const token = String(req.params.token || '').trim();
      if (!token) return res.status(400).json({ error: 'Missing preview token' });

      const db = getDb();
      const tokenDoc = await db.collection('site_preview_tokens').doc(token).get();
      if (!tokenDoc.exists) {
        return res.status(404).json({ error: 'Preview link not found or expired' });
      }

      const churchId = String(tokenDoc.data()!.churchId);
      const siteRef = db.collection('church_sites').doc(churchId);
      const [siteSnap, pagesSnap, sermonsSnap, playlistsSnap] = await Promise.all([
        siteRef.get(),
        siteRef.collection('pages').get(),
        siteRef.collection('sermons').orderBy('publishedAt', 'desc').limit(180).get().catch(() => null),
        siteRef.collection('youtube_playlists').get().catch(() => null),
      ]);

      if (!siteSnap.exists) return res.status(404).json({ error: 'Site not found' });
      const config = siteSnap.data() as ChurchSiteConfig;

      const pages = pagesSnap.docs
        .map(d => ({ id: d.id, ...(d.data() as any) }))
        .sort((a, b) => (a.navOrder ?? 99) - (b.navOrder ?? 99))
        .map((p: SitePage) => ({
          id: p.id,
          slug: p.slug,
          title: p.title,
          navLabel: p.navLabel,
          metaDescription: p.metaDescription,
          enabled: p.id === 'home' || p.slug === '/' ? true : p.enabled !== false,
          ...(p.managedSource ? { managedSource: p.managedSource } : {}),
          showInNav: p.showInNav,
          navOrder: p.navOrder,
          blocks: p.draftBlocks || [],
        }));

      const allSermons: SiteSermon[] = (sermonsSnap?.docs || []).map(d => ({
        id: d.id,
        ...(d.data() as any),
      }));

      const allPlaylists: SiteYoutubePlaylist[] = (playlistsSnap?.docs || [])
        .map(d => ({ id: d.id, ...(d.data() as any) }))
        .sort(
          (a, b) =>
            Number(Boolean(b.featured)) - Number(Boolean(a.featured)) ||
            (b.itemCount || 0) - (a.itemCount || 0)
        );

      const youtubeSettings = normalizeYoutubeSettings(config.youtubeSettings);
      const pinnedIds: string[] = [];
      if (youtubeSettings.highlightedVideoId) pinnedIds.push(youtubeSettings.highlightedVideoId);
      for (const p of pages) {
        for (const blk of p.blocks || []) {
          if (blk.type === 'tool_youtube_featured' && blk.data?.videoId) {
            pinnedIds.push(String(blk.data.videoId));
          }
        }
      }
      const { sermons, youtubePlaylists } = compactSnapshotYoutubeData(allSermons, allPlaylists, pinnedIds);

      const previewSnapshot: SitePublishedSnapshot = {
        version: config.draftVersion || 1,
        churchId,
        publishedAt: config.updatedAt,
        subdomain: config.subdomain,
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
        pages,
        sermons,
        youtubePlaylists,
      };

      res.set('Cache-Control', 'no-store');
      return res.json({ isPreview: true, snapshot: previewSnapshot });
    } catch (e: any) {
      return res.status(500).json({ error: e?.message || 'Failed to load site preview' });
    }
  });

  // Public Hostname Resolver for the isolated `church-sites` renderer (returns Immutable Snapshot)
  app.get('/api/public/site/by-host', async (req: Request, res: Response) => {
    try {
      const rawHost = String(req.query.host || req.headers['x-forwarded-host'] || req.hostname || '');
      const hostname = normalizeCustomHostname(rawHost);
      if (!hostname) return res.status(400).json({ error: 'Missing hostname' });

      const db = getDb();
      const domainSnap = await db.collection('site_domains').doc(hostname).get();
      if (!domainSnap.exists) {
        return res.status(404).json({ error: 'No church website is mapped to this domain' });
      }

      const churchId = String(domainSnap.data()!.churchId);
      const publishedSnap = await db.collection('published_sites').doc(churchId).get();
      if (!publishedSnap.exists) {
        return res.status(404).json({ error: 'This church website has not been published yet' });
      }

      res.set('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=86400, stale-if-error=86400');
      res.set('Cache-Tag', `site-${churchId}`);
      return res.json({ snapshot: publishedSnap.data() as SitePublishedSnapshot });
    } catch (e: any) {
      return res.status(500).json({ error: e?.message || 'Failed to resolve site by host' });
    }
  });

  // Built-in Plan-a-Visit / Contact Inquiry Submission (when no custom pco_forms formId is selected)
  app.post('/api/public/site/:churchId/inquiry', json, async (req: Request, res: Response) => {
    try {
      const churchId = String(req.params.churchId || '').trim();
      const { purpose = 'visit', name, email, phone, plannedDate, notes, workflowId } = req.body || {};
      if (!churchId || !name || (!email && !phone)) {
        return res.status(400).json({ error: 'Please provide your name and either an email or phone number.' });
      }

      const db = getDb();
      const log = createServerLogger(db);
      const id = `inq_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
      const cleanPurpose = String(purpose).slice(0, 40);
      const cleanName = String(name).trim().slice(0, 120);
      const cleanEmail = email ? String(email).trim().slice(0, 160) : '';
      const cleanPhone = phone ? String(phone).trim().slice(0, 40) : '';
      const cleanPlannedDate = plannedDate ? String(plannedDate).trim().slice(0, 60) : '';
      const cleanNotes = notes ? String(notes).trim().slice(0, 2000) : '';
      const cleanWorkflowId = workflowId ? String(workflowId).trim().slice(0, 120) : '';

      const summaryParts = [
        `Name: ${cleanName}`,
        cleanEmail ? `Email: ${cleanEmail}` : '',
        cleanPhone ? `Phone: ${cleanPhone}` : '',
        cleanPlannedDate ? `Planned Date: ${cleanPlannedDate}` : '',
        cleanNotes ? `Notes: ${cleanNotes}` : '',
      ].filter(Boolean);

      let enrolledWorkflowIds: string[] = [];
      if (cleanWorkflowId) {
        try {
          const nameParts = cleanName.split(/\s+/).filter(Boolean);
          const wfRes = await enrollContactInFormWorkflows(db, log, {
            churchId,
            formId: null,
            formName: cleanPurpose === 'visit' ? 'Plan a Visit Form' : 'Website Contact Form',
            submissionId: id,
            firstName: nameParts[0] || '',
            lastName: nameParts.slice(1).join(' '),
            fullName: cleanName,
            email: cleanEmail,
            phone: cleanPhone,
            formSummary: summaryParts.join('\n'),
            directWorkflowIds: [cleanWorkflowId],
          });
          enrolledWorkflowIds = wfRes.enrolledWorkflowIds;
        } catch (wfErr: any) {
          log.warn(`Website inquiry workflow enroll error: ${wfErr?.message}`, 'forms', { inquiryId: id }, churchId);
        }
      }

      await db.collection('site_inquiries').doc(id).set({
        id,
        churchId,
        purpose: cleanPurpose,
        name: cleanName,
        email: cleanEmail,
        phone: cleanPhone,
        plannedDate: cleanPlannedDate,
        notes: cleanNotes,
        ...(cleanWorkflowId ? { workflowId: cleanWorkflowId } : {}),
        ...(enrolledWorkflowIds.length > 0 ? { enrolledWorkflowIds } : {}),
        status: 'new',
        createdAt: new Date().toISOString(),
      });

      return res.json({ success: true, id, enrolledWorkflowIds });
    } catch (e: any) {
      return res.status(500).json({ error: e?.message || 'Failed to submit inquiry' });
    }
  });

  // ── Live Digital Bulletin Lookup (latest published or specific bulletinId) ──
  app.get('/api/public/site/:churchId/bulletin', async (req: Request, res: Response) => {
    try {
      const churchId = String(req.params.churchId || '').trim();
      const bulletinId = String(req.query.bulletinId || '').trim();
      if (!churchId) return res.status(400).json({ error: 'Missing churchId' });

      const db = getDb();
      let docData: any = null;
      if (bulletinId) {
        const snap = await db.collection('digital_bulletins').doc(bulletinId).get();
        if (snap.exists && snap.data()?.churchId === churchId) {
          docData = { id: snap.id, ...snap.data() };
        }
      } else {
        const snap = await db.collection('digital_bulletins').where('churchId', '==', churchId).limit(20).get();
        const published = snap.docs
          .map(d => ({ id: d.id, ...(d.data() as any) }))
          .filter(b => b.status === 'published')
          .sort((a, b) => Number(b.publishedAt || b.updatedAt || 0) - Number(a.publishedAt || a.updatedAt || 0));
        docData = published[0] || null;
      }

      if (!docData) return res.status(404).json({ error: 'No published bulletin found' });

      const proto = req.headers['x-forwarded-proto'] || req.protocol || 'https';
      const host = req.headers['x-forwarded-host'] || req.get('host') || 'pastoralcare.barnabassoftware.com';
      const origin = `${proto}://${host}`;

      res.set('Cache-Control', 'public, s-maxage=120, stale-while-revalidate=600');
      return res.json({
        id: docData.id,
        title: docData.title || 'Digital Bulletin',
        status: docData.status || 'published',
        publishedAt: docData.publishedAt || docData.updatedAt || null,
        blockCount: Array.isArray(docData.blocks) ? docData.blocks.length : 0,
        publicUrl: `${origin}/bulletin/${encodeURIComponent(docData.id)}?embedded=true`,
        fullUrl: `${origin}/bulletin/${encodeURIComponent(docData.id)}`,
      });
    } catch (e: any) {
      return res.status(500).json({ error: e?.message || 'Failed to load bulletin' });
    }
  });

  // ── Public Church Note / Sermon Notes Lookup ──
  app.get('/api/public/site/:churchId/note', async (req: Request, res: Response) => {
    try {
      const churchId = String(req.params.churchId || '').trim();
      const noteId = String(req.query.noteId || '').trim();
      if (!churchId) return res.status(400).json({ error: 'Missing churchId' });

      const db = getDb();
      let noteData: any = null;
      if (noteId) {
        const snap = await db.collection('church_notes').doc(noteId).get();
        if (snap.exists && snap.data()?.churchId === churchId) {
          noteData = { id: snap.id, ...snap.data() };
        }
      } else {
        const snap = await db.collection('church_notes').where('churchId', '==', churchId).limit(20).get();
        const published = snap.docs
          .map(d => ({ id: d.id, ...(d.data() as any) }))
          .filter(n => n.status === 'published')
          .sort((a, b) => Number(b.updatedAt || b.createdAt || 0) - Number(a.updatedAt || a.createdAt || 0));
        noteData = published[0] || null;
      }

      if (!noteData) return res.status(404).json({ error: 'No published note found' });

      const proto = req.headers['x-forwarded-proto'] || req.protocol || 'https';
      const host = req.headers['x-forwarded-host'] || req.get('host') || 'pastoralcare.barnabassoftware.com';
      const origin = `${proto}://${host}`;

      res.set('Cache-Control', 'public, s-maxage=120, stale-while-revalidate=600');
      return res.json({
        id: noteData.id,
        title: noteData.title || 'Sermon Notes',
        content: String(noteData.content || ''),
        authorName: noteData.authorName || 'Church Staff',
        updatedAt: noteData.updatedAt || noteData.createdAt || null,
        publicUrl: `${origin}/note/${encodeURIComponent(noteData.id)}`,
      });
    } catch (e: any) {
      return res.status(500).json({ error: e?.message || 'Failed to load church note' });
    }
  });

  // ── Public Poll Read & Vote (CORS-enabled under /api/public/ for custom domains) ──
  app.get('/api/public/site/:churchId/poll/:pollId', async (req: Request, res: Response) => {
    try {
      const churchId = String(req.params.churchId || '').trim();
      const pollId = String(req.params.pollId || '').trim();
      const db = getDb();
      const doc = await db.collection('polls').doc(pollId).get();
      if (!doc.exists || doc.data()?.churchId !== churchId) {
        return res.status(404).json({ error: 'Poll not found' });
      }
      const poll = doc.data()!;
      if (poll.closesAt && Number(poll.closesAt) < Date.now() && poll.status === 'active') {
        await db.collection('polls').doc(pollId).update({ status: 'closed', updatedAt: Date.now() }).catch(() => {});
        poll.status = 'closed';
      }
      return res.json({
        id: doc.id,
        title: poll.title || 'Church Poll',
        description: poll.description || '',
        status: poll.status || 'draft',
        questions: Array.isArray(poll.questions) ? poll.questions : [],
        allowMultipleSubmissions: Boolean(poll.allowMultipleSubmissions),
        requireName: Boolean(poll.requireName),
        requireEmail: Boolean(poll.requireEmail),
        showResultsToRespondents: Boolean(poll.showResultsToRespondents),
        totalResponses: Number(poll.totalResponses || 0),
      });
    } catch (e: any) {
      return res.status(500).json({ error: e?.message || 'Failed to load poll' });
    }
  });

  app.post('/api/public/site/:churchId/poll/:pollId/respond', json, async (req: Request, res: Response) => {
    try {
      const churchId = String(req.params.churchId || '').trim();
      const pollId = String(req.params.pollId || '').trim();
      const { answers, respondentName, respondentEmail, sessionToken } = req.body || {};
      if (!answers || typeof answers !== 'object') {
        return res.status(400).json({ error: 'Missing answers' });
      }
      const db = getDb();
      const doc = await db.collection('polls').doc(pollId).get();
      if (!doc.exists || doc.data()?.churchId !== churchId) {
        return res.status(404).json({ error: 'Poll not found' });
      }
      const poll = doc.data()!;
      if (poll.status !== 'active') {
        return res.status(403).json({ error: 'This poll is not currently accepting responses.' });
      }
      if (poll.closesAt && Number(poll.closesAt) < Date.now()) {
        await db.collection('polls').doc(pollId).update({ status: 'closed', updatedAt: Date.now() }).catch(() => {});
        return res.status(403).json({ error: 'This poll has closed.' });
      }

      const responseId = `resp_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
      await db.collection('poll_responses').doc(responseId).set({
        id: responseId,
        pollId,
        churchId,
        respondentName: respondentName ? String(respondentName).trim().slice(0, 120) : null,
        respondentEmail: respondentEmail ? String(respondentEmail).trim().slice(0, 160) : null,
        answers,
        submittedAt: Date.now(),
        sessionToken: sessionToken ? String(sessionToken).slice(0, 80) : null,
      });
      await db.collection('polls').doc(pollId).update({
        totalResponses: FieldValue.increment(1),
        updatedAt: Date.now(),
      });

      const nextTotal = Number(poll.totalResponses || 0) + 1;
      if (poll.showResultsToRespondents) {
        const responsesSnap = await db.collection('poll_responses').where('pollId', '==', pollId).limit(500).get();
        const responses = responsesSnap.docs.map(d => d.data());
        const summary: Record<string, Record<string, number>> = {};
        for (const q of Array.isArray(poll.questions) ? poll.questions : []) {
          const counts: Record<string, number> = {};
          for (const r of responses) {
            const val = r.answers?.[q.id];
            if (Array.isArray(val)) {
              for (const item of val) counts[String(item)] = (counts[String(item)] || 0) + 1;
            } else if (val !== undefined && val !== null && String(val).trim()) {
              counts[String(val)] = (counts[String(val)] || 0) + 1;
            }
          }
          summary[q.id] = counts;
        }
        return res.json({ success: true, totalResponses: nextTotal, summary });
      }
      return res.json({ success: true, totalResponses: nextTotal });
    } catch (e: any) {
      return res.status(500).json({ error: e?.message || 'Failed to submit poll response' });
    }
  });

  // ── Public Prayer Request Intake, Prayer Wall & "I Prayed" Counter ──
  app.get('/api/public/site/:churchId/prayers', async (req: Request, res: Response) => {
    try {
      const churchId = String(req.params.churchId || '').trim();
      const limitNum = Math.max(1, Math.min(40, Number(req.query.limit || 12) || 12));
      if (!churchId) return res.status(400).json({ error: 'Missing churchId' });

      const db = getDb();
      const snap = await db.collection('site_prayer_requests').where('churchId', '==', churchId).limit(80).get();
      const items = snap.docs
        .map(d => d.data())
        .filter((p: any) => !p.isPrivate && p.approved !== false)
        .sort((a: any, b: any) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
        .slice(0, limitNum)
        .map((p: any) => ({
          id: p.id,
          displayName: p.isAnonymous ? 'Church Member' : p.name || 'Church Member',
          request: p.request,
          prayedCount: Number(p.prayedCount || 0),
          createdAt: p.createdAt,
        }));

      res.set('Cache-Control', 'public, s-maxage=30, stale-while-revalidate=120');
      return res.json({ prayers: items });
    } catch (e: any) {
      return res.status(500).json({ error: e?.message || 'Failed to load prayer wall' });
    }
  });

  app.post('/api/public/site/:churchId/prayer', json, async (req: Request, res: Response) => {
    try {
      const churchId = String(req.params.churchId || '').trim();
      const { name, email, request: prayerText, isPrivate = true, isAnonymous = false, requireApproval = false } = req.body || {};
      const cleanRequest = String(prayerText || '').trim().slice(0, 2000);
      if (!churchId || !cleanRequest) {
        return res.status(400).json({ error: 'Please write your prayer request before submitting.' });
      }
      const db = getDb();
      const id = `pray_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
      const createdAt = new Date().toISOString();
      const cleanName = String(name || '').trim().slice(0, 120);
      const cleanEmail = String(email || '').trim().slice(0, 160);
      const privateFlag = Boolean(isPrivate);
      const approved = privateFlag ? false : !Boolean(requireApproval);

      await db.collection('site_prayer_requests').doc(id).set({
        id,
        churchId,
        name: cleanName || 'Anonymous',
        email: cleanEmail,
        request: cleanRequest,
        isPrivate: privateFlag,
        isAnonymous: Boolean(isAnonymous),
        approved,
        prayedCount: 0,
        status: 'new',
        createdAt,
      });

      return res.json({
        success: true,
        id,
        postedToWall: !privateFlag && approved,
        prayer: !privateFlag && approved
          ? {
              id,
              displayName: isAnonymous ? 'Church Member' : cleanName || 'Church Member',
              request: cleanRequest,
              prayedCount: 0,
              createdAt,
            }
          : null,
      });
    } catch (e: any) {
      return res.status(500).json({ error: e?.message || 'Failed to submit prayer request' });
    }
  });

  app.post('/api/public/site/:churchId/prayer/:prayerId/pray', async (req: Request, res: Response) => {
    try {
      const churchId = String(req.params.churchId || '').trim();
      const prayerId = String(req.params.prayerId || '').trim();
      const db = getDb();
      const ref = db.collection('site_prayer_requests').doc(prayerId);
      const snap = await ref.get();
      if (!snap.exists || snap.data()?.churchId !== churchId || snap.data()?.isPrivate) {
        return res.status(404).json({ error: 'Prayer request not found' });
      }
      await ref.update({ prayedCount: FieldValue.increment(1) });
      const nextCount = Number(snap.data()?.prayedCount || 0) + 1;
      return res.json({ success: true, prayedCount: nextCount });
    } catch (e: any) {
      return res.status(500).json({ error: e?.message || 'Failed to record prayer' });
    }
  });

  // ── SSRF-Safe Cached Podcast RSS Feed Parser ──
  const podcastFeedCache = new Map<string, { data: any; expiresAt: number }>();
  app.get('/api/public/site/:churchId/podcast', async (req: Request, res: Response) => {
    try {
      const feedUrlRaw = String(req.query.feedUrl || '').trim();
      const maxEpisodes = Math.max(1, Math.min(30, Number(req.query.limit || 12) || 12));
      if (!feedUrlRaw) return res.status(400).json({ error: 'Missing feedUrl parameter' });

      const validated = validateExternalCrawlUrl(feedUrlRaw);
      if (!validated.ok || !validated.url) {
        return res.status(400).json({ error: validated.error || 'Invalid podcast RSS URL' });
      }
      const cacheKey = `${validated.url.toString()}::${maxEpisodes}`;
      const cached = podcastFeedCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        res.set('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=1800');
        return res.json(cached.data);
      }

      await assertPublicDns(validated.url.hostname);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      try {
        const resp = await fetch(validated.url.toString(), {
          headers: { 'User-Agent': 'BarnabasChurchStudio/1.0 (+https://barnabassoftware.com)', Accept: 'application/rss+xml, application/xml, text/xml' },
          signal: controller.signal,
        });
        if (!resp.ok) {
          return res.status(502).json({ error: `Podcast feed returned HTTP ${resp.status}` });
        }
        const xml = (await resp.text()).slice(0, 1_500_000);
        const parsed = parsePodcastRssXml(xml, maxEpisodes);
        podcastFeedCache.set(cacheKey, { data: parsed, expiresAt: Date.now() + 10 * 60 * 1000 });
        res.set('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=1800');
        return res.json(parsed);
      } finally {
        clearTimeout(timer);
      }
    } catch (e: any) {
      return res.status(502).json({ error: e?.message || 'Unable to load podcast RSS feed' });
    }
  });

  // ── Cached Quota-Safe YouTube Livestream Status Check ────────────────────────
  const liveStatusCache = new Map<string, { data: any; expiresAt: number; fetchedAt: number }>();
  const liveStatusInFlight = new Map<string, Promise<any>>();
  app.get('/api/public/site/:churchId/live-status', async (req: Request, res: Response) => {
    try {
      const churchId = String(req.params.churchId || '').trim();
      if (!churchId) return res.status(400).json({ error: 'Missing churchId' });

      const rawChannelOverride = typeof req.query.channel === 'string' ? req.query.channel.trim() : '';
      const safeChannelOverride = rawChannelOverride ? sanitizeYoutubeChannelInput(rawChannelOverride) : '';
      const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';

      const cacheKey = `${churchId}:${safeChannelOverride.toLowerCase() || 'default'}`;
      const now = Date.now();
      const cached = liveStatusCache.get(cacheKey);
      const minRefreshIntervalMs = 15_000;
      if (cached && cached.expiresAt > now && (!forceRefresh || now - cached.fetchedAt < minRefreshIntervalMs)) {
        res.set(
          'Cache-Control',
          forceRefresh ? 'no-cache' : 'public, s-maxage=45, stale-while-revalidate=60'
        );
        return res.json(cached.data);
      }

      // Deduplicate concurrent Sunday-morning bursts for the same channel
      let pending = liveStatusInFlight.get(cacheKey);
      if (!pending) {
        pending = (async () => {
          const db = getDb();
          const [siteSnap, churchSnap] = await Promise.all([
            db.collection('church_sites').doc(churchId).get().catch(() => null),
            db.collection('churches').doc(churchId).get().catch(() => null),
          ]);
          const siteData: any = siteSnap?.exists ? siteSnap.data() : {};
          const churchData: any = churchSnap?.exists ? churchSnap.data() : {};

          const savedSiteChannelId = String(siteData?.churchInfo?.youtubeChannelId || '').trim();
          const savedSiteChannelUrl = String(siteData?.churchInfo?.youtubeChannelUrl || '').trim();
          const metricsChannel = String(churchData?.metricsSettings?.youtubeChannelId || '').trim();

          const result = await detectYoutubeChannelLiveStatus({
            channelId: safeChannelOverride ? undefined : savedSiteChannelId || undefined,
            channelUrl: safeChannelOverride || savedSiteChannelUrl || undefined,
            fallbackChannelInput: safeChannelOverride ? undefined : metricsChannel || undefined,
          });

          // Cache resolved UC... channelId back onto church_sites if it was missing
          if (
            !safeChannelOverride &&
            result.channelId &&
            siteSnap?.exists &&
            !savedSiteChannelId &&
            /^UC[A-Za-z0-9_-]{22}$/.test(result.channelId)
          ) {
            db.collection('church_sites')
              .doc(churchId)
              .set({ churchInfo: { youtubeChannelId: result.channelId } }, { merge: true })
              .catch(() => {});
          }

          const ttlMs = result.isLive ? 45_000 : 60_000;
          liveStatusCache.set(cacheKey, {
            data: result,
            fetchedAt: Date.now(),
            expiresAt: Date.now() + ttlMs,
          });
          // Prune stale cache entries if map grows large
          if (liveStatusCache.size > 500) {
            const cutoff = Date.now();
            for (const [k, v] of liveStatusCache.entries()) {
              if (v.expiresAt <= cutoff) liveStatusCache.delete(k);
            }
          }
          return result;
        })().finally(() => {
          liveStatusInFlight.delete(cacheKey);
        });
        liveStatusInFlight.set(cacheKey, pending);
      }

      const result = await pending;
      res.set(
        'Cache-Control',
        forceRefresh ? 'no-cache' : 'public, s-maxage=45, stale-while-revalidate=60'
      );
      return res.json(result);
    } catch (e: any) {
      return res.status(500).json({ error: e?.message || 'Failed to check live status' });
    }
  });

  // ── Unified Church Forms Directory Hub (Barnabas Custom Forms + PCO People Forms) ──
  app.get('/api/public/site/:churchId/forms-hub', async (req: Request, res: Response) => {
    try {
      const churchId = String(req.params.churchId || '').trim();
      if (!churchId) return res.status(400).json({ error: 'Missing churchId' });

      const db = getDb();
      const proto = req.headers['x-forwarded-proto'] || req.protocol || 'https';
      const host = req.headers['x-forwarded-host'] || req.get('host') || 'pastoralcare.barnabassoftware.com';
      const origin = `${proto}://${host}`;

      const [localSnap, pcoData] = await Promise.all([
        db.collection('pco_forms').where('churchId', '==', churchId).limit(40).get().catch(() => null),
        fetchFromPco(churchId, 'https://api.planningcenteronline.com/people/v2/forms?per_page=100').catch(() => null),
      ]);

      const combined: Array<{
        id: string;
        name: string;
        description?: string;
        source: 'barnabas' | 'pco';
        publicUrl: string;
        embedUrl?: string;
      }> = [];

      for (const doc of localSnap?.docs || []) {
        const d: any = doc.data() || {};
        if (d.isActive === false || d.active === false || d.archived) continue;
        combined.push({
          id: doc.id,
          name: String(d.title || d.name || 'Church Form'),
          description: d.description ? String(d.description).slice(0, 220) : undefined,
          source: 'barnabas',
          publicUrl: `${origin}/form/${encodeURIComponent(churchId)}/${encodeURIComponent(doc.id)}`,
          embedUrl: `${origin}/form/${encodeURIComponent(churchId)}/${encodeURIComponent(doc.id)}?embedded=true`,
        });
      }

      const rawPco = Array.isArray(pcoData?.data) ? pcoData.data : [];
      for (const f of rawPco) {
        if (f.attributes?.active === false || f.attributes?.archived_at) continue;
        const url = f.attributes?.church_center_url || f.attributes?.public_url || '';
        if (!url) continue;
        combined.push({
          id: `pco_${f.id}`,
          name: String(f.attributes?.name || 'Planning Center Form'),
          description: f.attributes?.description ? String(f.attributes.description).replace(/<[^>]+>/g, '').slice(0, 220) : undefined,
          source: 'pco',
          publicUrl: url,
        });
      }

      res.set('Cache-Control', 'public, s-maxage=180, stale-while-revalidate=600');
      return res.json({ forms: combined });
    } catch (e: any) {
      return res.status(500).json({ error: e?.message || 'Failed to load forms hub' });
    }
  });

  // ══════════════════════════════════════════════════════════════════
  // SYSTEM ADMIN INFRASTRUCTURE STATUS & CREDENTIAL TEST ENDPOINTS
  // ══════════════════════════════════════════════════════════════════

  app.get('/api/site-builder/admin/status', requireSystemAdmin, async (_req: Request, res: Response) => {
    try {
      const cfg = await getSitePlatformConfig();
      return res.json({
        cloudflareConfigured: cfg.cloudflareConfigured,
        subdomainBase: cfg.subdomainBase,
        cnameTarget: cfg.cnameTarget,
        rendererBaseUrl: cfg.rendererBaseUrl,
        scannerWorkerConfigured: Boolean(cfg.scannerWorkerUrl),
        scannerSecretConfigured: Boolean(cfg.scannerWorkerSecret),
        geminiConfigured: cfg.geminiConfigured,
        youtubeConfigured: cfg.youtubeConfigured,
        sources: cfg.sources,
      });
    } catch (e: any) {
      return res.status(500).json({ error: e?.message || 'Failed to load website builder status' });
    }
  });

  app.post('/api/site-builder/admin/test-cloudflare', json, requireSystemAdmin, async (req: Request, res: Response) => {
    try {
      const { apiToken, zoneId } = req.body || {};
      const result = await testCloudflareConfig({ apiToken, zoneId });
      return res.json(result);
    } catch (e: any) {
      return res.status(500).json({ success: false, message: e?.message || 'Cloudflare verification failed' });
    }
  });

  app.post('/api/site-builder/admin/test-renderer', json, requireSystemAdmin, async (req: Request, res: Response) => {
    try {
      const cfg = await getSitePlatformConfig();
      const rawUrl = String(req.body?.url || '').trim() || cfg.rendererBaseUrl;
      const targetUrl = normalizeServiceUrl(rawUrl);
      const validated = validateExternalCrawlUrl(targetUrl);
      if (!validated.ok || !validated.url) {
        return res.status(400).json({ success: false, message: validated.error || 'Invalid renderer URL' });
      }
      await assertPublicDns(validated.url.hostname);

      const started = Date.now();
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      try {
        const resp = await fetch(`${targetUrl}/healthz`, { method: 'GET', signal: controller.signal });
        const latencyMs = Date.now() - started;
        const data: any = await resp.json().catch(() => null);
        if (resp.ok && data?.ok) {
          return res.json({
            success: true,
            url: targetUrl,
            service: data.service || 'church-sites-renderer',
            latencyMs,
            message: `Public renderer is online (${data.service || 'church-sites-renderer'}) — responded in ${latencyMs}ms.`,
          });
        }
        return res.json({
          success: false,
          url: targetUrl,
          status: resp.status,
          message: `Renderer responded with HTTP ${resp.status}${data?.error ? `: ${data.error}` : ''}. Verify the church-sites Cloud Run URL.`,
        });
      } finally {
        clearTimeout(timer);
      }
    } catch (e: any) {
      return res.json({
        success: false,
        message: `Could not reach public renderer: ${e?.message || 'Connection failed'}`,
      });
    }
  });

  app.post('/api/site-builder/admin/test-scanner', json, requireSystemAdmin, async (req: Request, res: Response) => {
    try {
      const cfg = await getSitePlatformConfig();
      const rawUrl = String(req.body?.url || '').trim() || cfg.scannerWorkerUrl;
      const secret = String(req.body?.secret || '').trim() || cfg.scannerWorkerSecret;
      if (!rawUrl) {
        return res.status(400).json({
          success: false,
          message: 'Enter a Playwright Scanner Worker URL before testing (or leave blank to use the built-in HTTP crawler).',
        });
      }

      const targetUrl = normalizeServiceUrl(rawUrl);
      const validated = validateExternalCrawlUrl(targetUrl);
      if (!validated.ok || !validated.url) {
        return res.status(400).json({ success: false, message: validated.error || 'Invalid scanner worker URL' });
      }
      await assertPublicDns(validated.url.hostname);

      // 1. Check /healthz reachability
      const started = Date.now();
      const healthCtrl = new AbortController();
      const healthTimer = setTimeout(() => healthCtrl.abort(), 8000);
      let healthOk = false;
      let serviceName = 'site-scanner-worker';
      try {
        const healthResp = await fetch(`${targetUrl}/healthz`, { method: 'GET', signal: healthCtrl.signal });
        const healthJson: any = await healthResp.json().catch(() => null);
        if (!healthResp.ok || !healthJson?.ok) {
          return res.json({
            success: false,
            authStatus: 'unreachable',
            message: `Scanner worker /healthz returned HTTP ${healthResp.status}. Verify the Cloud Run service URL.`,
          });
        }
        healthOk = true;
        serviceName = healthJson.service || serviceName;
      } finally {
        clearTimeout(healthTimer);
      }

      // 2. Verify X-Scanner-Secret handshake without launching Chromium (empty url triggers 400 after auth succeeds)
      const authCtrl = new AbortController();
      const authTimer = setTimeout(() => authCtrl.abort(), 8000);
      try {
        const authResp = await fetch(`${targetUrl}/crawl`, {
          method: 'POST',
          signal: authCtrl.signal,
          headers: {
            'Content-Type': 'application/json',
            ...(secret ? { 'X-Scanner-Secret': secret } : {}),
          },
          body: JSON.stringify({ url: '' }),
        });
        const latencyMs = Date.now() - started;

        if (authResp.status === 400) {
          return res.json({
            success: true,
            authStatus: 'verified',
            service: serviceName,
            latencyMs,
            message: `Scanner worker (${serviceName}) is online and X-Scanner-Secret authentication verified in ${latencyMs}ms.`,
          });
        }
        if (authResp.status === 401) {
          return res.json({
            success: false,
            authStatus: 'mismatch',
            service: serviceName,
            message: secret
              ? `Scanner worker is online, but X-Scanner-Secret was rejected (HTTP 401). Ensure SITE_SCANNER_WORKER_SECRET on the Cloud Run service matches this exact secret.`
              : `Scanner worker is online, but requires an X-Scanner-Secret. Enter the secret configured on site-scanner-worker.`,
          });
        }
        if (authResp.status === 503) {
          return res.json({
            success: false,
            authStatus: 'missing_on_worker',
            service: serviceName,
            message: `Scanner worker is online, but SITE_SCANNER_WORKER_SECRET is not set on the site-scanner-worker Cloud Run service (HTTP 503).`,
          });
        }

        return res.json({
          success: healthOk,
          authStatus: 'unknown',
          service: serviceName,
          message: `Scanner worker /healthz succeeded, but /crawl auth probe returned unexpected HTTP ${authResp.status}.`,
        });
      } finally {
        clearTimeout(authTimer);
      }
    } catch (e: any) {
      return res.json({
        success: false,
        authStatus: 'unreachable',
        message: `Could not reach Playwright scanner worker: ${e?.message || 'Connection failed'}`,
      });
    }
  });
}
