/**
 * Unit tests for the AI Tenant Page Builder:
 * - Missing-page suggestions tailored to tenant tools
 * - Auto-binding & hallucinated ID repair across all 24 live Barnabas widgets
 * - Preferred widget guarantee, slug deduplication, hosted media rewriting
 * - Deterministic fallback page construction from prompts & crawled pages
 */
import assert from 'node:assert/strict';
import {
  buildCrawledImageManifest,
  buildDeterministicFallbackPage,
  computeMissingTenantPageSuggestions,
  normalizeAiGeneratedPage,
} from './sitePageBuilder';
import { parseHtmlPage } from './siteCrawler';
import type { BoundBarnabasToolsInventory } from './siteAssembler';
import { SITE_BLOCK_CATALOG } from '../constants/siteThemes';
import type { NativeToolBlockType, SitePage, SiteSermon, SiteYoutubePlaylist } from '../types/siteBuilder';

const ALL_WIDGETS: NativeToolBlockType[] = SITE_BLOCK_CATALOG.filter(
  b => b.category === 'barnabas_tool'
).map(b => b.type as NativeToolBlockType);

const tenantTools: BoundBarnabasToolsInventory = {
  planVisitFormId: 'f_visit',
  contactFormId: 'f_contact',
  forms: [
    { id: 'f_visit', title: 'Plan a Visit' },
    { id: 'f_contact', title: 'Contact' },
  ],
  pcoForms: [{ id: 'pco_1', title: 'Serve Application' }],
  pledgeCampaigns: [{ id: 'camp_real', title: 'Next Gen Building Fund' }],
  newsletterWidgets: [{ id: 'nw_real', title: 'Weekly Digest' }],
  photoAlbums: [{ id: 'alb_gal', title: 'Easter 2026', publicGalleryToken: 'real_gal_tok' }],
  uploadAlbums: [{ id: 'alb_up', title: 'Camp Upload', guestUploadToken: 'real_up_tok' }],
  bulletins: [{ id: 'bul_real', title: 'Sunday Bulletin', status: 'published', publishedAt: 1700000000 }],
  polls: [{ id: 'poll_real', title: 'Summer Picnic Poll', status: 'active' }],
  notes: [{ id: 'note_real', title: 'John 15 Notes', status: 'published' }],
  featuredEvent: { eventId: 'ev_real', eventSource: 'registrations' },
  hasPcoConnection: true,
  hasPcoEvents: true,
  hasPcoGroups: true,
  hasPcoRegistrations: true,
  hasPrayerWallActivity: true,
  churchGivingUrl: 'https://mychurch.churchcenter.com/giving',
  churchNameFromDb: 'Oak Creek Church',
};

const sermons: SiteSermon[] = [
  {
    id: 'abc12345678',
    videoId: 'abc12345678',
    title: 'Abiding in the Vine',
    slug: 'abiding-in-the-vine',
    thumbnailUrl: 'https://i.ytimg.com/vi/abc12345678/hqdefault.jpg',
    publishedAt: '2026-12-27T15:00:00Z',
    isShort: false,
    youtubeUrl: 'https://www.youtube.com/watch?v=abc12345678',
  },
];

const playlists: SiteYoutubePlaylist[] = [
  {
    id: 'PLreal1234567890',
    playlistId: 'PLreal1234567890',
    title: 'Gospel of John',
    slug: 'gospel-of-john',
    itemCount: 10,
    youtubeUrl: 'https://www.youtube.com/playlist?list=PLreal1234567890',
    videoIds: ['abc12345678'],
  },
];

// 1. Personalized Missing Page Suggestions prioritize missing pages with active tenant tools
const existingPages: Array<Pick<SitePage, 'id' | 'slug' | 'enabled'>> = [
  { id: 'home', slug: '/', enabled: true },
  { id: 'visit', slug: '/visit', enabled: true },
  { id: 'prayer', slug: '/prayer', enabled: true }, // already exists -> should sort after missing pages
];

const suggestions = computeMissingTenantPageSuggestions({
  churchName: 'Oak Creek Church',
  existingPages,
  tools: tenantTools,
  sermons,
  playlists,
});

assert.ok(suggestions.length >= 7);
const sundaySug = suggestions.find(s => s.id === 'sunday_hub')!;
assert.equal(sundaySug.priority, 'high');
assert.equal(sundaySug.alreadyExists, false);
assert.ok(sundaySug.reason.includes('Digital Bulletin'));

const prayerSug = suggestions.find(s => s.id === 'prayer_care')!;
assert.equal(prayerSug.alreadyExists, true);
assert.ok(
  suggestions.findIndex(s => s.id === 'sunday_hub') < suggestions.findIndex(s => s.id === 'prayer_care'),
  'Missing high-priority pages should appear before already-existing pages'
);

// 2. normalizeAiGeneratedPage repairs hallucinated IDs and guarantees all preferred widgets
const normalized = normalizeAiGeneratedPage({
  raw: {
    title: 'Sunday Hub',
    slug: '/visit', // collides with existing /visit -> should become /visit-2
    blocks: [
      { type: 'tool_form', heading: 'RSVP', data: { formId: 'FAKE_HALLUCINATED_ID', formPurpose: 'visit' } },
      { type: 'tool_pledge_campaign', heading: 'Give', data: { campaignId: 'FAKE_CAMP' } },
      { type: 'tool_poll', heading: 'Vote', data: { pollId: 'FAKE_POLL' } },
      { type: 'tool_newsletter', heading: 'Subscribe', data: { widgetId: 'FAKE_NEWS' } },
      { type: 'tool_photo_gallery', heading: 'Photos', data: { albumId: 'FAKE', galleryToken: 'BAD' } },
      { type: 'tool_photo_upload', heading: 'Upload', data: { albumId: 'FAKE', uploadToken: 'BAD' } },
      { type: 'tool_bulletin', heading: 'Bulletin', data: { bulletinId: 'FAKE_BUL' } },
      { type: 'tool_sermon_notes', heading: 'Notes', data: { noteId: 'FAKE_NOTE' } },
      { type: 'tool_youtube_featured', heading: 'Video', data: { videoId: 'not-valid' } },
      { type: 'tool_youtube_playlists', heading: 'Series', data: { playlistId: 'FAKE_PL' } },
      { type: 'tool_giving', heading: 'Generosity', data: { givingUrl: 'javascript:evil()' } },
      {
        type: 'split_feature',
        heading: 'Welcome',
        data: { body: 'Hello!', images: ['https://old.org/pic.jpg'] },
      },
    ],
  },
  churchName: 'Oak Creek Church',
  tools: tenantTools,
  sermons,
  playlists,
  hostedMediaMap: new Map([['https://old.org/pic.jpg', 'https://firebasestorage.googleapis.com/hosted.webp']]),
  existingSlugs: ['/', '/visit'],
  preferredWidgets: ALL_WIDGETS,
});

assert.equal(normalized.page.slug, '/visit-2');

const byType = new Map(normalized.page.draftBlocks.map(b => [b.type, b]));
assert.equal(byType.get('tool_form')?.data.formId, 'f_visit');
assert.equal(byType.get('tool_pledge_campaign')?.data.campaignId, 'camp_real');
assert.equal(byType.get('tool_poll')?.data.pollId, 'poll_real');
assert.equal(byType.get('tool_newsletter')?.data.widgetId, 'nw_real');
assert.equal(byType.get('tool_photo_gallery')?.data.galleryToken, 'real_gal_tok');
assert.equal(byType.get('tool_photo_upload')?.data.uploadToken, 'real_up_tok');
assert.equal(byType.get('tool_bulletin')?.data.bulletinId, ''); // repaired to auto-latest
assert.equal(byType.get('tool_sermon_notes')?.data.noteId, ''); // repaired to auto-latest
assert.equal(byType.get('tool_youtube_featured')?.data.videoId, 'abc12345678');
assert.equal(byType.get('tool_youtube_playlists')?.data.playlistId, 'PLreal1234567890');
assert.equal(byType.get('tool_giving')?.data.givingUrl, 'https://mychurch.churchcenter.com/giving');
assert.deepEqual(byType.get('split_feature')?.data.images, ['https://firebasestorage.googleapis.com/hosted.webp']);

// Every one of the 24 preferred widgets must be present
for (const wt of ALL_WIDGETS) {
  assert.ok(byType.has(wt), `Expected normalized AI page to include preferred widget ${wt}`);
}
assert.equal(normalized.toolsBound.length, 24);
assert.equal(byType.get('tool_youtube_live')?.data.offlineBehavior, 'hide');

// 3. Deterministic fallback infers widgets cleanly from natural-language prompt
const fallback = buildDeterministicFallbackPage({
  prompt: 'Build a Sunday Hub with our weekly bulletin, sermon notes, prayer wall, and podcast episodes',
  churchName: 'Oak Creek Church',
  tools: tenantTools,
  sermons,
  playlists,
  existingSlugs: ['/'],
  requestedTitle: 'Sunday Hub',
  requestedSlug: '/sunday',
});

const fbTypes = new Set(fallback.page.draftBlocks.map(b => b.type));
assert.equal(fallback.page.slug, '/sunday');
assert.ok(fbTypes.has('tool_bulletin'));
assert.ok(fbTypes.has('tool_sermon_notes'));
assert.ok(fbTypes.has('tool_prayer_request'));
assert.ok(fbTypes.has('tool_podcast'));

// 4. Crawled image manifest preserves nearestHeading, flags repeated placeholders, and strips placeholders during normalization
const mockOutreachCrawl: any = {
  origin: 'https://vbcrowlett.com',
  rootUrl: 'https://vbcrowlett.com/outreach',
  pages: [
    {
      url: 'https://vbcrowlett.com/outreach',
      path: '/outreach',
      title: 'Community Outreach',
      metaDescription: '',
      headings: ['Community Outreach', 'Transportation / Van Ministry', 'Visitation', 'BetterMan'],
      text: 'Community Outreach',
      images: [
        { url: 'https://vbcrowlett.com/logo.png', alt: 'Logo', context: 'logo', occurrences: 1 },
        { url: 'https://vbcrowlett.com/van.jpg', alt: 'Church van', context: 'content', nearestHeading: 'Transportation / Van Ministry', occurrences: 1 },
        { url: 'https://vbcrowlett.com/dunes.jpg', alt: '', context: 'content', nearestHeading: 'Visitation', occurrences: 2 },
      ],
      links: [],
    },
  ],
  discoveredUrls: ['https://vbcrowlett.com/outreach'],
  socialLinks: {},
  givingUrls: [],
  logoCandidates: ['https://vbcrowlett.com/logo.png'],
  heroCandidates: [],
  galleryCandidates: ['https://vbcrowlett.com/van.jpg', 'https://vbcrowlett.com/dunes.jpg'],
  combinedRawText: '',
};

const hostedMap = new Map([
  ['https://vbcrowlett.com/van.jpg', 'https://storage.googleapis.com/hosted/van.webp'],
]);

const { manifest, placeholderUrls } = buildCrawledImageManifest(mockOutreachCrawl, hostedMap);
assert.equal(manifest.length, 2); // Logo excluded
assert.equal(manifest[0].url, 'https://storage.googleapis.com/hosted/van.webp');
assert.equal(manifest[0].nearestHeading, 'Transportation / Van Ministry');
assert.equal(manifest[0].isRepeatedPlaceholder, false);
assert.equal(manifest[1].isRepeatedPlaceholder, true);
assert.equal(placeholderUrls.has('https://vbcrowlett.com/dunes.jpg'), true);

const outreachNormalized = normalizeAiGeneratedPage({
  raw: {
    title: 'Community Outreach',
    slug: '/outreach',
    blocks: [
      {
        type: 'ministries_grid',
        heading: 'Community Outreach',
        data: {
          layout: 'alternating_rows',
          columns: 'auto',
          showImages: true,
          items: [
            {
              name: 'Transportation / Van Ministry',
              description: 'Rides to church in Rowlett and Garland.',
              imageUrl: 'https://vbcrowlett.com/van.jpg',
            },
            {
              name: 'Visitation / Soul Winning',
              description: 'Door-to-door outreach in our community.',
              imageUrl: 'https://vbcrowlett.com/dunes.jpg', // Repeated placeholder must be stripped
            },
          ],
        },
      },
    ],
  },
  churchName: 'Victory Baptist Church',
  tools: tenantTools,
  crawled: mockOutreachCrawl,
  hostedMediaMap: hostedMap,
  existingSlugs: ['/'],
});

const minBlk = outreachNormalized.page.draftBlocks[0];
assert.equal(minBlk.type, 'ministries_grid');
assert.equal(minBlk.data.layout, 'alternating_rows');
assert.equal(minBlk.data.items.length, 2);
assert.equal(minBlk.data.items[0].imageUrl, 'https://storage.googleapis.com/hosted/van.webp');
assert.equal(minBlk.data.items[1].imageUrl, undefined);

// 5. HTML parser accurately pairs image-left / heading-right rows (like vbcrowlett.com/outreach) and counts repeated placeholders
const outreachHtml = `<!doctype html><html><head><title>Community Outreach</title></head><body>
  <header><img class="site-logo" src="https://vbcrowlett.com/logo.png" alt="Victory Logo" /></header>
  <main>
    <h1>Community Outreach</h1>
    <div class="row"><img src="https://vbcrowlett.com/van.jpg" alt="" /><div><h2>Transportation / Van Ministry</h2><p>Rides to church.</p></div></div>
    <div class="row"><img src="https://vbcrowlett.com/bibles.jpg" alt="" /><div><h2>Bible Distribution</h2><p>Free KJV Bibles.</p></div></div>
    <div class="row"><img src="https://vbcrowlett.com/dunes.jpg" alt="" /><div><h2>Visitation / Soul Winning Ministry</h2><p>Door to door outreach.</p></div></div>
    <div class="row"><img src="https://vbcrowlett.com/responders.jpg" alt="" /><div><h2>First Responders Ministry</h2><p>Honoring police and fire.</p></div></div>
    <div class="row"><img src="https://vbcrowlett.com/dunes.jpg" alt="" /><div><h2>BetterMan Ministry</h2><p>Scripture studies for men.</p></div></div>
    <div class="row"><img src="https://vbcrowlett.com/events.jpg" alt="" /><div><h2>Other Events</h2><p>Kids Blast and Christmas caroling.</p></div></div>
  </main>
</body></html>`;
const parsedOutreach = parseHtmlPage(outreachHtml, 'https://vbcrowlett.com/outreach');
const imgByName = new Map(parsedOutreach.page.images.map(i => [i.url, i]));
assert.equal(imgByName.get('https://vbcrowlett.com/van.jpg')?.nearestHeading, 'Transportation / Van Ministry');
assert.equal(imgByName.get('https://vbcrowlett.com/bibles.jpg')?.nearestHeading, 'Bible Distribution');
assert.equal(imgByName.get('https://vbcrowlett.com/responders.jpg')?.nearestHeading, 'First Responders Ministry');
assert.equal(imgByName.get('https://vbcrowlett.com/events.jpg')?.nearestHeading, 'Other Events');
assert.equal(imgByName.get('https://vbcrowlett.com/dunes.jpg')?.occurrences, 2);

console.log('✓ All sitePageBuilder tests passed!');
