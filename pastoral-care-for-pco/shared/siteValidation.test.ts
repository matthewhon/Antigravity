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
  normalizeAndValidateAddress,
  normalizeYoutubeSettings,
  slugifyYoutubePlaylist,
  validateExternalCrawlUrl,
  validateExtractedSitePayload,
} from './siteValidation';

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

console.log('✓ All siteValidation tests passed!');
