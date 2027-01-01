/**
 * Pure page-name & URL-slug validation, reference counting, and atomic
 * cross-site reconciliation shared by the Website Studio UI and Site Builder API.
 */
import { normalizePageSlug } from './siteValidation';
import type {
  ChurchSiteConfig,
  SiteBlock,
  SitePage,
  SiteRedirectRule,
} from '../types/siteBuilder';

export const MAX_PAGE_NAV_LABEL_LENGTH = 40;
export const MAX_PAGE_TITLE_LENGTH = 140;
export const MAX_PAGE_META_DESCRIPTION_LENGTH = 320;
export const MAX_PAGE_SLUG_LENGTH = 120;

const RESERVED_EXACT_PATHS = new Set([
  '/healthz',
  '/robots.txt',
  '/sitemap.xml',
  '/favicon.ico',
  '/s',
  '/api',
]);

const RESERVED_PREFIXES = ['/s/', '/api/'];

export function isHomeSitePage(page?: Pick<SitePage, 'id' | 'slug'> | null): boolean {
  if (!page) return false;
  return page.id === 'home' || normalizePageSlug(page.slug) === '/';
}

/**
 * Cleans a user-typed slug into a canonical lowercase path (e.g. "Youth Ministry/" -> "/youth-ministry").
 * Preserves multi-segment paths like "/ministries/youth" while collapsing repeated dashes/slashes.
 */
export function sanitizeEditablePageSlug(raw: string): string {
  const stripped = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\/[^/]+/i, '')
    .replace(/[?#].*$/, '');

  if (!stripped || stripped === '/') return '/';

  const segments = stripped
    .split('/')
    .map(seg =>
      seg
        .trim()
        .replace(/[^a-z0-9_-]+/g, '-')
        .replace(/-+/g, '-')
        .replace(/^-+|-+$/g, '')
    )
    .filter(Boolean);

  if (segments.length === 0) return '/';
  return `/${segments.join('/')}`;
}

/**
 * Generates a clean URL slug from a page display name (e.g. "Kids & Youth" -> "/kids-youth").
 */
export function slugifyPageName(name: string): string {
  const cleaned = sanitizeEditablePageSlug(String(name || '').replace(/\//g, ' '));
  return cleaned === '/' ? '' : cleaned;
}

export type SlugValidationResult =
  | { ok: true; slug: string; error?: undefined }
  | { ok: false; slug?: undefined; normalized: string; error: string };

/**
 * Validates an edited slug for a given page against reserved system paths,
 * Home root rules, length constraints, and uniqueness across all pages.
 */
export function validateEditablePageSlug(
  rawSlug: string,
  page: Pick<SitePage, 'id' | 'slug'>,
  allPages: Array<Pick<SitePage, 'id' | 'slug' | 'title' | 'navLabel'>>
): SlugValidationResult {
  if (isHomeSitePage(page)) {
    return { ok: true, slug: '/' };
  }

  const trimmed = String(rawSlug || '').trim();
  if (!trimmed) {
    return {
      ok: false,
      normalized: '',
      error: 'Enter a URL slug (for example, /about-us or /ministries/youth).',
    };
  }

  const rawPath = trimmed
    .toLowerCase()
    .replace(/^https?:\/\/[^/]+/i, '')
    .replace(/[?#].*$/, '')
    .replace(/\/+/g, '/')
    .replace(/\/$/, '');
  const rawCanonical = rawPath.startsWith('/') ? rawPath : `/${rawPath}`;

  if (
    RESERVED_EXACT_PATHS.has(rawCanonical) ||
    RESERVED_PREFIXES.some(prefix => rawCanonical.startsWith(prefix))
  ) {
    return {
      ok: false,
      normalized: rawCanonical,
      error: `"${rawCanonical}" is reserved by the website system. Choose a different URL slug.`,
    };
  }

  const normalized = sanitizeEditablePageSlug(trimmed);

  if (normalized === '/' || normalizePageSlug(normalized) === '/') {
    return {
      ok: false,
      normalized,
      error: 'The "/" and "/home" URLs are reserved for the Home page.',
    };
  }

  if (
    RESERVED_EXACT_PATHS.has(normalized) ||
    RESERVED_PREFIXES.some(prefix => normalized.startsWith(prefix))
  ) {
    return {
      ok: false,
      normalized,
      error: `"${normalized}" is reserved by the website system. Choose a different URL slug.`,
    };
  }

  if (normalized.length > MAX_PAGE_SLUG_LENGTH) {
    return {
      ok: false,
      normalized,
      error: `URL slug must be ${MAX_PAGE_SLUG_LENGTH} characters or fewer.`,
    };
  }

  const conflict = allPages.find(
    other => other.id !== page.id && normalizePageSlug(other.slug) === normalized
  );
  if (conflict) {
    const conflictName = conflict.navLabel || conflict.title || conflict.id;
    return {
      ok: false,
      normalized,
      error: `Another page ("${conflictName}") already uses ${normalized}.`,
    };
  }

  return { ok: true, slug: normalized };
}

/**
 * Splits an internal href like "/visit?campus=north#times" into normalized path + preserved suffix.
 * Returns null for external URLs, mailto/tel links, or pure "#anchor" links.
 */
function splitInternalHref(rawHref: unknown): { path: string; suffix: string } | null {
  if (typeof rawHref !== 'string') return null;
  const trimmed = rawHref.trim();
  if (!trimmed || trimmed.startsWith('#')) return null;
  if (/^(https?:\/\/|mailto:|tel:|javascript:)/i.test(trimmed)) return null;
  if (!trimmed.startsWith('/')) return null;

  const match = trimmed.match(/^([^?#]*)([?#].*)?$/);
  if (!match) return null;
  const rawPath = match[1] || '/';
  const suffix = match[2] || '';
  const cleanPath = rawPath === '/' ? '/' : rawPath.replace(/\/+$/, '').toLowerCase() || '/';
  return { path: cleanPath, suffix };
}

/**
 * Rewrites an internal href when its path matches `oldSlug`, preserving any `?query` or `#hash`.
 */
export function rewriteInternalPageHref(
  rawHref: unknown,
  oldSlug: string,
  newSlug: string
): { value: string; changed: boolean } {
  const original = typeof rawHref === 'string' ? rawHref : '';
  const parsed = splitInternalHref(rawHref);
  if (!parsed) return { value: original, changed: false };

  const normalizedOld = normalizePageSlug(oldSlug);
  const normalizedNew = normalizePageSlug(newSlug);
  if (normalizedOld === normalizedNew) return { value: original, changed: false };

  if (parsed.path === normalizedOld) {
    return { value: `${normalizedNew}${parsed.suffix}`, changed: true };
  }
  return { value: original, changed: false };
}

/**
 * Returns true if a nav/footer label appears to be auto-derived from the page's previous name/title
 * (so renaming the page updates matching menu labels without overwriting custom menu wording).
 */
export function doesMenuLabelMatchPageName(
  currentLabel: string | undefined,
  page: Pick<SitePage, 'title' | 'navLabel'>
): boolean {
  const cleanCurrent = String(currentLabel || '').trim().toLowerCase();
  if (!cleanCurrent) return false;

  const candidates = new Set<string>();
  const nav = String(page.navLabel || '').trim().toLowerCase();
  const fullTitle = String(page.title || '').trim().toLowerCase();
  const shortTitle = fullTitle.split('|')[0].trim();

  if (nav) candidates.add(nav);
  if (fullTitle) candidates.add(fullTitle);
  if (shortTitle) candidates.add(shortTitle);

  return candidates.has(cleanCurrent);
}

/**
 * Rewrites every internal href field inside a single SiteBlock when a page slug changes.
 */
function rewriteBlockInternalHrefs(
  block: SiteBlock,
  oldSlug: string,
  newSlug: string
): { block: SiteBlock; replacements: number } {
  if (!block || !block.data || typeof block.data !== 'object') {
    return { block, replacements: 0 };
  }

  let replacements = 0;
  const d: Record<string, any> = { ...block.data };

  const rewriteNestedObjHref = (key: string) => {
    const obj = d[key];
    if (!obj || typeof obj !== 'object' || typeof obj.href !== 'string') return;
    const res = rewriteInternalPageHref(obj.href, oldSlug, newSlug);
    if (res.changed) {
      d[key] = { ...obj, href: res.value };
      replacements += 1;
    }
  };

  const rewriteStringField = (key: string) => {
    if (typeof d[key] !== 'string') return;
    const res = rewriteInternalPageHref(d[key], oldSlug, newSlug);
    if (res.changed) {
      d[key] = res.value;
      replacements += 1;
    }
  };

  const rewriteArrayField = (arrayKey: string, hrefKey: string) => {
    if (!Array.isArray(d[arrayKey])) return;
    let arrayChanged = false;
    const nextArr = d[arrayKey].map((entry: any) => {
      if (!entry || typeof entry !== 'object' || typeof entry[hrefKey] !== 'string') return entry;
      const res = rewriteInternalPageHref(entry[hrefKey], oldSlug, newSlug);
      if (!res.changed) return entry;
      arrayChanged = true;
      replacements += 1;
      return { ...entry, [hrefKey]: res.value };
    });
    if (arrayChanged) d[arrayKey] = nextArr;
  };

  rewriteNestedObjHref('primaryCta');
  rewriteNestedObjHref('secondaryCta');
  rewriteNestedObjHref('cta');
  rewriteNestedObjHref('sectionCta');

  rewriteStringField('viewAllHref');
  rewriteStringField('ctaHref');
  rewriteStringField('secondaryCtaHref');
  rewriteStringField('givingUrl');
  rewriteStringField('givingButtonUrl');
  rewriteStringField('offlineHref');
  rewriteStringField('offlineCtaHref');
  rewriteStringField('actionCtaHref');
  rewriteStringField('planVisitUrl');

  rewriteArrayField('steps', 'ctaHref');
  rewriteArrayField('items', 'ctaHref');
  rewriteArrayField('buttons', 'href');
  rewriteArrayField('customButtons', 'href');

  if (replacements === 0) return { block, replacements: 0 };
  return { block: { ...block, data: d }, replacements };
}

export interface PageReferenceSummary {
  matchingNavLabels: number;
  matchingFooterLabels: number;
  navHrefCount: number;
  footerHrefCount: number;
  widgetAndBannerHrefCount: number;
  blockHrefCount: number;
  blockPagesAffected: number;
  totalInternalHrefCount: number;
}

/**
 * Counts all references to `page` across top navigation, footer columns,
 * floating welcome widget, announcement bar, and every page's draft blocks.
 */
export function countPageReferences(
  config: ChurchSiteConfig | null | undefined,
  pages: SitePage[],
  page: SitePage
): PageReferenceSummary {
  const targetSlug = normalizePageSlug(page.slug);
  const probeSlug = targetSlug === '/__probe__' ? '/__probe_alt__' : '/__probe__';

  let matchingNavLabels = 0;
  let matchingFooterLabels = 0;
  let navHrefCount = 0;
  let footerHrefCount = 0;
  let widgetAndBannerHrefCount = 0;
  let blockHrefCount = 0;
  let blockPagesAffected = 0;

  for (const item of config?.navigation || []) {
    if (!item.isExternal && rewriteInternalPageHref(item.href, targetSlug, probeSlug).changed) {
      navHrefCount += 1;
      if (doesMenuLabelMatchPageName(item.label, page)) matchingNavLabels += 1;
    }
    for (const child of item.children || []) {
      if (!child.isExternal && rewriteInternalPageHref(child.href, targetSlug, probeSlug).changed) {
        navHrefCount += 1;
        if (doesMenuLabelMatchPageName(child.label, page)) matchingNavLabels += 1;
      }
    }
  }

  for (const col of config?.footerColumns || []) {
    for (const link of col.links || []) {
      if (!link.isExternal && rewriteInternalPageHref(link.href, targetSlug, probeSlug).changed) {
        footerHrefCount += 1;
        if (doesMenuLabelMatchPageName(link.label, page)) matchingFooterLabels += 1;
      }
    }
  }

  if (
    config?.floatingWidget?.fallbackHref &&
    rewriteInternalPageHref(config.floatingWidget.fallbackHref, targetSlug, probeSlug).changed
  ) {
    widgetAndBannerHrefCount += 1;
  }
  for (const q of config?.floatingWidget?.quickLinks || []) {
    if (rewriteInternalPageHref(q.href, targetSlug, probeSlug).changed) {
      widgetAndBannerHrefCount += 1;
    }
  }
  if (
    config?.announcementBar?.ctaHref &&
    rewriteInternalPageHref(config.announcementBar.ctaHref, targetSlug, probeSlug).changed
  ) {
    widgetAndBannerHrefCount += 1;
  }

  for (const p of pages) {
    let pageMatches = 0;
    for (const blk of p.draftBlocks || []) {
      const { replacements } = rewriteBlockInternalHrefs(blk, targetSlug, probeSlug);
      pageMatches += replacements;
    }
    if (pageMatches > 0) {
      blockHrefCount += pageMatches;
      blockPagesAffected += 1;
    }
  }

  return {
    matchingNavLabels,
    matchingFooterLabels,
    navHrefCount,
    footerHrefCount,
    widgetAndBannerHrefCount,
    blockHrefCount,
    blockPagesAffected,
    totalInternalHrefCount:
      navHrefCount + footerHrefCount + widgetAndBannerHrefCount + blockHrefCount,
  };
}

export interface PageSettingsUpdateInput {
  navLabel: string;
  title?: string;
  slug?: string;
  metaDescription?: string;
  /** Rewrite matching internal links across menus, footer, widgets, and page blocks when slug changes (default true) */
  updateInternalLinks?: boolean;
  /** Update matching top-menu & footer labels when page name changes (default true) */
  updateMatchingNavLabels?: boolean;
  /** Create a 301 redirect from the old slug to the new slug (default true for non-Home pages) */
  createRedirect?: boolean;
}

export interface PageSettingsUpdateSummary {
  nameChanged: boolean;
  slugChanged: boolean;
  oldNavLabel: string;
  newNavLabel: string;
  oldSlug: string;
  newSlug: string;
  navItemsUpdated: number;
  footerLinksUpdated: number;
  blocksUpdated: number;
  pagesWithRewrittenLinks: number;
  redirectCreated: boolean;
}

export type ApplyPageSettingsResult =
  | {
      ok: true;
      config: ChurchSiteConfig;
      pages: SitePage[];
      updatedPage: SitePage;
      touchedPageIds: string[];
      summary: PageSettingsUpdateSummary;
      error?: undefined;
      field?: undefined;
    }
  | {
      ok: false;
      error: string;
      field?: 'navLabel' | 'title' | 'slug' | 'metaDescription';
      config?: undefined;
      pages?: undefined;
      updatedPage?: undefined;
      touchedPageIds?: undefined;
      summary?: undefined;
    };

/**
 * Atomically updates a page's display name (`navLabel`), SEO `title`, `metaDescription`,
 * and URL `slug`, while keeping navigation menus, footer links, section CTAs/blocks,
 * and 301 redirects cleanly reconciled without broken links or redirect loops.
 */
export function applyPageNameAndSlugUpdate(params: {
  config: ChurchSiteConfig;
  pages: SitePage[];
  pageId: string;
  input: PageSettingsUpdateInput;
  now?: string;
  redirectIdFactory?: () => string;
}): ApplyPageSettingsResult {
  const { config, pages, pageId, input } = params;
  const now = params.now || new Date().toISOString();
  const targetPage = pages.find(p => p.id === pageId);
  if (!targetPage) {
    return { ok: false, error: 'Page not found.' };
  }

  const cleanNavLabel = String(input.navLabel ?? '').trim().slice(0, MAX_PAGE_NAV_LABEL_LENGTH);
  if (!cleanNavLabel) {
    return {
      ok: false,
      field: 'navLabel',
      error: 'Enter a page name.',
    };
  }

  const cleanTitle =
    typeof input.title === 'string' && input.title.trim()
      ? input.title.trim().slice(0, MAX_PAGE_TITLE_LENGTH)
      : cleanNavLabel;

  const cleanMeta =
    typeof input.metaDescription === 'string'
      ? input.metaDescription.trim().slice(0, MAX_PAGE_META_DESCRIPTION_LENGTH)
      : targetPage.metaDescription || '';

  const isHome = isHomeSitePage(targetPage);
  const oldSlug = isHome ? '/' : normalizePageSlug(targetPage.slug);
  const requestedSlug = isHome ? '/' : input.slug !== undefined ? input.slug : oldSlug;

  const slugValidation = validateEditablePageSlug(requestedSlug, targetPage, pages);
  if (!slugValidation.ok) {
    return {
      ok: false,
      field: 'slug',
      error: slugValidation.error,
    };
  }

  const newSlug = slugValidation.slug;
  const oldNavLabel = String(targetPage.navLabel || targetPage.title || '').trim();
  const slugChanged = !isHome && newSlug !== oldSlug;
  const nameChanged = cleanNavLabel !== oldNavLabel;

  const shouldUpdateLinks = input.updateInternalLinks !== false;
  const shouldUpdateLabels = input.updateMatchingNavLabels !== false;
  const shouldCreateRedirect = input.createRedirect !== false;

  const touchedPageIds = new Set<string>([targetPage.id]);

  // 1. Update target page and rewrite internal links across all pages' draftBlocks when slug changes
  let blocksUpdated = 0;
  let pagesWithRewrittenLinks = 0;

  const nextPages: SitePage[] = pages.map(page => {
    let working: SitePage =
      page.id === targetPage.id
        ? {
            ...page,
            slug: newSlug,
            title: cleanTitle,
            navLabel: cleanNavLabel,
            metaDescription: cleanMeta,
            updatedAt: now,
          }
        : page;

    if (slugChanged && shouldUpdateLinks && Array.isArray(working.draftBlocks)) {
      let pageChangedBlocks = 0;
      const rewrittenBlocks = working.draftBlocks.map(blk => {
        const res = rewriteBlockInternalHrefs(blk, oldSlug, newSlug);
        if (res.replacements > 0) {
          pageChangedBlocks += 1;
        }
        return res.block;
      });
      if (pageChangedBlocks > 0) {
        blocksUpdated += pageChangedBlocks;
        pagesWithRewrittenLinks += 1;
        touchedPageIds.add(working.id);
        working = {
          ...working,
          draftBlocks: rewrittenBlocks,
          updatedAt: now,
        };
      }
    }

    return working;
  });

  // 2. Reconcile Top Navigation (both top-level items and nested dropdown children)
  let navItemsUpdated = 0;
  const nextNavigation = (config.navigation || []).map(item => {
    let nextItem = item;
    let itemChanged = false;

    if (!item.isExternal) {
      const hrefMatches = splitInternalHref(item.href)?.path === oldSlug;
      const rewritten = slugChanged && shouldUpdateLinks
        ? rewriteInternalPageHref(item.href, oldSlug, newSlug)
        : { value: item.href, changed: false };

      if (rewritten.changed) {
        nextItem = { ...nextItem, href: rewritten.value };
        itemChanged = true;
      }
      if (
        (hrefMatches || rewritten.changed) &&
        nameChanged &&
        shouldUpdateLabels &&
        doesMenuLabelMatchPageName(item.label, targetPage)
      ) {
        nextItem = { ...nextItem, label: cleanNavLabel };
        itemChanged = true;
      }
    }

    if (Array.isArray(nextItem.children) && nextItem.children.length > 0) {
      let anyChildChanged = false;
      const nextChildren = nextItem.children.map(child => {
        if (child.isExternal) return child;
        let nextChild = child;
        let childChanged = false;
        const childHrefMatches = splitInternalHref(child.href)?.path === oldSlug;
        const rewrittenChild = slugChanged && shouldUpdateLinks
          ? rewriteInternalPageHref(child.href, oldSlug, newSlug)
          : { value: child.href, changed: false };

        if (rewrittenChild.changed) {
          nextChild = { ...nextChild, href: rewrittenChild.value };
          childChanged = true;
        }
        if (
          (childHrefMatches || rewrittenChild.changed) &&
          nameChanged &&
          shouldUpdateLabels &&
          doesMenuLabelMatchPageName(child.label, targetPage)
        ) {
          nextChild = { ...nextChild, label: cleanNavLabel };
          childChanged = true;
        }
        if (childChanged) {
          anyChildChanged = true;
          navItemsUpdated += 1;
        }
        return nextChild;
      });
      if (anyChildChanged) {
        nextItem = { ...nextItem, children: nextChildren };
      }
    }

    if (itemChanged) {
      navItemsUpdated += 1;
    }
    return nextItem;
  });

  // 3. Reconcile Footer Columns
  let footerLinksUpdated = 0;
  const nextFooterColumns = Array.isArray(config.footerColumns)
    ? config.footerColumns.map(col => {
        let colChanged = false;
        const nextLinks = (col.links || []).map(link => {
          if (link.isExternal) return link;
          let nextLink = link;
          let linkChanged = false;
          const linkHrefMatches = splitInternalHref(link.href)?.path === oldSlug;
          const rewrittenLink = slugChanged && shouldUpdateLinks
            ? rewriteInternalPageHref(link.href, oldSlug, newSlug)
            : { value: link.href, changed: false };

          if (rewrittenLink.changed) {
            nextLink = { ...nextLink, href: rewrittenLink.value };
            linkChanged = true;
          }
          if (
            (linkHrefMatches || rewrittenLink.changed) &&
            nameChanged &&
            shouldUpdateLabels &&
            doesMenuLabelMatchPageName(link.label, targetPage)
          ) {
            nextLink = { ...nextLink, label: cleanNavLabel };
            linkChanged = true;
          }
          if (linkChanged) {
            colChanged = true;
            footerLinksUpdated += 1;
          }
          return nextLink;
        });
        return colChanged ? { ...col, links: nextLinks } : col;
      })
    : config.footerColumns;

  // 4. Reconcile Floating Welcome Widget & Announcement Bar
  let nextFloatingWidget = config.floatingWidget;
  if (nextFloatingWidget && (slugChanged || nameChanged)) {
    let widgetChanged = false;
    let nextFallbackHref = nextFloatingWidget.fallbackHref;
    if (slugChanged && shouldUpdateLinks && nextFallbackHref) {
      const res = rewriteInternalPageHref(nextFallbackHref, oldSlug, newSlug);
      if (res.changed) {
        nextFallbackHref = res.value;
        widgetChanged = true;
      }
    }

    let nextQuickLinks = nextFloatingWidget.quickLinks;
    if (Array.isArray(nextQuickLinks)) {
      let qlChanged = false;
      nextQuickLinks = nextQuickLinks.map(q => {
        let nextQ = q;
        const hrefMatches = splitInternalHref(q.href)?.path === oldSlug;
        const rewrittenQ = slugChanged && shouldUpdateLinks
          ? rewriteInternalPageHref(q.href, oldSlug, newSlug)
          : { value: q.href, changed: false };
        if (rewrittenQ.changed) {
          nextQ = { ...nextQ, href: rewrittenQ.value };
          qlChanged = true;
        }
        if (
          (hrefMatches || rewrittenQ.changed) &&
          nameChanged &&
          shouldUpdateLabels &&
          doesMenuLabelMatchPageName(q.label, targetPage)
        ) {
          nextQ = { ...nextQ, label: cleanNavLabel };
          qlChanged = true;
        }
        return nextQ;
      });
      if (qlChanged) widgetChanged = true;
    }

    if (widgetChanged) {
      nextFloatingWidget = {
        ...nextFloatingWidget,
        ...(nextFallbackHref !== undefined ? { fallbackHref: nextFallbackHref } : {}),
        ...(nextQuickLinks !== undefined ? { quickLinks: nextQuickLinks } : {}),
      };
    }
  }

  let nextAnnouncementBar = config.announcementBar;
  if (slugChanged && shouldUpdateLinks && nextAnnouncementBar?.ctaHref) {
    const res = rewriteInternalPageHref(nextAnnouncementBar.ctaHref, oldSlug, newSlug);
    if (res.changed) {
      nextAnnouncementBar = { ...nextAnnouncementBar, ctaHref: res.value };
    }
  }

  // 5. Reconcile 301 Redirects (remove conflicting rules on newSlug, collapse chains, add old -> new)
  let nextRedirects: SiteRedirectRule[] = Array.isArray(config.redirects)
    ? [...config.redirects]
    : [];
  let redirectCreated = false;

  if (slugChanged) {
    const cleanedRedirects: SiteRedirectRule[] = [];
    for (const rule of nextRedirects) {
      if (!rule || typeof rule !== 'object') continue;
      const fromNorm = normalizePageSlug(rule.fromPath);
      const toInternal = splitInternalHref(rule.toPath);

      // Remove any rule whose source is the new slug (prevents hijacking or loops)
      if (fromNorm === newSlug) continue;
      // If an older redirect pointed to oldSlug, collapse the chain directly to newSlug
      const updatedTo =
        toInternal && toInternal.path === oldSlug ? `${newSlug}${toInternal.suffix}` : rule.toPath;
      // Drop self-redirects
      const updatedToInternal = splitInternalHref(updatedTo);
      if (updatedToInternal && fromNorm === updatedToInternal.path && !updatedToInternal.suffix) continue;
      // Skip duplicate oldSlug rule if we're about to insert the fresh oldSlug -> newSlug rule
      if (shouldCreateRedirect && fromNorm === oldSlug) continue;

      cleanedRedirects.push({
        ...rule,
        toPath: updatedTo,
      });
    }

    if (shouldCreateRedirect && oldSlug !== '/') {
      const ruleId = params.redirectIdFactory
        ? params.redirectIdFactory()
        : `redir_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      cleanedRedirects.push({
        id: ruleId,
        fromPath: oldSlug,
        toPath: newSlug,
        statusCode: 301,
      });
      redirectCreated = true;
    }

    nextRedirects = cleanedRedirects;
  }

  const nextConfig: ChurchSiteConfig = {
    ...config,
    navigation: nextNavigation,
    ...(nextFooterColumns !== undefined ? { footerColumns: nextFooterColumns } : {}),
    floatingWidget: nextFloatingWidget,
    ...(nextAnnouncementBar !== undefined ? { announcementBar: nextAnnouncementBar } : {}),
    redirects: nextRedirects,
    updatedAt: now,
  };

  const updatedPage = nextPages.find(p => p.id === targetPage.id)!;

  return {
    ok: true,
    config: nextConfig,
    pages: nextPages,
    updatedPage,
    touchedPageIds: Array.from(touchedPageIds),
    summary: {
      nameChanged,
      slugChanged,
      oldNavLabel,
      newNavLabel: cleanNavLabel,
      oldSlug,
      newSlug,
      navItemsUpdated,
      footerLinksUpdated,
      blocksUpdated,
      pagesWithRewrittenLinks,
      redirectCreated,
    },
  };
}
