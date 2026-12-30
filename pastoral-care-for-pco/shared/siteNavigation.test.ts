/**
 * Unit tests for top-menu & footer navigation helpers
 * (Home toggle, per-page nav sync, nesting/promoting dropdowns, sanitization, reset).
 */
import assert from 'node:assert/strict';
import {
  buildDefaultFooterColumns,
  buildDefaultNavigationFromPages,
  getHeaderRegularLinkCount,
  hasDropdownOwnLandingHref,
  hasHomeInNavigation,
  isHomeNavItem,
  isPageInNavigation,
  moveArrayItem,
  moveChildToAnotherParent,
  nestTopLevelItemUnderParent,
  normalizeInternalNavHref,
  promoteChildToTopLevel,
  sanitizeFooterColumns,
  sanitizeSiteNavigation,
  setHomeInNavigation,
  setPageInNavigation,
} from './siteNavigation';
import type { SiteNavItem, SitePage } from '../types/siteBuilder';

const basePages: Array<Pick<SitePage, 'id' | 'slug' | 'title' | 'navLabel' | 'enabled' | 'showInNav' | 'navOrder'>> = [
  { id: 'home', slug: '/', title: 'Grace Church', navLabel: 'Home', enabled: true, showInNav: false, navOrder: 0 },
  { id: 'visit', slug: '/visit', title: 'Visit', navLabel: 'Visit', enabled: true, showInNav: true, navOrder: 1 },
  { id: 'sermons', slug: '/sermons', title: 'Sermons', navLabel: 'Sermons', enabled: true, showInNav: true, navOrder: 2 },
  { id: 'events', slug: '/events', title: 'Events', navLabel: 'Events', enabled: true, showInNav: true, navOrder: 3 },
  { id: 'ministries', slug: '/ministries', title: 'Ministries', navLabel: 'Ministries', enabled: true, showInNav: true, navOrder: 4 },
  { id: 'groups', slug: '/groups', title: 'Groups', navLabel: 'Groups', enabled: true, showInNav: true, navOrder: 5 },
  { id: 'about', slug: '/about', title: 'About', navLabel: 'About', enabled: true, showInNav: true, navOrder: 6 },
  { id: 'staff', slug: '/staff', title: 'Staff', navLabel: 'Staff', enabled: true, showInNav: false, navOrder: 7 },
  { id: 'contact', slug: '/contact', title: 'Contact', navLabel: 'Contact', enabled: true, showInNav: false, navOrder: 8 },
];

const baseNav: SiteNavItem[] = [
  { id: 'nav_visit', label: 'Visit', href: '/visit' },
  {
    id: 'nav_watch',
    label: 'Watch',
    href: '/sermons',
    children: [
      { id: 'nav_sermons', label: 'Sermons', href: '/sermons' },
      { id: 'nav_playlists', label: 'Playlists & Series', href: '/playlists' },
    ],
  },
  { id: 'nav_events', label: 'Events', href: '/events' },
  { id: 'nav_ministries', label: 'Ministries', href: '/ministries' },
  { id: 'nav_about', label: 'About', href: '/about' },
  { id: 'nav_give', label: 'Give', href: 'https://church.example.com/give', isExternal: true, isCta: true },
];

// 1. Normalization & detection
assert.equal(normalizeInternalNavHref('/'), '/');
assert.equal(normalizeInternalNavHref('/visit/'), '/visit');
assert.equal(normalizeInternalNavHref('https://example.com/'), null);
assert.equal(normalizeInternalNavHref('#top'), null);
assert.equal(normalizeInternalNavHref(''), null);

assert.equal(hasHomeInNavigation(baseNav), false);
assert.equal(isPageInNavigation(baseNav, '/'), false);
assert.equal(isPageInNavigation(baseNav, '/visit'), true);
assert.equal(isPageInNavigation(baseNav, '/playlists'), true); // inside Watch dropdown
assert.equal(isPageInNavigation(baseNav, '/groups'), false);
assert.equal(getHeaderRegularLinkCount(baseNav), 5); // excludes CTA

// 2. Toggle Home ON prepends Home at index 0
const withHome = setHomeInNavigation(baseNav, true);
assert.equal(hasHomeInNavigation(withHome), true);
assert.equal(isPageInNavigation(withHome, '/'), true);
assert.equal(withHome[0].id, 'nav_home');
assert.equal(withHome[0].label, 'Home');
assert.equal(withHome[0].href, '/');
assert.equal(withHome[1].href, '/visit');
assert.equal(withHome.length, baseNav.length + 1);

const withHomeAgain = setHomeInNavigation(withHome, true, 'Home');
assert.equal(withHomeAgain.filter(isHomeNavItem).length, 1);

// 3. Toggle Home OFF removes Home cleanly
const withoutHome = setHomeInNavigation(withHome, false);
assert.equal(hasHomeInNavigation(withoutHome), false);
assert.deepEqual(withoutHome.map(n => n.href), baseNav.map(n => n.href));

// 4. setPageInNavigation inserts in navOrder order and before CTA
const withHomeViaPage = setPageInNavigation(baseNav, basePages[0], true, basePages);
assert.equal(withHomeViaPage[0].href, '/');

const withGroups = setPageInNavigation(withHomeViaPage, basePages[5], true, basePages);
assert.deepEqual(
  withGroups.map(n => n.href),
  ['/', '/visit', '/sermons', '/events', '/ministries', '/groups', '/about', 'https://church.example.com/give']
);

const withContact = setPageInNavigation(withGroups, basePages[8], true, basePages);
assert.deepEqual(
  withContact.map(n => n.href),
  ['/', '/visit', '/sermons', '/events', '/ministries', '/groups', '/about', '/contact', 'https://church.example.com/give']
);

// 5. Nesting, promoting, moving between dropdowns, and reordering
const nestedUnderAbout = nestTopLevelItemUnderParent(withContact, 'nav_contact', 'nav_about');
const aboutAfterNest = nestedUnderAbout.find(i => i.id === 'nav_about')!;
assert.equal(aboutAfterNest.children?.length, 1);
assert.equal(aboutAfterNest.children?.[0].href, '/contact');
assert.equal(nestedUnderAbout.some(i => i.id === 'nav_contact'), false);
// About has its own landing page (/about) distinct from its child (/contact)
assert.equal(hasDropdownOwnLandingHref(aboutAfterNest), true);
// Watch has href /sermons which duplicates child /sermons -> NOT a distinct landing href
assert.equal(hasDropdownOwnLandingHref(baseNav[1]), false);

// Move child from About to Watch
const movedToWatch = moveChildToAnotherParent(nestedUnderAbout, 'nav_about', 'nav_contact', 'nav_watch');
assert.equal(movedToWatch.find(i => i.id === 'nav_about')?.children, undefined);
assert.equal(movedToWatch.find(i => i.id === 'nav_watch')?.children?.some(c => c.id === 'nav_contact'), true);

// Promote child back to top level right after Watch
const promotedBack = promoteChildToTopLevel(movedToWatch, 'nav_watch', 'nav_contact');
const watchIdx = promotedBack.findIndex(i => i.id === 'nav_watch');
assert.equal(promotedBack[watchIdx + 1].id, 'nav_contact');
assert.equal(promotedBack[watchIdx].children?.some(c => c.id === 'nav_contact'), false);

// Array reorder
assert.deepEqual(moveArrayItem(['a', 'b', 'c'], 2, 0), ['c', 'a', 'b']);

// 6. Sanitization supports empty folder dropdowns, child descriptions, and strips XSS hrefs
const sanitized = sanitizeSiteNavigation([
  { id: 'nav_home', label: 'Home', href: '/' },
  { id: 'nav_connect', label: 'Connect', href: '', isFolder: true, children: [] },
  { id: 'bad', label: 'XSS', href: 'javascript:alert(1)' },
  {
    id: 'nav_about',
    label: 'About',
    href: '/about',
    children: [
      { id: 'c1', label: 'Staff', href: '/staff', description: 'Meet our pastors and elders' },
      { id: 'c2', label: 'Bad', href: 'javascript:void(0)' },
    ],
  },
  { id: 'nav_give', label: 'Give', href: 'https://give.example.org', isExternal: true, isCta: true },
]);
assert.equal(sanitized.length, 4);
assert.equal(sanitized[1].id, 'nav_connect');
assert.equal(sanitized[1].isFolder, true);
assert.deepEqual(sanitized[1].children, []);
assert.equal(sanitized[2].children?.[0].description, 'Meet our pastors and elders');
assert.equal(sanitized[3].isCta, true);

// 7. Footer sanitization & default builders
const footerCols = sanitizeFooterColumns([
  {
    title: 'Explore',
    links: [
      { label: 'Visit', href: '/visit' },
      { label: 'Bad', href: 'javascript:alert(1)' },
      { label: 'Church Center', href: 'https://churchcenter.com', isExternal: true },
    ],
  },
]);
assert.equal(footerCols.length, 1);
assert.equal(footerCols[0].links.length, 2);
assert.equal(footerCols[0].links[1].isExternal, true);

const defaultNav = buildDefaultNavigationFromPages(basePages, 'https://give.example.com', true);
assert.equal(defaultNav[0].href, '/');
assert.equal(defaultNav[defaultNav.length - 1].isCta, true);
assert.equal(defaultNav.some(i => i.href === '/staff'), false);

const defaultFooter = buildDefaultFooterColumns(basePages, 'https://give.example.com');
assert.equal(defaultFooter.length, 2);
assert.equal(defaultFooter[0].title, 'Explore');
assert.equal(defaultFooter[1].title, 'Connect');

console.log('✓ All siteNavigation tests passed!');
