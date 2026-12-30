/**
 * Unit tests verifying AI Scan URL draft assembly supports ALL 23 Native Barnabas Widgets,
 * smart conditional pages, custom crawled pages, and non-destructive re-scan preservation.
 */
import assert from 'node:assert/strict';
import {
  assembleChurchSiteDraft,
  buildBoundNativeToolBlock,
  type BoundBarnabasToolsInventory,
} from './siteAssembler';
import { SITE_BLOCK_CATALOG } from '../constants/siteThemes';
import type {
  ChurchSiteConfig,
  ExtractedSitePayload,
  NativeToolBlockType,
  SiteSermon,
  SiteYoutubePlaylist,
} from '../types/siteBuilder';

const ALL_23_WIDGET_TYPES: NativeToolBlockType[] = SITE_BLOCK_CATALOG.filter(
  b => b.category === 'barnabas_tool'
).map(b => b.type as NativeToolBlockType);

assert.equal(ALL_23_WIDGET_TYPES.length, 23, 'Expected exactly 23 Native Barnabas Tool Block types');

const fullTools: BoundBarnabasToolsInventory = {
  planVisitFormId: 'form_visit',
  contactFormId: 'form_contact',
  forms: [
    { id: 'form_visit', title: 'Plan a Visit' },
    { id: 'form_contact', title: 'Contact Us' },
  ],
  pcoForms: [{ id: 'pco_99', title: 'Volunteer Signup' }],
  pledgeCampaigns: [{ id: 'camp_build', title: 'Building Forward 2027' }],
  newsletterWidgets: [{ id: 'news_1', title: 'Weekly Update' }],
  photoAlbums: [{ id: 'alb_1', title: 'Sunday Life', publicGalleryToken: 'gal_tok_1' }],
  uploadAlbums: [{ id: 'alb_up_1', title: 'VBS Photos', guestUploadToken: 'up_tok_1' }],
  bulletins: [{ id: 'bul_1', title: 'Dec 28 Bulletin', status: 'published', publishedAt: 1700000000 }],
  polls: [{ id: 'poll_1', title: 'Easter Service Times Poll', status: 'active' }],
  notes: [{ id: 'note_1', title: 'Romans 8 Notes', status: 'published', authorName: 'Pastor John' }],
  featuredEvent: { eventId: 'ev_easter', eventSource: 'calendar' },
  hasPcoConnection: true,
  hasPcoEvents: true,
  hasPcoGroups: true,
  hasPcoRegistrations: true,
  hasPrayerWallActivity: true,
  churchYoutubeChannel: 'https://www.youtube.com/@gracechurch',
  churchGivingUrl: 'https://grace.churchcenter.com/giving',
  churchCenterSubdomain: 'grace',
  churchNameFromDb: 'Grace Church',
};

const sampleSermons: SiteSermon[] = [
  {
    id: 'vidLong0001',
    videoId: 'vidLong0001',
    title: 'Hope in Romans 8',
    slug: 'hope-in-romans-8',
    thumbnailUrl: 'https://i.ytimg.com/vi/vidLong0001/hqdefault.jpg',
    publishedAt: '2026-12-27T15:00:00Z',
    isShort: false,
    youtubeUrl: 'https://www.youtube.com/watch?v=vidLong0001',
  },
  {
    id: 'vidShort001',
    videoId: 'vidShort001',
    title: 'Monday Encouragement #shorts',
    slug: 'monday-1',
    thumbnailUrl: 'https://i.ytimg.com/vi/vidShort001/hqdefault.jpg',
    publishedAt: '2026-12-26T15:00:00Z',
    isShort: true,
    youtubeUrl: 'https://www.youtube.com/shorts/vidShort001',
  },
  {
    id: 'vidShort002',
    videoId: 'vidShort002',
    title: 'Tuesday Verse #shorts',
    slug: 'tuesday-2',
    thumbnailUrl: 'https://i.ytimg.com/vi/vidShort002/hqdefault.jpg',
    publishedAt: '2026-12-25T15:00:00Z',
    isShort: true,
    youtubeUrl: 'https://www.youtube.com/shorts/vidShort002',
  },
  {
    id: 'vidShort003',
    videoId: 'vidShort003',
    title: 'Wednesday Clip #shorts',
    slug: 'wednesday-3',
    thumbnailUrl: 'https://i.ytimg.com/vi/vidShort003/hqdefault.jpg',
    publishedAt: '2026-12-24T15:00:00Z',
    isShort: true,
    youtubeUrl: 'https://www.youtube.com/shorts/vidShort003',
  },
];

const samplePlaylists: SiteYoutubePlaylist[] = [
  {
    id: 'PLromans1234567890',
    playlistId: 'PLromans1234567890',
    title: 'Book of Romans',
    slug: 'book-of-romans',
    itemCount: 8,
    youtubeUrl: 'https://www.youtube.com/playlist?list=PLromans1234567890',
    videoIds: ['vidLong0001'],
  },
  {
    id: 'PLpsalms1234567890',
    playlistId: 'PLpsalms1234567890',
    title: 'Summer in the Psalms',
    slug: 'summer-in-the-psalms',
    itemCount: 6,
    youtubeUrl: 'https://www.youtube.com/playlist?list=PLpsalms1234567890',
    videoIds: ['vidLong0001'],
  },
];

const extracted: ExtractedSitePayload = {
  churchName: 'Grace Church',
  tagline: 'Loving God & Serving Our Neighbors',
  primaryColor: '#2563EB',
  address: { street: '100 Main St', city: 'Rowlett', state: 'TX', zip: '75089' },
  serviceTimes: [{ day: 'Sundays', time: '9:00 AM & 11:00 AM', label: 'Worship Service' }],
  ministries: [{ name: 'Kids Ministry', ageGroup: 'K-5', description: 'Fun Bible learning.' }],
  staff: [{ name: 'Pastor John Smith', role: 'Lead Pastor' }],
  beliefs: [{ title: 'Scripture', body: 'We believe the Bible is God-breathed.' }],
  groups: [{ name: 'Men’s Study', schedule: 'Tuesdays 6:30 AM', description: 'Coffee and Scripture.' }],
  nextSteps: [
    { stepNumber: '01', title: 'Visit', description: 'Join us Sunday.', ctaLabel: 'Plan a Visit', ctaHref: '/visit' },
  ],
  socialLinks: {
    youtube: 'https://www.youtube.com/@gracechurch',
    podcast: 'https://feeds.buzzsprout.com/999.rss',
  },
  givingUrl: 'https://grace.churchcenter.com/giving',
  youtubeChannelUrl: 'https://www.youtube.com/@gracechurch',
  featuredYoutubeVideoId: 'dQw4w9WgXcQ',
  livestreamUrl: 'https://grace.online.church/',
  podcast: {
    rssFeedUrl: 'https://feeds.buzzsprout.com/999.rss',
    applePodcastsUrl: 'https://podcasts.apple.com/us/podcast/grace/id999',
    spotifyUrl: 'https://open.spotify.com/show/grace999',
  },
  hasPrayerPage: true,
  hasBulletinOrNotesPage: true,
  hasAssessmentOrServePage: true,
  announcementBanner: {
    message: 'Easter Sunday at 9 & 11 AM',
    ctaLabel: 'Plan a Visit',
    ctaHref: '/visit',
    style: 'warm',
  },
  customEmbeds: [
    {
      pagePath: '/missions',
      label: 'Global Missions Map',
      html: '<iframe src="https://example.org/map" style="width:100%;height:480px;border:0"></iframe>',
    },
  ],
  customPages: [
    {
      slug: '/missions',
      title: 'Missions & Outreach',
      navLabel: 'Missions',
      bodyHtml: '<p>We partner with local and global missionaries.</p>',
      sourcePath: '/missions',
    },
  ],
  heroImageUrls: ['https://oldsite.org/hero.jpg'],
  galleryImageUrls: ['https://oldsite.org/gal1.jpg'],
  legacyRedirects: [{ fromPath: '/old-about', toPath: '/about' }],
};

async function run() {
  // 1. Verify buildBoundNativeToolBlock supports ALL 23 widget types
  for (const wt of ALL_23_WIDGET_TYPES) {
    const blk = buildBoundNativeToolBlock({
      type: wt,
      tools: fullTools,
      extracted,
      sermons: sampleSermons,
      playlists: samplePlaylists,
    });
    assert.equal(blk.type, wt, `Block factory mismatch for ${wt}`);
    assert.equal(blk.visible, true);
    assert.ok(blk.id.length > 4);
  }

  // Verify real bindings from factory
  assert.equal(buildBoundNativeToolBlock({ type: 'tool_pledge_campaign', tools: fullTools }).data.campaignId, 'camp_build');
  assert.equal(buildBoundNativeToolBlock({ type: 'tool_photo_gallery', tools: fullTools }).data.galleryToken, 'gal_tok_1');
  assert.equal(buildBoundNativeToolBlock({ type: 'tool_photo_upload', tools: fullTools }).data.uploadToken, 'up_tok_1');
  assert.equal(buildBoundNativeToolBlock({ type: 'tool_featured_event', tools: fullTools }).data.eventId, 'ev_easter');
  assert.equal(buildBoundNativeToolBlock({ type: 'tool_poll', tools: fullTools }).data.pollId, 'poll_1');
  assert.equal(buildBoundNativeToolBlock({ type: 'tool_newsletter', tools: fullTools }).data.widgetId, 'news_1');

  // 2. Full AI Scan assembly wires ALL 23 Native Barnabas Widgets across core + smart + custom pages!
  const hostedMedia = new Map([
    ['https://oldsite.org/hero.jpg', 'https://firebasestorage.googleapis.com/v0/b/test/o/hero.webp'],
  ]);

  const assembled = await assembleChurchSiteDraft({
    churchId: 'ch_grace',
    sourceUrl: 'https://oldsite.org',
    extracted,
    hostedMediaMap: hostedMedia,
    sermons: sampleSermons,
    playlists: samplePlaylists,
    youtubeChannelId: 'UC1234567890123456789012',
    tools: fullTools,
  });

  const allPlacedTypes = new Set(
    assembled.pages.flatMap(p => p.draftBlocks.map(b => b.type))
  );

  for (const wt of ALL_23_WIDGET_TYPES) {
    assert.ok(
      allPlacedTypes.has(wt),
      `Expected full AI Scan assembly to place widget "${wt}" across built pages`
    );
  }

  // Check smart pages & custom crawled page exist
  const slugs = new Set(assembled.pages.map(p => p.slug));
  for (const expectedSlug of [
    '/',
    '/visit',
    '/sermons',
    '/playlists',
    '/shorts',
    '/events',
    '/ministries',
    '/groups',
    '/about',
    '/staff',
    '/contact',
    '/sunday',
    '/prayer',
    '/podcast',
    '/next-steps',
    '/forms',
    '/photos',
    '/give',
    '/missions',
  ]) {
    assert.ok(slugs.has(expectedSlug), `Expected assembled site to include page ${expectedSlug}`);
  }

  // Check announcement bar seeded from extracted banner
  assert.equal(assembled.config.announcementBar?.enabled, true);
  assert.equal(assembled.config.announcementBar?.message, 'Easter Sunday at 9 & 11 AM');

  // Check Watch dropdown reconciled for Sermons + Playlists + Shorts
  const watchNav = assembled.config.navigation.find(n => n.id === 'nav_watch');
  assert.ok(watchNav, 'Expected Watch dropdown in navigation when playlists & shorts are enabled');
  assert.ok((watchNav!.children || []).some(c => c.href === '/playlists'));
  assert.ok((watchNav!.children || []).some(c => c.href === '/shorts'));

  // 3. Re-scan preserves existing announcementBar, customCode, floatingWidget mode/icon, domains & Home nav
  const existingConfig: ChurchSiteConfig = {
    ...assembled.config,
    navigation: [{ id: 'nav_home', label: 'Home', href: '/' }, ...assembled.config.navigation],
    announcementBar: { enabled: true, message: 'Custom Existing Banner', style: 'urgent', dismissible: true },
    customCode: { headHtml: '<meta name="keep-me" content="yes" />', bodyEndHtml: '' },
    floatingWidget: { enabled: true, mode: 'icon', icon: '⛪️', label: 'Visit Us', position: 'left' },
    domains: [{ hostname: 'www.grace.org', isPrimary: true, status: 'active', cnameTarget: 'sites.barnabassites.com' }],
  };

  const rescanned = await assembleChurchSiteDraft({
    churchId: 'ch_grace',
    sourceUrl: 'https://oldsite.org',
    extracted: { ...extracted, announcementBanner: undefined },
    hostedMediaMap: hostedMedia,
    sermons: sampleSermons,
    playlists: samplePlaylists,
    tools: fullTools,
    existingConfig,
  });

  assert.equal(rescanned.config.announcementBar?.message, 'Custom Existing Banner');
  assert.equal(rescanned.config.customCode?.headHtml, '<meta name="keep-me" content="yes" />');
  assert.equal(rescanned.config.floatingWidget.mode, 'icon');
  assert.equal(rescanned.config.floatingWidget.icon, '⛪️');
  assert.equal(rescanned.config.floatingWidget.position, 'left');
  assert.equal(rescanned.config.domains.length, 1);
  assert.equal(rescanned.config.navigation[0].href, '/');

  // 4. buildSmartPages=false keeps minimal core routes only
  const minimal = await assembleChurchSiteDraft({
    churchId: 'ch_grace',
    extracted,
    hostedMediaMap: hostedMedia,
    sermons: sampleSermons,
    playlists: samplePlaylists,
    tools: fullTools,
    options: { buildSmartPages: false },
  });
  assert.equal(minimal.pages.some(p => p.slug === '/sunday'), false);
  assert.equal(minimal.pages.some(p => p.slug === '/missions'), false);
  assert.equal(minimal.pages.length, 9);

  console.log('✓ All siteAssembler (all 23 widgets & smart pages) tests passed!');
}

run().catch(err => {
  console.error(err);
  process.exit(1);
});
