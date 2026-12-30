/**
 * Unit tests for top-menu navigation helpers (Home toggle, per-page nav sync, sanitization).
 */
import assert from 'node:assert/strict';
import {
  hasHomeInNavigation,
  isHomeNavItem,
  isPageInNavigation,
  normalizeInternalNavHref,
  sanitizeSiteNavigation,
  setHomeInNavigation,
  setPageInNavigation,
} from './siteNavigation';
import type { SiteNavItem, SitePage } from '../types/siteBuilder';

const basePages: Array<Pick<SitePage, 'id' | 'slug' | 'title' | 'navLabel' | 'navOrder'>> = [
  { id: 'home', slug: '/', title: 'Grace Church', navLabel: 'Home', navOrder: 0 },
  { id: 'visit', slug: '/visit', title: 'Visit', navLabel: 'Visit', navOrder: 1 },
  { id: 'sermons', slug: '/sermons', title: 'Sermons', navLabel: 'Sermons', navOrder: 2 },
  { id: 'events', slug: '/events', title: 'Events', navLabel: 'Events', navOrder: 3 },
  { id: 'ministries', slug: '/ministries', title: 'Ministries', navLabel: 'Ministries', navOrder: 4 },
  { id: 'groups', slug: '/groups', title: 'Groups', navLabel: 'Groups', navOrder: 5 },
  { id: 'about', slug: '/about', title: 'About', navLabel: 'About', navOrder: 6 },
  { id: 'staff', slug: '/staff', title: 'Staff', navLabel: 'Staff', navOrder: 7 },
  { id: 'contact', slug: '/contact', title: 'Contact', navLabel: 'Contact', navOrder: 8 },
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

// 2. Toggle Home ON prepends Home at index 0
const withHome = setHomeInNavigation(baseNav, true);
assert.equal(hasHomeInNavigation(withHome), true);
assert.equal(isPageInNavigation(withHome, '/'), true);
assert.equal(withHome[0].id, 'nav_home');
assert.equal(withHome[0].label, 'Home');
assert.equal(withHome[0].href, '/');
assert.equal(withHome[1].href, '/visit');
assert.equal(withHome.length, baseNav.length + 1);

// Toggling ON again is idempotent (no duplicate Home)
const withHomeAgain = setHomeInNavigation(withHome, true, 'Home');
assert.equal(withHomeAgain.filter(isHomeNavItem).length, 1);
assert.equal(withHomeAgain.length, withHome.length);

// 3. Toggle Home OFF removes Home cleanly
const withoutHome = setHomeInNavigation(withHome, false);
assert.equal(hasHomeInNavigation(withoutHome), false);
assert.deepEqual(
  withoutHome.map(n => n.href),
  baseNav.map(n => n.href)
);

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

// Removing a page removes only that page
const removedGroups = setPageInNavigation(withContact, basePages[5], false, basePages);
assert.equal(isPageInNavigation(removedGroups, '/groups'), false);
assert.equal(hasHomeInNavigation(removedGroups), true);

// 5. Sanitization strips invalid javascript: hrefs while keeping valid items & dropdowns
const sanitized = sanitizeSiteNavigation([
  { id: 'nav_home', label: 'Home', href: '/' },
  { id: 'bad', label: 'XSS', href: 'javascript:alert(1)' },
  {
    id: 'nav_watch',
    label: 'Watch',
    href: '/sermons',
    children: [
      { id: 'c1', label: 'Sermons', href: '/sermons' },
      { id: 'c2', label: 'Bad', href: 'javascript:void(0)' },
    ],
  },
  { id: 'nav_give', label: 'Give', href: 'https://give.example.org', isExternal: true, isCta: true },
]);
assert.equal(sanitized.length, 3);
assert.equal(sanitized[0].href, '/');
assert.equal(sanitized[1].children?.length, 1);
assert.equal(sanitized[2].isCta, true);

console.log('✓ All siteNavigation tests passed!');
