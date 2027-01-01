/**
 * Unit tests for YouTube homepage minimal mode, toggleable playlist pages,
 * Watch dropdown/flat navigation reconciliation, and snapshot compaction.
 */
import assert from 'node:assert/strict';
import {
  compactSnapshotYoutubeData,
  reconcileYoutubePagesAndNav,
} from './siteYoutubeManager';
import type {
  ChurchSiteConfig,
  SitePage,
  SiteSermon,
  SiteYoutubePlaylist,
} from '../types/siteBuilder';

const now = '2026-12-29T16:00:00.000Z';

function makeBaseConfig(): ChurchSiteConfig {
  return {
    churchId: 'ch_test',
    status: 'draft',
    subdomain: 'gracechurch',
    themeId: 'beacon',
    brand: { churchName: 'Grace Church', primaryColor: '#2F6FED' },
    churchInfo: {
      address: { street: '100 Main St', city: 'Rowlett', state: 'TX', zip: '75089' },
      serviceTimes: [{ id: 's1', day: 'Sundays', time: '10:00 AM', label: 'Worship' }],
      socialLinks: {},
    },
    navigation: [
      { id: 'nav_visit', label: 'Visit', href: '/visit' },
      { id: 'nav_sermons', label: 'Sermons', href: '/sermons' },
      { id: 'nav_events', label: 'Events', href: '/events' },
    ],
    footerColumns: [
      {
        title: 'Explore',
        links: [
          { label: 'Plan a Visit', href: '/visit' },
          { label: 'Sermons', href: '/sermons' },
          { label: 'Events', href: '/events' },
        ],
      },
    ],
    floatingWidget: {
      enabled: true,
      label: 'Plan a Visit',
      position: 'right',
      quickLinks: [
        { label: 'Plan a Visit', href: '/visit' },
        { label: 'Watch Latest Sermon', href: '/sermons' },
      ],
    },
    redirects: [],
    domains: [],
    seo: { defaultTitle: 'Grace Church', defaultDescription: 'Welcome' },
    previewToken: 'tok_123',
    draftVersion: 1,
    publishedVersion: 0,
    updatedAt: now,
  };
}

function makeBasePages(): SitePage[] {
  return [
    {
      id: 'home',
      slug: '/',
      title: 'Grace Church',
      navLabel: 'Home',
      enabled: true,
      showInNav: false,
      navOrder: 0,
      draftBlocks: [
        {
          id: 'hero_1',
          type: 'hero',
          visible: true,
          heading: 'Welcome',
          data: {
            primaryCta: { label: 'Plan a Visit', href: '/visit' },
            secondaryCta: { label: 'Watch Online', href: '/sermons' },
          },
        },
        {
          id: 'serm_1',
          type: 'tool_sermons',
          visible: true,
          heading: 'Latest Messages',
          data: { layout: 'featured_grid', maxItems: 4, viewAllHref: '/sermons' },
        },
      ],
      publishedBlocks: [],
      updatedAt: now,
    },
    {
      id: 'sermons',
      slug: '/sermons',
      title: 'Sermons | Grace Church',
      navLabel: 'Sermons',
      enabled: true,
      managedSource: { kind: 'youtube_sermons' },
      showInNav: true,
      navOrder: 2,
      draftBlocks: [{ id: 's_arch', type: 'tool_sermons', visible: true, data: { layout: 'archive' } }],
      publishedBlocks: [],
      updatedAt: now,
    },
  ];
}

const samplePlaylists: SiteYoutubePlaylist[] = [
  {
    id: 'PLromans1234567890',
    playlistId: 'PLromans1234567890',
    title: 'Book of Romans',
    slug: 'book-of-romans',
    itemCount: 12,
    youtubeUrl: 'https://www.youtube.com/playlist?list=PLromans1234567890',
    videoIds: ['vid00000001', 'vid00000002'],
    showInNav: true,
  },
  {
    id: 'PLworship123456789',
    playlistId: 'PLworship123456789',
    title: 'Sunday Worship',
    slug: 'sunday-worship',
    itemCount: 6,
    youtubeUrl: 'https://www.youtube.com/playlist?list=PLworship123456789',
    videoIds: ['vid00000003'],
    showInNav: true,
  },
];

// 1. Minimal Homepage-Only Mode (all extra YouTube pages OFF)
const minimal = reconcileYoutubePagesAndNav({
  config: makeBaseConfig(),
  pages: makeBasePages(),
  playlists: samplePlaylists,
  settings: {
    homepageMode: 'recent_single',
    enableSermonsPage: false,
    enablePlaylistsHubPage: false,
    enableShortsPage: false,
    enabledPlaylistPageIds: [],
  },
  now,
});

const homeMinimal = minimal.pages.find(p => p.id === 'home')!;
const homeSermonBlock = homeMinimal.draftBlocks.find(b => b.type === 'tool_sermons')!;
assert.equal(homeSermonBlock.data.layout, 'latest_single');
assert.equal(homeSermonBlock.data.maxItems, 1);
assert.equal(homeSermonBlock.data.viewAllHref, '');
assert.equal(homeMinimal.draftBlocks[0].data.secondaryCta.href, '#latest-sermon');
assert.equal(minimal.pages.find(p => p.id === 'sermons')?.enabled, false);
assert.deepEqual(
  minimal.config.navigation.map(n => n.href),
  ['/visit', '/events']
);
assert.equal(
  minimal.config.footerColumns?.[0].links.some(l => l.href === '/sermons'),
  false
);
assert.equal(
  minimal.config.floatingWidget.quickLinks?.some(l => l.href === '/sermons'),
  false
);

// 2. Toggle ON Playlists Hub, Shorts, and 2 Dedicated Playlist Pages -> Watch Dropdown
const expanded = reconcileYoutubePagesAndNav({
  config: minimal.config,
  pages: minimal.pages,
  playlists: minimal.playlists,
  settings: {
    homepageMode: 'recent_single',
    enableSermonsPage: true,
    enablePlaylistsHubPage: true,
    enableShortsPage: true,
    navGrouping: 'watch_dropdown',
  },
  playlistPatchMap: {
    PLromans1234567890: { pageEnabled: true, showInNav: true },
    PLworship123456789: { pageEnabled: true, showInNav: true },
  },
  now,
});

assert.equal(expanded.pages.find(p => p.slug === '/sermons')?.enabled, true);
assert.equal(expanded.pages.find(p => p.slug === '/playlists')?.enabled, true);
assert.equal(expanded.pages.find(p => p.slug === '/shorts')?.enabled, true);
const romansPage = expanded.pages.find(p => p.slug === '/playlists/book-of-romans');
assert.ok(romansPage);
assert.equal(romansPage!.enabled, true);
assert.equal(romansPage!.draftBlocks[0].type, 'tool_youtube_playlists');
assert.equal(romansPage!.draftBlocks[0].data.displayMode, 'single_playlist');
assert.equal(romansPage!.draftBlocks[0].data.playlistId, 'PLromans1234567890');

const watchNav = expanded.config.navigation.find(n => n.id === 'nav_watch');
assert.ok(watchNav);
assert.equal(watchNav!.label, 'Watch');
assert.equal(watchNav!.children?.length, 5); // Sermons, Playlists & Series, Shorts, Book of Romans, Sunday Worship
assert.equal(
  expanded.pages.find(p => p.id === 'home')?.draftBlocks.find(b => b.type === 'tool_sermons')?.data.viewAllHref,
  '/sermons'
);

// 3. Toggle OFF Romans playlist page preserves edits (sets enabled=false instead of deleting)
romansPage!.title = 'Custom Romans Study Title';
const toggledOff = reconcileYoutubePagesAndNav({
  config: expanded.config,
  pages: expanded.pages,
  playlists: expanded.playlists,
  settings: {},
  playlistPatchMap: {
    PLromans1234567890: { pageEnabled: false },
  },
  now,
});
const romansHidden = toggledOff.pages.find(p => p.slug === '/playlists/book-of-romans');
assert.ok(romansHidden);
assert.equal(romansHidden!.enabled, false);
assert.equal(romansHidden!.title, 'Custom Romans Study Title');
assert.equal(
  toggledOff.config.navigation.find(n => n.id === 'nav_watch')?.children?.some(c => c.href === '/playlists/book-of-romans'),
  false
);

// 4. Flat nav grouping mode
const flatMode = reconcileYoutubePagesAndNav({
  config: toggledOff.config,
  pages: toggledOff.pages,
  playlists: toggledOff.playlists,
  settings: { navGrouping: 'flat' },
  now,
});
assert.equal(flatMode.config.navigation.some(n => n.id === 'nav_watch'), false);
assert.equal(flatMode.config.navigation.some(n => n.href === '/sermons'), true);
assert.equal(flatMode.config.navigation.some(n => n.href === '/playlists'), true);

// 4b. Preserves optional Home nav item at index 0 when YouTube pages toggle OFF and back ON
const configWithHome = makeBaseConfig();
configWithHome.navigation = [
  { id: 'nav_home', label: 'Home', href: '/' },
  ...configWithHome.navigation,
];
const homeYtOff = reconcileYoutubePagesAndNav({
  config: configWithHome,
  pages: makeBasePages(),
  playlists: samplePlaylists,
  settings: {
    enableSermonsPage: false,
    enablePlaylistsHubPage: false,
    enableShortsPage: false,
    enabledPlaylistPageIds: [],
  },
  now,
});
assert.deepEqual(
  homeYtOff.config.navigation.map(n => n.href),
  ['/', '/visit', '/events']
);
const homeYtBackOn = reconcileYoutubePagesAndNav({
  config: homeYtOff.config,
  pages: homeYtOff.pages,
  playlists: homeYtOff.playlists,
  settings: {
    enableSermonsPage: true,
    enablePlaylistsHubPage: true,
    navGrouping: 'watch_dropdown',
  },
  now,
});
assert.deepEqual(
  homeYtBackOn.config.navigation.map(n => n.href),
  ['/', '/visit', '/sermons', '/events']
);
assert.equal(homeYtBackOn.config.navigation[0].id, 'nav_home');
assert.equal(homeYtBackOn.config.navigation[2].id, 'nav_watch');

// 4c. Preserves user-created custom dropdowns containing YouTube links (no duplicate Watch menu, prunes disabled links)
const customMenuConfig = makeBaseConfig();
customMenuConfig.navigation = [
  { id: 'nav_home', label: 'Home', href: '/' },
  {
    id: 'nav_media_custom',
    label: 'Media',
    href: '',
    isFolder: true,
    children: [
      { id: 'c_sermons', label: 'Sunday Messages', href: '/sermons', description: 'Weekly Bible teaching' },
      { id: 'c_playlists', label: 'Series Library', href: '/playlists' },
      { id: 'c_podcast', label: 'Podcast', href: '/podcast' },
    ],
  },
  { id: 'nav_visit', label: 'Visit', href: '/visit' },
];
const customReconciled = reconcileYoutubePagesAndNav({
  config: customMenuConfig,
  pages: makeBasePages(),
  playlists: samplePlaylists,
  settings: {
    enableSermonsPage: true,
    enablePlaylistsHubPage: false, // Turn playlists OFF -> should prune from Media without duplicating Sermons
    enableShortsPage: false,
  },
  now,
});
assert.equal(customReconciled.config.navigation.some(n => n.id === 'nav_watch'), false);
assert.equal(customReconciled.config.navigation.filter(n => n.href === '/sermons').length, 0);
const mediaDrop = customReconciled.config.navigation.find(n => n.id === 'nav_media_custom');
assert.ok(mediaDrop);
assert.deepEqual(
  mediaDrop!.children?.map(c => c.href),
  ['/sermons', '/podcast']
);
assert.equal(mediaDrop!.children?.[0].label, 'Sunday Messages');
assert.equal(mediaDrop!.children?.[0].description, 'Weekly Bible teaching');

// 5. Snapshot compaction retains pinned videos, hides hidden playlists, respects 150-video cap
const bigSermons: SiteSermon[] = Array.from({ length: 180 }, (_, idx) => ({
  id: `vid${String(idx).padStart(8, '0')}`,
  videoId: `vid${String(idx).padStart(8, '0')}`,
  title: `Message ${idx}`,
  slug: `message-${idx}`,
  description: 'A'.repeat(500),
  thumbnailUrl: 'https://i.ytimg.com/vi/abc/hqdefault.jpg',
  publishedAt: new Date(Date.now() - idx * 86_400_000).toISOString(),
  isShort: idx % 5 === 0,
  youtubeUrl: `https://www.youtube.com/watch?v=vid${String(idx).padStart(8, '0')}`,
}));
const pinnedId = bigSermons[179].videoId;
const compacted = compactSnapshotYoutubeData(
  bigSermons,
  [...samplePlaylists, { ...samplePlaylists[0], id: 'PLhidden123456', playlistId: 'PLhidden123456', hidden: true }],
  [pinnedId]
);
assert.ok(compacted.sermons.some(s => s.videoId === pinnedId));
assert.ok(compacted.sermons.length <= 150);
assert.ok((compacted.sermons[0].description || '').length <= 280);
assert.equal(compacted.youtubePlaylists.some(p => p.playlistId === 'PLhidden123456'), false);

// 6. Preserves custom-renamed managed YouTube page name & slug when toggling YouTube settings
const renamedPages = makeBasePages().map(p =>
  p.id === 'sermons'
    ? { ...p, slug: '/messages', navLabel: 'Messages', title: 'Messages | Grace Church' }
    : p
);
const renamedCfg = makeBaseConfig();
renamedCfg.navigation = renamedCfg.navigation.map(n =>
  n.id === 'nav_sermons' ? { ...n, label: 'Messages', href: '/messages' } : n
);
const afterToggle = reconcileYoutubePagesAndNav({
  config: renamedCfg,
  pages: renamedPages,
  playlists: samplePlaylists,
  settings: {
    homepageMode: 'recent_single',
    enableSermonsPage: true,
    enablePlaylistsHubPage: true,
    navGrouping: 'watch_dropdown',
  },
  now,
});
assert.equal(afterToggle.pages.find(p => p.id === 'sermons')?.slug, '/messages');
assert.equal(afterToggle.pages.find(p => p.id === 'sermons')?.navLabel, 'Messages');
const watchAfterRename = afterToggle.config.navigation.find(n => n.id === 'nav_watch');
assert.ok(watchAfterRename);
assert.equal(watchAfterRename!.href, '/messages');
assert.equal(watchAfterRename!.children?.[0].label, 'Messages');
assert.equal(watchAfterRename!.children?.[0].href, '/messages');
assert.equal(
  afterToggle.pages.find(p => p.id === 'home')?.draftBlocks.find(b => b.type === 'tool_sermons')?.data.viewAllHref,
  '/messages'
);
assert.equal(
  afterToggle.config.footerColumns?.[0].links.some(l => l.href === '/messages' && l.label === 'Messages'),
  true
);

console.log('✓ All siteYoutubeManager tests passed!');
