/**
 * Unit tests for the AI Tenant Page Builder:
 * - Missing-page suggestions tailored to tenant tools
 * - Auto-binding & hallucinated ID repair across all 23 live Barnabas widgets
 * - Preferred widget guarantee, slug deduplication, hosted media rewriting
 * - Deterministic fallback page construction from prompts & crawled pages
 */
import assert from 'node:assert/strict';
import {
  buildDeterministicFallbackPage,
  computeMissingTenantPageSuggestions,
  normalizeAiGeneratedPage,
} from './sitePageBuilder';
import type { BoundBarnabasToolsInventory } from './siteAssembler';
import { SITE_BLOCK_CATALOG } from '../constants/siteThemes';
import type { NativeToolBlockType, SitePage, SiteSermon, SiteYoutubePlaylist } from '../types/siteBuilder';

const ALL_23_WIDGETS: NativeToolBlockType[] = SITE_BLOCK_CATALOG.filter(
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
  preferredWidgets: ALL_23_WIDGETS,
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

// Every one of the 23 preferred widgets must be present
for (const wt of ALL_23_WIDGETS) {
  assert.ok(byType.has(wt), `Expected normalized AI page to include preferred widget ${wt}`);
}
assert.equal(normalized.toolsBound.length, 23);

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

console.log('✓ All sitePageBuilder tests passed!');
