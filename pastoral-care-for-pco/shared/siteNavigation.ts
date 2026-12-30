/**
 * Pure top-menu & footer navigation helpers shared between the Website Studio UI,
 * SiteHeader renderer, Site Assembler, YouTube Manager, and Site Builder API.
 */
import type {
  SiteFooterColumn,
  SiteFooterLink,
  SiteNavChildItem,
  SiteNavItem,
  SitePage,
} from '../types/siteBuilder';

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

/**
 * Returns true when a dropdown parent item also links to its own landing page
 * (i.e. has a valid non-empty href that isn't `#` and isn't already duplicated by one of its children).
 */
export function hasDropdownOwnLandingHref(item?: SiteNavItem | null): boolean {
  if (!item || !Array.isArray(item.children) || item.children.length === 0) return false;
  const href = String(item.href || '').trim();
  if (!href || href === '#') return false;
  const normalizedParent = normalizeInternalNavHref(href) || href;
  return !item.children.some(c => {
    const normalizedChild = normalizeInternalNavHref(c.href) || String(c.href || '').trim();
    return normalizedChild === normalizedParent;
  });
}

export function getHeaderRegularLinkCount(navigation?: SiteNavItem[] | null): number {
  if (!Array.isArray(navigation)) return 0;
  return navigation.filter(item => !item.isCta).length;
}

export function moveArrayItem<T>(list: T[], fromIndex: number, toIndex: number): T[] {
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= list.length ||
    toIndex >= list.length ||
    fromIndex === toIndex
  ) {
    return [...list];
  }
  const next = [...list];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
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
    return current
      .filter(
        item => !(!item.isExternal && !item.isCta && normalizeInternalNavHref(item.href) === targetHref)
      )
      .map(item => {
        if (!Array.isArray(item.children)) return item;
        const filteredChildren = item.children.filter(
          ch => !(!ch.isExternal && normalizeInternalNavHref(ch.href) === targetHref)
        );
        if (filteredChildren.length === item.children.length) return item;
        return { ...item, children: filteredChildren };
      });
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

/**
 * Nests a top-level link underneath another top-level item as a submenu child.
 * Refuses nesting CTA items, self-nesting, or nesting items that already contain children.
 */
export function nestTopLevelItemUnderParent(
  navigation: SiteNavItem[] | undefined | null,
  sourceItemId: string,
  targetParentId: string
): SiteNavItem[] {
  const current = Array.isArray(navigation) ? [...navigation] : [];
  if (!sourceItemId || !targetParentId || sourceItemId === targetParentId) return current;

  const source = current.find(i => i.id === sourceItemId);
  const target = current.find(i => i.id === targetParentId);
  if (!source || !target) return current;
  if (source.isCta || target.isCta) return current;
  if (Array.isArray(source.children) && source.children.length > 0) return current;
  if (!source.href) return current;

  const childItem: SiteNavChildItem = {
    id: source.id,
    label: source.label,
    href: source.href,
    ...(source.isExternal ? { isExternal: true } : {}),
  };

  return current
    .filter(i => i.id !== sourceItemId)
    .map(i => {
      if (i.id !== targetParentId) return i;
      const existingChildren = Array.isArray(i.children) ? i.children : [];
      return {
        ...i,
        children: [...existingChildren, childItem],
      };
    });
}

/**
 * Promotes a nested dropdown child back to a top-level nav item immediately after its parent.
 */
export function promoteChildToTopLevel(
  navigation: SiteNavItem[] | undefined | null,
  parentId: string,
  childId: string
): SiteNavItem[] {
  const current = Array.isArray(navigation) ? [...navigation] : [];
  const parentIdx = current.findIndex(i => i.id === parentId);
  if (parentIdx < 0) return current;
  const parent = current[parentIdx];
  const children = Array.isArray(parent.children) ? parent.children : [];
  const child = children.find(c => c.id === childId);
  if (!child) return current;

  const remaining = children.filter(c => c.id !== childId);
  const updatedParent: SiteNavItem = {
    ...parent,
    ...(remaining.length > 0 || parent.isFolder ? { children: remaining } : { children: undefined }),
  };
  if (remaining.length === 0 && !parent.isFolder) {
    delete updatedParent.children;
  }

  const promoted: SiteNavItem = {
    id: child.id,
    label: child.label,
    href: child.href,
    ...(child.isExternal ? { isExternal: true } : {}),
  };

  const next = [...current];
  next[parentIdx] = updatedParent;
  next.splice(parentIdx + 1, 0, promoted);
  return next;
}

/**
 * Moves a child item from one dropdown parent to another top-level item.
 */
export function moveChildToAnotherParent(
  navigation: SiteNavItem[] | undefined | null,
  fromParentId: string,
  childId: string,
  toParentId: string
): SiteNavItem[] {
  const current = Array.isArray(navigation) ? [...navigation] : [];
  if (!fromParentId || !toParentId || fromParentId === toParentId) return current;

  const sourceParent = current.find(i => i.id === fromParentId);
  const destParent = current.find(i => i.id === toParentId);
  if (!sourceParent || !destParent || destParent.isCta) return current;

  const child = (sourceParent.children || []).find(c => c.id === childId);
  if (!child) return current;

  return current.map(item => {
    if (item.id === fromParentId) {
      const remaining = (item.children || []).filter(c => c.id !== childId);
      const updated: SiteNavItem = { ...item };
      if (remaining.length > 0 || item.isFolder) updated.children = remaining;
      else delete updated.children;
      return updated;
    }
    if (item.id === toParentId) {
      const existing = Array.isArray(item.children) ? item.children : [];
      return { ...item, children: [...existing, child] };
    }
    return item;
  });
}

export function buildDefaultNavigationFromPages(
  pages: Array<Pick<SitePage, 'id' | 'slug' | 'title' | 'navLabel' | 'enabled' | 'showInNav' | 'navOrder'>>,
  givingUrl?: string,
  includeHome = false
): SiteNavItem[] {
  const sorted = [...pages]
    .filter(p => p.id === 'home' || p.slug === '/' || p.enabled !== false)
    .sort((a, b) => (a.navOrder ?? 99) - (b.navOrder ?? 99));

  const items: SiteNavItem[] = [];
  for (const p of sorted) {
    const isHome = p.id === 'home' || normalizeInternalNavHref(p.slug) === '/';
    if (isHome) {
      if (includeHome) {
        items.push({ id: 'nav_home', label: p.navLabel || 'Home', href: '/' });
      }
      continue;
    }
    if (p.showInNav === false) continue;
    const href = normalizeInternalNavHref(p.slug);
    if (!href) continue;
    items.push({
      id: `nav_${p.id}`,
      label: String(p.navLabel || p.title || 'Page').trim().slice(0, 40),
      href,
    });
  }

  const cleanGiving = sanitizeNavHref(givingUrl);
  if (cleanGiving) {
    items.push({
      id: 'nav_give',
      label: 'Give',
      href: cleanGiving,
      isExternal: /^https?:\/\//i.test(cleanGiving),
      isCta: true,
    });
  }
  return items;
}

export function buildDefaultFooterColumns(
  pages: Array<Pick<SitePage, 'id' | 'slug' | 'title' | 'navLabel' | 'enabled' | 'navOrder'>>,
  givingUrl?: string
): SiteFooterColumn[] {
  const active = [...pages]
    .filter(p => p.id !== 'home' && p.slug !== '/' && p.enabled !== false)
    .sort((a, b) => (a.navOrder ?? 99) - (b.navOrder ?? 99));

  const exploreSlugs = new Set(['/visit', '/sermons', '/playlists', '/shorts', '/about', '/events', '/ministries']);
  const exploreLinks: SiteFooterLink[] = [];
  const connectLinks: SiteFooterLink[] = [];

  for (const p of active) {
    const href = normalizeInternalNavHref(p.slug);
    if (!href) continue;
    const link: SiteFooterLink = {
      label: String(p.navLabel || p.title || 'Page').trim().slice(0, 40),
      href,
    };
    if (exploreSlugs.has(href)) exploreLinks.push(link);
    else connectLinks.push(link);
  }

  const cleanGiving = sanitizeNavHref(givingUrl);
  if (cleanGiving) {
    connectLinks.push({
      label: 'Give Online',
      href: cleanGiving,
      isExternal: /^https?:\/\//i.test(cleanGiving),
    });
  }

  const columns: SiteFooterColumn[] = [];
  if (exploreLinks.length > 0) columns.push({ title: 'Explore', links: exploreLinks.slice(0, 8) });
  if (connectLinks.length > 0) columns.push({ title: 'Connect', links: connectLinks.slice(0, 8) });
  if (columns.length === 0) {
    columns.push({ title: 'Explore', links: [{ label: 'Home', href: '/' }] });
  }
  return columns;
}

export function sanitizeNavHref(raw: any): string {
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
    if (!label) continue;

    const rawHref = sanitizeNavHref(entry.href);
    const id =
      typeof entry.id === 'string' && entry.id.trim()
        ? entry.id.trim().slice(0, 80)
        : `nav_${i}`;

    const children: SiteNavChildItem[] = [];
    if (Array.isArray(entry.children) && entry.children.length > 0) {
      for (let c = 0; c < entry.children.length && children.length < 15; c++) {
        const ch = entry.children[c];
        if (!ch || typeof ch !== 'object') continue;
        const chLabel = String(ch.label || '').trim().slice(0, 50);
        const chHref = sanitizeNavHref(ch.href);
        if (!chLabel || !chHref) continue;
        const chDesc =
          typeof ch.description === 'string' && ch.description.trim()
            ? ch.description.trim().slice(0, 90)
            : undefined;
        children.push({
          id:
            typeof ch.id === 'string' && ch.id.trim()
              ? ch.id.trim().slice(0, 80)
              : `${id}_child_${c}`,
          label: chLabel,
          href: chHref,
          ...(chDesc ? { description: chDesc } : {}),
          ...(ch.isExternal ? { isExternal: true } : {}),
        });
      }
    }

    const isFolder = Boolean(entry.isFolder) || (children.length > 0 && (!rawHref || rawHref === '#'));
    // Allow folder dropdowns (even empty while editing in Studio) without requiring a link href
    if (!rawHref && !isFolder && children.length === 0) continue;

    const cleanItem: SiteNavItem = {
      id,
      label,
      href: rawHref === '#' && (isFolder || children.length > 0) ? '' : rawHref,
      ...(entry.isExternal && rawHref ? { isExternal: true } : {}),
      ...(entry.isCta ? { isCta: true } : {}),
      ...(isFolder ? { isFolder: true } : {}),
    };

    if (children.length > 0 || isFolder) {
      cleanItem.children = children;
    }

    result.push(cleanItem);
  }

  return result;
}

export function sanitizeFooterColumns(raw: any): SiteFooterColumn[] {
  if (!Array.isArray(raw)) return [];
  const columns: SiteFooterColumn[] = [];

  for (let i = 0; i < raw.length && columns.length < 6; i++) {
    const col = raw[i];
    if (!col || typeof col !== 'object') continue;
    const title = String(col.title || '').trim().slice(0, 50) || `Column ${i + 1}`;
    const links: SiteFooterLink[] = [];
    if (Array.isArray(col.links)) {
      for (let l = 0; l < col.links.length && links.length < 15; l++) {
        const lk = col.links[l];
        if (!lk || typeof lk !== 'object') continue;
        const label = String(lk.label || '').trim().slice(0, 50);
        const href = sanitizeNavHref(lk.href);
        if (!label || !href) continue;
        links.push({
          label,
          href,
          ...(lk.isExternal ? { isExternal: true } : {}),
        });
      }
    }
    columns.push({ title, links });
  }

  return columns;
}
