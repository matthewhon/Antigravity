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
  isValidThemeId,
  MAX_CUSTOM_HTML_LENGTH,
  MAX_SITE_CUSTOM_CODE_LENGTH,
  normalizeAndValidateAddress,
  normalizeAnnouncementBar,
  normalizeCustomHtmlBlockData,
  normalizeFooterSocial,
  normalizeGivingBlockData,
  normalizeHeaderTopBar,
  normalizeHistoryTimelineData,
  normalizeMinistriesGridData,
  normalizeNextStepsBlockData,
  normalizePhotoCardsBlockData,
  normalizeServiceTimesMapData,
  normalizeSiteCustomCode,
  normalizeSocialLinksBlockData,
  normalizeStaffGridData,
  normalizeYoutubeSettings,
  resolveHeaderTopBarText,
  sanitizeServiceTimes,
  sanitizeSiteBlocks,
  sanitizeSiteColorOverrides,
  sanitizeSocialLinks,
  slugifyYoutubePlaylist,
  VALID_HISTORY_TIMELINE_LAYOUTS,
  VALID_MINISTRIES_LIST_LAYOUTS,
  VALID_NEXT_STEPS_LAYOUTS,
  VALID_PHOTO_CARDS_LAYOUTS,
  VALID_SOCIAL_LINKS_LAYOUTS,
  VALID_STAFF_GRID_LAYOUTS,
  validateExternalCrawlUrl,
  validateExtractedSitePayload,
} from './siteValidation';
import {
  getSiteTheme,
  getSiteThemeCssVars,
  getThemeGoogleFontsUrl,
  hasCustomSiteColors,
  resolveSiteThemeColors,
  resolveSiteThemeId,
  SITE_BLOCK_CATALOG,
  SITE_COLOR_PRESETS,
  SITE_THEME_LIST,
  GIVING_SECTION_LAYOUTS,
  HISTORY_TIMELINE_LAYOUTS,
  MINISTRIES_LIST_LAYOUTS,
  SERVICE_TIMES_MAP_LAYOUTS,
  SOCIAL_LINKS_LAYOUTS,
  STAFF_GRID_LAYOUTS,
} from '../constants/siteThemes';
import {
  buildYoutubeLiveChatUrl,
  buildYoutubeLiveEmbedUrl,
  computeNextServiceOccurrence,
  DIRECT_EXTERNAL_IFRAME_ALLOW,
  DIRECT_EXTERNAL_IFRAME_SANDBOX,
  extractDirectExternalIframeEmbed,
  extractSocialHandle,
  extractTimelineYoutubeId,
  extractVimeoVideoInfo,
  formatChurchGivingAddress,
  groupTimelineItemsByYear,
  isChurchCenterGivingUrl,
  normalizeButtonLinksBlockData,
  normalizeWidgetPhotoSize,
  parseTimelineMonthIndex,
  resolveChurchSocialLinks,
  resolveFooterSocialConfig,
  resolveSocialLinksBlockItems,
  SOCIAL_PLATFORM_CATALOG,
  sortTimelineItems,
  getBlockBackgroundConfig,
  getBlockImageFocus,
  getBlockSectionCta,
  getMinistriesAspectRatioCss,
  getSectionVerticalRailLabel,
  getStaffAspectRatioCss,
  normalizeYoutubeLiveBlockData,
  resolveHeroPills,
  resolveRatioScaledPhotoHeight,
  sanitizeHeroPills,
  sanitizeYoutubeChannelInput,
  getBlockVideoConfig,
  getImageFocusCssStyle,
  isAnnouncementBarActive,
  isBannerBackgroundBlock,
  isCustomImageFocus,
  normalizeImageFocus,
  parsePodcastRssXml,
  resolvePledgeCampaignDisplayConfig,
  sanitizePledgeActionHref,
  sanitizePledgeCustomButtons,
  sanitizeSectionCtaDraft,
  sanitizeSectionCtaHref,
  supportsBlockBackgroundImage,
  supportsSectionCta,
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

// Section & banner background image helper tests
assert.equal(supportsBlockBackgroundImage('tool_giving'), true);
assert.equal(supportsBlockBackgroundImage('cta_banner'), true);
assert.equal(supportsBlockBackgroundImage('next_steps'), true);
assert.equal(supportsBlockBackgroundImage('hero'), false);
assert.equal(isBannerBackgroundBlock('tool_giving'), true);
assert.equal(isBannerBackgroundBlock('next_steps'), false);

const givingBg = getBlockBackgroundConfig({
  type: 'tool_giving',
  data: {
    backgroundImageUrl: 'https://cdn.example.com/giving.jpg',
    backgroundOverlay: 'brand',
    backgroundOverlayOpacity: 120,
    backgroundPosition: 'top',
  },
});
assert.ok(givingBg);
assert.equal(givingBg.placement, 'card');
assert.equal(givingBg.overlay, 'brand');
assert.equal(givingBg.opacityPct, 90);
assert.equal(givingBg.objectPosition, 'top');

const fullBleedGivingBg = getBlockBackgroundConfig({
  type: 'tool_giving',
  data: {
    backgroundImageUrl: 'https://cdn.example.com/giving.jpg',
    backgroundPlacement: 'section',
    backgroundOverlay: 'light',
    backgroundOverlayOpacity: 5,
  },
});
assert.ok(fullBleedGivingBg);
assert.equal(fullBleedGivingBg.placement, 'section');
assert.equal(fullBleedGivingBg.isLightOverlay, true);
assert.equal(fullBleedGivingBg.opacityPct, 15);

const nextStepsBg = getBlockBackgroundConfig({
  type: 'next_steps',
  data: { backgroundImageUrl: 'https://cdn.example.com/church.jpg', backgroundPlacement: 'card' },
});
assert.ok(nextStepsBg);
assert.equal(nextStepsBg.placement, 'section'); // Non-banner blocks always render full-width section bg

const unsafeBg = getBlockBackgroundConfig({
  type: 'tool_giving',
  data: { backgroundImageUrl: 'javascript:alert(1)' },
});
assert.equal(unsafeBg, null);

// Hero & Welcome Story video config parser tests
const ytHeroVid = getBlockVideoConfig({
  type: 'hero',
  data: { videoUrl: 'https://youtu.be/dQw4w9WgXcQ' },
});
assert.ok(ytHeroVid);
assert.equal(ytHeroVid.provider, 'youtube');
assert.equal(ytHeroVid.videoId, 'dQw4w9WgXcQ');
assert.equal(ytHeroVid.mode, 'ambient');
assert.ok(ytHeroVid.embedAmbientUrl?.includes('youtube-nocookie.com/embed/dQw4w9WgXcQ'));

const vimeoStoryVid = getBlockVideoConfig({
  type: 'split_feature',
  data: { videoUrl: 'https://vimeo.com/123456789/ab12cd34' },
});
assert.ok(vimeoStoryVid);
assert.equal(vimeoStoryVid.provider, 'vimeo');
assert.equal(vimeoStoryVid.videoId, '123456789');
assert.equal(vimeoStoryVid.vimeoHash, 'ab12cd34');
assert.equal(vimeoStoryVid.mode, 'playable');
assert.ok(vimeoStoryVid.embedPlayableUrl?.includes('h=ab12cd34'));

const mp4HeroVid = getBlockVideoConfig({
  type: 'hero',
  data: {
    videoUrl: 'https://storage.googleapis.com/bucket/sunday-loop.mp4',
    images: ['https://cdn.example.com/poster.jpg'],
  },
});
assert.ok(mp4HeroVid);
assert.equal(mp4HeroVid.provider, 'direct');
assert.equal(mp4HeroVid.posterUrl, 'https://cdn.example.com/poster.jpg');
assert.equal(extractVimeoVideoInfo('https://example.com/123456'), null);

const unsafeVid = getBlockVideoConfig({
  type: 'hero',
  data: { videoUrl: 'javascript:alert(1)' },
});
assert.equal(unsafeVid, null);

// 8. Extended ExtractedSitePayload Validation (Podcast, Livestream, Featured Video, Custom Embeds & Pages)
const richPayload = validateExtractedSitePayload(
  {
    churchName: 'Grace Fellowship',
    address: { street: '400 Oak St', city: 'Plano', state: 'tx', zip: '75024' },
    featuredYoutubeVideoId: 'https://youtu.be/dQw4w9WgXcQ',
    livestreamUrl: 'https://grace.online.church/',
    podcast: {
      rssFeedUrl: 'https://feeds.buzzsprout.com/12345.rss',
      applePodcastsUrl: 'https://podcasts.apple.com/us/podcast/grace/id123',
      spotifyUrl: 'https://open.spotify.com/show/abc123',
    },
    hasPrayerPage: true,
    hasBulletinOrNotesPage: true,
    hasAssessmentOrServePage: true,
    announcementBanner: {
      message: '  Easter Sunday Services at 9 & 11 AM  ',
      ctaLabel: 'Plan a Visit',
      ctaHref: 'visit',
      style: 'warm',
    },
    nextSteps: [
      { title: 'Visit Sunday', description: 'Meet our team.', ctaLabel: 'Plan Visit', ctaHref: '/visit' },
    ],
    customEmbeds: [
      { pagePath: '/missions', label: 'Missions Map', sourceUrl: 'https://example.org/embed/map' },
      { pagePath: '/', label: 'Bad JS', sourceUrl: 'javascript:alert(1)' },
    ],
    customPages: [
      {
        slug: 'missions',
        title: 'Global Missions',
        bodyHtml: '<p>Serving locally and globally.</p>',
        suggestedWidgets: ['tool_giving', 'invalid_widget_xyz', 'tool_photo_gallery'],
      },
    ],
  },
  'Grace Fellowship'
);
assert.equal(richPayload.featuredYoutubeVideoId, 'dQw4w9WgXcQ');
assert.equal(richPayload.livestreamUrl, 'https://grace.online.church/');
assert.equal(richPayload.podcast?.rssFeedUrl, 'https://feeds.buzzsprout.com/12345.rss');
assert.equal(richPayload.podcast?.applePodcastsUrl, 'https://podcasts.apple.com/us/podcast/grace/id123');
assert.equal(richPayload.podcast?.spotifyUrl, 'https://open.spotify.com/show/abc123');
assert.equal(richPayload.hasPrayerPage, true);
assert.equal(richPayload.announcementBanner?.ctaHref, '/visit');
assert.equal(richPayload.announcementBanner?.style, 'warm');
assert.equal(richPayload.nextSteps?.length, 1);
assert.equal(richPayload.customEmbeds?.length, 1); // javascript: URL filtered out
assert.ok(richPayload.customEmbeds?.[0].html.includes('https://example.org/embed/map'));
assert.equal(richPayload.customPages?.length, 1);
assert.equal(richPayload.customPages?.[0].slug, '/missions');
assert.deepEqual(richPayload.customPages?.[0].suggestedWidgets, ['tool_giving', 'tool_photo_gallery']);

// 9. Pledge Campaign Layouts, Progress Basis, Custom Giving Link & Custom Buttons
assert.equal(sanitizePledgeActionHref('/building-faq'), '/building-faq');
assert.equal(sanitizePledgeActionHref('gracechurch.org/vision'), 'https://gracechurch.org/vision');
assert.equal(sanitizePledgeActionHref('javascript:alert(1)'), '');

const safeBtns = sanitizePledgeCustomButtons([
  { id: 'b1', label: 'Watch Vision Video', href: 'https://youtu.be/abc12345678', style: 'primary' },
  { id: 'b2', label: 'Campaign FAQ', href: '/faq', style: 'link', openInNewTab: false },
  { id: 'b3', label: 'Bad XSS', href: 'javascript:evil()', style: 'outline' },
  { id: 'b4', label: 'Weird Style', href: '/visit', style: 'unknown_style' },
]);
assert.equal(safeBtns.length, 3);
assert.equal(safeBtns[0].openInNewTab, true);
assert.equal(safeBtns[1].style, 'link');
assert.equal(safeBtns[1].openInNewTab, false);
assert.equal(safeBtns[2].style, 'outline');

const sampleCampaign = {
  id: 'camp_1',
  name: 'Building Forward',
  goalCents: 10000000, // $100,000
  totalReceivedCents: 4500000, // $45,000 (45.0%)
  totalPledgedCents: 7250000, // $72,500 (72.5%)
  graphicStyle: 'thermometer',
  progressBasis: 'pledged',
  colorTheme: 'emerald',
  themeMode: 'dark',
  churchCenterUrl: 'https://grace.churchcenter.com/giving?campaign=camp_1',
  givingEmbedMode: 'modal',
  givingButtonText: 'Give Now',
  pledgeButtonText: 'Commit Today',
  customButtons: [{ id: 'cb_1', label: 'Download Brochure', href: 'https://cdn.example.com/brochure.pdf', style: 'secondary' }],
};

// Auto-inherits saved Campaign Pledges settings & custom buttons
const inheritedPledge = resolvePledgeCampaignDisplayConfig(
  { campaignId: 'camp_1', viewMode: 'campaign_card', graphicStyle: 'auto', progressBasis: 'auto', colorTheme: 'auto', themeMode: 'auto' },
  sampleCampaign
);
assert.equal(inheritedPledge.graphicStyle, 'thermometer');
assert.equal(inheritedPledge.progressBasis, 'pledged');
assert.equal(inheritedPledge.colorTheme, 'emerald');
assert.equal(inheritedPledge.themeMode, 'dark');
assert.equal(inheritedPledge.primaryDollars, 72500);
assert.equal(inheritedPledge.primaryPctStr, '72.5');
assert.equal(inheritedPledge.primaryLabel, 'Pledged');
assert.equal(inheritedPledge.givingEmbedMode, 'modal');
assert.equal(inheritedPledge.customButtons.length, 1);
assert.equal(inheritedPledge.customButtons[0].label, 'Download Brochure');

// Block-level overrides (custom give URL switches non-ChurchCenter URL to direct_link, overrides buttons)
const overriddenPledge = resolvePledgeCampaignDisplayConfig(
  {
    campaignId: 'camp_1',
    viewMode: 'studio_native',
    graphicStyle: 'radial_gauge',
    progressBasis: 'received',
    givingButtonUrl: 'https://give.mychurch.org/building',
    givingEmbedMode: 'modal',
    customButtons: [{ id: 'blk_1', label: 'Learn More', href: '/building', style: 'outline', openInNewTab: false }],
  },
  sampleCampaign
);
assert.equal(overriddenPledge.viewMode, 'studio_native');
assert.equal(overriddenPledge.graphicStyle, 'radial_gauge');
assert.equal(overriddenPledge.progressBasis, 'received');
assert.equal(overriddenPledge.primaryDollars, 45000);
assert.equal(overriddenPledge.primaryLabel, 'Given');
assert.equal(overriddenPledge.givingUrl, 'https://give.mychurch.org/building');
assert.equal(overriddenPledge.givingEmbedMode, 'direct_link');
assert.equal(overriddenPledge.customButtons.length, 1);
assert.equal(overriddenPledge.customButtons[0].href, '/building');

// Embed widget view keeps section placement for background images
const embedPledgeBg = getBlockBackgroundConfig({
  type: 'tool_pledge_campaign',
  data: { viewMode: 'embed_widget', backgroundImageUrl: 'https://cdn.example.com/bg.jpg' },
});
assert.equal(embedPledgeBg?.placement, 'section');

// sanitizeSiteBlocks cleans tool_pledge_campaign customButtons and givingButtonUrl
const cleanedPledgeBlocks = sanitizeSiteBlocks([
  {
    id: 'p_1',
    type: 'tool_pledge_campaign',
    visible: true,
    data: {
      givingButtonUrl: 'javascript:bad()',
      customButtons: [
        { label: 'Valid', href: '/give', style: 'primary' },
        { label: 'Evil', href: 'javascript:alert(1)', style: 'primary' },
      ],
    },
  },
]);
assert.equal(cleanedPledgeBlocks[0].data.givingButtonUrl, '');
assert.equal(cleanedPledgeBlocks[0].data.customButtons.length, 1);
assert.equal(cleanedPledgeBlocks[0].data.customButtons[0].href, '/give');

// 10. All 16 Architectural Church Website Templates (including Lavon Drive-inspired Meridian)
assert.equal(SITE_THEME_LIST.length, 16);
for (const tid of [
  'beacon',
  'cornerstone',
  'cathedral',
  'revival',
  'table',
  'editorial',
  'bento',
  'meadow',
  'stillwater',
  'monolith',
  'northshore',
  'citylight',
  'foothills',
  'parish',
  'commons',
  'meridian',
]) {
  assert.equal(isValidThemeId(tid), true, `Expected theme ${tid} to be valid`);
  assert.equal(resolveSiteThemeId(tid), tid);
  const vars = getSiteThemeCssVars(tid);
  assert.ok(vars['--site-font-accent'], `Expected --site-font-accent for ${tid}`);
  assert.ok(getThemeGoogleFontsUrl(tid).startsWith('https://fonts.googleapis.com/css2?'));
}
assert.equal(getSiteTheme('northshore').layout.darkSermonBand, true);
assert.equal(getSiteTheme('citylight').layout.fullBleedHero, true);
assert.equal(getSiteTheme('foothills').layout.fullBleedHero, true);
assert.equal(getSiteTheme('foothills').layout.overlayHeader, true);
assert.equal(getSiteTheme('parish').layout.fullBleedHero, true);
assert.equal(getSiteTheme('commons').layout.fullBleedHero, true);
assert.equal(getSiteTheme('commons').layout.overlayHeader, true);
assert.equal(getSiteTheme('meridian').layout.headerVariant, 'meridian_sharp');
assert.equal(getSiteTheme('meridian').layout.heroVariant, 'framed_social_rail');
assert.equal(getSiteTheme('meridian').layout.fullBleedHero, true);
assert.equal(getSiteTheme('meridian').layout.darkSermonBand, true);
assert.equal(getSiteTheme('meridian').layout.verticalSectionRails, true);
assert.equal(getSiteTheme('meridian').tokens.cardRadius, '0px');
assert.equal(getSiteTheme('meridian').tokens.buttonRadius, '0px');

// 11. Custom Color Overrides, Hex Sanitization & Automatic WCAG Contrast Across All 16 Themes
assert.ok(SITE_COLOR_PRESETS.length >= 12);
for (const presetId of ['berry_teal', 'teal_berry', 'indigo_berry', 'indigo_aurora']) {
  const found = SITE_COLOR_PRESETS.find(p => p.id === presetId);
  assert.ok(found, `Expected quick palette preset ${presetId}`);
  const resolved = resolveSiteThemeColors('meridian', {
    primaryColor: found!.colors.primary,
    accentColor: found!.colors.accent,
    colorOverrides: found!.colors,
  });
  assert.equal(resolved.primary, found!.colors.primary);
  assert.equal(resolved.accent, found!.colors.accent);
  assert.equal(resolved.bg, found!.colors.background);
  assert.equal(resolved.footerBg, found!.colors.footerBg);
}
assert.equal(
  resolveSiteThemeColors('meridian', {
    colorOverrides: SITE_COLOR_PRESETS.find(p => p.id === 'indigo_aurora')!.colors,
  }).text,
  '#F8FAFC'
);
const sanitizedOv = sanitizeSiteColorOverrides({
  primary: '#36c',
  accent: ' #e2a03f ',
  background: 'javascript:alert(1)',
  footerBg: '#123456',
});
assert.deepEqual(sanitizedOv, {
  primary: '#3366CC',
  accent: '#E2A03F',
  footerBg: '#123456',
});
assert.equal(sanitizeSiteColorOverrides({ primary: 'not-a-color' }), undefined);

// Applying custom colors to a non-Beacon template (e.g. parish / foothills / citylight) overrides CSS tokens cleanly
const customBrand = {
  primaryColor: '#FACC15',
  colorOverrides: {
    primary: '#FACC15', // bright yellow -> primaryFg must automatically flip to dark text!
    accent: '#0F172A',  // dark slate -> accentFg must automatically flip to white!
    background: '#111827', // dark canvas -> text must automatically flip to light!
    footerBg: '#F8FAFC',   // light footer -> footerFg must automatically flip to dark!
  },
};
assert.equal(hasCustomSiteColors(customBrand), true);
const customResolved = resolveSiteThemeColors('parish', customBrand);
assert.equal(customResolved.primary, '#FACC15');
assert.equal(customResolved.primaryFg, '#111827');
assert.equal(customResolved.accent, '#0F172A');
assert.equal(customResolved.accentFg, '#FFFFFF');
assert.equal(customResolved.bg, '#111827');
assert.equal(customResolved.text, '#F8FAFC');
assert.equal(customResolved.footerBg, '#F8FAFC');
assert.equal(customResolved.footerFg, '#111827');

const customCssVars = getSiteThemeCssVars('citylight', customBrand);
assert.equal(customCssVars['--site-primary'], '#FACC15');
assert.equal(customCssVars['--site-primary-fg'], '#111827');
assert.equal(customCssVars['--site-accent-fg'], '#FFFFFF');
assert.equal(customCssVars['--site-bg'], '#111827');

// Without colorOverrides, non-Beacon templates preserve their curated signature palettes
assert.equal(hasCustomSiteColors({ primaryColor: '#2F6FED' }), false);
assert.equal(resolveSiteThemeColors('parish', { primaryColor: '#2F6FED' }).primary, '#C15B3E');
assert.equal(resolveSiteThemeColors('beacon', { primaryColor: '#2F6FED' }).primary, '#2F6FED');

// 12. Service Times & Map Layouts Validation & Sanitization
assert.equal(SERVICE_TIMES_MAP_LAYOUTS.length, 6);
for (const layoutId of [
  'split_cards',
  'map_backdrop',
  'stacked_banner',
  'dark_spotlight',
  'editorial_rows',
  'bento_campus',
]) {
  const norm = normalizeServiceTimesMapData({ layout: layoutId, mapHeight: 'tall', showMap: true });
  assert.equal(norm.layout, layoutId);
  assert.equal(norm.mapHeight, 'tall');
  assert.equal(norm.showMap, true);
}
const fallbackStm = sanitizeSiteBlocks([
  {
    id: 'stm_1',
    type: 'service_times_map',
    visible: true,
    data: { layout: 'invalid_layout', mapHeight: 'huge', showMap: false, reverseColumns: true },
  },
]);
assert.equal(fallbackStm[0].data.layout, 'split_cards');
assert.equal(fallbackStm[0].data.mapHeight, 'standard');
assert.equal(fallbackStm[0].data.showMap, false);
assert.equal(fallbackStm[0].data.reverseColumns, true);

// 13. Interactive Image Focal-Point, Zoom & Block Framing Sanitization
assert.deepEqual(normalizeImageFocus(undefined, 'top'), { x: 50, y: 15, zoom: 1 });
assert.deepEqual(normalizeImageFocus(undefined, 'bottom'), { x: 50, y: 85, zoom: 1 });
assert.deepEqual(normalizeImageFocus({ x: -20, y: 140, zoom: 5 }), { x: 0, y: 100, zoom: 2.2 });
assert.deepEqual(normalizeImageFocus({ x: 34.56, y: 22.14, zoom: 0.5 }), { x: 34.6, y: 22.1, zoom: 1 });
assert.equal(isCustomImageFocus({ x: 50, y: 50, zoom: 1 }), false);
assert.equal(isCustomImageFocus({ x: 50, y: 25, zoom: 1 }), true);
assert.equal(isCustomImageFocus({ x: 50, y: 50, zoom: 1.3 }), true);

assert.deepEqual(getImageFocusCssStyle({ x: 40, y: 20, zoom: 1 }), { objectPosition: '40% 20%' });
assert.deepEqual(getImageFocusCssStyle({ x: 35, y: 25, zoom: 1.4 }), {
  objectPosition: '35% 25%',
  transform: 'scale(1.4)',
  transformOrigin: '35% 25%',
});

const urlA = 'https://cdn.example.com/a.jpg';
const urlB = 'https://cdn.example.com/b.jpg';
const heroFocusData = {
  images: [urlA, urlB],
  imageFocuses: {
    [urlA]: { x: 20, y: 30, zoom: 1.25 },
    '1': { x: 75, y: 15, zoom: 1 },
  },
};
assert.deepEqual(getBlockImageFocus(heroFocusData, urlA, 0), { x: 20, y: 30, zoom: 1.25 });
assert.deepEqual(getBlockImageFocus(heroFocusData, urlB, 1), { x: 75, y: 15, zoom: 1 });
assert.deepEqual(getBlockImageFocus(heroFocusData, 'https://cdn.example.com/c.jpg', 2), { x: 50, y: 50, zoom: 1 });

// Background config inherits backgroundFocus and falls back to legacy backgroundPosition
const bgWithFocus = getBlockBackgroundConfig({
  type: 'cta_banner',
  data: {
    backgroundImageUrl: urlA,
    backgroundPosition: 'bottom',
    backgroundFocus: { x: 62, y: 18, zoom: 1.35 },
  },
});
assert.deepEqual(bgWithFocus?.focus, { x: 62, y: 18, zoom: 1.35 });
assert.deepEqual(givingBg.focus, { x: 50, y: 15, zoom: 1 }); // legacy backgroundPosition: 'top'

// sanitizeSiteBlocks clamps backgroundFocus, imageFocuses, and items[i].imageFocus
const framedBlocks = sanitizeSiteBlocks([
  {
    id: 'hero_f',
    type: 'hero',
    visible: true,
    data: {
      images: [urlA],
      imageFocuses: {
        [urlA]: { x: 150, y: -10, zoom: 4.5 },
      },
    },
  },
  {
    id: 'staff_f',
    type: 'staff_grid',
    visible: true,
    data: {
      backgroundImageUrl: urlB,
      backgroundFocus: { x: -5, y: 200, zoom: 0.2 },
      items: [
        { id: 's1', name: 'Pastor Mark', role: 'Lead Pastor', imageUrl: urlA, imageFocus: { x: 48, y: 12, zoom: 1.5 } },
      ],
    },
  },
]);
assert.deepEqual(framedBlocks[0].data.imageFocuses[urlA], { x: 100, y: 0, zoom: 2.2 });
assert.deepEqual(framedBlocks[1].data.backgroundFocus, { x: 0, y: 100, zoom: 1 });
assert.deepEqual(framedBlocks[1].data.items[0].imageFocus, { x: 48, y: 12, zoom: 1.5 });

// 14. Ministries / Item Showcase Multi-Layout Normalization & Sanitization
assert.equal(MINISTRIES_LIST_LAYOUTS.length, 10);
for (const layoutId of [
  'theme_auto',
  'alternating_rows',
  'cards_grid',
  'spotlight_grid',
  'horizontal_cards',
  'editorial_list',
  'tabbed_showcase',
  'accent_cards',
  'portrait_tiles',
  'flip_carousel',
]) {
  const norm = normalizeMinistriesGridData({
    layout: layoutId,
    columns: '3',
    imageRatio: '16:9',
    showImages: true,
    alternateSides: false,
    items: [
      {
        id: 'm1',
        name: 'Transportation / Van Ministry',
        schedule: 'Sundays at 10 AM',
        description: 'Rides to church in Rowlett & Garland.',
        imageUrl: 'https://cdn.example.com/van.jpg',
        ctaLabel: 'Request a Ride',
        ctaHref: '/contact',
      },
    ],
  });
  assert.equal(norm.layout, layoutId);
  assert.equal(norm.columns, '3');
  assert.equal(norm.imageRatio, '16:9');
  assert.equal(norm.alternateSides, false);
  assert.equal(norm.items[0].ctaHref, '/contact');
  assert.equal(norm.items[0].schedule, 'Sundays at 10 AM');
}

const sanitizedMinBlock = sanitizeSiteBlocks([
  {
    id: 'min_1',
    type: 'ministries_grid',
    visible: true,
    heading: 'Community Outreach',
    data: {
      layout: 'not_real_layout',
      columns: '9',
      imageRatio: '21:9',
      showImages: false,
      viewAllHref: 'javascript:alert(1)',
      items: [
        {
          name: 'Bible Distribution',
          description: 'Free King James Bibles.',
          imageUrl: 'javascript:evil()',
          ctaLabel: 'Request a Bible',
          ctaHref: 'javascript:alert(2)',
        },
        {
          name: 'First Responders Ministry',
          description: 'Honoring local police, fire, and paramedics.',
          imageUrl: 'https://cdn.example.com/responders.jpg',
          ctaLabel: 'Volunteer',
          ctaHref: 'https://church.example.org/serve',
        },
      ],
    },
  },
]);
assert.equal(sanitizedMinBlock[0].data.layout, 'theme_auto');
assert.equal(sanitizedMinBlock[0].data.columns, 'auto');
assert.equal(sanitizedMinBlock[0].data.imageRatio, '4:3');
assert.equal(sanitizedMinBlock[0].data.showImages, false);
assert.equal(sanitizedMinBlock[0].data.viewAllHref, undefined);
assert.equal(sanitizedMinBlock[0].data.items[0].imageUrl, undefined);
assert.equal(sanitizedMinBlock[0].data.items[0].ctaHref, undefined);
assert.equal(sanitizedMinBlock[0].data.items[1].imageUrl, 'https://cdn.example.com/responders.jpg');
assert.equal(sanitizedMinBlock[0].data.items[1].ctaHref, 'https://church.example.org/serve');

// 14. YouTube Live Player block validation, channel SSRF guard, embed & chat helpers
assert.equal(isValidBlockType('tool_youtube_live'), true);
assert.equal(sanitizeYoutubeChannelInput('UC1234567890123456789012'), 'UC1234567890123456789012');
assert.equal(sanitizeYoutubeChannelInput('@gracechurch'), '@gracechurch');
assert.equal(sanitizeYoutubeChannelInput('https://www.youtube.com/@gracechurch/live'), '@gracechurch');
assert.equal(
  sanitizeYoutubeChannelInput('https://youtube.com/channel/UC1234567890123456789012/streams'),
  'UC1234567890123456789012'
);
assert.equal(sanitizeYoutubeChannelInput('http://127.0.0.1:8080/internal'), '');
assert.equal(sanitizeYoutubeChannelInput('https://evil.example.com/@grace'), '');

const liveCfgDefaults = normalizeYoutubeLiveBlockData({});
assert.equal(liveCfgDefaults.layout, 'cinema_player');
assert.equal(liveCfgDefaults.offlineBehavior, 'hide');
assert.equal(liveCfgDefaults.showUpcoming, false);
assert.equal(liveCfgDefaults.autoplayMuted, true);
assert.equal(liveCfgDefaults.pollIntervalSec, 60);

const liveCfgCustom = normalizeYoutubeLiveBlockData({
  layout: 'player_with_chat',
  offlineBehavior: 'latest_sermon',
  pollIntervalSec: 10, // clamped to 30
  autoplayMuted: false,
  showUpcoming: true,
});
assert.equal(liveCfgCustom.layout, 'player_with_chat');
assert.equal(liveCfgCustom.offlineBehavior, 'latest_sermon');
assert.equal(liveCfgCustom.pollIntervalSec, 30);
assert.equal(liveCfgCustom.autoplayMuted, false);
assert.equal(liveCfgCustom.showUpcoming, true);

assert.ok(
  buildYoutubeLiveEmbedUrl('dQw4w9WgXcQ', { autoplay: true, muted: true }).startsWith(
    'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?'
  )
);
assert.equal(buildYoutubeLiveEmbedUrl('not-valid-id'), '');
assert.equal(
  buildYoutubeLiveChatUrl('dQw4w9WgXcQ', 'www.gracechurch.org'),
  'https://www.youtube.com/live_chat?v=dQw4w9WgXcQ&embed_domain=www.gracechurch.org'
);
assert.equal(buildYoutubeLiveChatUrl('dQw4w9WgXcQ', 'bad host!'), '');

// 15. Overall Section CTA Button Helpers & Sanitization
assert.equal(supportsSectionCta('ministries_grid'), true);
assert.equal(supportsSectionCta('staff_grid'), true);
assert.equal(supportsSectionCta('beliefs_accordion'), true);
assert.equal(supportsSectionCta('next_steps'), true);
assert.equal(supportsSectionCta('rich_text'), true);
assert.equal(supportsSectionCta('tool_events'), true);
assert.equal(supportsSectionCta('hero'), false);
assert.equal(supportsSectionCta('cta_banner'), false);
assert.equal(supportsSectionCta('split_feature'), false);
assert.equal(supportsSectionCta('service_times_map'), false);

assert.equal(sanitizeSectionCtaHref('/ministries'), '/ministries');
assert.equal(sanitizeSectionCtaHref('about'), '/about');
assert.equal(sanitizeSectionCtaHref('gracechurch.org/serve'), 'https://gracechurch.org/serve');
assert.equal(sanitizeSectionCtaHref('javascript:alert(1)'), '');
assert.equal(sanitizeSectionCtaHref('data:text/html,<script>alert(1)</script>'), '');

const validSectionCta = getBlockSectionCta({
  type: 'ministries_grid',
  data: {
    sectionCta: {
      label: '  Explore All Ministries  ',
      href: '/ministries',
      style: 'outline',
      align: 'left',
      openInNewTab: false,
    },
  },
});
assert.deepEqual(validSectionCta, {
  label: 'Explore All Ministries',
  href: '/ministries',
  style: 'outline',
  align: 'left',
  openInNewTab: false,
});

// Incomplete or hero-attached sectionCta does not render
assert.equal(
  getBlockSectionCta({ type: 'staff_grid', data: { sectionCta: { label: 'Meet Team', href: '' } } }),
  null
);
assert.equal(
  getBlockSectionCta({ type: 'hero', data: { sectionCta: { label: 'Visit', href: '/visit' } } }),
  null
);
assert.equal(sanitizeSectionCtaDraft({ label: '', href: '' }), undefined);

const sanitizedSectionCtaBlocks = sanitizeSiteBlocks([
  {
    id: 'min_sec_cta',
    type: 'ministries_grid',
    visible: true,
    data: {
      sectionCta: {
        label: 'View Ministries',
        href: 'ministries',
        style: 'evil_style',
        align: 'diagonal',
      },
      items: [],
    },
  },
  {
    id: 'staff_xss_cta',
    type: 'staff_grid',
    visible: true,
    data: {
      sectionCta: {
        label: 'Contact Us',
        href: 'javascript:alert(1)',
      },
      items: [],
    },
  },
]);
assert.deepEqual(sanitizedSectionCtaBlocks[0].data.sectionCta, {
  label: 'View Ministries',
  href: '/ministries',
  style: 'primary',
  align: 'center',
  openInNewTab: false,
});
assert.equal(sanitizedSectionCtaBlocks[1].data.sectionCta.href, '');
assert.equal(getBlockSectionCta(sanitizedSectionCtaBlocks[1]), null);

// Unified Widget Photo Size slider normalization & sanitization
assert.equal(normalizeWidgetPhotoSize(undefined, 120, 420), undefined);
assert.equal(normalizeWidgetPhotoSize(0, 120, 420), undefined);
assert.equal(normalizeWidgetPhotoSize('auto', 120, 420), undefined);
assert.equal(normalizeWidgetPhotoSize(240, 120, 420), 240);
assert.equal(normalizeWidgetPhotoSize(40, 120, 420), 120);
assert.equal(normalizeWidgetPhotoSize(999, 120, 420), 420);

const sanitizedPhotoSizeBlocks = sanitizeSiteBlocks([
  { id: 'ev_ps', type: 'tool_events', visible: true, data: { photoSize: 280.4 } },
  { id: 'min_ps', type: 'ministries_grid', visible: true, data: { photoSize: 320, items: [] } },
  { id: 'stf_ps', type: 'staff_grid', visible: true, data: { photoSize: 20, items: [] } },
  { id: 'gal_ps', type: 'tool_photo_gallery', visible: true, data: { photoSize: 999 } },
  { id: 'clr_ps', type: 'tool_groups', visible: true, data: { photoSize: 0 } },
]);
assert.equal(sanitizedPhotoSizeBlocks[0].data.photoSize, 280);
assert.equal(sanitizedPhotoSizeBlocks[1].data.photoSize, 320);
assert.equal(sanitizedPhotoSizeBlocks[2].data.photoSize, 48);
assert.equal(sanitizedPhotoSizeBlocks[3].data.photoSize, 480);
assert.equal('photoSize' in sanitizedPhotoSizeBlocks[4].data, false);

// 16. Mobile Buttons & Custom Text (`button_links`) block validation & normalization
assert.equal(isValidBlockType('button_links'), true);
assert.equal(supportsSectionCta('button_links'), false);
assert.equal(supportsBlockBackgroundImage('button_links'), true);

const buttonLinksCatalogEntry = SITE_BLOCK_CATALOG.find(item => item.type === 'button_links');
assert.ok(buttonLinksCatalogEntry, 'button_links should exist in SITE_BLOCK_CATALOG');
assert.equal(buttonLinksCatalogEntry!.category, 'content');
const defaultBtnBlock = buttonLinksCatalogEntry!.createDefault();
assert.equal(defaultBtnBlock.type, 'button_links');
assert.equal(defaultBtnBlock.data.layout, 'stack');
assert.equal(defaultBtnBlock.data.containerWidth, 'mobile');
assert.equal(defaultBtnBlock.data.padding, 'compact');
assert.ok(Array.isArray(defaultBtnBlock.data.buttons) && defaultBtnBlock.data.buttons.length >= 2);

const normalizedBtns = normalizeButtonLinksBlockData({
  body: '  Welcome to our mobile hub!\nTap any option below.  ',
  textPosition: 'below',
  layout: 'grid_2',
  buttonSize: 'large',
  align: 'left',
  containerWidth: 'medium',
  padding: 'standard',
  showArrows: false,
  buttons: [
    { id: 'b1', label: 'Visit Us', href: 'visit', style: 'primary', icon: '👋' },
    { id: 'b2', label: 'Give', href: 'gracechurch.org/give', style: 'card', subtitle: 'Fast online giving' },
    { id: 'b3', label: 'Call Office', href: 'tel:9724752847', style: 'outline' },
    { id: 'b4', label: 'Bad XSS', href: 'javascript:alert(1)', style: 'invalid_style' },
  ],
});
assert.equal(normalizedBtns.layout, 'grid_2');
assert.equal(normalizedBtns.buttonSize, 'large');
assert.equal(normalizedBtns.align, 'left');
assert.equal(normalizedBtns.containerWidth, 'medium');
assert.equal(normalizedBtns.padding, 'standard');
assert.equal(normalizedBtns.textPosition, 'below');
assert.equal(normalizedBtns.showArrows, false);
assert.equal(normalizedBtns.buttons[0].href, '/visit');
assert.equal(normalizedBtns.buttons[0].openInNewTab, false);
assert.equal(normalizedBtns.buttons[1].href, 'https://gracechurch.org/give');
assert.equal(normalizedBtns.buttons[1].openInNewTab, true);
assert.equal(normalizedBtns.buttons[1].subtitle, 'Fast online giving');
assert.equal(normalizedBtns.buttons[2].href, 'tel:9724752847');
assert.equal(normalizedBtns.buttons[3].href, '');
assert.equal(normalizedBtns.buttons[3].style, 'primary');

// Buttons-only and Text-only modes pass sanitizeSiteBlocks intact
const sanitizedButtonLinksBlocks = sanitizeSiteBlocks([
  {
    id: 'mob_btns_only',
    type: 'button_links',
    visible: true,
    heading: '',
    data: {
      body: '',
      buttons: [{ id: 'x1', label: 'Events', href: '/events', style: 'primary' }],
    },
  },
  {
    id: 'mob_text_only',
    type: 'button_links',
    visible: true,
    heading: 'Sunday Info',
    data: {
      body: 'Nursery opens 15 minutes before service.',
      buttons: [],
    },
  },
]);
assert.equal(sanitizedButtonLinksBlocks.length, 2);
assert.equal(sanitizedButtonLinksBlocks[0].data.body, '');
assert.equal(sanitizedButtonLinksBlocks[0].data.buttons.length, 1);
assert.equal(sanitizedButtonLinksBlocks[1].data.body, 'Nursery opens 15 minutes before service.');
assert.equal(sanitizedButtonLinksBlocks[1].data.buttons.length, 0);

// 17. Next Steps Pathway (`next_steps`) step editing & sanitization
const normalizedStepsData = normalizeNextStepsBlockData({
  steps: [
    {
      id: 'ns_1',
      stepNumber: '01',
      title: 'Plan a Visit',
      description: 'Let us welcome your family this Sunday.',
      ctaLabel: 'Plan Your Visit',
      ctaHref: 'visit',
    },
    {
      id: 'ns_2',
      stepNumber: '02',
      title: 'Join a Serve Team',
      description: 'Find a ministry team that fits your gifts.',
      ctaLabel: 'Sign Up Online',
      ctaHref: 'gracechurch.org/serve',
    },
    {
      id: 'ns_3',
      stepNumber: '03',
      title: 'Bad Link Step',
      description: 'Blocks javascript protocol links.',
      ctaLabel: 'Click',
      ctaHref: 'javascript:alert(1)',
    },
  ],
});
assert.equal(normalizedStepsData.steps.length, 3);
assert.equal(normalizedStepsData.steps[0].ctaHref, '/visit');
assert.equal(normalizedStepsData.steps[0].openInNewTab, undefined);
assert.equal(normalizedStepsData.steps[1].ctaHref, 'https://gracechurch.org/serve');
assert.equal(normalizedStepsData.steps[1].openInNewTab, true);
assert.equal(normalizedStepsData.steps[2].ctaHref, '');

const sanitizedNextStepsBlocks = sanitizeSiteBlocks([
  {
    id: 'steps_blk_1',
    type: 'next_steps',
    visible: true,
    heading: 'Find Your Next Step',
    subheading: 'Three simple ways to get plugged in.',
    data: {
      steps: Array.from({ length: 15 }, (_, i) => ({
        id: `s_${i}`,
        stepNumber: String(i + 1).padStart(2, '0'),
        title: `Step ${i + 1}`,
        description: `Description ${i + 1}`,
        ctaLabel: 'Learn more',
        ctaHref: '/visit',
      })),
      sectionCta: { label: 'Get Connected', href: '/connect' },
    },
  },
]);
assert.equal(sanitizedNextStepsBlocks[0].data.steps.length, 12);
assert.equal(sanitizedNextStepsBlocks[0].data.sectionCta.href, '/connect');

// 18. Online Giving Section (`tool_giving`) 6 Layouts & Sanitization
assert.equal(GIVING_SECTION_LAYOUTS.length, 6);
for (const layoutId of [
  'accent_banner',
  'split_story',
  'ways_to_give',
  'dark_spotlight',
  'editorial_scripture',
  'bento_impact',
]) {
  const normGive = normalizeGivingBlockData({
    layout: layoutId,
    givingUrl: 'grace.churchcenter.com/giving',
    openInModal: true,
    secondaryCtaLabel: 'Giving FAQ',
    secondaryCtaHref: '/about',
    textToGive: 'Text "GIVE" to 84321',
  });
  assert.equal(normGive.layout, layoutId);
  assert.equal(normGive.givingUrl, 'https://grace.churchcenter.com/giving');
  assert.equal(normGive.openInModal, true);
  assert.equal(normGive.secondaryCtaHref, '/about');
  assert.equal(normGive.textToGive, 'Text "GIVE" to 84321');
}

const sanitizedGivingBlocks = sanitizeSiteBlocks([
  {
    id: 'give_1',
    type: 'tool_giving',
    visible: true,
    heading: 'Partner With Us',
    data: {
      layout: 'not_a_real_layout',
      givingUrl: 'javascript:alert(1)',
      secondaryCtaHref: 'javascript:evil()',
      reverseColumns: true,
      showTrustBadges: false,
      showInPerson: false,
      showMail: false,
      highlights: [
        { id: 'h1', title: 'Local Care', description: 'Serving our city.' },
        { id: 'h2', title: 'Kids', description: 'Raising the next gen.' },
        { id: 'h3', title: 'Missions', description: 'Global outreach.' },
        { id: 'h4', title: 'Youth', description: 'Student ministry.' },
        { id: 'h5', title: 'Clamped Fifth', description: 'Should be dropped.' },
      ],
    },
  },
]);
assert.equal(sanitizedGivingBlocks[0].data.layout, 'accent_banner');
assert.equal(sanitizedGivingBlocks[0].data.givingUrl, '');
assert.equal(sanitizedGivingBlocks[0].data.secondaryCtaHref, '');
assert.equal(sanitizedGivingBlocks[0].data.reverseColumns, true);
assert.equal(sanitizedGivingBlocks[0].data.showTrustBadges, false);
assert.equal(sanitizedGivingBlocks[0].data.showInPerson, false);
assert.equal(sanitizedGivingBlocks[0].data.showMail, false);
assert.equal(sanitizedGivingBlocks[0].data.highlights.length, 4);

assert.equal(isChurchCenterGivingUrl('https://grace.churchcenter.com/giving'), true);
assert.equal(isChurchCenterGivingUrl('https://tithe.ly/give'), false);
assert.equal(
  formatChurchGivingAddress({
    street: '100 Main St',
    city: 'Rowlett',
    state: 'TX',
    zip: '75088',
  }),
  '100 Main St, Rowlett, TX 75088'
);

// 19. Direct External HTTPS Iframe Embed Fast Path (`tool_custom_html`)
const breezeSnippet = `<iframe src="https://lighthousebaptistchurch5573.breezechms.com/embed/calendar/grid?size=medium&color=defined&calendars=eyJpdiI6ImtDSit3Q2x1dnVlWmlZeW9LOHMvR1E9PSIsInZhbHVlIjoiQ3RTSmdxZ21JUkNtVlFkL2trMlRnTXVCVmRVb2wvQ1JJRHFhMUM1TUIvMWdEdnpRUGhzbVRoeGJsektiS2xUdS84M1oxN29zenduNXRIeSswMnVVQXJjelRBeHZrcmJHYzJsYk10YU1USVU9IiwibWFjIjoiNGI4Y2Q0Zjc3MWY2ZDE0YjU5N2YyODBjZDU0OWU5YTM5ODMwOWJhOTY3NDQ1MjRiNTcwZWY1MGE2NGIxNTViNSIsInRhZyI6IiJ9" seamless="seamless" width="700" height="800" scrolling="auto" frameborder="0" style="border-width: 0px;"></iframe>`;
const parsedBreeze = extractDirectExternalIframeEmbed(
  breezeSnippet,
  'https://lbc-marion.barnabassites.com'
);
assert.ok(parsedBreeze);
assert.equal(
  parsedBreeze.src,
  'https://lighthousebaptistchurch5573.breezechms.com/embed/calendar/grid?size=medium&color=defined&calendars=eyJpdiI6ImtDSit3Q2x1dnVlWmlZeW9LOHMvR1E9PSIsInZhbHVlIjoiQ3RTSmdxZ21JUkNtVlFkL2trMlRnTXVCVmRVb2wvQ1JJRHFhMUM1TUIvMWdEdnpRUGhzbVRoeGJsektiS2xUdS84M1oxN29zenduNXRIeSswMnVVQXJjelRBeHZrcmJHYzJsYk10YU1USVU9IiwibWFjIjoiNGI4Y2Q0Zjc3MWY2ZDE0YjU5N2YyODBjZDU0OWU5YTM5ODMwOWJhOTY3NDQ1MjRiNTcwZWY1MGE2NGIxNTViNSIsInRhZyI6IiJ9'
);
assert.equal(parsedBreeze.width, '700px');
assert.equal(parsedBreeze.heightPx, 800);
assert.equal(parsedBreeze.align, 'center');
assert.equal(parsedBreeze.referrerPolicy, 'strict-origin-when-cross-origin');
assert.ok(DIRECT_EXTERNAL_IFRAME_SANDBOX.includes('allow-same-origin'));
assert.ok(DIRECT_EXTERNAL_IFRAME_ALLOW.includes('fullscreen'));

// Decodes &amp; entities in query strings and accepts fallback text (Google Forms / Calendar)
const googleCalSnippet = `<!-- Calendar -->\n<iframe src="https://calendar.google.com/calendar/embed?src=abc%40group.calendar.google.com&amp;ctz=America%2FChicago" width="800" height="600" title="Church Calendar" referrerpolicy="no-referrer">Loading…</iframe>`;
const parsedGcal = extractDirectExternalIframeEmbed(
  googleCalSnippet,
  'https://lbc-marion.barnabassites.com'
);
assert.ok(parsedGcal);
assert.equal(
  parsedGcal.src,
  'https://calendar.google.com/calendar/embed?src=abc%40group.calendar.google.com&ctz=America%2FChicago'
);
assert.equal(parsedGcal.title, 'Church Calendar');
assert.equal(parsedGcal.referrerPolicy, 'no-referrer');
assert.equal(parsedGcal.width, '800px');
assert.equal(parsedGcal.heightPx, 600);

// Preserves responsive 16:9 wrapper div styling (from Inspector "+ 16:9 Iframe" snippet)
const responsiveIframeSnippet = `<div style="position:relative;padding-bottom:56.25%;height:0;overflow:hidden;border-radius:12px;">\n  <iframe src="https://player.vimeo.com/video/123456789" style="position:absolute;top:0;left:0;width:100%;height:100%;border:0;" loading="lazy" allowfullscreen></iframe>\n</div>`;
const parsedResponsive = extractDirectExternalIframeEmbed(
  responsiveIframeSnippet,
  'https://pastoralcare.barnabassoftware.com'
);
assert.ok(parsedResponsive);
assert.equal(parsedResponsive.src, 'https://player.vimeo.com/video/123456789');
assert.equal(parsedResponsive.aspectPaddingBottom, '56.25%');
assert.equal(parsedResponsive.borderRadius, '12px');
assert.equal(parsedResponsive.width, '100%');

// Preserves centered max-width wrapper
const centeredWrapper = `<div style="max-width:720px;margin:0 auto"><iframe src="https://example.org/embed" style="width:100%;height:650px;border:0"></iframe></div>`;
const parsedCentered = extractDirectExternalIframeEmbed(
  centeredWrapper,
  'https://lbc-marion.barnabassites.com'
);
assert.ok(parsedCentered);
assert.equal(parsedCentered.maxWidth, '720px');
assert.equal(parsedCentered.align, 'center');
assert.equal(parsedCentered.heightPx, 650);

// Security guards: reject same-origin, non-HTTPS, private hosts, scripts, event handlers, srcdoc, explicit sandbox, multi-element HTML
assert.equal(
  extractDirectExternalIframeEmbed(
    '<iframe src="https://pastoralcare.barnabassoftware.com/admin"></iframe>',
    'https://pastoralcare.barnabassoftware.com'
  ),
  null
);
assert.equal(
  extractDirectExternalIframeEmbed(
    '<iframe src="https://lbc-marion.barnabassites.com/events"></iframe>',
    'https://lbc-marion.barnabassites.com'
  ),
  null
);
assert.equal(
  extractDirectExternalIframeEmbed(
    '<iframe src="http://insecure.example.com/embed"></iframe>',
    'https://lbc-marion.barnabassites.com'
  ),
  null
);
assert.equal(
  extractDirectExternalIframeEmbed(
    '<iframe src="javascript:alert(1)"></iframe>',
    'https://lbc-marion.barnabassites.com'
  ),
  null
);
assert.equal(
  extractDirectExternalIframeEmbed(
    '<iframe src="https://127.0.0.1:8080/internal"></iframe>',
    'https://lbc-marion.barnabassites.com'
  ),
  null
);
assert.equal(
  extractDirectExternalIframeEmbed(
    '<iframe src="https://localhost/internal"></iframe>',
    'https://lbc-marion.barnabassites.com'
  ),
  null
);
assert.equal(
  extractDirectExternalIframeEmbed(
    '<iframe src="https://example.org/embed" onload="alert(1)"></iframe>',
    'https://lbc-marion.barnabassites.com'
  ),
  null
);
assert.equal(
  extractDirectExternalIframeEmbed(
    '<iframe src="https://example.org/embed" srcdoc="<script>alert(1)</script>"></iframe>',
    'https://lbc-marion.barnabassites.com'
  ),
  null
);
assert.equal(
  extractDirectExternalIframeEmbed(
    '<iframe src="https://example.org/embed" sandbox="allow-forms"></iframe>',
    'https://lbc-marion.barnabassites.com'
  ),
  null
);
assert.equal(
  extractDirectExternalIframeEmbed(
    '<div onclick="alert(1)"><iframe src="https://example.org/embed"></iframe></div>',
    'https://lbc-marion.barnabassites.com'
  ),
  null
);
assert.equal(
  extractDirectExternalIframeEmbed(
    '<div><iframe src="https://example.org/embed"></iframe></div><script>alert(1)</script>',
    'https://lbc-marion.barnabassites.com'
  ),
  null
);
assert.equal(
  extractDirectExternalIframeEmbed(
    '<div>Hello <iframe src="https://example.org/embed"></iframe></div>',
    'https://lbc-marion.barnabassites.com'
  ),
  null
);
assert.equal(
  extractDirectExternalIframeEmbed(
    '<iframe src="https://a.example.org"></iframe><iframe src="https://b.example.org"></iframe>',
    'https://lbc-marion.barnabassites.com'
  ),
  null
);

// 20. Photo Shape + Photo Size proportional scaling
assert.equal(getMinistriesAspectRatioCss('16:9'), '16 / 9');
assert.equal(getMinistriesAspectRatioCss('4:3'), '4 / 3');
assert.equal(getMinistriesAspectRatioCss('1:1'), '1 / 1');
assert.equal(resolveRatioScaledPhotoHeight(undefined, '1:1'), undefined);
assert.equal(resolveRatioScaledPhotoHeight(220, '16:9', { baseline: '4:3' }), 165);
assert.equal(resolveRatioScaledPhotoHeight(220, '4:3', { baseline: '4:3' }), 220);
assert.equal(resolveRatioScaledPhotoHeight(220, '1:1', { baseline: '4:3' }), 293);
assert.equal(resolveRatioScaledPhotoHeight(220, '16:9', { baseline: '16:9' }), 220);
assert.equal(resolveRatioScaledPhotoHeight(220, '1:1', { baseline: '16:9' }), 319);

// 21. Built-in Top Header Bar & Service Times editing / normalization
assert.deepEqual(normalizeHeaderTopBar({}), { enabled: true, customText: '' });
assert.deepEqual(normalizeHeaderTopBar({ enabled: false, customText: '  Custom Banner  ' }), {
  enabled: false,
  customText: 'Custom Banner',
});
assert.deepEqual(normalizeHeaderTopBar({ enabled: true, customText: '   ' }), {
  enabled: true,
  customText: '',
});

const cleanServices = sanitizeServiceTimes([
  { id: 'svc_1', day: '  Sundays ', time: ' 8:45 AM & 11:00 AM ', label: ' Worship Service ', description: ' Nursery available ' },
  { id: '', day: '   ', time: '', label: '' }, // blank row dropped
  { day: 'Wednesdays', time: '7:00 PM', label: 'Bible Study' },
]);
assert.equal(cleanServices.length, 2);
assert.deepEqual(cleanServices[0], {
  id: 'svc_1',
  day: 'Sundays',
  time: '8:45 AM & 11:00 AM',
  label: 'Worship Service',
  description: 'Nursery available',
});
assert.equal(cleanServices[1].id, 'svc_2');
assert.equal(cleanServices[1].day, 'Wednesdays');

const autoTopBar = resolveHeaderTopBarText({
  churchInfo: {
    address: { street: '', city: 'Rowlett', state: 'TX', zip: '' },
    serviceTimes: cleanServices,
  },
  churchName: 'Victory Baptist Church',
});
assert.equal(autoTopBar.visible, true);
assert.equal(autoTopBar.isCustom, false);
assert.equal(autoTopBar.text, 'Sundays · 8:45 AM & 11:00 AM · Rowlett, TX');

const customTopBar = resolveHeaderTopBarText({
  headerTopBar: { enabled: true, customText: 'Join us Sundays at 8:45 & 11:00 AM' },
  churchInfo: {
    address: { street: '', city: 'Rowlett', state: 'TX', zip: '' },
    serviceTimes: cleanServices,
  },
});
assert.equal(customTopBar.visible, true);
assert.equal(customTopBar.isCustom, true);
assert.equal(customTopBar.text, 'Join us Sundays at 8:45 & 11:00 AM');
assert.equal(customTopBar.autoText, 'Sundays · 8:45 AM & 11:00 AM · Rowlett, TX');

const hiddenTopBar = resolveHeaderTopBarText({
  headerTopBar: { enabled: false, customText: 'Hidden text' },
  churchInfo: {
    address: { street: '', city: 'Rowlett', state: 'TX', zip: '' },
    serviceTimes: cleanServices,
  },
});
assert.equal(hiddenTopBar.visible, false);
assert.equal(hiddenTopBar.text, '');

// 22. Editable Hero Bubbles / Pills (Cornerstone, Commons, Northshore & showPills toggle)
const autoCornerstonePills = resolveHeroPills({
  heroVariant: 'centered_pills',
  serviceTimes: [
    { day: 'Sunday', time: '8:45 AM' },
    { day: 'Sunday', time: '10:00 AM' },
  ],
});
assert.equal(autoCornerstonePills.visible, true);
assert.equal(autoCornerstonePills.isCustom, false);
assert.deepEqual(autoCornerstonePills.pills, ['Sunday at 8:45 AM', 'Sunday at 10:00 AM']);

const customCornerstonePills = resolveHeroPills({
  heroVariant: 'centered_pills',
  blockData: { pills: ['  Sundays · 9:00 & 11:00 AM  ', 'Wednesdays at 7 PM', '   '] },
  serviceTimes: [{ day: 'Sunday', time: '8:45 AM' }],
});
assert.equal(customCornerstonePills.visible, true);
assert.equal(customCornerstonePills.isCustom, true);
assert.deepEqual(customCornerstonePills.pills, ['Sundays · 9:00 & 11:00 AM', 'Wednesdays at 7 PM']);

const hiddenCornerstonePills = resolveHeroPills({
  heroVariant: 'centered_pills',
  blockData: { showPills: false, pills: ['Should stay hidden'] },
  serviceTimes: [{ day: 'Sunday', time: '8:45 AM' }],
});
assert.equal(hiddenCornerstonePills.visible, false);
assert.deepEqual(hiddenCornerstonePills.pills, []);

assert.equal(sanitizeHeroPills(undefined), undefined);
assert.deepEqual(sanitizeHeroPills([' A ', '', 'B', 'C', 'D', 'E']), ['A', 'B', 'C', 'D']);

const sanitizedHeroBlocks = sanitizeSiteBlocks([
  {
    id: 'hero_1',
    type: 'hero',
    visible: true,
    heading: 'Welcome',
    data: { showPills: true, pills: ['  Sunday 9 AM  ', '', 'Rowlett, TX'] },
  },
]);
assert.deepEqual(sanitizedHeroBlocks[0].data.pills, ['Sunday 9 AM', 'Rowlett, TX']);
assert.equal(sanitizedHeroBlocks[0].data.showPills, true);

// 23. Leadership & Staff (`staff_grid`) 6 designs, normalization, email validation & aspect ratio helpers
assert.equal(STAFF_GRID_LAYOUTS.length, 6);
for (const opt of STAFF_GRID_LAYOUTS) {
  assert.equal(VALID_STAFF_GRID_LAYOUTS.has(opt.id), true, `Expected ${opt.id} to be a valid staff layout`);
}

const defaultStaff = normalizeStaffGridData({});
assert.equal(defaultStaff.layout, 'avatar_cards');
assert.equal(defaultStaff.columns, 'auto');
assert.equal(defaultStaff.imageRatio, '3:4');
assert.equal(defaultStaff.showImages, true);
assert.equal(defaultStaff.showBio, true);
assert.equal(defaultStaff.showEmail, true);
assert.equal(defaultStaff.alternateSides, true);
assert.deepEqual(defaultStaff.items, []);

const configuredStaff = normalizeStaffGridData({
  layout: 'pastor_spotlight',
  columns: '4',
  imageRatio: '1:1',
  showImages: false,
  showBio: false,
  showEmail: true,
  alternateSides: false,
  items: [
    {
      id: 'st_1',
      name: 'Pastor James Miller',
      role: 'Senior Pastor',
      bio: 'Leading our church since 2012.',
      email: ' james@gracechurch.org ',
      imageUrl: 'https://cdn.example.com/james.jpg',
      imageFocus: { x: 45, y: 20, zoom: 1.2 },
    },
    {
      name: 'Sarah Chen',
      role: 'Worship Director',
      email: 'bad"email@church.org',
      imageUrl: 'javascript:alert(1)',
    },
    null, // non-object entry ignored
  ],
});
assert.equal(configuredStaff.layout, 'pastor_spotlight');
assert.equal(configuredStaff.columns, '4');
assert.equal(configuredStaff.imageRatio, '1:1');
assert.equal(configuredStaff.showImages, false);
assert.equal(configuredStaff.showBio, false);
assert.equal(configuredStaff.showEmail, true);
assert.equal(configuredStaff.alternateSides, false);
assert.equal(configuredStaff.items.length, 2);
assert.equal(configuredStaff.items[0].name, 'Pastor James Miller');
assert.equal(configuredStaff.items[0].role, 'Senior Pastor');
assert.equal(configuredStaff.items[0].email, 'james@gracechurch.org');
assert.equal(configuredStaff.items[0].imageUrl, 'https://cdn.example.com/james.jpg');
assert.deepEqual(configuredStaff.items[0].imageFocus, { x: 45, y: 20, zoom: 1.2 });
assert.equal(configuredStaff.items[1].email, undefined);
assert.equal(configuredStaff.items[1].imageUrl, undefined);

const fallbackStaff = normalizeStaffGridData({
  layout: 'nonexistent_layout',
  columns: '9',
  imageRatio: '21:9',
  items: [{ name: 'Alex' }],
});
assert.equal(fallbackStaff.layout, 'avatar_cards');
assert.equal(fallbackStaff.columns, 'auto');
assert.equal(fallbackStaff.imageRatio, '3:4');

const sanitizedStaffBlocks = sanitizeSiteBlocks([
  {
    id: 'staff_design_1',
    type: 'staff_grid',
    visible: true,
    heading: 'Meet Our Pastors',
    data: {
      layout: 'editorial_rows',
      columns: '3',
      imageRatio: '3:4',
      photoSize: 240,
      showEmail: true,
      alternateSides: true,
      items: [
        {
          id: 'p1',
          name: 'Pastor David',
          role: 'Lead Pastor',
          bio: 'Shepherding our community.',
          email: 'david@church.org',
          imageUrl: 'https://cdn.example.com/david.jpg',
        },
      ],
    },
  },
]);
assert.equal(sanitizedStaffBlocks[0].data.layout, 'editorial_rows');
assert.equal(sanitizedStaffBlocks[0].data.columns, '3');
assert.equal(sanitizedStaffBlocks[0].data.imageRatio, '3:4');
assert.equal(sanitizedStaffBlocks[0].data.photoSize, 240);
assert.equal(sanitizedStaffBlocks[0].data.items[0].email, 'david@church.org');

assert.equal(getStaffAspectRatioCss('3:4'), '3 / 4');
assert.equal(getStaffAspectRatioCss('1:1'), '1 / 1');
assert.equal(getStaffAspectRatioCss('4:3'), '4 / 3');
assert.equal(getStaffAspectRatioCss(undefined), '3 / 4');
assert.equal(resolveRatioScaledPhotoHeight(200, '3:4', { baseline: '4:3', min: 140, max: 520 }), 320);
assert.equal(resolveRatioScaledPhotoHeight(200, '1:1', { baseline: '4:3', min: 140, max: 520 }), 267);
assert.equal(resolveRatioScaledPhotoHeight(200, '4:3', { baseline: '4:3', min: 140, max: 520 }), 200);

// 24. History Timeline (`history_timeline`) widget — Lancaster-style year spine, sorting, grouping & sanitization
assert.equal(isValidBlockType('history_timeline'), true);
assert.equal(supportsSectionCta('history_timeline'), true);
assert.equal(supportsBlockBackgroundImage('history_timeline'), true);
assert.equal(HISTORY_TIMELINE_LAYOUTS.length, 3);
for (const opt of HISTORY_TIMELINE_LAYOUTS) {
  assert.equal(VALID_HISTORY_TIMELINE_LAYOUTS.has(opt.id), true);
}

const timelineCatalogEntry = SITE_BLOCK_CATALOG.find(item => item.type === 'history_timeline');
assert.ok(timelineCatalogEntry, 'history_timeline should exist in SITE_BLOCK_CATALOG');
const defaultTlBlock = timelineCatalogEntry!.createDefault();
assert.equal(defaultTlBlock.type, 'history_timeline');
assert.equal(defaultTlBlock.data.layout, 'center_spine');
assert.ok(Array.isArray(defaultTlBlock.data.items) && defaultTlBlock.data.items.length === 4);

const defaultTlGroups = groupTimelineItemsByYear(defaultTlBlock.data.items, 'manual');
assert.equal(defaultTlGroups.length, 3); // 1986 (1), 1989 (2 side-by-side), 2018 (1)
assert.equal(defaultTlGroups[1].year, '1989');
assert.equal(defaultTlGroups[1].entries.length, 2);

assert.equal(parseTimelineMonthIndex('MAY'), 4);
assert.equal(parseTimelineMonthIndex('Sept.'), 8);
assert.equal(parseTimelineMonthIndex('unknown'), 99);

assert.equal(extractTimelineYoutubeId('https://youtu.be/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
assert.equal(extractTimelineYoutubeId('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=5'), 'dQw4w9WgXcQ');
assert.equal(extractTimelineYoutubeId('https://www.youtube.com/shorts/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
assert.equal(extractTimelineYoutubeId('https://evil.example.com/watch?v=dQw4w9WgXcQ'), '');

const unsortedMilestones = [
  { id: 'a', year: '2018', month: 'OCT', day: '14', title: 'Sanctuary' },
  { id: 'b', year: '1989', month: 'SEP', day: '04', title: 'School' },
  { id: 'c', year: '1989', month: 'MAY', day: '07', title: 'Radio' },
  { id: 'd', year: '1986', month: 'JUN', day: '01', title: 'Founded' },
];
const chronoSorted = sortTimelineItems(unsortedMilestones, 'chronological');
assert.deepEqual(
  chronoSorted.map(e => e.item.id),
  ['d', 'c', 'b', 'a']
);
const revSorted = sortTimelineItems(unsortedMilestones, 'reverse');
assert.deepEqual(
  revSorted.map(e => e.item.id),
  ['a', 'b', 'c', 'd']
);

const normalizedTl = normalizeHistoryTimelineData({
  layout: 'alternating_editorial',
  sortOrder: 'chronological',
  showMedia: true,
  showYearNav: true,
  alternateSingleYears: false,
  items: [
    {
      id: 'm1',
      year: '1989',
      day: '04',
      month: 'SEP',
      title: 'School Begins',
      subtitle: 'Next Generation',
      description: 'Forty-seven founding students.',
      imageUrl: 'https://cdn.example.com/school.jpg',
      imageFocus: { x: 50, y: 25, zoom: 1.15 },
      videoUrl: 'https://youtu.be/dQw4w9WgXcQ',
      ctaLabel: 'Learn More',
      ctaHref: 'about',
    },
    {
      year: '2026',
      title: 'Bad Media Test',
      imageUrl: 'javascript:alert(1)',
      videoUrl: 'https://vimeo.com/123456',
      ctaHref: 'javascript:alert(1)',
    },
  ],
});
assert.equal(normalizedTl.layout, 'alternating_editorial');
assert.equal(normalizedTl.sortOrder, 'chronological');
assert.equal(normalizedTl.showYearNav, true);
assert.equal(normalizedTl.alternateSingleYears, false);
assert.equal(normalizedTl.items.length, 2);
assert.equal(normalizedTl.items[0].videoUrl, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
assert.equal(normalizedTl.items[0].ctaHref, '/about');
assert.deepEqual(normalizedTl.items[0].imageFocus, { x: 50, y: 25, zoom: 1.15 });
assert.equal(normalizedTl.items[1].imageUrl, undefined);
assert.equal(normalizedTl.items[1].videoUrl, undefined);
assert.equal(normalizedTl.items[1].ctaHref, undefined);

const sanitizedTlBlocks = sanitizeSiteBlocks([
  {
    id: 'tl_blk_1',
    type: 'history_timeline',
    visible: true,
    heading: 'Our History',
    data: {
      layout: 'left_rail',
      sortOrder: 'reverse',
      showYearNav: true,
      photoSize: 260,
      items: [{ id: 'x1', year: '1986', title: 'Founded' }],
    },
  },
]);
assert.equal(sanitizedTlBlocks[0].data.layout, 'left_rail');
assert.equal(sanitizedTlBlocks[0].data.sortOrder, 'reverse');
assert.equal(sanitizedTlBlocks[0].data.showYearNav, true);
assert.equal(sanitizedTlBlocks[0].data.photoSize, 260);
assert.equal(sanitizedTlBlocks[0].data.items.length, 1);

// 25. Social Media Links (Info tab 12 channels, Footer Social placement/style, 6-layout `social_links` widget)
assert.equal(isValidBlockType('social_links'), true);
assert.equal(supportsSectionCta('social_links'), true);
assert.equal(supportsBlockBackgroundImage('social_links'), true);
assert.equal(SOCIAL_PLATFORM_CATALOG.length, 12);
assert.equal(SOCIAL_LINKS_LAYOUTS.length, 6);
for (const opt of SOCIAL_LINKS_LAYOUTS) {
  assert.equal(VALID_SOCIAL_LINKS_LAYOUTS.has(opt.id), true);
}

const socialCatalogEntry = SITE_BLOCK_CATALOG.find(item => item.type === 'social_links');
assert.ok(socialCatalogEntry, 'social_links should exist in SITE_BLOCK_CATALOG');
const defaultSocialBlock = socialCatalogEntry!.createDefault();
assert.equal(defaultSocialBlock.type, 'social_links');
assert.equal(defaultSocialBlock.data.layout, 'icon_cards');
assert.equal(defaultSocialBlock.data.useChurchInfo, true);

const cleanSocials = sanitizeSocialLinks({
  facebook: 'facebook.com/vbcrowlett',
  instagram: 'https://instagram.com/vbcrowlett',
  twitter: 'https://x.com/vbcrowlett',
  tiktok: 'javascript:alert(1)',
  podcast: '   ',
});
assert.equal(cleanSocials.facebook, 'https://facebook.com/vbcrowlett');
assert.equal(cleanSocials.instagram, 'https://instagram.com/vbcrowlett');
assert.equal(cleanSocials.x, 'https://x.com/vbcrowlett');
assert.equal(cleanSocials.tiktok, '');
assert.equal(cleanSocials.podcast, '');
assert.equal(cleanSocials.youtube, '');

assert.equal(extractSocialHandle('instagram', 'https://instagram.com/vbcrowlett/'), '@vbcrowlett');
assert.equal(extractSocialHandle('youtube', 'https://www.youtube.com/@vbcrowlett'), '@vbcrowlett');
assert.equal(extractSocialHandle('facebook', 'https://facebook.com/vbcrowlett'), '/vbcrowlett');

const resolvedChurchSocials = resolveChurchSocialLinks({
  socialLinks: cleanSocials,
  youtubeChannelUrl: 'https://www.youtube.com/@vbcrowlett',
});
assert.deepEqual(
  resolvedChurchSocials.map(s => s.platform),
  ['facebook', 'instagram', 'youtube', 'x']
);

const defaultFooterSoc = resolveFooterSocialConfig(undefined);
assert.deepEqual(defaultFooterSoc, {
  enabled: true,
  placement: 'join_column',
  style: 'icons_circle',
  heading: 'Follow Us',
});
const customFooterSoc = normalizeFooterSocial({
  enabled: true,
  placement: 'dedicated_bar',
  style: 'brand_circles',
  heading: 'Connect With Us',
});
assert.deepEqual(customFooterSoc, {
  enabled: true,
  placement: 'dedicated_bar',
  style: 'brand_circles',
  heading: 'Connect With Us',
});

const normalizedSocBlock = normalizeSocialLinksBlockData({
  layout: 'brand_tiles',
  columns: '4',
  align: 'left',
  size: 'lg',
  useChurchInfo: true,
  useBrandColors: false,
  hiddenPlatforms: ['x', 'invalid_platform'],
  customItems: [
    { id: 'c1', platform: 'churchApp', label: 'Church Center', url: 'vbcrowlett.churchcenter.com', handle: 'Download App' },
    { id: 'c2', platform: 'website', label: 'XSS', url: 'javascript:alert(1)' },
  ],
});
assert.equal(normalizedSocBlock.layout, 'brand_tiles');
assert.equal(normalizedSocBlock.columns, '4');
assert.equal(normalizedSocBlock.align, 'left');
assert.equal(normalizedSocBlock.size, 'lg');
assert.equal(normalizedSocBlock.useBrandColors, false);
assert.deepEqual(normalizedSocBlock.hiddenPlatforms, ['x']);
assert.equal(normalizedSocBlock.customItems[0].url, 'https://vbcrowlett.churchcenter.com');
assert.equal(normalizedSocBlock.customItems[1].url, '');

const resolvedBlockSocials = resolveSocialLinksBlockItems(normalizedSocBlock, {
  socialLinks: cleanSocials,
  youtubeChannelUrl: 'https://www.youtube.com/@vbcrowlett',
});
assert.deepEqual(
  resolvedBlockSocials.map(s => s.platform),
  ['facebook', 'instagram', 'youtube', 'churchApp']
);

const sanitizedSocialBlocks = sanitizeSiteBlocks([
  {
    id: 'soc_blk_1',
    type: 'social_links',
    visible: true,
    heading: 'Follow Us',
    data: {
      layout: 'compact_banner',
      useChurchInfo: true,
      hiddenPlatforms: ['tiktok'],
      customItems: [{ id: 'x1', platform: 'spotify', label: 'Worship Playlist', url: 'https://open.spotify.com/show/abc' }],
    },
  },
]);
assert.equal(sanitizedSocialBlocks[0].data.layout, 'compact_banner');
assert.deepEqual(sanitizedSocialBlocks[0].data.hiddenPlatforms, ['tiktok']);
assert.equal(sanitizedSocialBlocks[0].data.customItems.length, 1);

// 26. Meridian Vertical Side Section Rail Label Resolution
assert.equal(getSectionVerticalRailLabel(null), '');
assert.equal(getSectionVerticalRailLabel({ type: 'hero', eyebrow: 'WELCOME' }), '');
assert.equal(getSectionVerticalRailLabel({ type: 'tool_events', eyebrow: '' }), 'UPCOMING EVENTS');
assert.equal(getSectionVerticalRailLabel({ type: 'tool_sermons' }), 'OUR SERMONS');
assert.equal(getSectionVerticalRailLabel({ type: 'split_feature' }), 'ABOUT US');
assert.equal(getSectionVerticalRailLabel({ type: 'ministries_grid' }), 'CHURCH LIFE');
assert.equal(getSectionVerticalRailLabel({ type: 'staff_grid' }), 'OUR TEAM');
assert.equal(getSectionVerticalRailLabel({ type: 'history_timeline' }), 'OUR HISTORY');
assert.equal(getSectionVerticalRailLabel({ type: 'tool_giving' }), 'GENEROSITY');
assert.equal(
  getSectionVerticalRailLabel({ type: 'tool_events', eyebrow: '  Fall Calendar  ' }),
  'FALL CALENDAR'
);
assert.equal(
  getSectionVerticalRailLabel({
    type: 'split_feature',
    eyebrow: 'A VERY LONG CUSTOM VERTICAL SIDE LABEL EXCEEDING THIRTY TWO CHARS',
  }).length,
  32
);

// 27. Victory-Inspired Ministries Layouts (accent_cards, portrait_tiles, flip_carousel) & Metadata
assert.equal(VALID_MINISTRIES_LIST_LAYOUTS.has('accent_cards'), true);
assert.equal(VALID_MINISTRIES_LIST_LAYOUTS.has('portrait_tiles'), true);
assert.equal(VALID_MINISTRIES_LIST_LAYOUTS.has('flip_carousel'), true);

const normalizedAccentMin = normalizeMinistriesGridData({
  layout: 'accent_cards',
  columns: '2',
  showFilterChips: true,
  filterPrompt: 'Who are you looking for a place for?',
  showBannerTile: true,
  bannerTitle: 'All Ministries',
  bannerSubtitle: 'Every age and stage',
  bannerHref: '/ministries',
  bannerImageUrl: 'https://example.com/banner.jpg',
  bannerImageFocus: { x: 40, y: 20, zoom: 1.2 },
  items: [
    {
      id: 'm1',
      name: 'Victory Kids',
      ageGroup: '6 weeks – 5th Grade',
      category: 'Kids',
      icon: 'crown',
      accentColor: '#f97316',
      description: 'Safe, fun Bible classes every Sunday.',
      imageUrl: 'https://example.com/kids.jpg',
      ctaLabel: 'Learn More',
      ctaHref: '/ministries/kids',
    },
    {
      id: 'm2',
      name: 'Invalid Styling Guard',
      icon: 'not_an_icon',
      accentColor: 'javascript:alert(1)',
      description: 'Sanitizes invalid icon and accent.',
      imageUrl: 'javascript:alert(1)',
      ctaHref: 'javascript:alert(1)',
    },
  ],
});
assert.equal(normalizedAccentMin.layout, 'accent_cards');
assert.equal(normalizedAccentMin.showFilterChips, true);
assert.equal(normalizedAccentMin.filterPrompt, 'Who are you looking for a place for?');
assert.equal(normalizedAccentMin.showBannerTile, true);
assert.equal(normalizedAccentMin.bannerImageUrl, 'https://example.com/banner.jpg');
assert.deepEqual(normalizedAccentMin.bannerImageFocus, { x: 40, y: 20, zoom: 1.2 });
assert.equal(normalizedAccentMin.items[0].accentColor, '#F97316');
assert.equal(normalizedAccentMin.items[0].icon, 'crown');
assert.equal(normalizedAccentMin.items[0].category, 'Kids');
assert.equal(normalizedAccentMin.items[1].accentColor, undefined);
assert.equal(normalizedAccentMin.items[1].icon, undefined);
assert.equal(normalizedAccentMin.items[1].imageUrl, undefined);
assert.equal(normalizedAccentMin.items[1].ctaHref, undefined);

// 28. Standalone Image Cards & Bento (`photo_cards`) Block Sanitization
assert.equal(isValidBlockType('photo_cards'), true);
assert.equal(VALID_PHOTO_CARDS_LAYOUTS.has('bento_mosaic'), true);
assert.equal(VALID_PHOTO_CARDS_LAYOUTS.has('portrait_overlay'), true);
assert.equal(VALID_PHOTO_CARDS_LAYOUTS.has('flip_rail'), true);
assert.equal(VALID_PHOTO_CARDS_LAYOUTS.has('numbered_split'), true);
assert.equal(VALID_PHOTO_CARDS_LAYOUTS.has('photo_strip'), true);

const normalizedPhotoCards = normalizePhotoCardsBlockData({
  layout: 'bento_mosaic',
  columns: '3',
  featureImageUrl: 'https://example.com/sunday.jpg',
  featureImageFocus: { x: 60, y: 30, zoom: 1.15 },
  primaryCta: { label: 'Plan Your Visit', href: '/visit' },
  items: [
    {
      id: 'pc1',
      title: 'Get Baptized',
      subtitle: 'Take your next step of faith.',
      imageUrl: 'https://example.com/baptism.jpg',
      imageFocus: { x: 50, y: 40, zoom: 1.1 },
      ctaLabel: 'I’m Ready',
      ctaHref: '/baptism',
      cardStyle: 'tall_photo',
      accentColor: '#dc2626',
      icon: 'sparkles',
    },
    {
      id: 'pc2',
      title: 'Bad Style Fallback',
      cardStyle: 'invalid_style',
      accentColor: 'red',
      ctaHref: 'javascript:evil()',
    },
  ],
});
assert.equal(normalizedPhotoCards.layout, 'bento_mosaic');
assert.equal(normalizedPhotoCards.featureImageUrl, 'https://example.com/sunday.jpg');
assert.equal(normalizedPhotoCards.items[0].cardStyle, 'tall_photo');
assert.equal(normalizedPhotoCards.items[0].accentColor, '#DC2626');
assert.equal(normalizedPhotoCards.items[0].icon, 'sparkles');
assert.equal(normalizedPhotoCards.items[1].cardStyle, 'auto');
assert.equal(normalizedPhotoCards.items[1].accentColor, undefined);
assert.equal(normalizedPhotoCards.items[1].ctaHref, undefined);

const sanitizedPhotoCardsBlocks = sanitizeSiteBlocks([
  {
    id: 'cards_1',
    type: 'photo_cards',
    visible: true,
    heading: 'Take Your Next Step',
    data: {
      layout: 'numbered_split',
      reverseColumns: true,
      featureImageUrl: 'https://example.com/family.jpg',
      items: [{ id: 'c1', title: 'Pull in and park', description: 'Friendly greeters await.' }],
    },
  },
]);
assert.equal(sanitizedPhotoCardsBlocks.length, 1);
assert.equal(sanitizedPhotoCardsBlocks[0].type, 'photo_cards');
assert.equal(sanitizedPhotoCardsBlocks[0].data.layout, 'numbered_split');
assert.equal(sanitizedPhotoCardsBlocks[0].data.reverseColumns, true);

// 29. Next Steps Upgraded Layouts (`bento_mosaic`, `numbered_split`) & Per-Step Photos
assert.equal(VALID_NEXT_STEPS_LAYOUTS.has('cards'), true);
assert.equal(VALID_NEXT_STEPS_LAYOUTS.has('bento_mosaic'), true);
assert.equal(VALID_NEXT_STEPS_LAYOUTS.has('numbered_split'), true);

const normalizedNextStepsBento = normalizeNextStepsBlockData({
  layout: 'numbered_split',
  reverseColumns: true,
  featureImageUrl: 'https://example.com/sidewalk.jpg',
  primaryCta: { label: 'Plan Your Visit', href: '/visit' },
  steps: [
    {
      id: 's1',
      stepNumber: '01',
      title: 'Pull in and park',
      description: 'Guest parking right near the main entrance.',
      ctaLabel: 'Directions',
      ctaHref: '/visit',
      imageUrl: 'https://example.com/parking.jpg',
      imageFocus: { x: 50, y: 35 },
      cardStyle: 'tall_photo',
      accentColor: '#0d9488',
    },
  ],
});
assert.equal(normalizedNextStepsBento.layout, 'numbered_split');
assert.equal(normalizedNextStepsBento.featureImageUrl, 'https://example.com/sidewalk.jpg');
assert.equal(normalizedNextStepsBento.steps[0].imageUrl, 'https://example.com/parking.jpg');
assert.equal(normalizedNextStepsBento.steps[0].accentColor, '#0D9488');
assert.equal(normalizedNextStepsBento.steps[0].cardStyle, 'tall_photo');
assert.equal(getSectionVerticalRailLabel({ type: 'photo_cards' }), 'EXPLORE');

console.log('✓ All siteValidation tests passed!');
