/**
 * AI Website Reviewer & Automated Builder Engine for Barnabas Website Studio.
 *
 * Reviews a church's full website (all pages, blocks, navigation, footer, SEO,
 * church info, media, and unused live Barnabas tools), produces a scored audit
 * with prioritized recommendations across Pages, Features, and Improvements,
 * and lets the user build individual items, batches, or natural-language commands
 * directly into their Website Studio draft.
 */
import crypto from 'crypto';
import { generateGeminiContent } from './geminiProxy';
import { buildBoundNativeToolBlock, type BoundBarnabasToolsInventory } from './siteAssembler';
import {
  computeMissingTenantPageSuggestions,
  generateAiTenantPage,
  normalizeAiGeneratedPage,
} from './sitePageBuilder';
import {
  isValidBlockType,
  normalizeAnnouncementBar,
  normalizePageSlug,
  sanitizeSiteBlocks,
} from '../shared/siteValidation';
import {
  isPageInNavigation,
  normalizeInternalNavHref,
  sanitizeFooterColumns,
  sanitizeSiteNavigation,
  setPageInNavigation,
} from '../shared/siteNavigation';
import type {
  ChurchSiteConfig,
  NativeToolBlockType,
  SiteBlock,
  SiteBlockType,
  SiteFooterColumn,
  SiteNavItem,
  SitePage,
  SiteReviewActionType,
  SiteReviewBuildChange,
  SiteReviewBuildResult,
  SiteReviewCategoryId,
  SiteReviewCategoryScore,
  SiteReviewMetrics,
  SiteReviewPriority,
  SiteReviewRecommendation,
  SiteReviewRecommendationKind,
  SiteReviewReport,
  SiteSermon,
  SiteYoutubePlaylist,
} from '../types/siteBuilder';

const VALID_CATEGORIES: SiteReviewCategoryId[] = [
  'visitor_experience',
  'pages_architecture',
  'barnabas_features',
  'content_design',
  'seo_readiness',
];

const CATEGORY_LABELS: Record<SiteReviewCategoryId, string> = {
  visitor_experience: 'First-Time Visitor Experience',
  pages_architecture: 'Pages & Navigation',
  barnabas_features: 'Live Barnabas Features',
  content_design: 'Content, Visuals & CTAs',
  seo_readiness: 'SEO & Site Readiness',
};

const VALID_KINDS: SiteReviewRecommendationKind[] = ['page', 'feature', 'improvement'];
const VALID_PRIORITIES: SiteReviewPriority[] = ['high', 'medium', 'low'];
const VALID_ACTION_TYPES: SiteReviewActionType[] = [
  'create_page',
  'add_section',
  'improve_page',
  'configure_announcement_bar',
  'configure_floating_widget',
  'fix_seo',
  'optimize_navigation',
];

const WIDGET_FRIENDLY_NAMES: Record<NativeToolBlockType, string> = {
  tool_events: 'PCO Events & Calendar',
  tool_featured_event: 'Featured Single Event',
  tool_registrations: 'PCO Registrations',
  tool_groups: 'PCO Groups Directory',
  tool_form: 'Barnabas Form',
  tool_forms_directory: 'Church Forms Directory Hub',
  tool_sermons: 'YouTube Sermons',
  tool_youtube_live: 'YouTube Live Player',
  tool_youtube_featured: 'Featured YouTube Video',
  tool_youtube_shorts: 'YouTube Shorts Shelf',
  tool_youtube_playlists: 'YouTube Playlists & Series',
  tool_livestream_banner: 'Livestream & Service Countdown',
  tool_podcast: 'Sermon Podcast Player',
  tool_bulletin: 'Live Digital Bulletin',
  tool_poll: 'Live Church Poll',
  tool_assessment: 'Church Assessments (Gifts/DISC/Care)',
  tool_sermon_notes: 'Sermon Notes & Study Guide',
  tool_prayer_request: 'Prayer Request & Prayer Wall',
  tool_pledge_campaign: 'Live Pledge Campaign',
  tool_newsletter: 'Newsletter Signup',
  tool_photo_gallery: 'Live Photo Gallery',
  tool_photo_upload: 'Guest Photo Uploader',
  tool_giving: 'Online Giving',
  tool_custom_html: 'Custom HTML Embed',
};

export interface UnusedToolCandidate {
  type: NativeToolBlockType;
  label: string;
  detail: string;
  priority: SiteReviewPriority;
  recommendedPageSlug: string;
}

export interface BrokenInternalLink {
  source: string;
  href: string;
  label?: string;
}

export interface SiteAuditSnapshot {
  churchName: string;
  metrics: SiteReviewMetrics;
  overallScore: number;
  grade: 'A' | 'B' | 'C' | 'D' | 'F';
  categoryScores: SiteReviewCategoryScore[];
  strengths: string[];
  unusedTools: UnusedToolCandidate[];
  brokenLinks: BrokenInternalLink[];
  pagesMissingMeta: Array<{ id: string; slug: string; title: string }>;
  thinPages: Array<{ id: string; slug: string; title: string; blockCount: number; hasPlaceholder: boolean }>;
  orphanPages: Array<{ id: string; slug: string; title: string }>;
  hasHomeHero: boolean;
  homeHeroHasImage: boolean;
  homeHeroHasCta: boolean;
  hasServiceTimesSection: boolean;
  hasPlanVisitPage: boolean;
  hasGivingPresence: boolean;
  siteDigest: Record<string, any>;
  deterministicRecommendations: SiteReviewRecommendation[];
}

function clampScore(value: any, fallback = 65): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(100, Math.round(n)));
}

export function scoreToGrade(score: number): 'A' | 'B' | 'C' | 'D' | 'F' {
  if (score >= 90) return 'A';
  if (score >= 80) return 'B';
  if (score >= 70) return 'C';
  if (score >= 60) return 'D';
  return 'F';
}

function isDynamicBuiltInSlug(slug: string): boolean {
  return (
    slug === '/' ||
    slug.startsWith('/sermons/') ||
    slug.startsWith('/playlists/')
  );
}

/**
 * Ensures newly AI-generated blocks do not introduce broken internal links
 * (e.g. default widget links like `/sermons` or `/events` when that page doesn't exist yet).
 */
function sanitizeNewBlockInternalLinks(blocks: SiteBlock[], pages: SitePage[]): SiteBlock[] {
  const enabledSlugs = new Set(
    pages
      .filter(p => p.id === 'home' || p.slug === '/' || p.enabled !== false)
      .map(p => normalizePageSlug(p.slug))
  );
  const fallbackSlug = enabledSlugs.has('/visit') ? '/visit' : '/';

  const fixHref = (raw?: string, fallback: string = fallbackSlug): string | undefined => {
    if (typeof raw !== 'string' || !raw.trim()) return raw;
    const norm = normalizeInternalNavHref(raw);
    if (!norm) return raw; // external, anchor, mailto, tel
    if (enabledSlugs.has(norm) || isDynamicBuiltInSlug(norm)) return raw;
    return fallback;
  };

  return blocks.map(blk => {
    const d = { ...(blk.data || {}) };
    if (d.primaryCta?.href) d.primaryCta = { ...d.primaryCta, href: fixHref(d.primaryCta.href) };
    if (d.secondaryCta?.href) d.secondaryCta = { ...d.secondaryCta, href: fixHref(d.secondaryCta.href, '/') };
    if (d.cta?.href) d.cta = { ...d.cta, href: fixHref(d.cta.href) };
    if (d.sectionCta?.href) d.sectionCta = { ...d.sectionCta, href: fixHref(d.sectionCta.href) };
    if (typeof d.viewAllHref === 'string') d.viewAllHref = fixHref(d.viewAllHref, '');
    if (typeof d.ctaHref === 'string') d.ctaHref = fixHref(d.ctaHref);
    if (typeof d.offlineHref === 'string') d.offlineHref = fixHref(d.offlineHref, '/');
    if (typeof d.offlineCtaHref === 'string') d.offlineCtaHref = fixHref(d.offlineCtaHref, '/');
    if (typeof d.actionCtaHref === 'string') d.actionCtaHref = fixHref(d.actionCtaHref, '');
    if (typeof d.planVisitUrl === 'string') d.planVisitUrl = fixHref(d.planVisitUrl);
    if (Array.isArray(d.steps)) {
      d.steps = d.steps.map((s: any) => (s?.ctaHref ? { ...s, ctaHref: fixHref(s.ctaHref) } : s));
    }
    if (Array.isArray(d.items)) {
      d.items = d.items.map((it: any) => (it?.ctaHref ? { ...it, ctaHref: fixHref(it.ctaHref) } : it));
    }
    return { ...blk, data: d };
  });
}

function collectInternalLinksFromBlocks(page: SitePage): BrokenInternalLink[] {
  const links: BrokenInternalLink[] = [];
  const src = `Page "${page.navLabel || page.title}" (${page.slug})`;
  const pushHref = (href?: string, label?: string) => {
    const normalized = normalizeInternalNavHref(href);
    if (normalized) links.push({ source: src, href: normalized, label });
  };

  for (const blk of page.draftBlocks || []) {
    if (blk.visible === false) continue;
    const d = blk.data || {};
    pushHref(d.primaryCta?.href, d.primaryCta?.label);
    pushHref(d.secondaryCta?.href, d.secondaryCta?.label);
    pushHref(d.cta?.href, d.cta?.label);
    pushHref(d.sectionCta?.href, d.sectionCta?.label);
    pushHref(d.viewAllHref, 'View All');
    pushHref(d.ctaHref, d.ctaLabel);
    pushHref(d.offlineHref, d.offlineLabel);
    pushHref(d.offlineCtaHref, d.offlineCtaLabel);
    pushHref(d.actionCtaHref, d.actionCtaLabel);
    pushHref(d.planVisitUrl, 'Plan a Visit');
    if (Array.isArray(d.steps)) {
      for (const s of d.steps) pushHref(s?.ctaHref, s?.ctaLabel);
    }
    if (Array.isArray(d.items)) {
      for (const item of d.items) pushHref(item?.ctaHref, item?.ctaLabel);
    }
    if (Array.isArray(d.customButtons)) {
      for (const btn of d.customButtons) pushHref(btn?.href, btn?.label);
    }
  }
  return links;
}

function findBestOgImage(config: ChurchSiteConfig | null, pages: SitePage[]): string {
  if (config?.seo?.ogImageUrl && /^https?:\/\//i.test(config.seo.ogImageUrl)) {
    return config.seo.ogImageUrl;
  }
  const home = pages.find(p => p.id === 'home' || p.slug === '/') || pages[0];
  for (const p of [home, ...pages].filter(Boolean) as SitePage[]) {
    for (const blk of p.draftBlocks || []) {
      if (blk.visible === false) continue;
      const imgs = Array.isArray(blk.data?.images) ? blk.data.images : [];
      const firstValid = imgs.find((u: any) => typeof u === 'string' && /^https?:\/\//i.test(u));
      if (firstValid) return firstValid;
      if (typeof blk.data?.backgroundImageUrl === 'string' && /^https?:\/\//i.test(blk.data.backgroundImageUrl)) {
        return blk.data.backgroundImageUrl;
      }
    }
  }
  if (config?.brand?.logoUrl && /^https?:\/\//i.test(config.brand.logoUrl)) {
    return config.brand.logoUrl;
  }
  return '';
}

function extractSafeJson(rawText: string): any {
  const cleaned = String(rawText || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1));
    }
    throw new Error('Could not parse JSON response from AI');
  }
}

/**
 * Pure deterministic website analyzer inspecting pages, blocks, links, SEO,
 * church info, and live Barnabas tools. Anchors both Gemini's review and the
 * deterministic fallback reviewer.
 */
export function analyzeWebsiteAudit(params: {
  config: ChurchSiteConfig | null;
  pages: SitePage[];
  tools: BoundBarnabasToolsInventory;
  sermons?: SiteSermon[];
  playlists?: SiteYoutubePlaylist[];
}): SiteAuditSnapshot {
  const { config, pages, tools, sermons = [], playlists = [] } = params;
  const churchName = config?.brand?.churchName || tools.churchNameFromDb || 'Our Church';

  const enabledPages = pages.filter(p => p.id === 'home' || p.slug === '/' || p.enabled !== false);
  const enabledSlugs = new Set(enabledPages.map(p => normalizePageSlug(p.slug)));
  const homePage =
    enabledPages.find(p => p.id === 'home' || normalizePageSlug(p.slug) === '/') || enabledPages[0];

  let totalBlocks = 0;
  const usedBlockTypes = new Set<SiteBlockType>();
  const usedToolTypes = new Set<NativeToolBlockType>();
  const pagesMissingMeta: Array<{ id: string; slug: string; title: string }> = [];
  const thinPages: Array<{ id: string; slug: string; title: string; blockCount: number; hasPlaceholder: boolean }> = [];
  const orphanPages: Array<{ id: string; slug: string; title: string }> = [];

  const allInternalLinks: BrokenInternalLink[] = [];

  // Collect nav & footer links
  for (const item of config?.navigation || []) {
    const norm = normalizeInternalNavHref(item.href);
    if (norm && !item.isExternal) {
      allInternalLinks.push({ source: 'Top Navigation', href: norm, label: item.label });
    }
    for (const ch of item.children || []) {
      const chNorm = normalizeInternalNavHref(ch.href);
      if (chNorm && !ch.isExternal) {
        allInternalLinks.push({ source: `Top Navigation (${item.label})`, href: chNorm, label: ch.label });
      }
    }
  }
  for (const col of config?.footerColumns || []) {
    for (const l of col.links || []) {
      const norm = normalizeInternalNavHref(l.href);
      if (norm && !l.isExternal) {
        allInternalLinks.push({ source: `Footer (${col.title})`, href: norm, label: l.label });
      }
    }
  }
  if (config?.announcementBar?.enabled && config.announcementBar.ctaHref) {
    const norm = normalizeInternalNavHref(config.announcementBar.ctaHref);
    if (norm) {
      allInternalLinks.push({
        source: 'Announcement Bar',
        href: norm,
        label: config.announcementBar.ctaLabel || 'Announcement CTA',
      });
    }
  }
  if (config?.floatingWidget?.enabled) {
    const fbNorm = normalizeInternalNavHref(config.floatingWidget.fallbackHref);
    if (fbNorm) {
      allInternalLinks.push({ source: 'Floating Welcome Widget', href: fbNorm, label: config.floatingWidget.label });
    }
    for (const ql of config.floatingWidget.quickLinks || []) {
      const qNorm = normalizeInternalNavHref(ql.href);
      if (qNorm) {
        allInternalLinks.push({ source: 'Floating Welcome Widget', href: qNorm, label: ql.label });
      }
    }
  }

  for (const p of enabledPages) {
    const visibleBlocks = (p.draftBlocks || []).filter(b => b.visible !== false);
    totalBlocks += visibleBlocks.length;
    for (const blk of visibleBlocks) {
      usedBlockTypes.add(blk.type);
      if (blk.type.startsWith('tool_')) {
        usedToolTypes.add(blk.type as NativeToolBlockType);
      }
    }

    const meta = String(p.metaDescription || '').trim();
    if (meta.length < 30) {
      pagesMissingMeta.push({ id: p.id, slug: p.slug, title: p.title });
    }

    const hasPlaceholder = visibleBlocks.some(b => {
      const html = String(b.data?.html || '').toLowerCase();
      const body = String(b.data?.body || '').toLowerCase();
      return (
        html.includes('start writing or add sections') ||
        body.includes('lorem ipsum') ||
        html.includes('lorem ipsum')
      );
    });

    if (visibleBlocks.length <= 1 || hasPlaceholder) {
      thinPages.push({
        id: p.id,
        slug: p.slug,
        title: p.title,
        blockCount: visibleBlocks.length,
        hasPlaceholder,
      });
    }

    const isHome = p.id === 'home' || normalizePageSlug(p.slug) === '/';
    const inNav = isPageInNavigation(config?.navigation, p.slug);
    const inFooter = (config?.footerColumns || []).some(col =>
      (col.links || []).some(l => normalizeInternalNavHref(l.href) === normalizePageSlug(p.slug))
    );
    if (!isHome && !inNav && !inFooter && !p.managedSource) {
      orphanPages.push({ id: p.id, slug: p.slug, title: p.title });
    }

    allInternalLinks.push(...collectInternalLinksFromBlocks(p));
  }

  const brokenLinkMap = new Map<string, BrokenInternalLink>();
  for (const link of allInternalLinks) {
    if (!enabledSlugs.has(link.href) && !isDynamicBuiltInSlug(link.href)) {
      const key = `${link.source}::${link.href}`;
      if (!brokenLinkMap.has(key)) brokenLinkMap.set(key, link);
    }
  }
  const brokenLinks = Array.from(brokenLinkMap.values());

  // Identify unused active Barnabas tools
  const unusedTools: UnusedToolCandidate[] = [];
  const publishedBulletins = tools.bulletins.filter(b => b.status === 'published');
  const publishedNotes = tools.notes.filter(n => n.status === 'published');
  const activePolls = tools.polls.filter(p => p.status === 'active');
  const longFormSermons = sermons.filter(s => !s.isShort);
  const shortsSermons = sermons.filter(s => s.isShort);
  const totalForms = tools.forms.length + tools.pcoForms.length;

  const pushUnused = (
    type: NativeToolBlockType,
    condition: boolean,
    detail: string,
    priority: SiteReviewPriority,
    recommendedPageSlug: string
  ) => {
    if (condition && !usedToolTypes.has(type)) {
      unusedTools.push({
        type,
        label: WIDGET_FRIENDLY_NAMES[type],
        detail,
        priority,
        recommendedPageSlug,
      });
    }
  };

  pushUnused(
    'tool_bulletin',
    publishedBulletins.length > 0,
    `${publishedBulletins.length} published Digital Bulletin(s) ready to embed`,
    'high',
    '/sunday'
  );
  pushUnused(
    'tool_sermon_notes',
    publishedNotes.length > 0,
    `${publishedNotes.length} published Sermon Note(s) ready for Sunday interactive takeaways`,
    'high',
    '/sunday'
  );
  pushUnused(
    'tool_pledge_campaign',
    tools.pledgeCampaigns.length > 0,
    `Active pledge campaign "${tools.pledgeCampaigns[0]?.title}" is not displayed on the site`,
    'high',
    '/give'
  );
  pushUnused(
    'tool_featured_event',
    Boolean(tools.featuredEvent?.eventId),
    'Your pinned Featured Event with countdown is configured but not embedded',
    'high',
    '/'
  );
  pushUnused(
    'tool_events',
    Boolean(tools.hasPcoEvents),
    'Live Planning Center Calendar events are connected but not displayed',
    'high',
    '/'
  );
  pushUnused(
    'tool_groups',
    Boolean(tools.hasPcoGroups),
    'Planning Center Groups are connected and ready to showcase',
    'medium',
    '/groups'
  );
  pushUnused(
    'tool_registrations',
    Boolean(tools.hasPcoRegistrations),
    'Open Planning Center Registrations can accept signups directly on your website',
    'medium',
    '/events'
  );
  pushUnused(
    'tool_newsletter',
    tools.newsletterWidgets.length > 0,
    `Newsletter signup "${tools.newsletterWidgets[0]?.title}" is configured but missing from the website`,
    'medium',
    '/'
  );
  pushUnused(
    'tool_poll',
    activePolls.length > 0,
    `Active church poll "${activePolls[0]?.title}" is ready to gather responses`,
    'medium',
    '/sunday'
  );
  pushUnused(
    'tool_forms_directory',
    totalForms >= 2,
    `${totalForms} active Barnabas & Planning Center forms can be surfaced in one searchable hub`,
    'medium',
    '/forms'
  );
  pushUnused(
    'tool_photo_gallery',
    tools.photoAlbums.length > 0,
    `${tools.photoAlbums.length} public Photo Gallery album(s) ready to display`,
    'medium',
    '/photos'
  );
  pushUnused(
    'tool_photo_upload',
    tools.uploadAlbums.length > 0,
    `${tools.uploadAlbums.length} Guest Photo Upload album(s) ready for families to share event photos`,
    'low',
    '/photos'
  );
  pushUnused(
    'tool_prayer_request',
    Boolean(tools.hasPrayerWallActivity) || !enabledSlugs.has('/prayer'),
    tools.hasPrayerWallActivity
      ? 'Active Prayer Wall activity can be embedded so members can submit and pray online'
      : 'Let visitors and members share prayer requests directly on your site',
    tools.hasPrayerWallActivity ? 'high' : 'medium',
    '/prayer'
  );
  pushUnused(
    'tool_youtube_live',
    Boolean(config?.churchInfo?.youtubeChannelUrl || tools.churchYoutubeChannel) &&
      !usedToolTypes.has('tool_livestream_banner'),
    'Auto-detects your YouTube livestream and displays the live player when service starts',
    'medium',
    '/'
  );
  pushUnused(
    'tool_youtube_playlists',
    playlists.length > 0 && !usedToolTypes.has('tool_sermons'),
    `${playlists.length} YouTube sermon playlists synced and ready to browse by series`,
    'medium',
    '/sermons'
  );
  pushUnused(
    'tool_youtube_shorts',
    shortsSermons.length >= 2,
    `${shortsSermons.length} YouTube Shorts clips synced and ready to engage mobile visitors`,
    'low',
    '/watch'
  );
  pushUnused(
    'tool_giving',
    Boolean(config?.churchInfo?.givingUrl || tools.churchGivingUrl),
    'Your online giving URL is configured — add a clear generosity section or /give page',
    'medium',
    '/give'
  );

  // Visitor & structural checks
  const homeVisibleBlocks = (homePage?.draftBlocks || []).filter(b => b.visible !== false);
  const homeHero = homeVisibleBlocks.find(b => b.type === 'hero');
  const hasHomeHero = Boolean(homeHero);
  const homeHeroHasImage = Boolean(
    homeHero &&
      ((Array.isArray(homeHero.data?.images) && homeHero.data.images.some((u: any) => typeof u === 'string' && u.trim())) ||
        (typeof homeHero.data?.backgroundImageUrl === 'string' && homeHero.data.backgroundImageUrl.trim()))
  );
  const homeHeroHasCta = Boolean(homeHero?.data?.primaryCta?.label && homeHero?.data?.primaryCta?.href);
  const hasServiceTimesSection = usedBlockTypes.has('service_times_map');
  const hasPlanVisitPage = enabledSlugs.has('/visit') || enabledSlugs.has('/plan-a-visit');
  const hasGivingPresence =
    usedToolTypes.has('tool_giving') ||
    usedToolTypes.has('tool_pledge_campaign') ||
    enabledSlugs.has('/give') ||
    enabledSlugs.has('/giving');
  const hasServiceTimes = Array.isArray(config?.churchInfo?.serviceTimes) && config!.churchInfo.serviceTimes.length > 0;
  const hasAddress = Boolean(config?.churchInfo?.address?.street && config?.churchInfo?.address?.city);
  const hasLogo = Boolean(config?.brand?.logoUrl);
  const hasFloatingWidget = Boolean(config?.floatingWidget?.enabled);
  const hasAnnouncementBar = Boolean(config?.announcementBar?.enabled && config?.announcementBar?.message?.trim());
  const hasUnpublishedChanges = Boolean(
    !config || config.status !== 'published' || (config.draftVersion || 0) > (config.publishedVersion || 0)
  );
  const hasCustomDomain = Boolean((config?.domains || []).some(d => d.status === 'active'));

  // Category scores (0..100)
  let visitorScore = 35;
  if (hasHomeHero) visitorScore += 15;
  if (homeHeroHasCta) visitorScore += 10;
  if (hasServiceTimes) visitorScore += 12;
  if (hasAddress) visitorScore += 8;
  if (hasServiceTimesSection) visitorScore += 8;
  if (hasPlanVisitPage) visitorScore += 7;
  if (hasFloatingWidget) visitorScore += 5;
  visitorScore = clampScore(visitorScore);

  let pagesScore = 40;
  if (enabledPages.length >= 3) pagesScore += 15;
  if (enabledPages.length >= 5) pagesScore += 15;
  if (brokenLinks.length === 0) pagesScore += 15;
  else pagesScore -= Math.min(20, brokenLinks.length * 6);
  if (orphanPages.length === 0) pagesScore += 8;
  else pagesScore -= Math.min(12, orphanPages.length * 4);
  if (thinPages.length === 0) pagesScore += 7;
  else pagesScore -= Math.min(15, thinPages.length * 5);
  pagesScore = clampScore(pagesScore);

  const highUnusedCount = unusedTools.filter(u => u.priority === 'high').length;
  let featuresScore = 50 + Math.min(40, usedToolTypes.size * 10) - highUnusedCount * 10 - Math.min(15, unusedTools.length * 2);
  if (hasAnnouncementBar) featuresScore += 5;
  if (hasFloatingWidget) featuresScore += 5;
  featuresScore = clampScore(featuresScore);

  let contentScore = 50;
  if (homeHeroHasImage) contentScore += 15;
  if (hasLogo) contentScore += 10;
  if (homeVisibleBlocks.length >= 3 && homeVisibleBlocks.length <= 9) contentScore += 10;
  if (thinPages.length === 0) contentScore += 10;
  else contentScore -= Math.min(20, thinPages.length * 7);
  if (usedBlockTypes.has('cta_banner') || usedBlockTypes.has('next_steps')) contentScore += 5;
  contentScore = clampScore(contentScore);

  let seoScore = 35;
  if (config?.seo?.defaultTitle && config.seo.defaultTitle.trim().length >= 8) seoScore += 12;
  if (config?.seo?.defaultDescription && config.seo.defaultDescription.trim().length >= 40) seoScore += 15;
  if (config?.seo?.ogImageUrl) seoScore += 10;
  if (pagesMissingMeta.length === 0 && enabledPages.length > 0) seoScore += 20;
  else seoScore += Math.max(0, 16 - pagesMissingMeta.length * 4);
  if (!hasUnpublishedChanges) seoScore += 8;
  seoScore = clampScore(seoScore);

  const categoryScores: SiteReviewCategoryScore[] = [
    {
      id: 'visitor_experience',
      label: CATEGORY_LABELS.visitor_experience,
      score: visitorScore,
      summary:
        visitorScore >= 80
          ? 'Strong first-time visitor journey with clear service details and invitation paths.'
          : !hasPlanVisitPage || !hasServiceTimesSection
          ? 'Add a clear Plan a Visit pathway, service times map, and quick-connect welcome button.'
          : 'Strengthen your above-the-fold invitation and floating welcome assistant for new guests.',
    },
    {
      id: 'pages_architecture',
      label: CATEGORY_LABELS.pages_architecture,
      score: pagesScore,
      summary:
        brokenLinks.length > 0
          ? `Found ${brokenLinks.length} internal link(s) pointing to missing or hidden pages.`
          : enabledPages.length < 4
          ? `Currently ${enabledPages.length} active page(s); expanding key ministry/visitor pages will improve clarity.`
          : `${enabledPages.length} active pages with ${orphanPages.length === 0 ? 'clean navigation reachability' : `${orphanPages.length} page(s) missing from navigation`}.`,
    },
    {
      id: 'barnabas_features',
      label: CATEGORY_LABELS.barnabas_features,
      score: featuresScore,
      summary:
        unusedTools.length > 0
          ? `${usedToolTypes.size} live widget(s) embedded; ${unusedTools.length} active Barnabas tool(s) are ready to connect.`
          : `${usedToolTypes.size} live Barnabas widget(s) actively connected across your website.`,
    },
    {
      id: 'content_design',
      label: CATEGORY_LABELS.content_design,
      score: contentScore,
      summary:
        thinPages.length > 0
          ? `${thinPages.length} page(s) have thin or placeholder content that could be enriched.`
          : !homeHeroHasImage
          ? 'Adding authentic congregation photography to the Home hero will dramatically lift visual warmth.'
          : 'Well-paced page layouts with cohesive theme styling and section variety.',
    },
    {
      id: 'seo_readiness',
      label: CATEGORY_LABELS.seo_readiness,
      score: seoScore,
      summary:
        pagesMissingMeta.length > 0
          ? `${pagesMissingMeta.length} of ${enabledPages.length} page(s) are missing search-friendly meta descriptions.`
          : !config?.seo?.defaultDescription || !config?.seo?.ogImageUrl
          ? 'Fill in site-wide SEO description and social sharing (OG) image for stronger Google & social previews.'
          : 'Solid metadata foundation across your pages and site defaults.',
    },
  ];

  const overallScore = clampScore(
    visitorScore * 0.24 +
      pagesScore * 0.2 +
      featuresScore * 0.22 +
      contentScore * 0.17 +
      seoScore * 0.17
  );
  const grade = scoreToGrade(overallScore);

  // Strengths
  const strengths: string[] = [];
  if (hasHomeHero && homeHeroHasCta) {
    strengths.push('Home page leads with a clear hero headline and primary visitor call-to-action.');
  }
  if (hasServiceTimes && hasAddress) {
    strengths.push('Service times and campus address are configured so new guests know when and where to attend.');
  }
  if (usedToolTypes.size >= 2) {
    strengths.push(
      `${usedToolTypes.size} live Barnabas tools are already embedded (${Array.from(usedToolTypes)
        .slice(0, 4)
        .map(t => WIDGET_FRIENDLY_NAMES[t])
        .join(', ')}).`
    );
  }
  if (brokenLinks.length === 0 && enabledPages.length >= 2) {
    strengths.push('Zero broken internal links detected across menus, footer, and page buttons.');
  }
  if (longFormSermons.length > 0) {
    strengths.push(`${longFormSermons.length} YouTube sermons are synced and ready for online visitors.`);
  }
  if (hasLogo) {
    strengths.push('Custom church logo is uploaded and branded into the site header.');
  }
  if (strengths.length === 0) {
    strengths.push(`Your "${config?.themeId || 'beacon'}" Website Studio foundation is ready to grow rapidly with AI.`);
  }

  // Deterministic recommendations covering Pages, Features, and Improvements
  const deterministicRecommendations: SiteReviewRecommendation[] = [];

  // 1) Missing high-value pages from existing tenant suggestion engine
  const missingPages = computeMissingTenantPageSuggestions({
    churchName,
    existingPages: pages,
    tools,
    sermons,
    playlists,
    config,
  }).filter(s => !s.alreadyExists);

  for (const sug of missingPages.slice(0, 3)) {
    deterministicRecommendations.push({
      id: `rec_page_${sug.id}`,
      kind: 'page',
      priority: sug.priority,
      category: sug.id === 'kids_youth' || sug.id === 'special_event' ? 'visitor_experience' : 'pages_architecture',
      title: `Create a "${sug.title}" Page`,
      summary: sug.tagline,
      rationale: sug.reason,
      impact:
        sug.recommendedWidgets.length > 0
          ? `Adds ${sug.slug} with ${sug.recommendedWidgets.length} live widget(s)`
          : `Expands site clarity with ${sug.slug}`,
      actionType: 'create_page',
      suggestedSlug: sug.slug,
      suggestedNavLabel: sug.navLabel,
      recommendedWidgets: sug.recommendedWidgets,
      buildPrompt: sug.prompt,
    });
  }

  // 2) Live Barnabas features to embed on existing pages (unused active tools!)
  for (const ut of unusedTools.slice(0, 3)) {
    // Prefer embedding directly on an existing matching page (or Home)
    const matchingPage =
      enabledPages.find(p => normalizePageSlug(p.slug) === normalizePageSlug(ut.recommendedPageSlug)) ||
      (ut.type === 'tool_events' ||
      ut.type === 'tool_featured_event' ||
      ut.type === 'tool_newsletter' ||
      ut.type === 'tool_youtube_live' ||
      ut.type === 'tool_prayer_request'
        ? homePage
        : enabledPages.find(p =>
            ut.type === 'tool_registrations'
              ? p.slug === '/events'
              : ut.type === 'tool_youtube_playlists'
              ? p.slug === '/sermons'
              : false
          ) || homePage);

    if (matchingPage) {
      deterministicRecommendations.push({
        id: `rec_feat_${ut.type}`,
        kind: 'feature',
        priority: ut.priority,
        category: 'barnabas_features',
        title: `Add ${ut.label} to "${matchingPage.navLabel || matchingPage.title}"`,
        summary: ut.detail,
        rationale: `You already have ${ut.label} available in Barnabas, but it is not yet embedded anywhere on your website.`,
        impact: 'Turns on live, auto-updating church data',
        actionType: 'add_section',
        targetPageId: matchingPage.id,
        targetPageSlug: matchingPage.slug,
        targetPageTitle: matchingPage.navLabel || matchingPage.title,
        recommendedWidgets: [ut.type],
        buildPrompt: `Add a well-styled "${ut.label}" (${ut.type}) section to the "${matchingPage.navLabel || matchingPage.title}" (${matchingPage.slug}) page with warm, inviting church copy.`,
      });
    }
  }

  // 3) Floating Welcome Mat feature if disabled
  if (!hasFloatingWidget) {
    deterministicRecommendations.push({
      id: 'rec_feat_floating_welcome',
      kind: 'feature',
      priority: 'high',
      category: 'visitor_experience',
      title: 'Enable the Floating "New Here?" Welcome Widget',
      summary: 'Adds a friendly floating button on every page for Plan a Visit, service times, and quick church links.',
      rationale: 'First-time guests often scan multiple pages before deciding to visit. A floating Welcome Mat keeps the next step one tap away on mobile and desktop.',
      impact: 'Higher first-time visitor conversions',
      actionType: 'configure_floating_widget',
      buildPrompt: `Enable the floating Welcome Mat widget for ${churchName} with a friendly "New Here?" label, connected to our visitor form and quick links to key pages.`,
    });
  }

  // 4) Site-wide Announcement Bar if disabled
  if (!hasAnnouncementBar) {
    deterministicRecommendations.push({
      id: 'rec_feat_announcement_bar',
      kind: 'feature',
      priority: 'medium',
      category: 'visitor_experience',
      title: 'Add a Top Announcement Bar for Sunday & Upcoming Events',
      summary: 'Highlight this Sunday’s worship times, livestream, or featured event right above the navigation bar.',
      rationale: 'An optional, dismissible announcement bar immediately surfaces timely invitations without cluttering your hero section.',
      impact: 'Instant visibility for weekly highlights',
      actionType: 'configure_announcement_bar',
      buildPrompt: `Enable a warm, dismissible top announcement bar inviting visitors to join ${churchName} this Sunday or explore upcoming events.`,
    });
  }

  // 5) SEO improvement if pages or site defaults are missing meta
  if (pagesMissingMeta.length > 0 || !config?.seo?.defaultDescription || !config?.seo?.ogImageUrl) {
    deterministicRecommendations.push({
      id: 'rec_imp_seo',
      kind: 'improvement',
      priority: pagesMissingMeta.length >= 2 || !config?.seo?.defaultDescription ? 'high' : 'medium',
      category: 'seo_readiness',
      title: 'Optimize Page SEO Titles, Meta Descriptions & Social Preview',
      summary:
        pagesMissingMeta.length > 0
          ? `Fill in search-friendly meta descriptions for ${pagesMissingMeta.length} page(s) and complete site-wide SEO defaults.`
          : 'Complete site-wide default SEO description and social sharing preview image.',
      rationale:
        pagesMissingMeta.length > 0
          ? `Pages missing meta descriptions: ${pagesMissingMeta
              .slice(0, 5)
              .map(p => p.slug)
              .join(', ')}. Search engines and shared text/Facebook links look much stronger with tailored descriptions.`
          : 'Setting a default SEO description and OG image makes your website look polished whenever members share links.',
      impact: 'Better Google & social link previews',
      actionType: 'fix_seo',
      buildPrompt: `Write clear, welcoming SEO meta descriptions (under 155 characters) for every page missing one, and populate site-wide SEO defaults and social preview image for ${churchName}.`,
    });
  }

  // 6) Broken links / Navigation cleanup improvement
  if (brokenLinks.length > 0 || orphanPages.length > 0) {
    deterministicRecommendations.push({
      id: 'rec_imp_nav',
      kind: 'improvement',
      priority: brokenLinks.length > 0 ? 'high' : 'medium',
      category: 'pages_architecture',
      title:
        brokenLinks.length > 0
          ? `Fix ${brokenLinks.length} Broken Internal Link(s) & Clean Up Navigation`
          : `Surface ${orphanPages.length} Unlinked Page(s) in Navigation`,
      summary:
        brokenLinks.length > 0
          ? `Repair broken menu/footer links (${brokenLinks
              .slice(0, 3)
              .map(b => b.href)
              .join(', ')}) so visitors never hit dead ends.`
          : `Make ${orphanPages
              .slice(0, 3)
              .map(p => p.slug)
              .join(', ')} easy to find from your site menu or footer.`,
      rationale:
        brokenLinks.length > 0
          ? `Found links pointing to pages that do not exist or are hidden: ${brokenLinks
              .slice(0, 4)
              .map(b => `${b.source} -> ${b.href}`)
              .join('; ')}.`
          : `Active pages (${orphanPages.map(p => p.slug).join(', ')}) are currently not linked from the header or footer.`,
      impact: 'Eliminates dead ends & improves discoverability',
      actionType: 'optimize_navigation',
      buildPrompt: 'Clean up site navigation and footer by removing broken internal links and surfacing important enabled pages.',
    });
  }

  // 7) Thin / placeholder page or Home page polish improvement
  const pageToImprove = thinPages[0]
    ? enabledPages.find(p => p.id === thinPages[0].id)
    : homePage;
  if (pageToImprove) {
    const isThin = Boolean(thinPages.find(t => t.id === pageToImprove.id));
    deterministicRecommendations.push({
      id: `rec_imp_page_${pageToImprove.id}`,
      kind: 'improvement',
      priority: isThin ? 'high' : 'medium',
      category: 'content_design',
      title: isThin
        ? `Flesh Out & Polish the "${pageToImprove.navLabel || pageToImprove.title}" Page`
        : `Upgrade Visitor Copy & Calls-to-Action on "${pageToImprove.navLabel || pageToImprove.title}"`,
      summary: isThin
        ? `Replace placeholder or minimal content on ${pageToImprove.slug} with welcoming, well-structured church sections.`
        : `Sharpen headings, warm up first-time guest copy, and add clearer next-step CTAs on ${pageToImprove.slug}.`,
      rationale: isThin
        ? `"${pageToImprove.navLabel || pageToImprove.title}" (${pageToImprove.slug}) currently only has ${
            (pageToImprove.draftBlocks || []).filter(b => b.visible !== false).length
          } section(s) or starter placeholder text.`
        : 'Clear, empathetic headlines and obvious action buttons help visitors feel welcomed within the first 5 seconds.',
      impact: 'Stronger warmth, clarity & visitor engagement',
      actionType: 'improve_page',
      targetPageId: pageToImprove.id,
      targetPageSlug: pageToImprove.slug,
      targetPageTitle: pageToImprove.navLabel || pageToImprove.title,
      buildPrompt: isThin
        ? `Expand and modernize the "${pageToImprove.navLabel || pageToImprove.title}" (${pageToImprove.slug}) page for ${churchName} with welcoming copy, structured sections, and clear calls-to-action.`
        : `Polish the headlines, subheadings, and visitor calls-to-action on "${pageToImprove.navLabel || pageToImprove.title}" (${pageToImprove.slug}) so first-time guests immediately feel welcomed and know their next step.`,
    });
  }

  const metrics: SiteReviewMetrics = {
    totalPages: pages.length,
    enabledPages: enabledPages.length,
    totalBlocks,
    liveWidgetsUsed: usedToolTypes.size,
    unusedActiveTools: unusedTools.map(u => u.label),
    pagesMissingMeta: pagesMissingMeta.length,
    brokenInternalLinks: brokenLinks.length,
    hasServiceTimes,
    hasAddress,
    hasLogo,
    hasFloatingWidget,
    hasAnnouncementBar,
    hasUnpublishedChanges,
    hasCustomDomain,
  };

  // Compact digest sent to Gemini
  const siteDigest = {
    churchName,
    tagline: config?.brand?.tagline || '',
    themeId: config?.themeId || 'beacon',
    status: config?.status || 'draft',
    hasUnpublishedChanges,
    hasLogo,
    hasServiceTimes,
    serviceTimes: config?.churchInfo?.serviceTimes || [],
    hasAddress,
    address: config?.churchInfo?.address || null,
    phone: config?.churchInfo?.phone || '',
    email: config?.churchInfo?.email || '',
    givingUrl: config?.churchInfo?.givingUrl || tools.churchGivingUrl || '',
    youtubeChannelUrl: config?.churchInfo?.youtubeChannelUrl || tools.churchYoutubeChannel || '',
    socialLinks: config?.churchInfo?.socialLinks || {},
    floatingWidget: config?.floatingWidget || { enabled: false },
    announcementBar: config?.announcementBar || { enabled: false },
    seo: config?.seo || {},
    navigation: (config?.navigation || []).map(n => ({
      label: n.label,
      href: n.href,
      isCta: Boolean(n.isCta),
      children: (n.children || []).map(c => ({ label: c.label, href: c.href })),
    })),
    footerColumns: (config?.footerColumns || []).map(col => ({
      title: col.title,
      linkCount: (col.links || []).length,
    })),
    pages: pages.slice(0, 20).map(p => ({
      id: p.id,
      slug: p.slug,
      title: p.title,
      navLabel: p.navLabel || '',
      enabled: p.enabled !== false,
      showInNav: p.showInNav,
      metaDescriptionLength: String(p.metaDescription || '').trim().length,
      blocks: (p.draftBlocks || [])
        .filter(b => b.visible !== false)
        .slice(0, 14)
        .map(b => ({
          id: b.id,
          type: b.type,
          eyebrow: b.eyebrow || '',
          heading: b.heading || '',
          subheading: (b.subheading || '').slice(0, 120),
          hasImages: Boolean(
            (Array.isArray(b.data?.images) && b.data.images.length > 0) ||
              b.data?.backgroundImageUrl ||
              (Array.isArray(b.data?.items) && b.data.items.some((i: any) => i?.imageUrl))
          ),
          hasCta: Boolean(b.data?.primaryCta?.label || b.data?.cta?.label || b.data?.sectionCta?.label),
        })),
    })),
    unusedActiveBarnabasTools: unusedTools.map(u => ({
      type: u.type,
      label: u.label,
      detail: u.detail,
      priority: u.priority,
    })),
    missingPageBlueprints: missingPages.slice(0, 6).map(s => ({
      title: s.title,
      slug: s.slug,
      reason: s.reason,
      widgets: s.recommendedWidgets,
      priority: s.priority,
    })),
    brokenInternalLinks: brokenLinks.slice(0, 10),
    pagesMissingMeta: pagesMissingMeta.slice(0, 10),
    thinPages: thinPages.slice(0, 8),
    orphanPages: orphanPages.slice(0, 8),
    sermonCount: longFormSermons.length,
    shortsCount: shortsSermons.length,
    playlistCount: playlists.length,
    baselineScores: {
      overallScore,
      categories: categoryScores.map(c => ({ id: c.id, score: c.score })),
    },
  };

  return {
    churchName,
    metrics,
    overallScore,
    grade,
    categoryScores,
    strengths,
    unusedTools,
    brokenLinks,
    pagesMissingMeta,
    thinPages,
    orphanPages,
    hasHomeHero,
    homeHeroHasImage,
    homeHeroHasCta,
    hasServiceTimesSection,
    hasPlanVisitPage,
    hasGivingPresence,
    siteDigest,
    deterministicRecommendations,
  };
}

const REVIEWER_SYSTEM_PROMPT = `You are a senior church website strategist, UX designer, and SEO specialist inside Barnabas Website Studio.
You are reviewing a church's REAL website configuration, pages, blocks, links, SEO metadata, and live connected Barnabas tools (Planning Center Events, Groups, Registrations, Forms, Digital Bulletins, Sermon Notes, Prayer Wall, Polls, Assessments, Pledge Campaigns, Newsletter, Photo Galleries, YouTube Live/Sermons/Playlists/Shorts, Podcast, Online Giving).

Your review MUST:
1. Be grounded ONLY in the real site data provided — cite actual page slugs, section headings, missing metadata, broken links, and real unused Barnabas tools. Never invent tools or facts that aren't in the audit data.
2. Be encouraging, warm, practical, and tailored to local church ministry (first-time visitors, families, members, generosity, discipleship).
3. Produce 6 to 10 concrete, directly BUILDABLE recommendations covering ALL THREE kinds where relevant:
   - "page": Recommend creating a missing high-value page (actionType: "create_page").
   - "feature": Recommend adding a live Barnabas widget/tool to an existing page (actionType: "add_section"), OR enabling the Floating Welcome Widget ("configure_floating_widget"), OR adding an Announcement Bar ("configure_announcement_bar").
   - "improvement": Recommend improving an existing page's copy/layout/CTAs ("improve_page"), fixing missing SEO metadata ("fix_seo"), or cleaning up navigation/broken links ("optimize_navigation").
4. Every recommendation MUST include a clear, self-contained "buildPrompt" so the user can click "Build This" and have AI immediately build it.
5. For actionType "add_section" or "improve_page", targetPageId MUST be one of the real page "id" values from SITE_DIGEST.pages!
6. For "recommendedWidgets", ONLY use valid block types from:
   hero, split_feature, service_times_map, ministries_grid, photo_cards, staff_grid, history_timeline, social_links, beliefs_accordion, next_steps, cta_banner, button_links, rich_text,
   tool_events, tool_featured_event, tool_registrations, tool_groups, tool_form, tool_forms_directory, tool_sermons,
   tool_youtube_live, tool_youtube_featured, tool_youtube_shorts, tool_youtube_playlists, tool_livestream_banner,
   tool_podcast, tool_bulletin, tool_poll, tool_assessment, tool_sermon_notes, tool_prayer_request,
   tool_pledge_campaign, tool_newsletter, tool_photo_gallery, tool_photo_upload, tool_giving, tool_custom_html.
7. Keep scores realistic and consistent with baselineScores (usually within ±12 points unless user focus justifies adjusting).
8. Output ONLY valid JSON — no markdown fences or extra prose.`;

/**
 * Validates and normalizes an AI-generated Website Review Report against the real site state.
 */
export function normalizeSiteReviewReport(params: {
  raw: any;
  churchId: string;
  audit: SiteAuditSnapshot;
  pages: SitePage[];
  focus?: string;
  usedFallback?: boolean;
  now?: string;
}): SiteReviewReport {
  const { raw, churchId, audit, pages, focus, usedFallback = false, now = new Date().toISOString() } = params;
  const safe = raw && typeof raw === 'object' ? raw : {};

  const pageById = new Map(pages.map(p => [p.id, p]));
  const pageBySlug = new Map(pages.map(p => [normalizePageSlug(p.slug), p]));
  const homePage = pages.find(p => p.id === 'home' || normalizePageSlug(p.slug) === '/') || pages[0];

  // Category scores
  const rawCats: any[] = Array.isArray(safe.categoryScores) ? safe.categoryScores : [];
  const rawCatMap = new Map(rawCats.filter(c => c && typeof c === 'object').map(c => [String(c.id), c]));
  const categoryScores: SiteReviewCategoryScore[] = VALID_CATEGORIES.map(catId => {
    const baseline = audit.categoryScores.find(c => c.id === catId)!;
    const aiCat = rawCatMap.get(catId);
    const score = aiCat ? clampScore(aiCat.score, baseline.score) : baseline.score;
    const summary =
      typeof aiCat?.summary === 'string' && aiCat.summary.trim().length >= 12
        ? aiCat.summary.trim().slice(0, 220)
        : baseline.summary;
    return {
      id: catId,
      label: CATEGORY_LABELS[catId],
      score,
      summary,
    };
  });

  const computedAvg = Math.round(
    categoryScores.reduce((acc, c) => acc + c.score, 0) / Math.max(1, categoryScores.length)
  );
  const overallScore =
    typeof safe.overallScore === 'number' && Number.isFinite(safe.overallScore)
      ? clampScore(safe.overallScore, computedAvg)
      : computedAvg;
  const grade = scoreToGrade(overallScore);

  const strengths: string[] = Array.isArray(safe.strengths)
    ? safe.strengths
        .map((s: any) => String(s || '').trim())
        .filter((s: string) => s.length >= 10)
        .slice(0, 5)
    : [];
  const finalStrengths = strengths.length > 0 ? strengths : audit.strengths.slice(0, 4);

  // Normalize recommendations
  const rawRecs: any[] = Array.isArray(safe.recommendations) ? safe.recommendations : [];
  const recommendations: SiteReviewRecommendation[] = [];
  const seenKeys = new Set<string>();

  for (let i = 0; i < rawRecs.length && recommendations.length < 12; i++) {
    const r = rawRecs[i];
    if (!r || typeof r !== 'object') continue;
    const title = String(r.title || '').trim().slice(0, 120);
    const summary = String(r.summary || '').trim().slice(0, 260);
    if (!title || !summary) continue;

    const actionType: SiteReviewActionType = VALID_ACTION_TYPES.includes(r.actionType)
      ? r.actionType
      : r.kind === 'page'
      ? 'create_page'
      : r.kind === 'feature'
      ? 'add_section'
      : 'improve_page';

    const kind: SiteReviewRecommendationKind = VALID_KINDS.includes(r.kind)
      ? r.kind
      : actionType === 'create_page'
      ? 'page'
      : actionType === 'add_section' ||
        actionType === 'configure_announcement_bar' ||
        actionType === 'configure_floating_widget'
      ? 'feature'
      : 'improvement';

    const priority: SiteReviewPriority = VALID_PRIORITIES.includes(r.priority) ? r.priority : 'medium';
    const category: SiteReviewCategoryId = VALID_CATEGORIES.includes(r.category)
      ? r.category
      : actionType === 'fix_seo'
      ? 'seo_readiness'
      : actionType === 'create_page' || actionType === 'optimize_navigation'
      ? 'pages_architecture'
      : actionType === 'add_section'
      ? 'barnabas_features'
      : 'visitor_experience';

    // Resolve real target page if needed
    let resolvedPage: SitePage | undefined;
    if (actionType === 'add_section' || actionType === 'improve_page') {
      if (typeof r.targetPageId === 'string' && pageById.has(r.targetPageId)) {
        resolvedPage = pageById.get(r.targetPageId);
      } else if (typeof r.targetPageSlug === 'string') {
        resolvedPage = pageBySlug.get(normalizePageSlug(r.targetPageSlug));
      }
      if (!resolvedPage) resolvedPage = homePage;
    }

    const recommendedWidgets: SiteBlockType[] = Array.isArray(r.recommendedWidgets)
      ? Array.from(
          new Set(
            r.recommendedWidgets.filter((w: any) => typeof w === 'string' && isValidBlockType(w))
          )
        )
      : [];

    const suggestedSlug =
      actionType === 'create_page'
        ? normalizePageSlug(
            String(r.suggestedSlug || title.toLowerCase().replace(/^create\s+(?:a|an)?\s*/i, '').replace(/[^a-z0-9]+/g, '-'))
          )
        : undefined;

    const dedupeKey = `${actionType}::${suggestedSlug || resolvedPage?.id || ''}::${title.toLowerCase().slice(0, 32)}`;
    if (seenKeys.has(dedupeKey)) continue;
    seenKeys.add(dedupeKey);

    const id =
      typeof r.id === 'string' && /^[a-z0-9_-]{3,48}$/i.test(r.id)
        ? r.id
        : `rec_${i + 1}_${crypto.randomBytes(2).toString('hex')}`;

    recommendations.push({
      id,
      kind,
      priority,
      category,
      title,
      summary,
      rationale: String(r.rationale || summary).trim().slice(0, 380),
      impact: String(r.impact || 'Improves visitor engagement').trim().slice(0, 90),
      actionType,
      ...(resolvedPage
        ? {
            targetPageId: resolvedPage.id,
            targetPageSlug: resolvedPage.slug,
            targetPageTitle: resolvedPage.navLabel || resolvedPage.title,
          }
        : {}),
      ...(suggestedSlug && suggestedSlug !== '/' ? { suggestedSlug } : {}),
      ...(typeof r.suggestedNavLabel === 'string' && r.suggestedNavLabel.trim()
        ? { suggestedNavLabel: r.suggestedNavLabel.trim().slice(0, 32) }
        : {}),
      ...(recommendedWidgets.length > 0 ? { recommendedWidgets } : {}),
      buildPrompt:
        typeof r.buildPrompt === 'string' && r.buildPrompt.trim().length >= 12
          ? r.buildPrompt.trim().slice(0, 600)
          : `${title}: ${summary}`,
    });
  }

  // Ensure we always have solid recommendations (backfill from deterministic audit if sparse)
  if (recommendations.length < 3) {
    for (const det of audit.deterministicRecommendations) {
      const key = `${det.actionType}::${det.suggestedSlug || det.targetPageId || ''}::${det.title.toLowerCase().slice(0, 32)}`;
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        recommendations.push(det);
      }
      if (recommendations.length >= 8) break;
    }
  }

  // Sort high -> medium -> low
  const prioRank: Record<SiteReviewPriority, number> = { high: 0, medium: 1, low: 2 };
  recommendations.sort((a, b) => prioRank[a.priority] - prioRank[b.priority]);

  const headline =
    typeof safe.headline === 'string' && safe.headline.trim().length >= 8
      ? safe.headline.trim().slice(0, 140)
      : overallScore >= 85
      ? `${audit.churchName}'s website is in great shape — a few targeted upgrades will make it shine.`
      : overallScore >= 70
      ? `Strong foundation for ${audit.churchName}, with high-impact pages and live tools ready to unlock.`
      : `${audit.churchName}'s site has big quick wins ready to boost first-time guest clarity and engagement.`;

  const executiveSummary =
    typeof safe.executiveSummary === 'string' && safe.executiveSummary.trim().length >= 20
      ? safe.executiveSummary.trim().slice(0, 520)
      : `Reviewed ${audit.metrics.enabledPages} active page(s), ${audit.metrics.totalBlocks} content & widget sections, navigation, SEO metadata, and your connected Barnabas tools. ${
          audit.unusedTools.length > 0
            ? `You have ${audit.unusedTools.length} live Barnabas tool(s) ready to connect directly to your site. `
            : ''
        }Pick any recommendation below or tell AI what to build directly.`;

  return {
    id: `review_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    churchId,
    createdAt: now,
    ...(focus && focus.trim() ? { focus: focus.trim().slice(0, 240) } : {}),
    overallScore,
    grade,
    headline,
    executiveSummary,
    strengths: finalStrengths,
    categoryScores,
    recommendations,
    metrics: audit.metrics,
    usedFallback,
  };
}

/**
 * Runs a full AI Website Review of the church's Website Studio site.
 * Falls back cleanly to the deterministic audit if Gemini is unavailable.
 */
export async function reviewChurchWebsite(params: {
  churchId: string;
  config: ChurchSiteConfig | null;
  pages: SitePage[];
  tools: BoundBarnabasToolsInventory;
  sermons?: SiteSermon[];
  playlists?: SiteYoutubePlaylist[];
  focus?: string;
}): Promise<SiteReviewReport> {
  const { churchId, config, pages, tools, sermons = [], playlists = [], focus } = params;

  const audit = analyzeWebsiteAudit({ config, pages, tools, sermons, playlists });

  const userPrompt = `Review the website for "${audit.churchName}" and recommend specific new pages, live Barnabas features, and improvements.
${focus && focus.trim() ? `USER REVIEW FOCUS / GOAL: ${focus.trim()}\nPrioritize findings and recommendations that directly serve this goal while still noting critical site gaps.\n` : ''}
SITE_DIGEST:
${JSON.stringify(audit.siteDigest, null, 2)}

Return STRICT JSON matching this exact schema:
{
  "overallScore": 0-100,
  "headline": "Short 1-sentence executive headline",
  "executiveSummary": "2-3 sentence friendly, specific summary of what stands out and the biggest opportunities",
  "strengths": ["3-4 specific things this website already does well"],
  "categoryScores": [
    { "id": "visitor_experience", "score": 0-100, "summary": "1 concise sentence" },
    { "id": "pages_architecture", "score": 0-100, "summary": "1 concise sentence" },
    { "id": "barnabas_features", "score": 0-100, "summary": "1 concise sentence" },
    { "id": "content_design", "score": 0-100, "summary": "1 concise sentence" },
    { "id": "seo_readiness", "score": 0-100, "summary": "1 concise sentence" }
  ],
  "recommendations": [
    {
      "id": "rec_unique_slug",
      "kind": "page" | "feature" | "improvement",
      "priority": "high" | "medium" | "low",
      "category": "visitor_experience" | "pages_architecture" | "barnabas_features" | "content_design" | "seo_readiness",
      "title": "Actionable short title",
      "summary": "1-2 sentences describing what will be built",
      "rationale": "Specific reason grounded in THIS site's actual pages/tools",
      "impact": "Short 3-6 word benefit tag",
      "actionType": "create_page" | "add_section" | "improve_page" | "configure_announcement_bar" | "configure_floating_widget" | "fix_seo" | "optimize_navigation",
      "targetPageId": "existing page id (required for add_section and improve_page)",
      "suggestedSlug": "/slug (for create_page)",
      "suggestedNavLabel": "Short Nav Label (for create_page)",
      "recommendedWidgets": ["optional valid SiteBlockType values"],
      "buildPrompt": "Clear self-contained prompt instructing the AI builder exactly what to create or update"
    }
  ]
}`;

  try {
    const result = await generateGeminiContent({
      model: 'gemini-2.5-flash',
      systemInstruction: REVIEWER_SYSTEM_PROMPT,
      prompt: userPrompt,
      config: {
        responseMimeType: 'application/json',
        temperature: 0.35,
      },
    });
    const parsed = extractSafeJson(result.text);
    return normalizeSiteReviewReport({
      raw: parsed,
      churchId,
      audit,
      pages,
      focus,
      usedFallback: false,
    });
  } catch (err: any) {
    console.warn('[SiteReviewer] Gemini review failed, using deterministic audit:', err?.message || err);
    return normalizeSiteReviewReport({
      raw: {
        overallScore: audit.overallScore,
        categoryScores: audit.categoryScores,
        strengths: audit.strengths,
        recommendations: audit.deterministicRecommendations,
      },
      churchId,
      audit,
      pages,
      focus,
      usedFallback: true,
    });
  }
}

// ══════════════════════════════════════════════════════════════════════════════
// "TELL AI TO BUILD" PLANNER & EXECUTOR
// ══════════════════════════════════════════════════════════════════════════════

export interface PlannedBuildTask {
  recommendationId?: string;
  actionType: SiteReviewActionType;
  title: string;
  prompt: string;
  targetPageId?: string;
  position?: 'top' | 'after_hero' | 'bottom';
  requestedTitle?: string;
  requestedSlug?: string;
  requestedNavLabel?: string;
  showInNav?: boolean;
  preferredWidgets?: SiteBlockType[];
}

const BUILD_PLANNER_SYSTEM_PROMPT = `You are the AI Website Build Orchestrator inside Barnabas Website Studio.
The user reviewed their church website and is now telling you what to build.
Translate their request into 1 to 6 concrete, ordered execution tasks.

SUPPORTED actionType VALUES:
- "create_page": Build a brand new page. Provide requestedTitle, requestedSlug (starting with /), requestedNavLabel, showInNav (boolean), preferredWidgets (valid SiteBlockType[]), and a detailed prompt.
- "add_section": Add 1-2 new sections or live Barnabas widgets to an existing page. Provide targetPageId (MUST be an existing page id!), position ("top"|"after_hero"|"bottom"), preferredWidgets (valid SiteBlockType[]), and a detailed prompt.
- "improve_page": Upgrade copy, headings, CTAs, or layout on an existing page while keeping its real photos and tools. Provide targetPageId (MUST be an existing page id!) and a detailed prompt.
- "configure_announcement_bar": Enable/update the top announcement bar across the site. Provide prompt describing the message/CTA/style.
- "configure_floating_widget": Enable/update the floating Welcome Mat / Quick Connect button. Provide prompt describing its label/links.
- "fix_seo": Fill missing/weak page titles, meta descriptions, and site-wide SEO defaults + OG image.
- "optimize_navigation": Clean up broken internal links in nav/footer and surface unlinked active pages.

RULES:
- If the user references recommendations by number ("#1", "first two", "top 3", "all high priority") or by title, map them to the matching recommendationId from REVIEW_RECOMMENDATIONS and carry forward any customizations the user requested!
- Never invent fake page IDs for targetPageId; pick from EXISTING_PAGES.
- Return STRICT JSON ONLY: { "tasks": [ ... ] }.`;

/**
 * Deterministic fallback planner that maps selected recommendations OR natural-language
 * commands (including "#1", "top 3", "all high priority", SEO, announcement bar, welcome widget,
 * new page requests, or home improvements) into executable tasks.
 */
export function buildDeterministicBuildPlan(params: {
  recommendationIds?: string[];
  instruction?: string;
  review?: SiteReviewReport | null;
  pages: SitePage[];
}): PlannedBuildTask[] {
  const { recommendationIds = [], instruction = '', review, pages } = params;
  const tasks: PlannedBuildTask[] = [];
  const recs = review?.recommendations || [];
  const recById = new Map(recs.map(r => [r.id, r]));
  const homePage = pages.find(p => p.id === 'home' || normalizePageSlug(p.slug) === '/') || pages[0];

  const pushRec = (rec: SiteReviewRecommendation, extraInstruction?: string) => {
    const combinedPrompt = extraInstruction
      ? `${rec.buildPrompt}\n\nAdditional user customization: ${extraInstruction}`
      : rec.buildPrompt;
    tasks.push({
      recommendationId: rec.id,
      actionType: rec.actionType,
      title: rec.title,
      prompt: combinedPrompt,
      targetPageId: rec.targetPageId,
      position: rec.actionType === 'add_section' ? 'after_hero' : undefined,
      requestedTitle: rec.actionType === 'create_page' ? rec.title.replace(/^Create\s+(?:a|an)?\s*["']?|["']?\s*Page$/gi, '').trim() : undefined,
      requestedSlug: rec.suggestedSlug,
      requestedNavLabel: rec.suggestedNavLabel,
      showInNav: true,
      preferredWidgets: rec.recommendedWidgets,
    });
  };

  // Explicit recommendation IDs
  const addedRecIds = new Set<string>();
  for (const id of recommendationIds) {
    const rec = recById.get(id);
    if (rec && !addedRecIds.has(rec.id)) {
      addedRecIds.add(rec.id);
      pushRec(rec, instruction.trim() || undefined);
    }
  }
  if (tasks.length > 0) return tasks.slice(0, 6);

  const lower = instruction.trim().toLowerCase();
  if (!lower) return [];

  // Reference by number (#1, #2, etc.)
  const numMatches = Array.from(lower.matchAll(/#(\d+)|\b(?:item|rec|recommendation|option)\s*(\d+)\b/g));
  for (const m of numMatches) {
    const idx = Number(m[1] || m[2]) - 1;
    if (idx >= 0 && idx < recs.length && !addedRecIds.has(recs[idx].id)) {
      addedRecIds.add(recs[idx].id);
      pushRec(recs[idx], instruction.trim());
    }
  }

  // "all high priority" / "top N" / "all recommendations" / "everything"
  if (tasks.length === 0 && recs.length > 0) {
    const unbuilt = recs.filter(r => !r.builtAt);
    const pool = unbuilt.length > 0 ? unbuilt : recs;
    const topMatch = lower.match(/\b(?:top|first)\s*(\d+)\b/);
    if (topMatch) {
      const count = Math.min(6, Math.max(1, Number(topMatch[1])));
      for (const rec of pool.slice(0, count)) pushRec(rec);
    } else if (/\bhigh[\s-]*priority\b/.test(lower)) {
      const highs = pool.filter(r => r.priority === 'high');
      for (const rec of (highs.length > 0 ? highs : pool.slice(0, 3)).slice(0, 6)) pushRec(rec);
    } else if (/\ball\b.*\b(recommendations?|suggestions?|items?|everything)\b|\bbuild\s+all\b/.test(lower)) {
      for (const rec of pool.slice(0, 5)) pushRec(rec);
    } else {
      // Match by distinctive recommendation title/slug keywords
      const stopWords = new Set([
        'create', 'build', 'page', 'pages', 'section', 'your', 'with', 'from', 'that',
        'this', 'site', 'website', 'church', 'missing', 'enable', 'update', 'improve',
        'optimize', 'content', 'live', 'add', 'fix', 'make', 'more', 'into',
      ]);
      for (const rec of pool) {
        const words = rec.title
          .toLowerCase()
          .replace(/[^a-z0-9\s]/g, ' ')
          .split(/\s+/)
          .filter(w => w.length >= 4 && !stopWords.has(w));
        const slugToken = (rec.suggestedSlug || '').replace(/^\//, '').toLowerCase();
        const matchesSlug = slugToken.length >= 4 && lower.includes(slugToken);
        const matchedWords = words.filter(w => lower.includes(w));
        if (matchesSlug || matchedWords.length >= 2 || (words.length === 1 && matchedWords.length === 1)) {
          pushRec(rec, instruction.trim());
        }
      }
    }
  }

  // Direct intent inference from free-form instruction (merge any explicit feature/SEO/nav intents not already queued)
  const hasAction = (a: SiteReviewActionType) => tasks.some(t => t.actionType === a);
  if (/\bseo\b|\bmeta\s*description\b|\bsearch\s*engine\b/.test(lower) && !hasAction('fix_seo')) {
    const seoRec = recs.find(r => r.actionType === 'fix_seo');
    tasks.push({
      ...(seoRec ? { recommendationId: seoRec.id } : {}),
      actionType: 'fix_seo',
      title: 'Optimize Website SEO & Page Meta Descriptions',
      prompt: instruction.trim(),
    });
  }
  if (/\bannouncement\s*bar\b|\btop\s*banner\b|\bwelcome\s*banner\b/.test(lower) && !hasAction('configure_announcement_bar')) {
    const barRec = recs.find(r => r.actionType === 'configure_announcement_bar');
    tasks.push({
      ...(barRec ? { recommendationId: barRec.id } : {}),
      actionType: 'configure_announcement_bar',
      title: 'Configure Top Announcement Bar',
      prompt: instruction.trim(),
    });
  }
  if (/\bfloating\b|\bwelcome\s*mat\b|\bquick\s*connect\b/.test(lower) && !hasAction('configure_floating_widget')) {
    const fwRec = recs.find(r => r.actionType === 'configure_floating_widget');
    tasks.push({
      ...(fwRec ? { recommendationId: fwRec.id } : {}),
      actionType: 'configure_floating_widget',
      title: 'Enable Floating Welcome Widget',
      prompt: instruction.trim(),
    });
  }
  if (
    /\bnavigation\b|\bbroken\s*links?\b|\bmenu\b|\bfooter\b/.test(lower) &&
    /\bfix\b|\bclean\b|\boptimi/.test(lower) &&
    !hasAction('optimize_navigation')
  ) {
    const navRec = recs.find(r => r.actionType === 'optimize_navigation');
    tasks.push({
      ...(navRec ? { recommendationId: navRec.id } : {}),
      actionType: 'optimize_navigation',
      title: 'Optimize Site Navigation & Links',
      prompt: instruction.trim(),
    });
  }

  if (tasks.length === 0) {
    // Decide between create_page, add_section, or improve_page
    const matchedExistingPage = pages.find(p => {
      const lbl = (p.navLabel || p.title || '').toLowerCase();
      const sl = p.slug.replace(/^\//, '').toLowerCase();
      return (
        (lbl.length >= 3 && lower.includes(lbl)) ||
        (sl.length >= 3 && lower.includes(sl)) ||
        (p.id === 'home' && /\bhome\s*page\b|\bhomepage\b/.test(lower))
      );
    });

    if (/\b(create|build|make|add)\s+(?:a\s+|an\s+|new\s+)?(?:[\w\s&-]{2,32}\s+)?page\b/.test(lower) && !/\b(improve|polish|rewrite|update|upgrade)\b/.test(lower)) {
      tasks.push({
        actionType: 'create_page',
        title: 'Create New Page',
        prompt: instruction.trim(),
        showInNav: true,
      });
    } else if (/\badd\b|\bembed\b|\binsert\b|\bput\b/.test(lower) && matchedExistingPage) {
      tasks.push({
        actionType: 'add_section',
        title: `Add Section to ${matchedExistingPage.navLabel || matchedExistingPage.title}`,
        prompt: instruction.trim(),
        targetPageId: matchedExistingPage.id,
        position: /\btop\b|\bfirst\b/.test(lower) ? 'top' : /\bbottom\b|\bend\b/.test(lower) ? 'bottom' : 'after_hero',
      });
    } else if (matchedExistingPage || /\b(improve|polish|rewrite|upgrade|update|refresh|fix)\b/.test(lower)) {
      const target = matchedExistingPage || homePage;
      if (target) {
        tasks.push({
          actionType: 'improve_page',
          title: `Improve ${target.navLabel || target.title}`,
          prompt: instruction.trim(),
          targetPageId: target.id,
        });
      }
    } else {
      tasks.push({
        actionType: 'create_page',
        title: 'Create Requested Page',
        prompt: instruction.trim(),
        showInNav: true,
      });
    }
  }

  return tasks.slice(0, 6);
}

async function planBuildTasks(params: {
  recommendationIds?: string[];
  instruction?: string;
  review?: SiteReviewReport | null;
  pages: SitePage[];
  history?: Array<{ role: 'user' | 'assistant'; text: string }>;
}): Promise<{ tasks: PlannedBuildTask[]; usedFallback: boolean }> {
  const { recommendationIds = [], instruction = '', review, pages, history = [] } = params;
  const trimmedInstruction = instruction.trim();

  // Pure one-click / batch checkbox build without custom instruction -> deterministic 1:1 plan (fast & exact!)
  if (recommendationIds.length > 0 && !trimmedInstruction) {
    return {
      tasks: buildDeterministicBuildPlan({ recommendationIds, review, pages }),
      usedFallback: false,
    };
  }

  // Natural-language instruction -> ask Gemini to parse into exact build tasks
  const recsSummary = (review?.recommendations || []).map((r, idx) => ({
    number: idx + 1,
    id: r.id,
    kind: r.kind,
    priority: r.priority,
    actionType: r.actionType,
    title: r.title,
    targetPageId: r.targetPageId,
    suggestedSlug: r.suggestedSlug,
    recommendedWidgets: r.recommendedWidgets,
    built: Boolean(r.builtAt),
    buildPrompt: r.buildPrompt,
  }));

  const pagesSummary = pages.map(p => ({
    id: p.id,
    slug: p.slug,
    title: p.title,
    navLabel: p.navLabel || '',
    enabled: p.enabled !== false,
  }));

  const recentHistory = history
    .slice(-6)
    .map(m => `${m.role.toUpperCase()}: ${m.text.slice(0, 300)}`)
    .join('\n');

  const prompt = `USER INSTRUCTION: ${trimmedInstruction}
${recommendationIds.length > 0 ? `SELECTED RECOMMENDATION IDS: ${JSON.stringify(recommendationIds)}` : ''}
${recentHistory ? `RECENT CONVERSATION:\n${recentHistory}\n` : ''}
EXISTING_PAGES:
${JSON.stringify(pagesSummary, null, 2)}

REVIEW_RECOMMENDATIONS:
${JSON.stringify(recsSummary, null, 2)}

Return STRICT JSON:
{
  "tasks": [
    {
      "recommendationId": "optional matching recommendation id",
      "actionType": "create_page" | "add_section" | "improve_page" | "configure_announcement_bar" | "configure_floating_widget" | "fix_seo" | "optimize_navigation",
      "title": "Short description of this build step",
      "prompt": "Detailed instructions for building this step",
      "targetPageId": "existing page id (for add_section / improve_page)",
      "position": "top" | "after_hero" | "bottom",
      "requestedTitle": "optional title for create_page",
      "requestedSlug": "optional /slug for create_page",
      "requestedNavLabel": "optional nav label for create_page",
      "showInNav": true,
      "preferredWidgets": ["optional valid SiteBlockType values"]
    }
  ]
}`;

  try {
    const res = await generateGeminiContent({
      model: 'gemini-2.5-flash',
      systemInstruction: BUILD_PLANNER_SYSTEM_PROMPT,
      prompt,
      config: {
        responseMimeType: 'application/json',
        temperature: 0.2,
      },
    });
    const parsed = extractSafeJson(res.text);
    const rawTasks: any[] = Array.isArray(parsed?.tasks) ? parsed.tasks : [];
    const pageIds = new Set(pages.map(p => p.id));
    const homeId = (pages.find(p => p.id === 'home' || p.slug === '/') || pages[0])?.id;

    const tasks: PlannedBuildTask[] = [];
    for (const t of rawTasks.slice(0, 6)) {
      if (!t || typeof t !== 'object' || !VALID_ACTION_TYPES.includes(t.actionType)) continue;
      const preferredWidgets = Array.isArray(t.preferredWidgets)
        ? t.preferredWidgets.filter((w: any) => typeof w === 'string' && isValidBlockType(w))
        : undefined;
      const targetPageId =
        t.actionType === 'add_section' || t.actionType === 'improve_page'
          ? pageIds.has(String(t.targetPageId || ''))
            ? String(t.targetPageId)
            : homeId
          : undefined;
      tasks.push({
        ...(typeof t.recommendationId === 'string' && t.recommendationId.trim()
          ? { recommendationId: t.recommendationId.trim() }
          : {}),
        actionType: t.actionType,
        title: String(t.title || t.actionType).trim().slice(0, 120),
        prompt: String(t.prompt || trimmedInstruction).trim().slice(0, 1200),
        ...(targetPageId ? { targetPageId } : {}),
        position:
          t.position === 'top' || t.position === 'after_hero' || t.position === 'bottom'
            ? t.position
            : 'after_hero',
        ...(typeof t.requestedTitle === 'string' && t.requestedTitle.trim()
          ? { requestedTitle: t.requestedTitle.trim().slice(0, 100) }
          : {}),
        ...(typeof t.requestedSlug === 'string' && t.requestedSlug.trim()
          ? { requestedSlug: normalizePageSlug(t.requestedSlug) }
          : {}),
        ...(typeof t.requestedNavLabel === 'string' && t.requestedNavLabel.trim()
          ? { requestedNavLabel: t.requestedNavLabel.trim().slice(0, 36) }
          : {}),
        showInNav: t.showInNav !== false,
        ...(preferredWidgets && preferredWidgets.length > 0 ? { preferredWidgets } : {}),
      });
    }

    if (tasks.length > 0) return { tasks, usedFallback: false };
  } catch (err: any) {
    console.warn('[SiteReviewer] Build planner Gemini call failed, using deterministic planner:', err?.message || err);
  }

  return {
    tasks: buildDeterministicBuildPlan({ recommendationIds, instruction: trimmedInstruction, review, pages }),
    usedFallback: true,
  };
}

/**
 * Generates an upgraded version of an existing page's blocks using Gemini while
 * preserving real photos, real Barnabas tool IDs, and schema safety.
 */
async function improveExistingPageBlocks(params: {
  page: SitePage;
  prompt: string;
  churchName: string;
  config: ChurchSiteConfig;
  tools: BoundBarnabasToolsInventory;
  sermons: SiteSermon[];
  playlists: SiteYoutubePlaylist[];
}): Promise<{ blocks: SiteBlock[]; summary: string; firstTouchedBlockId?: string; usedFallback: boolean }> {
  const { page, prompt, churchName, config, tools, sermons, playlists } = params;
  const existingBlocks = Array.isArray(page.draftBlocks) ? page.draftBlocks : [];

  const isThinStarter =
    existingBlocks.length <= 1 &&
    existingBlocks.some(b =>
      String(b.data?.html || '').toLowerCase().includes('start writing or add sections')
    );

  // If the page is basically an empty starter page, generate a full fresh set of blocks via generateAiTenantPage!
  if (isThinStarter || existingBlocks.length === 0) {
    const built = await generateAiTenantPage({
      churchId: config.churchId,
      prompt: `${prompt}\nBuild rich, welcoming sections for the "${page.navLabel || page.title}" (${page.slug}) page.`,
      requestedTitle: page.title,
      requestedSlug: page.slug,
      allowExistingSlug: true,
      config,
      existingPages: [page],
      tools,
      sermons,
      playlists,
    });
    return {
      blocks: built.page.draftBlocks,
      summary: built.summary,
      firstTouchedBlockId: built.page.draftBlocks[0]?.id,
      usedFallback: built.usedFallback,
    };
  }

  const improveSystemPrompt = `You are an expert church website editor inside Barnabas Website Studio.
You are improving an EXISTING page's blocks based on the pastor's instruction.
RULES:
1. Preserve EVERY existing valid photo URL (images[], backgroundImageUrl, items[].imageUrl) unless asked to remove it.
2. Preserve EVERY existing live Barnabas tool block (type starting with "tool_") and its IDs/tokens unless explicitly asked to remove it.
3. Upgrade headings, eyebrows, subheadings, body copy, CTAs, and section flow to be warmer, clearer, and more welcoming for first-time church visitors.
4. You may add 1-2 complementary sections if helpful for the request, or refine existing block data. Keep every block's "type" strictly valid.
5. Preserve existing block "id" values for blocks you edit in-place.
6. Return STRICT JSON ONLY: { "summary": "1 sentence describing what you improved", "blocks": [ ... ] }.`;

  try {
    const res = await generateGeminiContent({
      model: 'gemini-2.5-flash',
      systemInstruction: improveSystemPrompt,
      prompt: `CHURCH: ${churchName}
PAGE: "${page.title}" (${page.slug})
IMPROVEMENT GOAL: ${prompt}
SERVICE TIMES: ${JSON.stringify(config.churchInfo?.serviceTimes || [])}

CURRENT_BLOCKS:
${JSON.stringify(existingBlocks, null, 2)}`,
      config: {
        responseMimeType: 'application/json',
        temperature: 0.35,
      },
    });
    const parsed = extractSafeJson(res.text);
    const rawBlocks = Array.isArray(parsed?.blocks) ? parsed.blocks : [];
    if (rawBlocks.length > 0) {
      // Hydrate & validate through normalizeAiGeneratedPage so all tool blocks stay bound to real tenant IDs
      const normalized = normalizeAiGeneratedPage({
        raw: {
          title: page.title,
          navLabel: page.navLabel,
          slug: page.slug,
          metaDescription: page.metaDescription,
          summary: parsed.summary,
          blocks: rawBlocks,
        },
        churchName,
        tools,
        config,
        sermons,
        playlists,
        allowExistingSlug: true,
      });

      // Preserve original block IDs when matching block type & index so Studio history stays clean
      const finalBlocks = sanitizeSiteBlocks(
        normalized.page.draftBlocks.map((blk, idx) => {
          const rawMatch = rawBlocks[idx];
          const existingById =
            typeof rawMatch?.id === 'string' ? existingBlocks.find(e => e.id === rawMatch.id) : undefined;
          return existingById ? { ...blk, id: existingById.id } : blk;
        })
      );

      if (finalBlocks.length > 0) {
        return {
          blocks: finalBlocks,
          summary:
            typeof parsed.summary === 'string' && parsed.summary.trim()
              ? parsed.summary.trim().slice(0, 260)
              : `Polished copy, sections, and calls-to-action on "${page.navLabel || page.title}".`,
          firstTouchedBlockId: finalBlocks[0]?.id,
          usedFallback: false,
        };
      }
    }
  } catch (err: any) {
    console.warn('[SiteReviewer] improveExistingPageBlocks Gemini error, applying safe fallback polish:', err?.message || err);
  }

  // Deterministic safe polish fallback: upgrade hero CTA/copy or append a welcoming CTA banner if missing
  const cloned = existingBlocks.map(b => ({ ...b, data: { ...(b.data || {}) } }));
  const hasCtaBanner = cloned.some(b => b.type === 'cta_banner');
  let touchedId = cloned[0]?.id;

  const hero = cloned.find(b => b.type === 'hero');
  if (hero && !hero.data.primaryCta?.label) {
    hero.data.primaryCta = { label: 'Plan a Visit', href: '/visit', style: 'primary' };
    touchedId = hero.id;
  } else if (!hasCtaBanner) {
    const newCta: SiteBlock = {
      id: `cta_${crypto.randomBytes(4).toString('hex')}`,
      type: 'cta_banner',
      visible: true,
      eyebrow: 'Take Your Next Step',
      heading: `We Would Love to Welcome You at ${churchName}`,
      subheading: 'Join us this Sunday or reach out anytime — our team is here for you and your family.',
      variant: 'accent',
      data: {
        primaryCta: { label: 'Plan a Visit', href: '/visit', style: 'primary' },
      },
    };
    cloned.push(newCta);
    touchedId = newCta.id;
  }

  return {
    blocks: sanitizeSiteBlocks(cloned),
    summary: `Enhanced "${page.navLabel || page.title}" with clearer visitor call-to-action flow.`,
    firstTouchedBlockId: touchedId,
    usedFallback: true,
  };
}

/**
 * Generates and applies SEO metadata improvements across site defaults and pages.
 */
async function executeFixSeoTask(params: {
  config: ChurchSiteConfig;
  pages: SitePage[];
  churchName: string;
  prompt: string;
}): Promise<{
  config: ChurchSiteConfig;
  updatedPages: SitePage[];
  summary: string;
  usedFallback: boolean;
}> {
  const { config, pages, churchName, prompt } = params;
  const enabledPages = pages.filter(p => p.id === 'home' || p.slug === '/' || p.enabled !== false);
  const cityState = [config.churchInfo?.address?.city, config.churchInfo?.address?.state].filter(Boolean).join(', ');
  const bestOgImage = findBestOgImage(config, enabledPages);

  const pageSummaries = enabledPages.map(p => ({
    id: p.id,
    slug: p.slug,
    title: p.title,
    currentMeta: p.metaDescription || '',
    headings: (p.draftBlocks || [])
      .filter(b => b.visible !== false && b.heading)
      .slice(0, 5)
      .map(b => b.heading),
  }));

  let usedFallback = false;
  let aiSeo: any = null;
  try {
    const res = await generateGeminiContent({
      model: 'gemini-2.5-flash',
      systemInstruction:
        'You are a church SEO copywriter. Write warm, accurate, search-friendly page titles (<= 60 chars) and meta descriptions (110–155 chars) grounded strictly in the provided church info and page headings. Output STRICT JSON only.',
      prompt: `CHURCH: ${churchName}${cityState ? ` (${cityState})` : ''}
TAGLINE: ${config.brand?.tagline || ''}
SERVICE TIMES: ${(config.churchInfo?.serviceTimes || []).map(s => `${s.day} ${s.time}`).join(', ')}
GOAL: ${prompt}
PAGES:
${JSON.stringify(pageSummaries, null, 2)}

Return STRICT JSON:
{
  "defaultTitle": "Church Name | City, State (<= 60 chars)",
  "defaultDescription": "Warm welcoming 120-155 char site description",
  "pages": [
    { "id": "page_id", "title": "Clean SEO Title", "metaDescription": "110-155 char unique meta description" }
  ]
}`,
      config: { responseMimeType: 'application/json', temperature: 0.3 },
    });
    aiSeo = extractSafeJson(res.text);
  } catch (err: any) {
    console.warn('[SiteReviewer] SEO Gemini generation failed, using deterministic SEO generator:', err?.message || err);
    usedFallback = true;
  }

  const aiPageMap = new Map<string, { title?: string; metaDescription?: string }>();
  if (Array.isArray(aiSeo?.pages)) {
    for (const entry of aiSeo.pages) {
      if (entry?.id) {
        aiPageMap.set(String(entry.id), {
          title: typeof entry.title === 'string' ? entry.title.trim().slice(0, 120) : undefined,
          metaDescription: typeof entry.metaDescription === 'string' ? entry.metaDescription.trim().slice(0, 240) : undefined,
        });
      }
    }
  }

  const now = new Date().toISOString();
  const updatedPages: SitePage[] = [];
  for (const p of enabledPages) {
    const currentMeta = String(p.metaDescription || '').trim();
    const aiUpdate = aiPageMap.get(p.id);
    const fallbackMeta = `${p.navLabel || p.title.split('|')[0].trim()} at ${churchName}${
      cityState ? ` in ${cityState}` : ''
    }. Join us for worship, community, and next steps together.`.slice(0, 155);

    const nextMeta =
      aiUpdate?.metaDescription && aiUpdate.metaDescription.length >= 30
        ? aiUpdate.metaDescription
        : currentMeta.length >= 30
        ? currentMeta
        : fallbackMeta;

    const nextTitle =
      aiUpdate?.title && aiUpdate.title.length >= 5
        ? aiUpdate.title
        : p.title.includes(churchName)
        ? p.title
        : `${p.title} | ${churchName}`;

    if (nextMeta !== currentMeta || nextTitle !== p.title) {
      updatedPages.push({
        ...p,
        title: nextTitle.slice(0, 140),
        metaDescription: nextMeta.slice(0, 320),
        updatedAt: now,
      });
    }
  }

  const nextSeo = {
    ...(config.seo || { defaultTitle: churchName, defaultDescription: '' }),
    defaultTitle:
      typeof aiSeo?.defaultTitle === 'string' && aiSeo.defaultTitle.trim().length >= 5
        ? aiSeo.defaultTitle.trim().slice(0, 100)
        : config.seo?.defaultTitle?.trim() || `${churchName}${cityState ? ` | ${cityState}` : ''}`,
    defaultDescription:
      typeof aiSeo?.defaultDescription === 'string' && aiSeo.defaultDescription.trim().length >= 30
        ? aiSeo.defaultDescription.trim().slice(0, 240)
        : config.seo?.defaultDescription?.trim() ||
          `Welcome to ${churchName}${cityState ? ` in ${cityState}` : ''}. Find service times, watch sermons, explore upcoming events, and plan your visit.`,
    ...(bestOgImage ? { ogImageUrl: bestOgImage } : {}),
  };

  const nextConfig: ChurchSiteConfig = {
    ...config,
    seo: nextSeo,
    updatedAt: now,
  };

  return {
    config: nextConfig,
    updatedPages,
    summary: `Updated site-wide SEO defaults${bestOgImage ? ' + social preview image' : ''} and optimized metadata across ${updatedPages.length} page${updatedPages.length === 1 ? '' : 's'}.`,
    usedFallback,
  };
}

/**
 * Generates and enables a warm, valid site-wide announcement bar.
 */
async function executeAnnouncementBarTask(params: {
  config: ChurchSiteConfig;
  pages: SitePage[];
  churchName: string;
  prompt: string;
}): Promise<{ config: ChurchSiteConfig; summary: string; usedFallback: boolean }> {
  const { config, pages, churchName, prompt } = params;
  const enabledPages = pages.filter(p => p.id === 'home' || p.slug === '/' || p.enabled !== false);
  const enabledSlugs = new Set(enabledPages.map(p => normalizePageSlug(p.slug)));
  const fallbackHref = enabledSlugs.has('/visit')
    ? '/visit'
    : enabledSlugs.has('/events')
    ? '/events'
    : '/';

  const firstService = config.churchInfo?.serviceTimes?.[0];
  let usedFallback = false;
  let barData = {
    enabled: true,
    message: firstService
      ? `Join us ${firstService.day} at ${firstService.time} — Everyone is welcome at ${churchName}!`
      : `Join us this Sunday at ${churchName} — we’d love to welcome your family!`,
    ctaLabel: fallbackHref === '/visit' ? 'Plan a Visit' : fallbackHref === '/events' ? 'See Events' : 'Learn More',
    ctaHref: fallbackHref,
    style: 'brand' as 'brand' | 'info' | 'warm' | 'urgent',
    dismissible: true,
  };

  try {
    const res = await generateGeminiContent({
      model: 'gemini-2.5-flash',
      systemInstruction:
        'Write a crisp, welcoming 1-line church website announcement bar (<= 110 chars). Pick ctaHref strictly from AVAILABLE_SLUGS. Return STRICT JSON only.',
      prompt: `CHURCH: ${churchName}
SERVICE TIMES: ${JSON.stringify(config.churchInfo?.serviceTimes || [])}
AVAILABLE_SLUGS: ${JSON.stringify(Array.from(enabledSlugs))}
REQUEST: ${prompt}
Return STRICT JSON: { "message": "...", "ctaLabel": "...", "ctaHref": "/...", "style": "brand"|"info"|"warm"|"urgent" }`,
      config: { responseMimeType: 'application/json', temperature: 0.35 },
    });
    const parsed = extractSafeJson(res.text);
    const chosenHref = normalizeInternalNavHref(parsed?.ctaHref);
    if (typeof parsed?.message === 'string' && parsed.message.trim().length >= 8) {
      barData = {
        enabled: true,
        message: parsed.message.trim().slice(0, 180),
        ctaLabel: String(parsed.ctaLabel || barData.ctaLabel).trim().slice(0, 32),
        ctaHref: chosenHref && enabledSlugs.has(chosenHref) ? chosenHref : fallbackHref,
        style:
          parsed.style === 'info' || parsed.style === 'warm' || parsed.style === 'urgent'
            ? parsed.style
            : 'brand',
        dismissible: true,
      };
    }
  } catch {
    usedFallback = true;
  }

  const normalized = normalizeAnnouncementBar(barData);
  const now = new Date().toISOString();
  return {
    config: {
      ...config,
      announcementBar: normalized,
      updatedAt: now,
    },
    summary: `Enabled top Announcement Bar: "${normalized.message}"`,
    usedFallback,
  };
}

/**
 * Configures and enables the Floating Welcome Widget using real church forms & pages.
 */
function executeFloatingWidgetTask(params: {
  config: ChurchSiteConfig;
  pages: SitePage[];
  tools: BoundBarnabasToolsInventory;
}): { config: ChurchSiteConfig; summary: string } {
  const { config, pages, tools } = params;
  const enabledPages = pages.filter(p => p.id === 'home' || p.slug === '/' || p.enabled !== false);
  const enabledSlugs = new Set(enabledPages.map(p => normalizePageSlug(p.slug)));

  const candidateLinks: Array<{ label: string; href: string; description: string }> = [
    { label: 'Plan a Visit', href: '/visit', description: 'Service times, directions & what to expect' },
    { label: 'Sunday Hub', href: '/sunday', description: 'Bulletin, sermon notes & livestream' },
    { label: 'Watch Sermons', href: '/sermons', description: 'Catch up on recent Sunday messages' },
    { label: 'Upcoming Events', href: '/events', description: 'See what is coming up next' },
    { label: 'Prayer Request', href: '/prayer', description: 'Share how our church can pray for you' },
    { label: 'Contact Us', href: '/contact', description: 'Reach out to our pastoral team' },
  ];

  const quickLinks = candidateLinks.filter(l => enabledSlugs.has(l.href)).slice(0, 4);
  const fallbackHref = enabledSlugs.has('/visit')
    ? '/visit'
    : enabledSlugs.has('/contact')
    ? '/contact'
    : '/';

  const now = new Date().toISOString();
  const nextWidget = {
    ...(config.floatingWidget || {}),
    enabled: true,
    mode: config.floatingWidget?.mode || ('text' as const),
    label: config.floatingWidget?.label?.trim() || 'New Here?',
    hoverLabel: 'Plan Your Visit',
    position: config.floatingWidget?.position || ('right' as const),
    ...(tools.planVisitFormId ? { formId: tools.planVisitFormId } : {}),
    fallbackHref,
    ...(quickLinks.length > 0 ? { quickLinks } : {}),
  };

  return {
    config: {
      ...config,
      floatingWidget: nextWidget,
      updatedAt: now,
    },
    summary: `Enabled Floating "${nextWidget.label}" Welcome Widget${
      tools.planVisitFormId ? ' connected to your visitor form' : ''
    }${quickLinks.length > 0 ? ` with ${quickLinks.length} quick links` : ''}.`,
  };
}

/**
 * Cleans broken internal links from navigation/footer and ensures key enabled pages are reachable.
 */
function executeOptimizeNavigationTask(params: {
  config: ChurchSiteConfig;
  pages: SitePage[];
}): { config: ChurchSiteConfig; summary: string } {
  const { config, pages } = params;
  const enabledPages = pages.filter(p => p.id === 'home' || p.slug === '/' || p.enabled !== false);
  const enabledSlugs = new Set(enabledPages.map(p => normalizePageSlug(p.slug)));
  const isValidHref = (href?: string, isExternal?: boolean): boolean => {
    if (isExternal) return true;
    const norm = normalizeInternalNavHref(href);
    if (!norm) return true; // external / anchor / mailto / tel
    return enabledSlugs.has(norm) || isDynamicBuiltInSlug(norm);
  };

  let removedCount = 0;
  let nextNav: SiteNavItem[] = (config.navigation || [])
    .map(item => {
      const nextChildren = Array.isArray(item.children)
        ? item.children.filter(ch => {
            const ok = isValidHref(ch.href, ch.isExternal);
            if (!ok) removedCount++;
            return ok;
          })
        : undefined;
      return { ...item, ...(nextChildren ? { children: nextChildren } : {}) };
    })
    .filter(item => {
      if (item.isFolder || (Array.isArray(item.children) && item.children.length > 0)) return true;
      const ok = isValidHref(item.href, item.isExternal);
      if (!ok) removedCount++;
      return ok;
    });

  // Surface unlinked enabled pages (up to 7 non-CTA nav items so header stays tidy)
  let addedCount = 0;
  for (const p of enabledPages) {
    if (p.id === 'home' || normalizePageSlug(p.slug) === '/' || p.managedSource) continue;
    const regularCount = nextNav.filter(n => !n.isCta).length;
    if (regularCount >= 7) break;
    if (!isPageInNavigation(nextNav, p.slug)) {
      nextNav = setPageInNavigation(nextNav, p, true, enabledPages);
      addedCount++;
    }
  }

  let nextFooter: SiteFooterColumn[] | undefined = Array.isArray(config.footerColumns)
    ? config.footerColumns
        .map(col => ({
          ...col,
          links: (col.links || []).filter(l => {
            const ok = isValidHref(l.href, l.isExternal);
            if (!ok) removedCount++;
            return ok;
          }),
        }))
        .filter(col => col.links.length > 0)
    : undefined;

  nextNav = sanitizeSiteNavigation(nextNav);
  if (nextFooter) nextFooter = sanitizeFooterColumns(nextFooter);

  const now = new Date().toISOString();
  const parts: string[] = [];
  if (removedCount > 0) parts.push(`removed ${removedCount} broken internal link${removedCount === 1 ? '' : 's'}`);
  if (addedCount > 0) parts.push(`added ${addedCount} unlinked page${addedCount === 1 ? '' : 's'} to top navigation`);
  if (parts.length === 0) parts.push('verified navigation & footer structure');

  return {
    config: {
      ...config,
      navigation: nextNav,
      ...(nextFooter ? { footerColumns: nextFooter } : {}),
      updatedAt: now,
    },
    summary: `Optimized site navigation: ${parts.join(' and ')}.`,
  };
}

/**
 * Main "Tell AI to Build" orchestrator: plans tasks from selected recommendations
 * and/or a natural-language user command, executes every change safely against
 * working config & pages, and returns everything needed to persist and live-update Studio.
 */
export async function planAndBuildReviewChanges(params: {
  churchId: string;
  config: ChurchSiteConfig;
  pages: SitePage[];
  tools: BoundBarnabasToolsInventory;
  sermons: SiteSermon[];
  playlists: SiteYoutubePlaylist[];
  review?: SiteReviewReport | null;
  recommendationIds?: string[];
  instruction?: string;
  history?: Array<{ role: 'user' | 'assistant'; text: string }>;
}): Promise<{
  result: SiteReviewBuildResult;
  mutatedConfig: ChurchSiteConfig;
  mutatedPageIds: Set<string>;
  updatedPagesList: SitePage[];
  updatedReview: SiteReviewReport | null;
}> {
  const {
    churchId,
    config,
    pages,
    tools,
    sermons,
    playlists,
    review = null,
    recommendationIds = [],
    instruction = '',
    history = [],
  } = params;

  const { tasks, usedFallback: plannerFallback } = await planBuildTasks({
    recommendationIds,
    instruction,
    review,
    pages,
    history,
  });

  if (tasks.length === 0) {
    throw new Error('Tell me which recommendation, page, feature, or improvement you want to build.');
  }

  let workingConfig: ChurchSiteConfig = JSON.parse(JSON.stringify(config));
  let workingPages: SitePage[] = JSON.parse(JSON.stringify(pages));
  const mutatedPageIds = new Set<string>();
  const changes: SiteReviewBuildChange[] = [];
  const builtRecommendationIds = new Set<string>();
  let anyFallback = plannerFallback;
  let focusPageId: string | undefined;
  let focusBlockId: string | undefined;
  const now = new Date().toISOString();
  const churchName = workingConfig.brand?.churchName || tools.churchNameFromDb || 'Our Church';

  for (const task of tasks) {
    if (task.actionType === 'create_page') {
      const built = await generateAiTenantPage({
        churchId,
        prompt: task.prompt,
        requestedTitle: task.requestedTitle,
        requestedSlug: task.requestedSlug,
        preferredWidgets: task.preferredWidgets,
        allowExistingSlug: false,
        config: workingConfig,
        existingPages: workingPages,
        tools,
        sermons,
        playlists,
      });
      if (built.usedFallback) anyFallback = true;

      // Ensure unique page ID
      const usedIds = new Set(workingPages.map(p => p.id));
      let pageId = built.page.id;
      if (usedIds.has(pageId)) {
        pageId = `${pageId}_${crypto.randomBytes(2).toString('hex')}`;
      }

      const newPage: SitePage = {
        ...built.page,
        id: pageId,
        navLabel: task.requestedNavLabel || built.page.navLabel,
        showInNav: task.showInNav !== false,
        navOrder: 18 + workingPages.length,
        updatedAt: now,
      };
      newPage.draftBlocks = sanitizeNewBlockInternalLinks(newPage.draftBlocks, [...workingPages, newPage]);

      workingPages.push(newPage);
      mutatedPageIds.add(newPage.id);

      if (newPage.showInNav) {
        workingConfig = {
          ...workingConfig,
          navigation: setPageInNavigation(workingConfig.navigation, newPage, true, workingPages),
          updatedAt: now,
        };
      }

      focusPageId = newPage.id;
      focusBlockId = newPage.draftBlocks[0]?.id;
      if (task.recommendationId) builtRecommendationIds.add(task.recommendationId);

      changes.push({
        id: `chg_${crypto.randomBytes(3).toString('hex')}`,
        recommendationId: task.recommendationId,
        actionType: 'create_page',
        title: `Created "${newPage.navLabel || newPage.title}" (${newPage.slug})`,
        summary: built.summary,
        pageId: newPage.id,
        pageSlug: newPage.slug,
        pageTitle: newPage.navLabel || newPage.title,
        blockId: newPage.draftBlocks[0]?.id,
        toolsBound: built.toolsBound,
      });
      continue;
    }

    if (task.actionType === 'add_section') {
      const targetIdx = workingPages.findIndex(p => p.id === task.targetPageId);
      const resolvedIdx =
        targetIdx >= 0
          ? targetIdx
          : workingPages.findIndex(p => p.id === 'home' || normalizePageSlug(p.slug) === '/');
      if (resolvedIdx < 0) continue;

      const targetPage = workingPages[resolvedIdx];
      let newBlocks: SiteBlock[] = [];
      let toolsBound: string[] = [];
      let buildSummary = '';

      // If task specifies exact native tool widget(s) and simple intent, build & optionally polish with Gemini
      const requestedToolTypes = (task.preferredWidgets || []).filter(w =>
        w.startsWith('tool_')
      ) as NativeToolBlockType[];

      if (requestedToolTypes.length > 0 && requestedToolTypes.length <= 2) {
        // Generate via AI page builder focused on just the requested section(s) so copy is custom-tailored,
        // and filter out unwanted hero wrappers when adding to an existing page
        const built = await generateAiTenantPage({
          churchId,
          prompt: `Generate ONLY the requested section(s) (1 to 2 blocks max, NO full-page hero header unless explicitly requested) to insert onto the existing "${targetPage.navLabel || targetPage.title}" page:\n${task.prompt}`,
          preferredWidgets: requestedToolTypes,
          allowExistingSlug: true,
          config: workingConfig,
          existingPages: workingPages,
          tools,
          sermons,
          playlists,
        });
        if (built.usedFallback) anyFallback = true;

        const matchingBlocks = built.page.draftBlocks.filter(
          b =>
            requestedToolTypes.includes(b.type as NativeToolBlockType) ||
            (b.type !== 'hero' && built.page.draftBlocks.length <= 2)
        );
        newBlocks =
          matchingBlocks.length > 0
            ? matchingBlocks.slice(0, 2)
            : requestedToolTypes.map(wt =>
                buildBoundNativeToolBlock({
                  type: wt,
                  tools,
                  churchInfo: workingConfig.churchInfo,
                  sermons,
                  playlists,
                })
              );
        toolsBound = Array.from(
          new Set(
            newBlocks
              .filter(b => b.type.startsWith('tool_'))
              .map(b => WIDGET_FRIENDLY_NAMES[b.type as NativeToolBlockType] || b.type)
          )
        );
        buildSummary = `Added ${newBlocks
          .map(b => b.heading || WIDGET_FRIENDLY_NAMES[b.type as NativeToolBlockType] || b.type.replace(/_/g, ' '))
          .join(' + ')} to "${targetPage.navLabel || targetPage.title}".`;
      } else {
        const built = await generateAiTenantPage({
          churchId,
          prompt: `Generate ONLY 1 to 2 focused sections (NO duplicate page hero unless asked) to add to the existing "${targetPage.navLabel || targetPage.title}" page:\n${task.prompt}`,
          preferredWidgets: task.preferredWidgets,
          allowExistingSlug: true,
          config: workingConfig,
          existingPages: workingPages,
          tools,
          sermons,
          playlists,
        });
        if (built.usedFallback) anyFallback = true;
        const filtered = built.page.draftBlocks.filter(b => b.type !== 'hero');
        newBlocks = (filtered.length > 0 ? filtered : built.page.draftBlocks).slice(0, 2);
        toolsBound = built.toolsBound;
        buildSummary = `Added ${newBlocks.length} new section${newBlocks.length === 1 ? '' : 's'} to "${targetPage.navLabel || targetPage.title}".`;
      }

      newBlocks = sanitizeNewBlockInternalLinks(newBlocks, workingPages);
      const existingBlocks = Array.isArray(targetPage.draftBlocks) ? [...targetPage.draftBlocks] : [];
      const heroIndex = existingBlocks.findIndex(b => b.type === 'hero');
      let insertAt = existingBlocks.length;
      if (task.position === 'top') insertAt = 0;
      else if (task.position === 'after_hero' && heroIndex >= 0) insertAt = heroIndex + 1;

      existingBlocks.splice(insertAt, 0, ...newBlocks);
      const updatedPage: SitePage = {
        ...targetPage,
        draftBlocks: sanitizeSiteBlocks(existingBlocks),
        updatedAt: now,
      };
      workingPages[resolvedIdx] = updatedPage;
      mutatedPageIds.add(updatedPage.id);

      focusPageId = updatedPage.id;
      focusBlockId = newBlocks[0]?.id;
      if (task.recommendationId) builtRecommendationIds.add(task.recommendationId);

      changes.push({
        id: `chg_${crypto.randomBytes(3).toString('hex')}`,
        recommendationId: task.recommendationId,
        actionType: 'add_section',
        title: `Updated "${updatedPage.navLabel || updatedPage.title}" (${updatedPage.slug})`,
        summary: buildSummary,
        pageId: updatedPage.id,
        pageSlug: updatedPage.slug,
        pageTitle: updatedPage.navLabel || updatedPage.title,
        blockId: newBlocks[0]?.id,
        toolsBound,
      });
      continue;
    }

    if (task.actionType === 'improve_page') {
      const targetIdx = workingPages.findIndex(p => p.id === task.targetPageId);
      const resolvedIdx =
        targetIdx >= 0
          ? targetIdx
          : workingPages.findIndex(p => p.id === 'home' || normalizePageSlug(p.slug) === '/');
      if (resolvedIdx < 0) continue;

      const targetPage = workingPages[resolvedIdx];
      const improved = await improveExistingPageBlocks({
        page: targetPage,
        prompt: task.prompt,
        churchName,
        config: workingConfig,
        tools,
        sermons,
        playlists,
      });
      if (improved.usedFallback) anyFallback = true;

      const updatedPage: SitePage = {
        ...targetPage,
        draftBlocks: improved.blocks,
        updatedAt: now,
      };
      workingPages[resolvedIdx] = updatedPage;
      mutatedPageIds.add(updatedPage.id);

      focusPageId = updatedPage.id;
      focusBlockId = improved.firstTouchedBlockId;
      if (task.recommendationId) builtRecommendationIds.add(task.recommendationId);

      changes.push({
        id: `chg_${crypto.randomBytes(3).toString('hex')}`,
        recommendationId: task.recommendationId,
        actionType: 'improve_page',
        title: `Improved "${updatedPage.navLabel || updatedPage.title}" (${updatedPage.slug})`,
        summary: improved.summary,
        pageId: updatedPage.id,
        pageSlug: updatedPage.slug,
        pageTitle: updatedPage.navLabel || updatedPage.title,
        blockId: improved.firstTouchedBlockId,
      });
      continue;
    }

    if (task.actionType === 'configure_announcement_bar') {
      const applied = await executeAnnouncementBarTask({
        config: workingConfig,
        pages: workingPages,
        churchName,
        prompt: task.prompt,
      });
      if (applied.usedFallback) anyFallback = true;
      workingConfig = applied.config;
      if (task.recommendationId) builtRecommendationIds.add(task.recommendationId);
      changes.push({
        id: `chg_${crypto.randomBytes(3).toString('hex')}`,
        recommendationId: task.recommendationId,
        actionType: 'configure_announcement_bar',
        title: 'Configured Site Announcement Bar',
        summary: applied.summary,
      });
      continue;
    }

    if (task.actionType === 'configure_floating_widget') {
      const applied = executeFloatingWidgetTask({
        config: workingConfig,
        pages: workingPages,
        tools,
      });
      workingConfig = applied.config;
      if (task.recommendationId) builtRecommendationIds.add(task.recommendationId);
      changes.push({
        id: `chg_${crypto.randomBytes(3).toString('hex')}`,
        recommendationId: task.recommendationId,
        actionType: 'configure_floating_widget',
        title: 'Enabled Floating Welcome Widget',
        summary: applied.summary,
      });
      continue;
    }

    if (task.actionType === 'fix_seo') {
      const applied = await executeFixSeoTask({
        config: workingConfig,
        pages: workingPages,
        churchName,
        prompt: task.prompt,
      });
      if (applied.usedFallback) anyFallback = true;
      workingConfig = applied.config;
      const updatedById = new Map(applied.updatedPages.map(p => [p.id, p]));
      workingPages = workingPages.map(p => {
        const next = updatedById.get(p.id);
        if (next) {
          mutatedPageIds.add(p.id);
          return next;
        }
        return p;
      });
      if (task.recommendationId) builtRecommendationIds.add(task.recommendationId);
      changes.push({
        id: `chg_${crypto.randomBytes(3).toString('hex')}`,
        recommendationId: task.recommendationId,
        actionType: 'fix_seo',
        title: 'Optimized Website SEO & Metadata',
        summary: applied.summary,
      });
      continue;
    }

    if (task.actionType === 'optimize_navigation') {
      const applied = executeOptimizeNavigationTask({
        config: workingConfig,
        pages: workingPages,
      });
      workingConfig = applied.config;
      if (task.recommendationId) builtRecommendationIds.add(task.recommendationId);
      changes.push({
        id: `chg_${crypto.randomBytes(3).toString('hex')}`,
        recommendationId: task.recommendationId,
        actionType: 'optimize_navigation',
        title: 'Optimized Navigation & Footer Links',
        summary: applied.summary,
      });
    }
  }

  // Bump draftVersion so Studio knows there are new unpublished changes
  workingConfig = {
    ...workingConfig,
    draftVersion: (workingConfig.draftVersion || 1) + 1,
    updatedAt: now,
  };

  // Mark built recommendations on the review report
  let updatedReview: SiteReviewReport | null = review ? JSON.parse(JSON.stringify(review)) : null;
  if (updatedReview && changes.length > 0) {
    const changeByRecId = new Map(
      changes.filter(c => c.recommendationId).map(c => [c.recommendationId!, c])
    );
    updatedReview.recommendations = updatedReview.recommendations.map(rec => {
      const matchedChange =
        changeByRecId.get(rec.id) ||
        // Also mark matching singleton recommendations (SEO / floating widget / announcement bar / nav) built
        changes.find(
          c =>
            !c.recommendationId &&
            c.actionType === rec.actionType &&
            (c.actionType === 'fix_seo' ||
              c.actionType === 'configure_floating_widget' ||
              c.actionType === 'configure_announcement_bar' ||
              c.actionType === 'optimize_navigation')
        );
      if (!matchedChange) return rec;
      builtRecommendationIds.add(rec.id);
      return {
        ...rec,
        builtAt: now,
        builtSummary: matchedChange.summary,
        ...(matchedChange.pageId ? { builtPageId: matchedChange.pageId } : {}),
        ...(matchedChange.blockId ? { builtBlockId: matchedChange.blockId } : {}),
      };
    });
  }

  const summary =
    changes.length === 1
      ? changes[0].summary
      : `Built ${changes.length} updates across your website draft: ${changes.map(c => c.title).join('; ')}.`;

  const result: SiteReviewBuildResult = {
    summary,
    changes,
    builtRecommendationIds: Array.from(builtRecommendationIds),
    config: workingConfig,
    pages: workingPages,
    review: updatedReview,
    ...(focusPageId ? { focusPageId } : {}),
    ...(focusBlockId ? { focusBlockId } : {}),
    usedFallback: anyFallback,
  };

  return {
    result,
    mutatedConfig: workingConfig,
    mutatedPageIds,
    updatedPagesList: workingPages,
    updatedReview,
  };
}
