/**
 * Pure top-menu navigation helpers shared between the Website Studio UI,
 * SiteHeader renderer, Site Assembler, YouTube Manager, and Site Builder API.
 */
import type { SiteNavChildItem, SiteNavItem, SitePage } from '../types/siteBuilder';

export function normalizeInternalNavHref(raw?: string): string | null {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('#')) return null;
  if (/^(https?:\/\/|mailto:|tel:)/i.test(trimmed)) return null;
  if (!trimmed.startsWith('/')) return null;
  if (trimmed === '/') return '/';
  const cleaned = trimmed.replace(/\/+$/, '').toLowerCase();
  return cleaned || '/';
}

export function isHomeNavItem(item?: SiteNavItem | null): boolean {
  if (!item || item.isExternal || item.isCta) return false;
  return normalizeInternalNavHref(item.href) === '/';
}

export function hasHomeInNavigation(navigation?: SiteNavItem[] | null): boolean {
  return Array.isArray(navigation) && navigation.some(item => isHomeNavItem(item));
}

export function isPageInNavigation(
  navigation: SiteNavItem[] | undefined | null,
  slug?: string
): boolean {
  const target = normalizeInternalNavHref(slug);
  if (!target || !Array.isArray(navigation)) return false;

  return navigation.some(item => {
    if (!item.isExternal && !item.isCta && normalizeInternalNavHref(item.href) === target) {
      return true;
    }
    if (Array.isArray(item.children)) {
      return item.children.some(
        child => !child.isExternal && normalizeInternalNavHref(child.href) === target
      );
    }
    return false;
  });
}

export function setHomeInNavigation(
  navigation: SiteNavItem[] | undefined | null,
  show: boolean,
  label = 'Home'
): SiteNavItem[] {
  const current = Array.isArray(navigation) ? navigation : [];
  const cleanLabel = String(label || 'Home').trim().slice(0, 40) || 'Home';

  if (!show) {
    return current.filter(item => !isHomeNavItem(item));
  }

  let updatedExisting = false;
  const next: SiteNavItem[] = [];
  for (const item of current) {
    if (isHomeNavItem(item)) {
      if (!updatedExisting) {
        next.push({ ...item, label: cleanLabel, href: '/' });
        updatedExisting = true;
      }
      continue;
    }
    next.push(item);
  }

  if (!updatedExisting) {
    next.unshift({ id: 'nav_home', label: cleanLabel, href: '/' });
  }
  return next;
}

export function setPageInNavigation(
  navigation: SiteNavItem[] | undefined | null,
  page: Pick<SitePage, 'id' | 'slug' | 'title' | 'navLabel' | 'navOrder'>,
  show: boolean,
  allPages?: Array<Pick<SitePage, 'id' | 'slug' | 'navOrder'>>
): SiteNavItem[] {
  const targetHref = normalizeInternalNavHref(page.slug);
  if (page.id === 'home' || targetHref === '/') {
    return setHomeInNavigation(navigation, show, page.navLabel || 'Home');
  }

  const current = Array.isArray(navigation) ? [...navigation] : [];
  if (!targetHref) return current;

  if (!show) {
    return current.filter(
      item => !(!item.isExternal && !item.isCta && normalizeInternalNavHref(item.href) === targetHref)
    );
  }

  if (isPageInNavigation(current, targetHref)) {
    return current;
  }

  const cleanLabel = String(page.navLabel || page.title || 'Page').trim().slice(0, 40) || 'Page';
  const newItem: SiteNavItem = {
    id: `nav_${page.id}`,
    label: cleanLabel,
    href: targetHref,
  };

  const firstCtaIndex = current.findIndex(item => item.isCta);
  const maxInsertIdx = firstCtaIndex >= 0 ? firstCtaIndex : current.length;

  const orderBySlug = new Map<string, number>();
  if (Array.isArray(allPages)) {
    for (const p of allPages) {
      const h = normalizeInternalNavHref(p.slug);
      if (h && typeof p.navOrder === 'number') {
        orderBySlug.set(h, p.navOrder);
      }
    }
  }

  const targetOrder = typeof page.navOrder === 'number' ? page.navOrder : 50;
  let insertAt = maxInsertIdx;

  for (let i = 0; i < maxInsertIdx; i++) {
    const item = current[i];
    if (isHomeNavItem(item)) continue;
    const itemHref = normalizeInternalNavHref(item.href);
    let itemOrder = itemHref ? orderBySlug.get(itemHref) : undefined;
    if (itemOrder === undefined && item.id === 'nav_watch') {
      itemOrder = 2;
    }
    if (itemOrder !== undefined && itemOrder > targetOrder) {
      insertAt = i;
      break;
    }
  }

  current.splice(insertAt, 0, newItem);
  return current;
}

function sanitizeNavHref(raw: any): string {
  const trimmed = String(raw || '').trim().slice(0, 500);
  if (!trimmed) return '';
  if (trimmed === '/' || trimmed.startsWith('/') || trimmed.startsWith('#')) {
    return trimmed;
  }
  if (/^(https?:\/\/|mailto:|tel:)/i.test(trimmed)) {
    return trimmed;
  }
  return '';
}

export function sanitizeSiteNavigation(raw: any): SiteNavItem[] {
  if (!Array.isArray(raw)) return [];
  const result: SiteNavItem[] = [];

  for (let i = 0; i < raw.length && result.length < 20; i++) {
    const entry = raw[i];
    if (!entry || typeof entry !== 'object') continue;
    const label = String(entry.label || '').trim().slice(0, 50);
    const href = sanitizeNavHref(entry.href);
    if (!label || !href) continue;

    const id =
      typeof entry.id === 'string' && entry.id.trim()
        ? entry.id.trim().slice(0, 80)
        : `nav_${i}`;

    const cleanItem: SiteNavItem = {
      id,
      label,
      href,
      ...(entry.isExternal ? { isExternal: true } : {}),
      ...(entry.isCta ? { isCta: true } : {}),
    };

    if (Array.isArray(entry.children) && entry.children.length > 0) {
      const children: SiteNavChildItem[] = [];
      for (let c = 0; c < entry.children.length && children.length < 15; c++) {
        const ch = entry.children[c];
        if (!ch || typeof ch !== 'object') continue;
        const chLabel = String(ch.label || '').trim().slice(0, 50);
        const chHref = sanitizeNavHref(ch.href);
        if (!chLabel || !chHref) continue;
        children.push({
          id:
            typeof ch.id === 'string' && ch.id.trim()
              ? ch.id.trim().slice(0, 80)
              : `${id}_child_${c}`,
          label: chLabel,
          href: chHref,
          ...(ch.isExternal ? { isExternal: true } : {}),
        });
      }
      if (children.length > 0) cleanItem.children = children;
    }

    result.push(cleanItem);
  }

  return result;
}
