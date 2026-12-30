/**
 * Verification tests for SSRF guards, custom domain validation, reserved subdomains,
 * and AI address normalization (specifically guarding against the church-name-in-city bug).
 */
import assert from 'node:assert/strict';
import {
  extractYoutubePlaylistId,
  extractYoutubeVideoId,
  isPrivateOrReservedIp,
  isValidBlockType,
  isValidCustomHostname,
  isValidSubdomain,
  MAX_CUSTOM_HTML_LENGTH,
  MAX_SITE_CUSTOM_CODE_LENGTH,
  normalizeAndValidateAddress,
  normalizeAnnouncementBar,
  normalizeCustomHtmlBlockData,
  normalizeSiteCustomCode,
  normalizeYoutubeSettings,
  sanitizeSiteBlocks,
  slugifyYoutubePlaylist,
  validateExternalCrawlUrl,
  validateExtractedSitePayload,
} from './siteValidation';
import {
  computeNextServiceOccurrence,
  isAnnouncementBarActive,
  parsePodcastRssXml,
} from './siteToolHelpers';

// 1. SSRF Private IP & Hostname Protection
assert.equal(isPrivateOrReservedIp('127.0.0.1'), true);
assert.equal(isPrivateOrReservedIp('169.254.169.254'), true);
assert.equal(isPrivateOrReservedIp('10.0.0.5'), true);
assert.equal(isPrivateOrReservedIp('192.168.1.10'), true);
assert.equal(isPrivateOrReservedIp('172.16.0.1'), true);
assert.equal(isPrivateOrReservedIp('::1'), true);
assert.equal(isPrivateOrReservedIp('8.8.8.8'), false);

assert.equal(validateExternalCrawlUrl('http://localhost:8080').ok, false);
assert.equal(validateExternalCrawlUrl('http://169.254.169.254/latest/meta-data').ok, false);
assert.equal(validateExternalCrawlUrl('file:///etc/passwd').ok, false);
assert.equal(validateExternalCrawlUrl('www.vbcrowlett.com').ok, true);

// 2. Subdomain & Custom Hostname Guards
assert.equal(isValidSubdomain('admin').ok, false);
assert.equal(isValidSubdomain('pastoralcare').ok, false);
assert.equal(isValidSubdomain('vbcrowlett').ok, true);
assert.equal(isValidCustomHostname('https://www.vbcrowlett.com/visit').hostname, 'www.vbcrowlett.com');
assert.equal(isValidCustomHostname('https://www.vbcrowlett.com/visit').ok, true);
assert.equal(isValidCustomHostname('127.0.0.1').ok, false);

// 3. Guard Against White Oak Media's "Victory Baptist Church, TX" Address Extraction Bug
const fixedAddr = normalizeAndValidateAddress(
  {
    street: '6821 Lakeview Parkway',
    city: 'Victory Baptist Church', // Simulated LLM extraction artifact
    state: 'TX',
    zip: '75089',
  },
  'Victory Baptist Church',
  'Visit us at 6821 Lakeview Pkwy, Rowlett, TX 75089 every Sunday!'
);
assert.equal(fixedAddr.city, 'Rowlett');
assert.equal(fixedAddr.state, 'TX');
assert.equal(fixedAddr.zip, '75089');

// 4. Full Extracted Payload Normalization
const payload = validateExtractedSitePayload(
  {
    churchName: 'Victory Baptist Church',
    address: { street: '6821 Lakeview Parkway', city: 'Victory Baptist Church', state: 'tx', zip: '75089-1234' },
    legacyRedirects: [
      { fromPath: '/home-page', toPath: '/' },
      { fromPath: '/upcoming-events', toPath: '/events' },
    ],
  },
  'Victory Baptist Church',
  'Located at 6821 Lakeview Parkway, Rowlett, TX 75089.'
);
assert.equal(payload.address.city, 'Rowlett');
assert.equal(payload.address.state, 'TX');
assert.equal(payload.legacyRedirects.length, 2);

// 5. YouTube Video / Playlist Extraction, Block Types & Settings Normalization
assert.equal(isValidBlockType('tool_youtube_featured'), true);
assert.equal(isValidBlockType('tool_youtube_shorts'), true);
assert.equal(isValidBlockType('tool_youtube_playlists'), true);

assert.equal(extractYoutubeVideoId('dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
assert.equal(extractYoutubeVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42'), 'dQw4w9WgXcQ');
assert.equal(extractYoutubeVideoId('https://youtu.be/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
assert.equal(extractYoutubeVideoId('https://www.youtube.com/shorts/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
assert.equal(extractYoutubeVideoId('https://www.youtube.com/live/dQw4w9WgXcQ?feature=share'), 'dQw4w9WgXcQ');
assert.equal(extractYoutubeVideoId('https://evil.example.com/watch?v=dQw4w9WgXcQ'), null);

assert.equal(extractYoutubePlaylistId('PL1234567890abcdef'), 'PL1234567890abcdef');
assert.equal(
  extractYoutubePlaylistId('https://www.youtube.com/playlist?list=PL1234567890abcdef'),
  'PL1234567890abcdef'
);
assert.equal(extractYoutubePlaylistId('https://evil.example.com/?list=PL1234567890abcdef'), null);

assert.equal(slugifyYoutubePlaylist('Book of Romans — 2026 Series!'), 'book-of-romans-2026-series');

const normalizedYt = normalizeYoutubeSettings({
  homepageMode: 'recent_single',
  highlightedVideoId: 'https://youtu.be/dQw4w9WgXcQ',
  enableSermonsPage: false,
  enablePlaylistsHubPage: true,
  enabledPlaylistPageIds: ['PL1234567890abcdef', 'bad', 'PL1234567890abcdef'],
});
assert.equal(normalizedYt.homepageMode, 'recent_single');
assert.equal(normalizedYt.highlightedVideoId, 'dQw4w9WgXcQ');
assert.equal(normalizedYt.enableSermonsPage, false);
assert.equal(normalizedYt.enablePlaylistsHubPage, true);
assert.deepEqual(normalizedYt.enabledPlaylistPageIds, ['PL1234567890abcdef']);
assert.equal(normalizedYt.navGrouping, 'watch_dropdown');
assert.equal(normalizedYt.autoSyncEnabled, true);

// 6. Custom HTML / Embed Code Tool Block Validation & Clamping
assert.equal(isValidBlockType('tool_custom_html'), true);
const normalizedCustomHtml = normalizeCustomHtmlBlockData({
  html: '<iframe src="https://example.com"></iframe>',
  renderMode: 'inline',
  containerWidth: 'full',
  height: 99999,
  autoHeight: false,
  framed: true,
  label: '  Giving Widget  ',
});
assert.equal(normalizedCustomHtml.renderMode, 'inline');
assert.equal(normalizedCustomHtml.containerWidth, 'full');
assert.equal(normalizedCustomHtml.height, 2400);
assert.equal(normalizedCustomHtml.autoHeight, false);
assert.equal(normalizedCustomHtml.framed, true);
assert.equal(normalizedCustomHtml.label, 'Giving Widget');

const oversizedHtml = 'x'.repeat(MAX_CUSTOM_HTML_LENGTH + 500);
const sanitizedBlocks = sanitizeSiteBlocks([
  {
    id: 'html_1',
    type: 'tool_custom_html',
    visible: true,
    data: { html: oversizedHtml, renderMode: 'evil', containerWidth: 'weird', height: 10 },
  },
]);
assert.equal(sanitizedBlocks.length, 1);
assert.equal(sanitizedBlocks[0].data.html.length, MAX_CUSTOM_HTML_LENGTH);
assert.equal(sanitizedBlocks[0].data.renderMode, 'sandboxed');
assert.equal(sanitizedBlocks[0].data.containerWidth, 'contained');
assert.equal(sanitizedBlocks[0].data.height, 100);
assert.equal(sanitizedBlocks[0].data.autoHeight, true);

// 7. All Extended Barnabas Website Tools Block Types, Announcement Bar, Custom Code & Helpers
for (const bt of [
  'tool_featured_event',
  'tool_bulletin',
  'tool_poll',
  'tool_assessment',
  'tool_sermon_notes',
  'tool_photo_upload',
  'tool_forms_directory',
  'tool_livestream_banner',
  'tool_prayer_request',
  'tool_podcast',
]) {
  assert.equal(isValidBlockType(bt), true, `Expected ${bt} to be valid`);
}

const bar = normalizeAnnouncementBar({
  enabled: true,
  message: '  Easter Services at 9 & 11 AM  ',
  ctaLabel: 'Plan a Visit',
  ctaHref: 'visit',
  style: 'urgent',
  expiresAt: '2099-12-31',
});
assert.equal(bar.enabled, true);
assert.equal(bar.message, 'Easter Services at 9 & 11 AM');
assert.equal(bar.ctaHref, '/visit');
assert.equal(bar.style, 'urgent');
assert.equal(isAnnouncementBarActive(bar, new Date('2026-12-29T12:00:00Z')), true);
assert.equal(isAnnouncementBarActive({ ...bar, expiresAt: '2020-01-01' }, new Date('2026-12-29T12:00:00Z')), false);

const customCode = normalizeSiteCustomCode({
  headHtml: '<meta name="verify" content="123" />' + 'a'.repeat(MAX_SITE_CUSTOM_CODE_LENGTH + 100),
  bodyEndHtml: '<script>console.log(1)</script>',
});
assert.equal(customCode.headHtml?.length, MAX_SITE_CUSTOM_CODE_LENGTH);
assert.equal(customCode.bodyEndHtml, '<script>console.log(1)</script>');

const sampleRss = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd">
  <channel>
    <title><![CDATA[Grace Church Sermons]]></title>
    <description>Weekly Sunday messages</description>
    <itunes:image href="https://cdn.example.com/cover.jpg" />
    <item>
      <title>Walking in Faith</title>
      <guid>ep-1</guid>
      <pubDate>Sun, 27 Dec 2026 15:00:00 GMT</pubDate>
      <itunes:duration>42:18</itunes:duration>
      <enclosure url="https://cdn.example.com/ep1.mp3" type="audio/mpeg" length="12345" />
    </item>
  </channel>
</rss>`;
const parsedFeed = parsePodcastRssXml(sampleRss, 10);
assert.equal(parsedFeed.title, 'Grace Church Sermons');
assert.equal(parsedFeed.imageUrl, 'https://cdn.example.com/cover.jpg');
assert.equal(parsedFeed.episodes.length, 1);
assert.equal(parsedFeed.episodes[0].title, 'Walking in Faith');
assert.equal(parsedFeed.episodes[0].audioUrl, 'https://cdn.example.com/ep1.mp3');
assert.equal(parsedFeed.episodes[0].duration, '42:18');

const nextSvc = computeNextServiceOccurrence(
  [{ id: '1', day: 'Sundays', time: '9:00 & 11:00 AM', label: 'Worship Service' }],
  new Date(2026, 11, 29, 10, 0, 0) // Tuesday Dec 29, 2026
);
assert.ok(nextSvc);
assert.equal(nextSvc.targetDate.getDay(), 0); // Sunday
assert.equal(nextSvc.targetDate.getHours(), 9);
assert.equal(nextSvc.targetDate.getMinutes(), 0);

console.log('✓ All siteValidation tests passed!');
