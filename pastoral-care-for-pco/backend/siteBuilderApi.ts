/**
 * Express API routes for the AI Church Website Scanner, WYSIWYG Site Builder,
 * Multi-Tenant Domain Management, and Edge-Cached Public Site Delivery.
 */
import crypto from 'crypto';
import express, { Express, Request, Response } from 'express';
import { getDb } from './firebase';
import { requireChurchMember, requireSystemAdmin } from './authMiddleware';
import { assertPublicDns, crawlChurchWebsite } from './siteCrawler';
import { importDiscoveredMedia } from './siteMediaImporter';
import { extractStructuredChurchSite, fetchYoutubeSermons } from './siteExtractor';
import { assembleChurchSiteDraft, discoverChurchBarnabasTools } from './siteAssembler';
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
  isValidThemeId,
  normalizeCustomHostname,
  normalizePageSlug,
  sanitizeSiteBlocks,
  validateExternalCrawlUrl,
} from '../shared/siteValidation';
import type {
  ChurchSiteConfig,
  SitePage,
  SitePublishedSnapshot,
  SiteScanJob,
  SiteSermon,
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
  requestedTheme?: string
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
      currentStepMessage: `AI is analyzing ${crawl.pages.length} pages for service times, ministries, staff & beliefs...`,
      stats: {
        pagesCrawled: crawl.pages.length,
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
    for (const u of extracted.galleryImageUrls) mediaCandidates.push({ url: u, category: 'gallery' });

    const hostedMediaMap = await importDiscoveredMedia(churchId, mediaCandidates);

    // Step 4: Auto-import YouTube sermons (prioritizing church's existing YouTube Integration setting)
    await updateScanJob(jobId, {
      status: 'importing_sermons',
      progress: 76,
      currentStepMessage: 'Importing sermons from your YouTube Integration channel...',
    });

    const ytSource = tools.churchYoutubeChannel || extracted.youtubeChannelUrl || '';
    const { channelId: youtubeChannelId, sermons } = ytSource
      ? await fetchYoutubeSermons(ytSource, { excludeShorts: true, maxItems: 45 })
      : { channelId: null, sermons: [] as SiteSermon[] };

    // Step 5: Assemble multi-page draft site + auto-bind live Barnabas website tools
    await updateScanJob(jobId, {
      status: 'binding_tools',
      progress: 88,
      currentStepMessage: 'Connecting your Planning Center events, groups, forms, and website tools...',
    });

    const existingSnap = await db.collection('church_sites').doc(churchId).get();
    const existingConfig = existingSnap.exists ? (existingSnap.data() as ChurchSiteConfig) : null;

    const { config, pages, toolsBound } = await assembleChurchSiteDraft({
      churchId,
      sourceUrl: crawl.rootUrl,
      extracted,
      hostedMediaMap,
      sermons,
      youtubeChannelId,
      tools,
      themeId: requestedTheme && isValidThemeId(requestedTheme) ? requestedTheme : undefined,
      existingConfig,
    });

    await updateScanJob(jobId, {
      status: 'assembling',
      progress: 94,
      currentStepMessage: 'Saving your new website draft and preview link...',
    });

    // Write config, pages, and imported sermons in batches
    const siteRef = db.collection('church_sites').doc(churchId);
    const batch = db.batch();
    batch.set(siteRef, config, { merge: true });
    for (const page of pages) {
      batch.set(siteRef.collection('pages').doc(page.id), page);
    }
    for (const sermon of sermons) {
      batch.set(siteRef.collection('sermons').doc(sermon.id), sermon, { merge: true });
    }
    await batch.commit();

    // Ensure preview token lookup doc exists for fast O(1) public preview
    await db.collection('site_preview_tokens').doc(config.previewToken).set({
      churchId,
      updatedAt: new Date().toISOString(),
    });

    await updateScanJob(jobId, {
      status: 'completed',
      progress: 100,
      currentStepMessage: 'Your redesigned church website is ready to edit and preview!',
      previewToken: config.previewToken,
      completedAt: new Date().toISOString(),
      stats: {
        pagesCrawled: crawl.pages.length,
        imagesImported: hostedMediaMap.size,
        sermonsImported: sermons.length,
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

  // ── 1. Trigger AI Church Website Scan ─────────────────────────────
  app.post('/api/site-builder/scan', json, requireChurchMember, async (req: Request, res: Response) => {
    try {
      const { churchId, sourceUrl, themeId } = req.body || {};
      const validated = validateExternalCrawlUrl(sourceUrl);
      if (!validated.ok || !validated.url) {
        return res.status(400).json({ error: validated.error || 'Invalid URL' });
      }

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
        executeScanPipeline(jobId, churchId, validated.url.toString(), themeId).catch(err =>
          console.error('[SiteScanner] Uncaught pipeline error:', err)
        );
      });

      return res.json({ jobId, job: initialJob });
    } catch (e: any) {
      return res.status(500).json({ error: e?.message || 'Failed to start website scan' });
    }
  });

  // ── 2. Poll Scan Job Progress ─────────────────────────────────────
  app.get('/api/site-builder/scan/:jobId', requireChurchMember, async (req: Request, res: Response) => {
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
  app.post('/api/site-builder/init-starter', json, requireChurchMember, async (req: Request, res: Response) => {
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
  app.get('/api/site-builder/site', requireChurchMember, async (req: Request, res: Response) => {
    try {
      const churchId = String(req.query.churchId || '');
      const db = getDb();
      const siteRef = db.collection('church_sites').doc(churchId);
      const [siteSnap, pagesSnap, sermonsSnap, tools, snapshots] = await Promise.all([
        siteRef.get(),
        siteRef.collection('pages').get(),
        siteRef.collection('sermons').orderBy('publishedAt', 'desc').limit(30).get().catch(() => null),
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

      const rawConfig = siteSnap.exists ? (siteSnap.data() as ChurchSiteConfig) : null;
      const hydratedConfig =
        rawConfig && !rawConfig.churchInfo?.youtubeChannelUrl && tools.churchYoutubeChannel
          ? {
              ...rawConfig,
              churchInfo: {
                ...rawConfig.churchInfo,
                youtubeChannelUrl: tools.churchYoutubeChannel,
              },
            }
          : rawConfig;

      const platformCfg = await getSitePlatformConfig();

      return res.json({
        exists: siteSnap.exists,
        config: hydratedConfig,
        pages,
        sermons,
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
  app.put('/api/site-builder/config', json, requireChurchMember, async (req: Request, res: Response) => {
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
      if (patch.brand && typeof patch.brand === 'object') safePatch.brand = patch.brand;
      if (patch.churchInfo && typeof patch.churchInfo === 'object') safePatch.churchInfo = patch.churchInfo;
      if (Array.isArray(patch.navigation)) safePatch.navigation = patch.navigation;
      if (Array.isArray(patch.footerColumns)) safePatch.footerColumns = patch.footerColumns;
      if (patch.floatingWidget && typeof patch.floatingWidget === 'object') {
        safePatch.floatingWidget = patch.floatingWidget;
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
  app.put('/api/site-builder/pages/:pageId', json, requireChurchMember, async (req: Request, res: Response) => {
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
        showInNav: page.showInNav !== false,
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

  app.post('/api/site-builder/pages', json, requireChurchMember, async (req: Request, res: Response) => {
    try {
      const { churchId, title, slug } = req.body || {};
      const cleanTitle = String(title || 'New Page').trim().slice(0, 100);
      const cleanSlug = normalizePageSlug(slug || cleanTitle.replace(/\s+/g, '-'));
      const pageId = cleanSlug.replace(/^\//, '').replace(/\//g, '_') || `page_${Date.now()}`;

      const now = new Date().toISOString();
      const newPage: SitePage = {
        id: pageId,
        slug: cleanSlug,
        title: cleanTitle,
        navLabel: cleanTitle,
        metaDescription: '',
        showInNav: true,
        navOrder: 20,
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

      await getDb().collection('church_sites').doc(churchId).collection('pages').doc(pageId).set(newPage);
      return res.json({ page: newPage });
    } catch (e: any) {
      return res.status(500).json({ error: e?.message || 'Failed to create page' });
    }
  });

  app.delete('/api/site-builder/pages/:pageId', requireChurchMember, async (req: Request, res: Response) => {
    try {
      const churchId = String(req.query.churchId || '');
      const pageId = String(req.params.pageId || '');
      if (pageId === 'home') {
        return res.status(400).json({ error: 'The Home page cannot be deleted.' });
      }
      await getDb().collection('church_sites').doc(churchId).collection('pages').doc(pageId).delete();
      return res.json({ success: true });
    } catch (e: any) {
      return res.status(500).json({ error: e?.message || 'Failed to delete page' });
    }
  });

  // ── 7. Publish Immutable Snapshot & 1-Click Rollback ──────────────
  app.post('/api/site-builder/publish', json, requireChurchMember, async (req: Request, res: Response) => {
    try {
      const { churchId } = req.body || {};
      const uid = (req as any).authUser?.uid;
      const result = await publishChurchSite(churchId, uid);
      return res.json(result);
    } catch (e: any) {
      return res.status(400).json({ error: e?.message || 'Failed to publish site' });
    }
  });

  app.post('/api/site-builder/rollback/:version', json, requireChurchMember, async (req: Request, res: Response) => {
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

  // ── 8. YouTube Sermon Refresh ─────────────────────────────────────
  app.post('/api/site-builder/sermons/sync', json, requireChurchMember, async (req: Request, res: Response) => {
    try {
      const { churchId, youtubeChannelUrl, excludeShorts = true } = req.body || {};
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

      const { channelId, sermons } = await fetchYoutubeSermons(channelSource, {
        excludeShorts: Boolean(excludeShorts),
        maxItems: 45,
      });

      const batch = db.batch();
      for (const s of sermons) {
        batch.set(siteRef.collection('sermons').doc(s.id), s, { merge: true });
      }
      if (channelId) {
        batch.set(
          siteRef,
          {
            churchInfo: {
              ...(siteSnap.data()?.churchInfo || {}),
              youtubeChannelUrl: channelSource,
              youtubeChannelId: channelId,
            },
            updatedAt: new Date().toISOString(),
          },
          { merge: true }
        );
      }
      await batch.commit();

      return res.json({ channelId, count: sermons.length, sermons });
    } catch (e: any) {
      return res.status(500).json({ error: e?.message || 'Failed to sync YouTube sermons' });
    }
  });

  // ── 9. Custom Domain Management (Cloudflare for SaaS) ─────────────
  app.post('/api/site-builder/domains', json, requireChurchMember, async (req: Request, res: Response) => {
    try {
      const { churchId, hostname } = req.body || {};
      const entry = await addTenantCustomDomain(churchId, hostname);
      return res.json({ domain: entry });
    } catch (e: any) {
      return res.status(400).json({ error: e?.message || 'Failed to add custom domain' });
    }
  });

  app.post('/api/site-builder/domains/verify', json, requireChurchMember, async (req: Request, res: Response) => {
    try {
      const { churchId, hostname } = req.body || {};
      const entry = await verifyTenantCustomDomain(churchId, hostname);
      return res.json({ domain: entry });
    } catch (e: any) {
      return res.status(400).json({ error: e?.message || 'Failed to verify custom domain' });
    }
  });

  app.delete('/api/site-builder/domains/:hostname', requireChurchMember, async (req: Request, res: Response) => {
    try {
      const churchId = String(req.query.churchId || '');
      await removeTenantCustomDomain(churchId, String(req.params.hostname || ''));
      return res.json({ success: true });
    } catch (e: any) {
      return res.status(400).json({ error: e?.message || 'Failed to remove domain' });
    }
  });

  // ── 10. In-Editor AI Section Copy Polish ──────────────────────────
  app.post('/api/site-builder/ai-rewrite', json, requireChurchMember, async (req: Request, res: Response) => {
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
      const [siteSnap, pagesSnap, sermonsSnap] = await Promise.all([
        siteRef.get(),
        siteRef.collection('pages').get(),
        siteRef.collection('sermons').orderBy('publishedAt', 'desc').limit(30).get().catch(() => null),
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
          showInNav: p.showInNav,
          navOrder: p.navOrder,
          blocks: p.draftBlocks || [],
        }));

      const sermons: SiteSermon[] = (sermonsSnap?.docs || []).map(d => ({
        id: d.id,
        ...(d.data() as any),
      }));

      const previewSnapshot: SitePublishedSnapshot = {
        version: config.draftVersion || 1,
        churchId,
        publishedAt: config.updatedAt,
        subdomain: config.subdomain,
        themeId: config.themeId,
        brand: config.brand,
        churchInfo: config.churchInfo,
        navigation: config.navigation,
        footerColumns: config.footerColumns,
        floatingWidget: config.floatingWidget,
        redirects: config.redirects || [],
        seo: config.seo,
        pages,
        sermons,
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
      const { purpose = 'visit', name, email, phone, plannedDate, notes } = req.body || {};
      if (!churchId || !name || (!email && !phone)) {
        return res.status(400).json({ error: 'Please provide your name and either an email or phone number.' });
      }

      const db = getDb();
      const id = `inq_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
      await db.collection('site_inquiries').doc(id).set({
        id,
        churchId,
        purpose: String(purpose).slice(0, 40),
        name: String(name).trim().slice(0, 120),
        email: email ? String(email).trim().slice(0, 160) : '',
        phone: phone ? String(phone).trim().slice(0, 40) : '',
        plannedDate: plannedDate ? String(plannedDate).trim().slice(0, 60) : '',
        notes: notes ? String(notes).trim().slice(0, 2000) : '',
        status: 'new',
        createdAt: new Date().toISOString(),
      });

      return res.json({ success: true, id });
    } catch (e: any) {
      return res.status(500).json({ error: e?.message || 'Failed to submit inquiry' });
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
