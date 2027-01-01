/**
 * AI Tenant Page Builder & Missing-Page Recommendation Engine.
 *
 * Helps pastors and super-admins build complete, theme-native pages for a tenant
 * using natural-language prompts, one-click church page blueprints, AND/OR importing
 * an existing external URL — while automatically binding ALL 23 live Barnabas widgets
 * with the tenant's real IDs, tokens, YouTube media, and hosted photos.
 */
import crypto from 'crypto';
import { generateGeminiContent } from './geminiProxy';
import { crawlSingleChurchPage, enrichCrawledPageLinks, type SiteCrawlResult } from './siteCrawler';
import { importDiscoveredMedia } from './siteMediaImporter';
import { buildBoundNativeToolBlock, type BoundBarnabasToolsInventory } from './siteAssembler';
import {
  extractYoutubeVideoId,
  isValidBlockType,
  normalizeCustomHtmlBlockData,
  normalizeHistoryTimelineData,
  normalizeMinistriesGridData,
  normalizePageSlug,
  normalizeSocialLinksBlockData,
  normalizeStaffGridData,
  sanitizeSiteBlocks,
} from '../shared/siteValidation';
import type {
  AiPageBlueprintSuggestion,
  ChurchSiteConfig,
  NativeToolBlockType,
  SiteBlock,
  SiteBlockType,
  SitePage,
  SiteSermon,
  SiteYoutubePlaylist,
} from '../types/siteBuilder';

const WIDGET_LABELS: Record<NativeToolBlockType, string> = {
  tool_events: 'PCO Events & Calendar',
  tool_featured_event: 'Featured Single Event',
  tool_registrations: 'PCO Registrations',
  tool_groups: 'PCO Groups Directory',
  tool_form: 'Barnabas Form',
  tool_forms_directory: 'Church Forms Directory Hub',
  tool_sermons: 'YouTube Sermons',
  tool_youtube_live: 'YouTube Live Player',
  tool_youtube_featured: 'YouTube Highlighted Video',
  tool_youtube_shorts: 'YouTube Shorts Shelf',
  tool_youtube_playlists: 'YouTube Playlists & Series',
  tool_livestream_banner: 'Livestream & Service Countdown',
  tool_podcast: 'Sermon Podcast Player',
  tool_bulletin: 'Live Digital Bulletin',
  tool_poll: 'Live Church Poll',
  tool_assessment: 'Church Assessment (Gifts/DISC/MBTI/Care)',
  tool_sermon_notes: 'Sermon Notes & Study Guide',
  tool_prayer_request: 'Prayer Request & Prayer Wall',
  tool_pledge_campaign: 'Live Pledge Campaign',
  tool_newsletter: 'Newsletter Signup',
  tool_photo_gallery: 'Live Photo Gallery',
  tool_photo_upload: 'Guest Photo Uploader',
  tool_giving: 'Online Giving',
  tool_custom_html: 'Custom HTML Embed',
};

export type AiPageImportMode = 'faithful' | 'modernize';

const CONTENT_BLOCKS_SPEC = `AVAILABLE CONTENT BLOCKS (13):
- "hero": data { images: string[], primaryCta?: { label, href, style }, secondaryCta?: { label, href, style } }
- "split_feature": data { body: string, images: string[], cta?: { label, href, style } }
- "service_times_map": data { showMap: boolean, primaryCta?: { label, href, style } }
- "ministries_grid": data { layout: "theme_auto"|"alternating_rows"|"cards_grid"|"spotlight_grid"|"horizontal_cards"|"editorial_list"|"tabbed_showcase"|"accent_cards"|"portrait_tiles"|"flip_carousel", columns?: "auto"|"2"|"3"|"4", showImages?: boolean, imageRatio?: "16:9"|"4:3"|"1:1", alternateSides?: boolean, showFilterChips?: boolean, filterPrompt?: string, showBannerTile?: boolean, bannerTitle?: string, bannerSubtitle?: string, bannerHref?: string, bannerImageUrl?: string, items: [{ id, name, ageGroup?, schedule?, category?, icon?, accentColor?, description, imageUrl?, ctaLabel?, ctaHref? }], viewAllHref? }
- "photo_cards": data { layout: "bento_mosaic"|"portrait_overlay"|"flip_rail"|"numbered_split"|"photo_strip", columns?: "2"|"3"|"4", featureImageUrl?: string, reverseColumns?: boolean, primaryCta?: { label, href }, showBannerTile?: boolean, bannerTitle?: string, bannerSubtitle?: string, bannerHref?: string, bannerImageUrl?: string, items: [{ id, title, eyebrow?, subtitle?, description?, imageUrl?, ctaLabel?, ctaHref?, accentColor?, icon?, cardStyle?: "auto"|"tall_photo"|"short_photo"|"tinted_card"|"clean_card" }] }
- "staff_grid": data { layout?: "avatar_cards"|"portrait_cards"|"pastor_spotlight"|"centered_circles"|"magazine_overlay"|"editorial_rows", columns?: "auto"|"2"|"3"|"4", imageRatio?: "3:4"|"1:1"|"4:3", showImages?: boolean, showBio?: boolean, showEmail?: boolean, alternateSides?: boolean, items: [{ id, name, role, bio?, email?, imageUrl? }] }
- "history_timeline": data { layout?: "center_spine"|"alternating_editorial"|"left_rail", sortOrder?: "manual"|"chronological"|"reverse", showMedia?: boolean, showYearNav?: boolean, alternateSingleYears?: boolean, items: [{ id, year, day?, month?, title, subtitle?, description?, imageUrl?, videoUrl?, ctaLabel?, ctaHref? }] }
- "social_links": data { layout?: "icon_cards"|"pill_bar"|"icon_circles"|"split_spotlight"|"brand_tiles"|"compact_banner", useChurchInfo?: boolean, columns?: "auto"|"2"|"3"|"4", align?: "left"|"center"|"right", size?: "sm"|"md"|"lg", useBrandColors?: boolean, showLabels?: boolean, showHandles?: boolean, hiddenPlatforms?: string[], customItems?: [{ id, platform, label, url, handle? }] }
- "beliefs_accordion": data { items: [{ id, title, body, scripture? }] }
- "next_steps": data { layout?: "cards"|"bento_mosaic"|"numbered_split", featureImageUrl?: string, reverseColumns?: boolean, primaryCta?: { label, href }, steps: [{ id, stepNumber, title, description, ctaLabel, ctaHref, imageUrl?, cardStyle?, accentColor? }] }
- "cta_banner": data { primaryCta: { label, href, style } }
- "button_links": data { body?: string, textPosition?: "above"|"below", layout: "stack"|"grid_2"|"inline", buttonSize?: "compact"|"comfortable"|"large", align?: "left"|"center"|"right", containerWidth?: "mobile"|"medium"|"wide", padding?: "compact"|"standard", showArrows?: boolean, buttons: [{ id, label, subtitle?, href, icon?, style?: "primary"|"secondary"|"outline"|"card"|"link", openInNewTab?: boolean }] }
- "rich_text": data { html: "<p>...</p>" }`;

const TOOL_BLOCKS_SPEC = `AVAILABLE LIVE BARNABAS WEBSITE TOOL WIDGETS (24):
- "tool_events": data { source: "calendar"|"registrations", layout: "featured_strip"|"cards"|"poster"|"list"|"table"|"month", gridCols: "2"|"3"|"4", maxItems: number, showLocation: boolean, showTime: boolean, showSearch: boolean, showTagFilters: boolean, allowViewSwitch: boolean, showWeeklyRhythm: boolean, tagFilter?: string, ctaText: string, viewAllHref?: string }
- "tool_featured_event": data { source: "auto"|"calendar"|"registrations", eventId?: string, eventStyle: "hero"|"card"|"compact", showCountdown: boolean, showLocation: boolean, ctaText: string }
- "tool_registrations": data { layout: "cards"|"list"|"simplified_list", gridCols: "2"|"3", dateFilter: "future"|"month"|"all", tagFilter?: string, maxItems: number, showSearch: boolean, ctaText: string }
- "tool_groups": data { layout: "grid"|"list", gridCols: "2"|"3", groupType?: string, maxItems: number, showTags: boolean, showSearch: boolean, showSchedule: boolean }
- "tool_form": data { formId?: string, formPurpose: "visit"|"contact"|"general", submitLabel: string }
- "tool_forms_directory": data { layout: "grid"|"list", gridCols: "2"|"3", showSearch: boolean, openInModal: boolean, maxItems: number, ctaLabel: string }
- "tool_sermons": data { layout: "latest_single"|"featured_grid"|"recent_strip"|"archive", maxItems: number, excludeShorts: boolean, playlistId?: string, showSeriesFilter: boolean, viewAllHref?: string }
- "tool_youtube_live": data { channelUrl?: string, layout: "cinema_player"|"player_with_chat"|"split_live", offlineBehavior: "hide"|"latest_sermon"|"countdown"|"offline_message", showUpcoming: boolean, autoplayMuted: boolean, showLiveChatButton: boolean, showViewerCount: boolean, liveBadgeLabel?: string, offlineHeading?: string, offlineMessage?: string, offlineCtaLabel?: string, offlineCtaHref?: string, actionCtaLabel?: string, actionCtaHref?: string }
- "tool_youtube_featured": data { videoId?: string, layout: "split_spotlight"|"cinema_banner"|"centered_card", badgeLabel?: string, note?: string, ctaLabel?: string, ctaHref?: string }
- "tool_youtube_shorts": data { layout: "horizontal_rail"|"portrait_grid", maxItems: number, viewAllHref?: string }
- "tool_youtube_playlists": data { displayMode: "series_grid"|"tabbed_browser"|"stacked_rows"|"single_playlist", playlistId?: string, maxVideosPerPlaylist: number, showVideoCount: boolean, showDescription: boolean }
- "tool_livestream_banner": data { streamUrl?: string, liveLabel: string, offlineLabel: string, offlineHref: string, showCountdown: boolean }
- "tool_podcast": data { rssFeedUrl?: string, applePodcastsUrl?: string, spotifyUrl?: string, maxEpisodes: number }
- "tool_bulletin": data { bulletinId?: string, displayMode: "inline"|"card_link", height: number }
- "tool_poll": data { pollId?: string }
- "tool_assessment": data { assessmentType: "gifts"|"disc"|"mbti"|"life_check", displayMode: "card"|"inline_embed", ctaLabel: string, height: number }
- "tool_sermon_notes": data { noteId?: string, allowPersonalNotes: boolean }
- "tool_prayer_request": data { showPrayerWall: boolean, allowPublicOption: boolean, requireApproval: boolean, submitLabel: string, maxWallItems: number }
- "tool_pledge_campaign": data { campaignId?: string, viewMode: "campaign_card"|"studio_native"|"embed_widget", graphicStyle: "auto"|"progress_bar"|"thermometer"|"radial_gauge"|"card_hero"|"minimal", progressBasis: "auto"|"both"|"received"|"pledged", colorTheme?: "auto"|"site"|"indigo"|"blue"|"emerald"|"amber"|"rose"|"violet", themeMode?: "auto"|"site"|"light"|"dark", showBanner?: boolean, showCountdown?: boolean, showDates?: boolean, showMilestones?: boolean, showGivingButton?: boolean, givingButtonUrl?: string, givingButtonText?: string, allowOnlinePledging?: boolean, pledgeButtonText?: string, customButtons?: [{ id, label, href, style: "primary"|"secondary"|"outline"|"link", openInNewTab?: boolean }] }
- "tool_newsletter": data { widgetId?: string, buttonLabel: string }
- "tool_photo_gallery": data { albumId?: string, galleryToken?: string, maxPhotos: number }
- "tool_photo_upload": data { albumId?: string, uploadToken?: string }
- "tool_giving": data { layout: "accent_banner"|"split_story"|"ways_to_give"|"dark_spotlight"|"editorial_scripture"|"bento_impact", ctaLabel: string, givingUrl?: string, secondaryNote?: string, secondaryCtaLabel?: string, secondaryCtaHref?: string, scriptureQuote?: string, scriptureRef?: string, textToGive?: string, showTrustBadges?: boolean, showInPerson?: boolean, showMail?: boolean }
- "tool_custom_html": data { html: string, renderMode: "sandboxed", containerWidth: "contained"|"narrow"|"full", height: number, autoHeight: boolean, label: string }`;

const PAGE_BUILDER_SYSTEM_PROMPT = `You are an expert church website architect inside Barnabas Website Studio.
Your job is to build a focused single church webpage matching ONLY what the user requested using the available content blocks and live Barnabas Website Tool blocks.

${CONTENT_BLOCKS_SPEC}

${TOOL_BLOCKS_SPEC}

RULES:
1. SCOPE DISCIPLINE: Build ONLY what the user asked for. Match the size and complexity of the request (a minimal link-hub or single-topic page should be 1–2 sections; a multi-topic page 2–5 sections, alternating variants "default", "alt", "accent"). NEVER pad a page with extra filler sections or unrequested widgets from TENANT_INVENTORY just because those tools exist in the church's account.
2. LINK HUBS & ACTION BUTTONS: When the user asks for a mobile quick-links page, QR-code card, or button stack, use "button_links" (layout: "stack", containerWidth: "mobile", padding: "compact") instead of bloating the page into multiple full widget sections.
3. SINGLE-LIST CONSOLIDATION: When the request focuses on a list of ministries, outreach programs, missions, or serve opportunities, keep ALL discovered items together inside ONE unified "ministries_grid" block instead of splitting items into separate "split_feature" or "tool_form" sections, and do NOT drop items. Pick the best "ministries_grid" data.layout:
   - "alternating_rows" or "spotlight_grid" when 3–8 items have multi-sentence descriptions
   - "cards_grid" (with columns: "auto") when items have concise descriptions and real photos
   - "horizontal_cards" or "editorial_list" when many items lack photos
   - "tabbed_showcase" when a compact interactive selector is requested
4. ACCURATE PHOTO PAIRING: When CRAWLED_IMAGE_MANIFEST is provided, ONLY set an item's "imageUrl" if a manifest entry's "nearestHeading" or "alt" genuinely matches that specific item. NEVER guess or swap photos across different ministries, and NEVER assign an entry marked "isRepeatedPlaceholder": true or "isAppBadge": true — omit "imageUrl" instead so the UI falls back cleanly.
5. Only include a closing "tool_form" or "cta_banner" if the source page or request genuinely asks for a form or closing invitation.
6. Prefer real tenant tool IDs/tokens from the provided TENANT_INVENTORY. Never invent fake IDs, fake emails, or fake addresses.
7. If PREFERRED_WIDGETS are provided, you MUST include every requested widget type.
8. Keep copy warm, authentic, and tailored to the church's voice and location.
9. Output ONLY valid JSON matching the exact response schema — no markdown code fences or prose.`;

const URL_IMPORT_FAITHFUL_SYSTEM_PROMPT = `You are a precision single-page importer inside Barnabas Website Studio.
Your job is to faithfully recreate ONLY the content that actually exists on the single CRAWLED REFERENCE URL — NEVER run a site review, NEVER invent new sections, and NEVER add unrequested Barnabas tools or copy that are not on that page.

${CONTENT_BLOCKS_SPEC}

EMBED BLOCKS (ONLY use if the source page literally contains an embed/video, OR if explicitly listed in PREFERRED_WIDGETS or USER_NOTES):
- "tool_youtube_featured": data { videoId?: string, layout: "split_spotlight"|"cinema_banner"|"centered_card" }
- "tool_custom_html": data { html: string, renderMode: "sandboxed", containerWidth: "contained"|"narrow"|"full", height: number, autoHeight: boolean, label: string }
(Any other "tool_*" block may ONLY be used if explicitly listed in PREFERRED_WIDGETS, explicitly requested in USER_NOTES, or if the crawled page itself has inlineFormCount > 0 with an actual embedded form on the page.)

STRICT FIDELITY RULES:
1. MATCH ONLY WHAT IS ON THE SOURCE PAGE: Recreate ONLY the headings, text, photos, links, buttons, lists, and embeds that appear on the crawled URL. NEVER invent extra sections, extra paragraphs, FAQs, welcome text, service times, maps, testimonials, next steps, newsletters, events, sermons, or fabricated CTAs (like "Plan a Visit") that are not on the page.
2. MATCH THE SOURCE PAGE'S FOOTPRINT: If the source page only has 1 or 2 short sections, output ONLY 1 or 2 blocks. Never pad a simple page to 4–5 sections.
3. LINK HUBS, FUNNELS & STACKED BUTTONS: When the source page is a link-in-bio, QR card, funnel page, or action-button list (e.g., short headings + stacked links such as "Give Here", "Connect Card", "Prayer Request", and/or "Install our church app" with Apple App Store / Google Play links), represent it cleanly using 1–2 "button_links" blocks (layout: "stack", containerWidth: "mobile", padding: "compact", align: "center"). Preserve the EXACT button labels and exact destination hrefs from PAGE_LINKS (set openInNewTab: true for external URLs). If the page has a second heading for app downloads, put the App Store & Google Play links in their own clean "button_links" block under that heading.
4. KEEP SIMPLE OUTBOUND LINKS AS BUTTONS — DO NOT SWAP FOR FULL WIDGETS: If the source page only links out to a giving page, form URL, prayer form URL, or app store (and inlineFormCount === 0), keep them as button links inside "button_links" pointing to those exact source URLs! Do NOT replace a simple link button with a full "tool_giving", "tool_form", "tool_prayer_request", "tool_events", "tool_groups", "tool_sermons", or "tool_newsletter" section unless the user explicitly requested it in PREFERRED_WIDGETS or USER_NOTES.
5. IGNORE SITE CHROME: Ignore global site navigation links and footer boilerplate (entries marked inChrome: true or generic site header/footer chrome). Focus strictly on the target page's own body content.
6. SINGLE-LIST CONSOLIDATION: If the source page is a list of ministries, outreach programs, missions, staff, or chronological church history milestones, keep ALL discovered items together inside ONE unified "ministries_grid", "staff_grid", or "history_timeline" block and preserve full authentic descriptions without dropping items.
7. ACCURATE PHOTO PAIRING & NO BADGE/PLACEHOLDER BLOAT: Use ONLY images from CRAWLED_IMAGE_MANIFEST that genuinely belong to that section. NEVER use entries marked "isRepeatedPlaceholder": true or "isAppBadge": true inside hero/split_feature/ministries_grid images (turn app store badge links into clean buttons in "button_links" instead!). Do NOT create a separate giant "hero" section with invented copy just to display a promotional graphic unless the page genuinely has a top hero headline/banner — and if you include a hero banner image, NEVER invent a "Plan a Visit" CTA button that wasn't on the page.
8. CLEAN TITLE & SLUG: If the crawled Page Title is a raw URL/hostname or the Source Path is a random preview ID (like /preview/PoOJgRaRE...), derive a clean, concise human title, navLabel (<= 24 chars), and /slug from the page's actual headings and links (e.g., "Quick Links" / "/links").
9. If PREFERRED_WIDGETS are explicitly provided, include every requested widget type.
10. Output ONLY valid JSON matching the exact response schema — no markdown code fences or prose.`;

/**
 * Inspects a tenant's live Barnabas tools, YouTube media, and existing pages to suggest
 * high-value pages that are not yet built on their website.
 */
export function computeMissingTenantPageSuggestions(params: {
  churchName: string;
  existingPages: Array<Pick<SitePage, 'id' | 'slug' | 'enabled'>>;
  tools: BoundBarnabasToolsInventory;
  sermons?: SiteSermon[];
  playlists?: SiteYoutubePlaylist[];
  config?: ChurchSiteConfig | null;
}): AiPageBlueprintSuggestion[] {
  const { churchName, existingPages, tools, sermons = [], playlists = [], config } = params;
  const activeSlugs = new Set(
    existingPages
      .filter(p => p.enabled !== false)
      .map(p => normalizePageSlug(p.slug))
  );
  const hasSlug = (...slugs: string[]) => slugs.some(s => activeSlugs.has(normalizePageSlug(s)));

  const publishedBulletins = tools.bulletins.filter(b => b.status === 'published');
  const publishedNotes = tools.notes.filter(n => n.status === 'published');
  const activePolls = tools.polls.filter(p => p.status === 'active');
  const shortsCount = sermons.filter(s => s.isShort).length;
  const totalForms = tools.forms.length + tools.pcoForms.length;
  const hasGiving = Boolean(config?.churchInfo?.givingUrl || tools.churchGivingUrl);
  const hasPodcast = Boolean(config?.churchInfo?.socialLinks?.podcast);

  const suggestions: AiPageBlueprintSuggestion[] = [];

  // 1. Sunday Hub (Bulletin + Sermon Notes + Livestream + Poll)
  const sundayReasons: string[] = [];
  if (publishedBulletins.length > 0) sundayReasons.push(`${publishedBulletins.length} published Digital Bulletin${publishedBulletins.length > 1 ? 's' : ''}`);
  if (publishedNotes.length > 0) sundayReasons.push(`${publishedNotes.length} published Sermon Note${publishedNotes.length > 1 ? 's' : ''}`);
  if (activePolls.length > 0) sundayReasons.push(`${activePolls.length} active Poll${activePolls.length > 1 ? 's' : ''}`);
  suggestions.push({
    id: 'sunday_hub',
    title: 'Sunday Hub',
    slug: '/sunday',
    navLabel: 'Sunday',
    tagline: 'Bulletin, sermon notes, livestream countdown & Sunday poll',
    reason:
      sundayReasons.length > 0
        ? `Ready to connect your ${sundayReasons.join(', ')}`
        : 'Give members a single mobile-friendly Sunday morning companion page',
    prompt: `Create a welcoming Sunday Hub page for ${churchName} combining our livestream service countdown, live weekly Digital Bulletin, Sunday Sermon Notes with personal takeaways${activePolls.length > 0 ? ', our active church poll' : ''}, and a quick Prayer Request section.`,
    recommendedWidgets: [
      'tool_livestream_banner',
      'tool_bulletin',
      'tool_sermon_notes',
      ...(activePolls.length > 0 ? (['tool_poll'] as SiteBlockType[]) : []),
      'tool_prayer_request',
    ],
    alreadyExists: hasSlug('/sunday', '/bulletin'),
    priority: sundayReasons.length > 0 ? 'high' : 'medium',
  });

  // 2. Prayer & Pastoral Care
  suggestions.push({
    id: 'prayer_care',
    title: 'Prayer & Care',
    slug: '/prayer',
    navLabel: 'Prayer',
    tagline: 'Private prayer intake, interactive Prayer Wall & Life Season Check-In',
    reason: tools.hasPrayerWallActivity
      ? 'Connect your active Church Prayer Wall and pastoral care check-in'
      : 'Invite congregation members and visitors to share prayer needs online',
    prompt: `Build a compassionate Prayer & Care page for ${churchName} with an encouraging introduction, our interactive Prayer Request form & Church Prayer Wall, and the confidential Life Season & Care Check-In assessment.`,
    recommendedWidgets: ['tool_prayer_request', 'tool_assessment'],
    alreadyExists: hasSlug('/prayer', '/care'),
    priority: 'high',
  });

  // 3. Next Steps & Serve
  suggestions.push({
    id: 'next_steps_serve',
    title: 'Next Steps & Serve',
    slug: '/next-steps',
    navLabel: 'Next Steps',
    tagline: 'Growth pathway, Spiritual Gifts / DISC Assessment & volunteer signups',
    reason: 'Guide visitors from first Sunday to serving with built-in church assessments',
    prompt: `Build a Next Steps & Serve page for ${churchName} featuring a 3-step growth pathway (Visit, Join a Group, Serve), the Spiritual Gifts Assessment, and our ${totalForms > 0 ? 'Church Forms Directory' : 'Connect Form'} for volunteer signups.`,
    recommendedWidgets: [
      'next_steps',
      'tool_assessment',
      totalForms > 0 ? 'tool_forms_directory' : 'tool_form',
    ],
    alreadyExists: hasSlug('/next-steps', '/serve'),
    priority: 'high',
  });

  // 4. Watch & Listen Media Hub
  const mediaReasons: string[] = [];
  if (playlists.length > 0) mediaReasons.push(`${playlists.length} YouTube playlists`);
  if (shortsCount > 0) mediaReasons.push(`${shortsCount} Shorts`);
  if (hasPodcast) mediaReasons.push('podcast feed');
  suggestions.push({
    id: 'watch_listen',
    title: 'Watch & Listen',
    slug: '/watch',
    navLabel: 'Watch',
    tagline: 'Livestream countdown, featured sermon, series playlists, Shorts & podcast',
    reason:
      mediaReasons.length > 0
        ? `Showcase your ${mediaReasons.join(', ')} in one media experience`
        : 'Bring together live worship, sermon series, clips, and audio podcast',
    prompt: `Build a rich Watch & Listen media hub for ${churchName} with our Livestream Countdown Banner, Highlighted Welcome/Featured Video, YouTube Playlists & Series browser${shortsCount > 0 ? ', YouTube Shorts shelf' : ''}, and Sermon Podcast audio player.`,
    recommendedWidgets: [
      'tool_livestream_banner',
      'tool_youtube_featured',
      'tool_youtube_playlists',
      ...(shortsCount > 0 ? (['tool_youtube_shorts'] as SiteBlockType[]) : []),
      'tool_podcast',
    ],
    alreadyExists: hasSlug('/watch', '/media'),
    priority: mediaReasons.length > 0 ? 'high' : 'medium',
  });

  // 5. Generosity & Capital Campaign
  suggestions.push({
    id: 'give_campaign',
    title: tools.pledgeCampaigns.length > 0 ? tools.pledgeCampaigns[0].title : 'Generosity & Giving',
    slug: '/give',
    navLabel: 'Give',
    tagline:
      tools.pledgeCampaigns.length > 0
        ? `Live pledge thermometer for "${tools.pledgeCampaigns[0].title}" + online giving`
        : 'Generosity story, online giving portal & giving FAQ',
    reason:
      tools.pledgeCampaigns.length > 0
        ? `Connect your live Planning Center Pledge Campaign ("${tools.pledgeCampaigns[0].title}")`
        : hasGiving
        ? 'Give visitors a dedicated page explaining generosity with your online giving link'
        : 'Create a clear, trustworthy generosity & online giving page',
    prompt: `Build a warm, trustworthy Generosity & Giving page for ${churchName} with our online giving call-to-action${tools.pledgeCampaigns.length > 0 ? `, our live "${tools.pledgeCampaigns[0].title}" pledge campaign goal tracker` : ''}, and a brief giving FAQ accordion.`,
    recommendedWidgets: [
      'tool_giving',
      ...(tools.pledgeCampaigns.length > 0 ? (['tool_pledge_campaign'] as SiteBlockType[]) : []),
      'beliefs_accordion',
    ],
    alreadyExists: hasSlug('/give', '/giving'),
    priority: tools.pledgeCampaigns.length > 0 ? 'high' : 'medium',
  });

  // 6. Forms & Signups Hub
  suggestions.push({
    id: 'forms_hub',
    title: 'Forms & Signups',
    slug: '/forms',
    navLabel: 'Forms',
    tagline: 'Searchable hub of Barnabas & Planning Center forms + open registrations',
    reason:
      totalForms > 0
        ? `Surface all ${totalForms} active Barnabas & Planning Center forms in one searchable hub`
        : 'Centralize volunteer, baptism, facility, and event registration signups',
    prompt: `Build a clean Forms & Signups hub for ${churchName} featuring our searchable Church Forms Directory Hub and Open Planning Center Registrations.`,
    recommendedWidgets: [
      'tool_forms_directory',
      ...(tools.hasPcoRegistrations ? (['tool_registrations'] as SiteBlockType[]) : []),
    ],
    alreadyExists: hasSlug('/forms', '/signups'),
    priority: totalForms >= 2 ? 'high' : 'low',
  });

  // 7. Community Photos & Guest Upload
  suggestions.push({
    id: 'community_photos',
    title: 'Photos & Stories',
    slug: '/photos',
    navLabel: 'Photos',
    tagline: 'Live church photo gallery + guest photo uploader for VBS, camp & baptisms',
    reason:
      tools.photoAlbums.length > 0 || tools.uploadAlbums.length > 0
        ? `Auto-connect ${tools.photoAlbums.length} gallery album(s) & ${tools.uploadAlbums.length} guest upload album(s)`
        : 'Showcase church life photos and let members upload event pictures',
    prompt: `Build a vibrant Community Photos page for ${churchName} featuring our live Photo Gallery${tools.uploadAlbums.length > 0 ? ' and Guest Photo Uploader so families can share pictures from church events' : ''}.`,
    recommendedWidgets: [
      'tool_photo_gallery',
      ...(tools.uploadAlbums.length > 0 ? (['tool_photo_upload'] as SiteBlockType[]) : []),
    ],
    alreadyExists: hasSlug('/photos', '/gallery'),
    priority: tools.photoAlbums.length > 0 || tools.uploadAlbums.length > 0 ? 'high' : 'low',
  });

  // 8. Kids & Youth (Next Gen)
  suggestions.push({
    id: 'kids_youth',
    title: 'Kids & Youth',
    slug: '/kids-youth',
    navLabel: 'Kids & Youth',
    tagline: 'Family ministry overview, safety info, upcoming events & registrations',
    reason: 'Help visiting parents feel confident about nursery, kids classes, and student ministry',
    prompt: `Build a welcoming Kids & Youth (Next Generation) page for ${churchName} covering nursery, elementary kids, and middle/high school students, with safe check-in FAQ, upcoming family events, and a Plan a Visit form.`,
    recommendedWidgets: ['ministries_grid', 'tool_events', 'tool_registrations', 'tool_form'],
    alreadyExists: hasSlug('/kids-youth', '/kids', '/youth', '/students'),
    priority: 'medium',
  });

  // 9. Special Event / Holiday Landing Page (Easter / Christmas / VBS)
  suggestions.push({
    id: 'special_event',
    title: 'Special Event Landing Page',
    slug: '/special-event',
    navLabel: 'Special Event',
    tagline: 'Marquee event spotlight with live countdown, service times & RSVP form',
    reason: tools.featuredEvent
      ? 'Spotlights your pinned Featured Event with countdown and visitor RSVP'
      : 'Ideal for Easter, Christmas Eve, VBS, Revival, or Community Night campaigns',
    prompt: `Build a high-impact Special Event invitation page for ${churchName} featuring a bold hero banner, our Featured Single Event countdown spotlight, service times & directions map, and an RSVP / Plan a Visit form.`,
    recommendedWidgets: ['hero', 'tool_featured_event', 'service_times_map', 'tool_form'],
    alreadyExists: false,
    priority: tools.featuredEvent ? 'high' : 'low',
  });

  return suggestions.sort((a, b) => {
    // Missing pages first, then by priority
    if (Boolean(a.alreadyExists) !== Boolean(b.alreadyExists)) {
      return a.alreadyExists ? 1 : -1;
    }
    const rank = { high: 0, medium: 1, low: 2 };
    return rank[a.priority] - rank[b.priority];
  });
}

function makeUniqueSlug(rawSlug: string, existingSlugs: Set<string>, allowExistingSlug: boolean): string {
  let slug = normalizePageSlug(rawSlug || '/new-page');
  if (slug === '/') slug = '/new-page';
  if (allowExistingSlug || !existingSlugs.has(slug)) return slug;
  for (let i = 2; i <= 20; i++) {
    const candidate = `${slug}-${i}`;
    if (!existingSlugs.has(candidate)) return candidate;
  }
  return `${slug}-${Date.now().toString(36).slice(-4)}`;
}

export interface CrawledImageManifestEntry {
  url: string;
  alt?: string;
  nearestHeading?: string;
  linkedHref?: string;
  context: 'logo' | 'hero' | 'content';
  occurrences: number;
  isRepeatedPlaceholder: boolean;
  isAppBadge?: boolean;
}

export function isAppStoreHref(href?: string): boolean {
  return /(?:apps\.apple\.com|itunes\.apple\.com|play\.google\.com\/store\/apps)/i.test(String(href || ''));
}

function isOpaqueUrlOrPreviewTitle(raw?: string): boolean {
  const t = String(raw || '').trim();
  if (!t) return true;
  if (/^https?:\/\//i.test(t)) return true;
  if (/^[a-z0-9-]+(?:\.[a-z0-9-]+)+\//i.test(t)) return true;
  if (/^\/?(?:preview|funnel)\/[A-Za-z0-9_-]{8,}/i.test(t)) return true;
  return false;
}

function isOpaquePreviewPath(rawPath?: string): boolean {
  const p = String(rawPath || '').trim();
  if (!p || p === '/') return true;
  if (/^\/(?:v\d+\/)?(?:preview|funnel|page)\/[A-Za-z0-9_-]{8,}/i.test(p)) return true;
  if (/^\/[A-Za-z0-9_-]{16,}$/.test(p) && !p.includes('-')) return true;
  return false;
}

export function extractMainCrawledLinks(
  crawled: SiteCrawlResult | null | undefined
): Array<{ href: string; text: string; inChrome?: boolean }> {
  const page = crawled?.pages?.[0];
  if (!page) return [];
  const enriched = enrichCrawledPageLinks(page.links || []);
  const pageUrlClean = page.url.replace(/#.*$/, '');
  const usable = enriched.filter(l => {
    if (!l.text || !l.text.trim()) return false;
    if (l.href.replace(/#.*$/, '') === pageUrlClean) return false;
    return true;
  });
  const nonChrome = usable.filter(l => !l.inChrome);
  return (nonChrome.length > 0 ? nonChrome : usable).slice(0, 40);
}

function deriveCleanCrawledIdentity(
  crawled: SiteCrawlResult | null | undefined,
  requestedTitle?: string,
  requestedSlug?: string
): { title: string; navLabel: string; slug: string } {
  const page = crawled?.pages?.[0];
  const rawTitle = requestedTitle?.trim() || (!isOpaqueUrlOrPreviewTitle(page?.title) ? page?.title?.split(/[|\-–]/)[0]?.trim() : '');
  const firstHeading = page?.headings?.[0]?.replace(/[.!?]+$/, '').trim() || '';
  const mainLinks = extractMainCrawledLinks(crawled);

  let title = rawTitle || firstHeading || (mainLinks.length > 0 ? 'Quick Links' : 'New Church Page');
  if (isOpaqueUrlOrPreviewTitle(title)) {
    title = firstHeading || (mainLinks.length > 0 ? 'Quick Links' : 'New Church Page');
  }

  const navLabel =
    (requestedTitle?.trim() || (title.length <= 28 ? title : mainLinks.length >= 2 ? 'Quick Links' : title))
      .slice(0, 32)
      .trim() || 'Page';

  let slugSource = requestedSlug?.trim() || '';
  if (!slugSource) {
    if (page?.path && !isOpaquePreviewPath(page.path)) {
      slugSource = page.path;
    } else if (mainLinks.length >= 2 && /^(?:find what you need|quick links|links)/i.test(title)) {
      slugSource = '/links';
    } else {
      slugSource = navLabel.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    }
  }
  return { title: title.slice(0, 120), navLabel, slug: slugSource };
}

/**
 * Builds a structured, section-aware image manifest from a crawled page so Gemini
 * pairs each photo with the exact ministry/section heading it came from and skips
 * repeated stock placeholder images or app-store download badges.
 */
export function buildCrawledImageManifest(
  crawled: SiteCrawlResult | null | undefined,
  hostedMediaMap: Map<string, string> = new Map()
): {
  manifest: CrawledImageManifestEntry[];
  placeholderUrls: Set<string>;
  appBadgeUrls: Set<string>;
} {
  const manifest: CrawledImageManifestEntry[] = [];
  const placeholderUrls = new Set<string>();
  const appBadgeUrls = new Set<string>();
  const pageImages = crawled?.pages?.[0]?.images || [];
  const seenResolved = new Set<string>();

  for (const img of pageImages) {
    if (!img || !img.url || img.context === 'logo') continue;
    const resolved = hostedMediaMap.get(img.url) || img.url;
    if (seenResolved.has(resolved)) continue;
    seenResolved.add(resolved);

    const occurrences = Number(img.occurrences || 1);
    const isRepeatedPlaceholder = occurrences >= 2 && img.context === 'content';
    const isAppBadge =
      isAppStoreHref(img.linkedHref) ||
      /(?:app[-_ ]?store|google[-_ ]?play|play[-_ ]?store)/i.test(`${img.alt || ''} ${img.url}`);
    if (isRepeatedPlaceholder) {
      placeholderUrls.add(img.url);
      placeholderUrls.add(resolved);
    }
    if (isAppBadge) {
      appBadgeUrls.add(img.url);
      appBadgeUrls.add(resolved);
    }

    manifest.push({
      url: resolved,
      ...(img.alt ? { alt: img.alt.slice(0, 120) } : {}),
      ...(img.nearestHeading ? { nearestHeading: img.nearestHeading.slice(0, 120) } : {}),
      ...(img.linkedHref ? { linkedHref: img.linkedHref } : {}),
      context: img.context,
      occurrences,
      isRepeatedPlaceholder,
      ...(isAppBadge ? { isAppBadge: true } : {}),
    });
    if (manifest.length >= 16) break;
  }

  return { manifest, placeholderUrls, appBadgeUrls };
}

/**
 * Validates and auto-hydrates any AI-generated block list so every single one of
 * the 24 Native Barnabas Tool Blocks has valid schema properties and real tenant IDs.
 */
export function normalizeAiGeneratedPage(params: {
  raw: any;
  churchName: string;
  tools: BoundBarnabasToolsInventory;
  config?: ChurchSiteConfig | null;
  sermons?: SiteSermon[];
  playlists?: SiteYoutubePlaylist[];
  crawled?: SiteCrawlResult | null;
  hostedMediaMap?: Map<string, string>;
  existingSlugs?: string[];
  allowExistingSlug?: boolean;
  preferredWidgets?: SiteBlockType[];
  requestedTitle?: string;
  requestedSlug?: string;
  importMode?: AiPageImportMode;
  now?: string;
}): {
  page: SitePage;
  summary: string;
  toolsBound: string[];
} {
  const {
    raw,
    churchName,
    tools,
    config,
    sermons = [],
    playlists = [],
    crawled,
    hostedMediaMap = new Map(),
    existingSlugs = [],
    allowExistingSlug = false,
    preferredWidgets = [],
    requestedTitle,
    requestedSlug,
    importMode,
    now = new Date().toISOString(),
  } = params;

  const safeRaw = raw && typeof raw === 'object' ? raw : {};
  const existingSet = new Set(existingSlugs.map(s => normalizePageSlug(s)));
  const isFaithfulImport = Boolean(crawled && importMode === 'faithful');
  const cleanCrawledId = crawled ? deriveCleanCrawledIdentity(crawled, requestedTitle, requestedSlug) : null;

  const rawTitleCandidate = String(requestedTitle || safeRaw.title || '').trim();
  const title = (
    rawTitleCandidate && !isOpaqueUrlOrPreviewTitle(rawTitleCandidate)
      ? rawTitleCandidate
      : cleanCrawledId?.title || 'New Church Page'
  ).slice(0, 120);
  const rawNavCandidate = String(safeRaw.navLabel || requestedTitle || title.split('|')[0]).trim();
  const navLabel = (
    rawNavCandidate && !isOpaqueUrlOrPreviewTitle(rawNavCandidate)
      ? rawNavCandidate
      : cleanCrawledId?.navLabel || 'Page'
  ).slice(0, 36);
  const rawSlugCandidate = String(requestedSlug || safeRaw.slug || '').trim();
  const chosenSlugSource =
    rawSlugCandidate && !isOpaquePreviewPath(rawSlugCandidate)
      ? rawSlugCandidate
      : cleanCrawledId?.slug || navLabel.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const slug = makeUniqueSlug(chosenSlugSource, existingSet, allowExistingSlug);
  const metaDescription = String(
    safeRaw.metaDescription || `${title} — ${churchName}`
  )
    .trim()
    .slice(0, 300);

  const resolveMedia = (u?: string): string | undefined => {
    if (!u || typeof u !== 'string') return undefined;
    const trimmed = u.trim();
    if (!/^https?:\/\//i.test(trimmed)) return undefined;
    return hostedMediaMap.get(trimmed) || trimmed;
  };

  const { placeholderUrls, appBadgeUrls } = buildCrawledImageManifest(crawled, hostedMediaMap);

  const hostedGalleryUrls = [
    ...(crawled?.heroCandidates || []),
    ...(crawled?.galleryCandidates || []),
  ]
    .map(u => resolveMedia(u))
    .filter((u): u is string => Boolean(u) && !placeholderUrls.has(u) && !appBadgeUrls.has(u));

  const validFormIds = new Set(tools.forms.map(f => f.id));
  const validPledgeIds = new Set(tools.pledgeCampaigns.map(c => c.id));
  const validNewsletterIds = new Set(tools.newsletterWidgets.map(w => w.id));
  const validPollIds = new Set(tools.polls.map(p => p.id));
  const validBulletinIds = new Set(tools.bulletins.map(b => b.id));
  const validNoteIds = new Set(tools.notes.map(n => n.id));
  const validPlaylistIds = new Set(playlists.map(p => p.playlistId));

  const extractedHints = {
    givingUrl: crawled?.givingUrls?.[0] || config?.churchInfo?.givingUrl || tools.churchGivingUrl,
    livestreamUrl: crawled?.livestreamUrls?.[0],
    featuredYoutubeVideoId: crawled?.embeddedYoutubeIds?.[0],
    podcast: crawled?.podcastLinks,
  };

  const rawBlocks = sanitizeSiteBlocks(Array.isArray(safeRaw.blocks) ? safeRaw.blocks : []);
  const hydratedBlocks: SiteBlock[] = rawBlocks.map(blk => {
    if (!blk.type.startsWith('tool_')) {
      // Resolve any crawled image URLs inside content blocks to hosted Storage URLs
      const data = { ...(blk.data || {}) };
      if (typeof data.backgroundImageUrl === 'string' && data.backgroundImageUrl.trim()) {
        const resolvedBg = resolveMedia(data.backgroundImageUrl);
        if (resolvedBg && !placeholderUrls.has(resolvedBg) && !appBadgeUrls.has(resolvedBg)) {
          data.backgroundImageUrl = resolvedBg;
        } else {
          delete data.backgroundImageUrl;
        }
      }
      if (Array.isArray(data.images)) {
        data.images = data.images
          .map((u: any) => resolveMedia(u))
          .filter((u): u is string => Boolean(u) && !placeholderUrls.has(u) && !appBadgeUrls.has(u));
        if (
          !isFaithfulImport &&
          data.images.length === 0 &&
          (blk.type === 'hero' || blk.type === 'split_feature') &&
          hostedGalleryUrls.length > 0
        ) {
          data.images = hostedGalleryUrls.slice(0, blk.type === 'hero' ? 2 : 4);
        }
      }
      if (Array.isArray(data.items)) {
        data.items = data.items.map((item: any, idx: number) => {
          const resolvedImg = item?.imageUrl ? resolveMedia(item.imageUrl) : undefined;
          const cleanImg =
            resolvedImg && !placeholderUrls.has(resolvedImg) && !appBadgeUrls.has(resolvedImg)
              ? resolvedImg
              : undefined;
          const nextItem = {
            id: item?.id || `item_${idx + 1}`,
            ...item,
          };
          if (cleanImg) nextItem.imageUrl = cleanImg;
          else delete nextItem.imageUrl;
          return nextItem;
        });
      }
      if (blk.type === 'ministries_grid') {
        return { ...blk, data: normalizeMinistriesGridData(data) };
      }
      if (blk.type === 'staff_grid') {
        return { ...blk, data: normalizeStaffGridData(data) };
      }
      if (blk.type === 'history_timeline') {
        return { ...blk, data: normalizeHistoryTimelineData(data) };
      }
      if (blk.type === 'social_links') {
        return { ...blk, data: normalizeSocialLinksBlockData(data) };
      }
      if (Array.isArray(data.steps)) {
        data.steps = data.steps.map((st: any, idx: number) => ({
          id: st?.id || `step_${idx + 1}`,
          stepNumber: st?.stepNumber || String(idx + 1).padStart(2, '0'),
          title: String(st?.title || `Step ${idx + 1}`),
          description: String(st?.description || ''),
          ctaLabel: String(st?.ctaLabel || 'Learn More'),
          ctaHref: typeof st?.ctaHref === 'string' && /^(https?:\/\/|\/|#)/i.test(st.ctaHref) ? st.ctaHref : '/visit',
        }));
      }
      return { ...blk, data };
    }

    const toolType = blk.type as NativeToolBlockType;
    const base = buildBoundNativeToolBlock({
      type: toolType,
      tools,
      churchInfo: config?.churchInfo,
      extracted: extractedHints,
      sermons,
      playlists,
      overrides: {
        eyebrow: blk.eyebrow,
        heading: blk.heading,
        subheading: blk.subheading,
        variant: blk.variant,
        data: blk.data,
      },
    });

    const d = { ...base.data };
    // Strictly validate & auto-repair tenant IDs/tokens so broken hallucinated IDs never land on a page
    if (toolType === 'tool_form') {
      if (!d.formId || !validFormIds.has(String(d.formId))) {
        d.formId =
          d.formPurpose === 'contact'
            ? tools.contactFormId || tools.forms[0]?.id || ''
            : tools.planVisitFormId || tools.forms[0]?.id || '';
      }
    } else if (toolType === 'tool_pledge_campaign') {
      if (!d.campaignId || !validPledgeIds.has(String(d.campaignId))) {
        d.campaignId = tools.pledgeCampaigns[0]?.id || '';
      }
    } else if (toolType === 'tool_newsletter') {
      if (!d.widgetId || !validNewsletterIds.has(String(d.widgetId))) {
        d.widgetId = tools.newsletterWidgets[0]?.id || '';
      }
    } else if (toolType === 'tool_poll') {
      if (!d.pollId || !validPollIds.has(String(d.pollId))) {
        const activePoll = tools.polls.find(p => p.status === 'active') || tools.polls[0];
        d.pollId = activePoll?.id || '';
      }
    } else if (toolType === 'tool_bulletin') {
      if (d.bulletinId && !validBulletinIds.has(String(d.bulletinId))) {
        d.bulletinId = '';
      }
    } else if (toolType === 'tool_sermon_notes') {
      if (d.noteId && !validNoteIds.has(String(d.noteId))) {
        d.noteId = '';
      }
    } else if (toolType === 'tool_photo_gallery') {
      const matched = tools.photoAlbums.find(
        a => a.id === d.albumId || (d.galleryToken && a.publicGalleryToken === d.galleryToken)
      ) || tools.photoAlbums[0];
      if (matched) {
        d.albumId = matched.id;
        d.galleryToken = matched.publicGalleryToken;
      }
    } else if (toolType === 'tool_photo_upload') {
      const matched = tools.uploadAlbums.find(
        a => a.id === d.albumId || (d.uploadToken && a.guestUploadToken === d.uploadToken)
      ) || tools.uploadAlbums[0];
      if (matched) {
        d.albumId = matched.id;
        d.uploadToken = matched.guestUploadToken;
      }
    } else if (toolType === 'tool_youtube_featured') {
      const validVid = extractYoutubeVideoId(d.videoId);
      d.videoId =
        validVid ||
        crawled?.embeddedYoutubeIds?.[0] ||
        sermons.find(s => !s.isShort)?.videoId ||
        sermons[0]?.videoId ||
        '';
    } else if (toolType === 'tool_youtube_playlists') {
      if (d.playlistId && !validPlaylistIds.has(String(d.playlistId))) {
        d.playlistId = playlists[0]?.playlistId || '';
      }
      if (Array.isArray(d.playlistIds)) {
        d.playlistIds = d.playlistIds.filter((id: any) => validPlaylistIds.has(String(id)));
      }
    } else if (toolType === 'tool_featured_event') {
      if (!d.eventId && tools.featuredEvent?.eventId) {
        d.eventId = tools.featuredEvent.eventId;
        d.source = tools.featuredEvent.eventSource;
      }
    } else if (toolType === 'tool_giving') {
      if (
        ![
          'accent_banner',
          'split_story',
          'ways_to_give',
          'dark_spotlight',
          'editorial_scripture',
          'bento_impact',
        ].includes(String(d.layout || ''))
      ) {
        d.layout = 'accent_banner';
      }
      if (!d.givingUrl || !/^https?:\/\//i.test(String(d.givingUrl))) {
        d.givingUrl = extractedHints.givingUrl || '';
      }
    } else if (toolType === 'tool_podcast') {
      if (!d.rssFeedUrl && crawled?.podcastLinks?.rssFeedUrl) d.rssFeedUrl = crawled.podcastLinks.rssFeedUrl;
      if (!d.applePodcastsUrl && crawled?.podcastLinks?.applePodcastsUrl) d.applePodcastsUrl = crawled.podcastLinks.applePodcastsUrl;
      if (!d.spotifyUrl && crawled?.podcastLinks?.spotifyUrl) d.spotifyUrl = crawled.podcastLinks.spotifyUrl;
    } else if (toolType === 'tool_youtube_live') {
      if (!['cinema_player', 'player_with_chat', 'split_live'].includes(String(d.layout || ''))) {
        d.layout = 'cinema_player';
      }
      if (!['hide', 'latest_sermon', 'countdown', 'offline_message'].includes(String(d.offlineBehavior || ''))) {
        d.offlineBehavior = 'hide';
      }
    } else if (toolType === 'tool_livestream_banner') {
      if (!d.streamUrl && crawled?.livestreamUrls?.[0]) d.streamUrl = crawled.livestreamUrls[0];
    } else if (toolType === 'tool_custom_html') {
      Object.assign(d, normalizeCustomHtmlBlockData(d));
    }

    return { ...base, id: blk.id, data: d };
  });

  // Ensure every explicitly requested preferredWidget is present on the page
  const presentTypes = new Set<SiteBlockType>(hydratedBlocks.map(b => b.type));
  for (const pref of preferredWidgets) {
    if (!isValidBlockType(pref) || presentTypes.has(pref)) continue;
    const variant: SiteBlock['variant'] = hydratedBlocks.length % 2 === 1 ? 'alt' : 'default';
    if (pref.startsWith('tool_')) {
      hydratedBlocks.push(
        buildBoundNativeToolBlock({
          type: pref as NativeToolBlockType,
          tools,
          churchInfo: config?.churchInfo,
          extracted: extractedHints,
          sermons,
          playlists,
          overrides: { variant },
        })
      );
    } else if (pref === 'hero') {
      hydratedBlocks.unshift({
        id: `hero_${crypto.randomBytes(4).toString('hex')}`,
        type: 'hero',
        visible: true,
        eyebrow: churchName.toUpperCase(),
        heading: title.split('|')[0].trim(),
        subheading: metaDescription,
        variant: 'default',
        data: {
          images: hostedGalleryUrls.slice(0, 2),
          primaryCta: { label: 'Plan a Visit', href: '/visit', style: 'primary' },
        },
      });
    } else if (pref === 'service_times_map') {
      hydratedBlocks.push({
        id: `visit_${crypto.randomBytes(4).toString('hex')}`,
        type: 'service_times_map',
        visible: true,
        eyebrow: 'Plan a Visit',
        heading: 'Service Times & Location',
        variant,
        data: { showMap: true },
      });
    } else if (pref === 'next_steps') {
      hydratedBlocks.push({
        id: `steps_${crypto.randomBytes(4).toString('hex')}`,
        type: 'next_steps',
        visible: true,
        eyebrow: 'Get Involved',
        heading: 'Find Your Next Step',
        variant,
        data: {
          steps: [
            { id: 'st_1', stepNumber: '01', title: 'Plan a Visit', description: 'Join us this Sunday and meet our team.', ctaLabel: 'Plan a Visit', ctaHref: '/visit' },
            { id: 'st_2', stepNumber: '02', title: 'Join a Group', description: 'Build friendships in a weekly small group.', ctaLabel: 'Browse Groups', ctaHref: '/groups' },
            { id: 'st_3', stepNumber: '03', title: 'Serve With Us', description: 'Use your gifts to make a difference.', ctaLabel: 'Connect', ctaHref: '/contact' },
          ],
        },
      });
    } else if (pref === 'ministries_grid') {
      hydratedBlocks.push({
        id: `min_${crypto.randomBytes(4).toString('hex')}`,
        type: 'ministries_grid',
        visible: true,
        eyebrow: 'Ministries',
        heading: 'Connect & Grow',
        variant,
        data: {
          items: [
            { id: 'm_1', name: "Children's Ministry", ageGroup: 'Birth – 6th Grade', description: 'Safe, fun Bible classes every service.' },
            { id: 'm_2', name: 'Youth Ministry', ageGroup: '7th – 12th Grade', description: 'Weekly worship, games, and discipleship for students.' },
          ],
        },
      });
    } else if (pref === 'history_timeline') {
      hydratedBlocks.push({
        id: `timeline_${crypto.randomBytes(4).toString('hex')}`,
        type: 'history_timeline',
        visible: true,
        eyebrow: 'Our History',
        heading: 'God’s Faithfulness Through the Years',
        subheading: 'Key milestones from our founding to today.',
        variant,
        data: {
          layout: 'center_spine',
          sortOrder: 'manual',
          showMedia: true,
          showYearNav: false,
          alternateSingleYears: true,
          items: [
            {
              id: 'tl_1',
              year: '1986',
              day: '01',
              month: 'JUN',
              title: 'Our Church Is Founded',
              description: 'Founding families gathered with a vision to preach the gospel and serve our community.',
            },
          ],
        },
      });
    } else if (pref === 'social_links') {
      hydratedBlocks.push({
        id: `social_${crypto.randomBytes(4).toString('hex')}`,
        type: 'social_links',
        visible: true,
        eyebrow: 'Stay Connected',
        heading: 'Follow Us Online',
        subheading: 'Watch sermons, see Sunday moments, and stay up to date all week long.',
        variant,
        data: {
          layout: 'icon_cards',
          useChurchInfo: true,
          columns: 'auto',
          align: 'center',
          size: 'md',
          useBrandColors: true,
          showLabels: true,
          showHandles: true,
          hiddenPlatforms: [],
          customItems: [],
        },
      });
    } else if (pref === 'beliefs_accordion') {
      hydratedBlocks.push({
        id: `faq_${crypto.randomBytes(4).toString('hex')}`,
        type: 'beliefs_accordion',
        visible: true,
        eyebrow: 'Questions',
        heading: 'Frequently Asked Questions',
        variant,
        data: {
          items: [
            { id: 'q_1', title: 'What should I expect?', body: 'Come as you are! Our greeters will welcome you at the door and help your family feel right at home.' },
          ],
        },
      });
    } else if (pref === 'cta_banner') {
      hydratedBlocks.push({
        id: `cta_${crypto.randomBytes(4).toString('hex')}`,
        type: 'cta_banner',
        visible: true,
        eyebrow: 'Take Action',
        heading: 'We Would Love to Connect',
        subheading: 'Have a question or want to get involved? Reach out to our team anytime.',
        variant: 'accent',
        data: { primaryCta: { label: 'Contact Us', href: '/contact', style: 'primary' } },
      });
    } else if (pref === 'button_links') {
      hydratedBlocks.push({
        id: `btns_${crypto.randomBytes(4).toString('hex')}`,
        type: 'button_links',
        visible: true,
        heading: title.split('|')[0].trim(),
        variant,
        data: {
          body: metaDescription,
          textPosition: 'above',
          layout: 'stack',
          buttonSize: 'comfortable',
          align: 'center',
          containerWidth: 'mobile',
          padding: 'compact',
          showArrows: true,
          buttons: [
            { id: 'btn_1', label: 'Plan a Visit', href: '/visit', icon: '👋', style: 'primary', openInNewTab: false },
            { id: 'btn_2', label: 'Upcoming Events', href: '/events', icon: '📅', style: 'card', openInNewTab: false },
            { id: 'btn_3', label: 'Contact Us', href: '/contact', icon: '✉️', style: 'outline', openInNewTab: false },
          ],
        },
      });
    } else if (pref === 'split_feature') {
      hydratedBlocks.push({
        id: `split_${crypto.randomBytes(4).toString('hex')}`,
        type: 'split_feature',
        visible: true,
        eyebrow: churchName,
        heading: title.split('|')[0].trim(),
        variant,
        data: { body: metaDescription, images: hostedGalleryUrls.slice(0, 4) },
      });
    } else if (pref === 'rich_text') {
      hydratedBlocks.push({
        id: `text_${crypto.randomBytes(4).toString('hex')}`,
        type: 'rich_text',
        visible: true,
        heading: title.split('|')[0].trim(),
        variant,
        data: { html: `<p>${metaDescription}</p>` },
      });
    }
    presentTypes.add(pref);
  }

  // Fallback guard so a page always has at least 1 block
  if (hydratedBlocks.length === 0) {
    hydratedBlocks.push({
      id: `text_${crypto.randomBytes(4).toString('hex')}`,
      type: 'rich_text',
      visible: true,
      eyebrow: churchName,
      heading: title.split('|')[0].trim(),
      variant: 'default',
      data: { html: `<p>${metaDescription}</p>` },
    });
  }

  const toolsBound = Array.from(
    new Set(
      hydratedBlocks
        .filter(b => b.type.startsWith('tool_'))
        .map(b => WIDGET_LABELS[b.type as NativeToolBlockType] || b.type)
    )
  );

  const pageId =
    slug
      .replace(/^\//, '')
      .replace(/[^a-z0-9_-]/g, '_')
      .slice(0, 48) || `page_${Date.now()}`;

  const page: SitePage = {
    id: pageId,
    slug,
    title: title.includes(churchName) ? title : `${title} | ${churchName}`,
    navLabel,
    metaDescription,
    enabled: true,
    showInNav: true,
    navOrder: 18,
    draftBlocks: hydratedBlocks,
    publishedBlocks: [],
    updatedAt: now,
  };

  const summary =
    typeof safeRaw.summary === 'string' && safeRaw.summary.trim()
      ? safeRaw.summary.trim().slice(0, 320)
      : `Built "${navLabel}" (${slug}) with ${hydratedBlocks.length} section${hydratedBlocks.length === 1 ? '' : 's'}${
          toolsBound.length > 0 ? ` and ${toolsBound.length} live Barnabas widget${toolsBound.length === 1 ? '' : 's'}` : ''
        }.`;

  return { page, summary, toolsBound };
}

/**
 * Deterministic fallback page builder used if Gemini is unavailable or fails.
 */
export function buildDeterministicFallbackPage(params: {
  prompt: string;
  churchName: string;
  tools: BoundBarnabasToolsInventory;
  config?: ChurchSiteConfig | null;
  sermons?: SiteSermon[];
  playlists?: SiteYoutubePlaylist[];
  crawled?: SiteCrawlResult | null;
  hostedMediaMap?: Map<string, string>;
  existingSlugs?: string[];
  allowExistingSlug?: boolean;
  preferredWidgets?: SiteBlockType[];
  requestedTitle?: string;
  requestedSlug?: string;
  importMode?: AiPageImportMode;
}): {
  page: SitePage;
  summary: string;
  toolsBound: string[];
} {
  const {
    prompt,
    churchName,
    crawled,
    preferredWidgets = [],
    requestedTitle,
    requestedSlug,
    importMode,
  } = params;

  const isFaithfulUrlImport = Boolean(crawled && (importMode || 'faithful') === 'faithful');
  const inferredWidgets = new Set<SiteBlockType>(preferredWidgets);

  // For faithful URL imports, ONLY honor explicitly pinned widgets and explicit user prompt
  // instructions — NEVER keyword-guess extra Barnabas widgets from the crawled URL/title.
  const keywordSource = isFaithfulUrlImport
    ? prompt.toLowerCase()
    : `${prompt} ${requestedTitle || ''} ${crawled?.pages?.[0]?.title || ''}`.toLowerCase();

  if (keywordSource.trim()) {
    if (/bulletin|sunday\s*hub|sunday\s*guide/i.test(keywordSource)) inferredWidgets.add('tool_bulletin');
    if (/sermon\s*note|study\s*guide|outline/i.test(keywordSource)) inferredWidgets.add('tool_sermon_notes');
    if (/prayer|pray|care/i.test(keywordSource)) inferredWidgets.add('tool_prayer_request');
    if (/podcast|audio|listen/i.test(keywordSource)) inferredWidgets.add('tool_podcast');
    if (/youtube\s*live|watch\s*live|live\s*video|live\s*player|live\s*broadcast/i.test(keywordSource)) inferredWidgets.add('tool_youtube_live');
    if (/live|stream|countdown/i.test(keywordSource)) inferredWidgets.add('tool_livestream_banner');
    if (/short|clip/i.test(keywordSource)) inferredWidgets.add('tool_youtube_shorts');
    if (/playlist|series/i.test(keywordSource)) inferredWidgets.add('tool_youtube_playlists');
    if (/featured\s*video|welcome\s*video|easter\s*video/i.test(keywordSource)) inferredWidgets.add('tool_youtube_featured');
    if (/sermon|watch/i.test(keywordSource)) inferredWidgets.add('tool_sermons');
    if (/poll|survey|vote/i.test(keywordSource)) inferredWidgets.add('tool_poll');
    if (/gift|disc|mbti|personality|assessment|check-?in/i.test(keywordSource)) inferredWidgets.add('tool_assessment');
    if (/next\s*step|growth\s*track|serve/i.test(keywordSource)) inferredWidgets.add('next_steps');
    if (/forms?\s*(directory|hub|list)|volunteer/i.test(keywordSource)) inferredWidgets.add('tool_forms_directory');
    if (/featured\s*event|easter|christmas|vbs|camp/i.test(keywordSource)) inferredWidgets.add('tool_featured_event');
    if (/event|calendar/i.test(keywordSource)) inferredWidgets.add('tool_events');
    if (/regist|sign-?up/i.test(keywordSource)) inferredWidgets.add('tool_registrations');
    if (/group|bible\s*class|small\s*group/i.test(keywordSource)) inferredWidgets.add('tool_groups');
    if (/pledge|campaign|building/i.test(keywordSource)) inferredWidgets.add('tool_pledge_campaign');
    if (/give|giving|generos|donat/i.test(keywordSource)) inferredWidgets.add('tool_giving');
    if (/newsletter|email\s*update|subscribe/i.test(keywordSource)) inferredWidgets.add('tool_newsletter');
    if (/upload\s*photo|photo\s*upload|guest\s*upload/i.test(keywordSource)) inferredWidgets.add('tool_photo_upload');
    if (/photo|gallery|album/i.test(keywordSource)) inferredWidgets.add('tool_photo_gallery');
    if (/visit|rsvp|contact|form/i.test(keywordSource)) inferredWidgets.add('tool_form');
  }

  const crawledPage = crawled?.pages?.[0];
  const cleanId = crawled
    ? deriveCleanCrawledIdentity(crawled, requestedTitle, requestedSlug)
    : {
        title: requestedTitle?.trim() || 'New Church Page',
        navLabel: (requestedTitle?.trim() || 'New Church Page').slice(0, 32),
        slug: requestedSlug?.trim() || (requestedTitle?.trim() || 'new-page').toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      };
  const fallbackTitle = cleanId.title;

  const blocks: any[] = [];
  if (crawledPage) {
    const bodyText = (crawledPage.mainText || crawledPage.text || '').trim();
    const paragraphs = bodyText
      .split(/\n{2,}/)
      .map(p => p.trim())
      .filter(p => p.length > 25)
      .slice(0, 4);
    const mainLinks = extractMainCrawledLinks(crawled);
    const isLinkHubPage =
      mainLinks.length >= 2 && (paragraphs.length === 0 || bodyText.length <= 500);

    if (isLinkHubPage) {
      const appLinks = mainLinks.filter(l => isAppStoreHref(l.href));
      const actionLinks = mainLinks.filter(l => !isAppStoreHref(l.href));
      const headings = crawledPage.headings || [];
      const appHeading =
        headings.find(h => /\bapp\b|install|download/i.test(h)) ||
        (appLinks.length > 0 ? 'Install our church app' : '');
      const primaryHeading =
        headings.find(h => h !== appHeading) || fallbackTitle;

      if (actionLinks.length > 0) {
        blocks.push({
          type: 'button_links',
          heading: primaryHeading,
          variant: 'default',
          data: {
            layout: 'stack',
            buttonSize: 'comfortable',
            align: 'center',
            containerWidth: 'mobile',
            padding: 'compact',
            showArrows: true,
            buttons: actionLinks.slice(0, 12).map((l, idx) => ({
              id: `btn_${idx + 1}`,
              label: l.text,
              href: l.href,
              style: 'primary',
              openInNewTab: true,
            })),
          },
        });
      }
      if (appLinks.length > 0) {
        blocks.push({
          type: 'button_links',
          heading: appHeading || 'Install our church app',
          variant: actionLinks.length > 0 ? 'alt' : 'default',
          data: {
            layout: 'stack',
            buttonSize: 'comfortable',
            align: 'center',
            containerWidth: 'mobile',
            padding: 'compact',
            showArrows: true,
            buttons: appLinks.map((l, idx) => ({
              id: `app_${idx + 1}`,
              label: l.text,
              href: l.href,
              style: 'outline',
              openInNewTab: true,
            })),
          },
        });
      }
    } else if (paragraphs.length > 0) {
      const { placeholderUrls, appBadgeUrls } = buildCrawledImageManifest(crawled, params.hostedMediaMap);
      const safeImages = [...(crawled?.heroCandidates || []), ...(crawled?.galleryCandidates || [])]
        .filter(u => !placeholderUrls.has(u) && !appBadgeUrls.has(u))
        .slice(0, 4);
      blocks.push({
        type: 'split_feature',
        eyebrow: churchName,
        heading: fallbackTitle,
        variant: 'default',
        data: {
          body: paragraphs.join('\n\n').slice(0, 1200),
          images: safeImages,
        },
      });
    } else if (bodyText) {
      blocks.push({
        type: 'rich_text',
        heading: fallbackTitle,
        variant: 'default',
        data: {
          html: bodyText
            .split(/\n+/)
            .map(line => line.trim())
            .filter(Boolean)
            .slice(0, 10)
            .map(line => `<p>${line.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>`)
            .join(''),
        },
      });
    }
  } else {
    blocks.push({
      type: 'hero',
      eyebrow: churchName.toUpperCase(),
      heading: fallbackTitle,
      subheading: prompt.slice(0, 240) || `Learn more and get connected at ${churchName}.`,
      variant: 'default',
      data: {
        images: [],
        primaryCta: { label: 'Plan a Visit', href: '/visit', style: 'primary' },
      },
    });
  }

  for (const emb of (crawled?.customEmbeds || []).slice(0, 2)) {
    blocks.push({
      type: 'tool_custom_html',
      heading: emb.label,
      variant: 'default',
      data: {
        html: `<iframe src="${emb.src.replace(/"/g, '&quot;')}" style="width:100%;height:520px;border:0" loading="lazy" allowfullscreen></iframe>`,
        label: emb.label,
        renderMode: 'sandboxed',
        height: 480,
        autoHeight: true,
      },
    });
  }

  return normalizeAiGeneratedPage({
    ...params,
    importMode: crawled ? importMode || 'faithful' : undefined,
    raw: {
      title: fallbackTitle,
      navLabel: cleanId.navLabel,
      slug: cleanId.slug,
      metaDescription: crawledPage?.metaDescription || `${fallbackTitle} at ${churchName}.`,
      blocks,
    },
    preferredWidgets: Array.from(inferredWidgets),
  });
}

/**
 * Builds the scoped tenant inventory passed to Gemini.
 * For faithful URL imports, we intentionally withhold unrequested church-wide tools
 * so the AI recreates ONLY what is on the source URL instead of stuffing extra widgets.
 */
export function buildScopedTenantInventory(params: {
  churchName: string;
  config: ChurchSiteConfig | null;
  existingSlugs: string[];
  tools: BoundBarnabasToolsInventory;
  sermons: SiteSermon[];
  playlists: SiteYoutubePlaylist[];
  faithfulUrlImport: boolean;
  preferredWidgets: SiteBlockType[];
}): Record<string, any> {
  const {
    churchName,
    config,
    existingSlugs,
    tools,
    sermons,
    playlists,
    faithfulUrlImport,
    preferredWidgets,
  } = params;

  if (faithfulUrlImport) {
    const pinned = new Set<SiteBlockType>(preferredWidgets);
    const scoped: Record<string, any> = { churchName };
    if (pinned.has('tool_form') || pinned.has('tool_forms_directory')) {
      scoped.forms = tools.forms.slice(0, 12);
      scoped.pcoFormsCount = tools.pcoForms.length;
    }
    if (pinned.has('tool_giving')) {
      scoped.givingUrl = config?.churchInfo?.givingUrl || tools.churchGivingUrl || '';
    }
    if (pinned.has('tool_pledge_campaign')) {
      scoped.pledgeCampaigns = tools.pledgeCampaigns.slice(0, 8);
    }
    if (pinned.has('tool_newsletter')) {
      scoped.newsletterWidgets = tools.newsletterWidgets.slice(0, 6);
    }
    if (pinned.has('tool_photo_gallery')) {
      scoped.photoAlbums = tools.photoAlbums.slice(0, 8).map(a => ({ id: a.id, title: a.title, publicGalleryToken: a.publicGalleryToken }));
    }
    if (pinned.has('tool_photo_upload')) {
      scoped.uploadAlbums = tools.uploadAlbums.slice(0, 8).map(a => ({ id: a.id, title: a.title, guestUploadToken: a.guestUploadToken }));
    }
    if (pinned.has('tool_bulletin')) scoped.bulletins = tools.bulletins.slice(0, 5);
    if (pinned.has('tool_poll')) scoped.polls = tools.polls.slice(0, 5);
    if (pinned.has('tool_sermon_notes')) scoped.notes = tools.notes.slice(0, 5);
    if (pinned.has('tool_featured_event')) scoped.featuredEvent = tools.featuredEvent || null;
    if (pinned.has('tool_events')) scoped.hasPcoEvents = tools.hasPcoEvents;
    if (pinned.has('tool_groups')) scoped.hasPcoGroups = tools.hasPcoGroups;
    if (pinned.has('tool_registrations')) scoped.hasPcoRegistrations = tools.hasPcoRegistrations;
    if (
      pinned.has('tool_sermons') ||
      pinned.has('tool_youtube_featured') ||
      pinned.has('tool_youtube_live') ||
      pinned.has('tool_livestream_banner')
    ) {
      scoped.youtubeChannelUrl = config?.churchInfo?.youtubeChannelUrl || tools.churchYoutubeChannel || '';
      scoped.recentSermons = sermons.filter(s => !s.isShort).slice(0, 6).map(s => ({ videoId: s.videoId, title: s.title }));
    }
    if (pinned.has('tool_youtube_shorts')) scoped.shortsCount = sermons.filter(s => s.isShort).length;
    if (pinned.has('tool_youtube_playlists')) {
      scoped.youtubePlaylists = playlists.slice(0, 10).map(p => ({ playlistId: p.playlistId, title: p.title, itemCount: p.itemCount }));
    }
    if (pinned.has('service_times_map')) {
      scoped.address = config?.churchInfo?.address || null;
      scoped.serviceTimes = config?.churchInfo?.serviceTimes || [];
    }
    return scoped;
  }

  return {
    churchName,
    tagline: config?.brand?.tagline || '',
    address: config?.churchInfo?.address || null,
    serviceTimes: config?.churchInfo?.serviceTimes || [],
    givingUrl: config?.churchInfo?.givingUrl || tools.churchGivingUrl || '',
    youtubeChannelUrl: config?.churchInfo?.youtubeChannelUrl || tools.churchYoutubeChannel || '',
    existingPageSlugs: existingSlugs,
    forms: tools.forms.slice(0, 12),
    pcoFormsCount: tools.pcoForms.length,
    pledgeCampaigns: tools.pledgeCampaigns.slice(0, 8),
    newsletterWidgets: tools.newsletterWidgets.slice(0, 6),
    photoAlbums: tools.photoAlbums.slice(0, 8).map(a => ({ id: a.id, title: a.title, publicGalleryToken: a.publicGalleryToken })),
    uploadAlbums: tools.uploadAlbums.slice(0, 8).map(a => ({ id: a.id, title: a.title, guestUploadToken: a.guestUploadToken })),
    bulletins: tools.bulletins.slice(0, 5),
    polls: tools.polls.slice(0, 5),
    notes: tools.notes.slice(0, 5),
    featuredEvent: tools.featuredEvent || null,
    hasPcoEvents: tools.hasPcoEvents,
    hasPcoGroups: tools.hasPcoGroups,
    hasPcoRegistrations: tools.hasPcoRegistrations,
    recentSermons: sermons.filter(s => !s.isShort).slice(0, 6).map(s => ({ videoId: s.videoId, title: s.title })),
    shortsCount: sermons.filter(s => s.isShort).length,
    youtubePlaylists: playlists.slice(0, 10).map(p => ({ playlistId: p.playlistId, title: p.title, itemCount: p.itemCount })),
  };
}

/**
 * Constructs the exact Gemini systemInstruction + userPrompt payload for page generation.
 * Exported for deterministic unit testing of faithful URL import vs prompt generation.
 */
export function buildPageBuilderPromptPayload(params: {
  churchName: string;
  prompt: string;
  crawled: SiteCrawlResult | null;
  hostedMediaMap: Map<string, string>;
  importMode?: AiPageImportMode;
  requestedTitle?: string;
  requestedSlug?: string;
  preferredWidgets: SiteBlockType[];
  config: ChurchSiteConfig | null;
  existingSlugs: string[];
  tools: BoundBarnabasToolsInventory;
  sermons: SiteSermon[];
  playlists: SiteYoutubePlaylist[];
}): {
  systemInstruction: string;
  userPrompt: string;
  tenantInventory: Record<string, any>;
  resolvedImportMode?: AiPageImportMode;
} {
  const {
    churchName,
    prompt,
    crawled,
    hostedMediaMap,
    importMode,
    requestedTitle,
    requestedSlug,
    preferredWidgets,
    config,
    existingSlugs,
    tools,
    sermons,
    playlists,
  } = params;

  const resolvedImportMode: AiPageImportMode | undefined = crawled
    ? importMode === 'modernize'
      ? 'modernize'
      : 'faithful'
    : undefined;
  const isFaithfulUrlImport = resolvedImportMode === 'faithful';

  const tenantInventory = buildScopedTenantInventory({
    churchName,
    config,
    existingSlugs,
    tools,
    sermons,
    playlists,
    faithfulUrlImport: isFaithfulUrlImport,
    preferredWidgets,
  });

  const { manifest: crawledImageManifest } = buildCrawledImageManifest(crawled, hostedMediaMap);

  let crawledContext = '';
  if (crawled) {
    const crawledPage = crawled.pages[0];
    const pageLinks = extractMainCrawledLinks(crawled);
    const mainPageText = (crawledPage?.mainText || crawledPage?.text || crawled.combinedRawText || '').slice(0, 18000);
    const extraLines: string[] = [];
    if (crawled.podcastLinks && Object.keys(crawled.podcastLinks).length > 0) {
      extraLines.push(`Podcast Links: ${JSON.stringify(crawled.podcastLinks)}`);
    }
    if (crawled.livestreamUrls && crawled.livestreamUrls.length > 0) {
      extraLines.push(`Livestream Links: ${JSON.stringify(crawled.livestreamUrls)}`);
    }
    if (crawled.embeddedYoutubeIds && crawled.embeddedYoutubeIds.length > 0) {
      extraLines.push(`Embedded YouTube IDs: ${JSON.stringify(crawled.embeddedYoutubeIds)}`);
    }
    if (crawled.customEmbeds && crawled.customEmbeds.length > 0) {
      extraLines.push(`Third-Party Embeds: ${JSON.stringify(crawled.customEmbeds)}`);
    }

    crawledContext = `\nCRAWLED REFERENCE URL (${crawled.rootUrl}):
Page Title: ${crawledPage?.title || ''}
Source Path: ${crawledPage?.path || '/'}
Headings: ${JSON.stringify(crawledPage?.headings || [])}
Inline HTML Forms Detected (inlineFormCount): ${Number(crawledPage?.formCount || 0)}
PAGE_LINKS (exact links & buttons on this page — preserve these exact hrefs when creating buttons):
${JSON.stringify(pageLinks, null, 2)}${extraLines.length > 0 ? `\n${extraLines.join('\n')}` : ''}
CRAWLED_IMAGE_MANIFEST (pair ONLY by matching nearestHeading/alt; NEVER use isRepeatedPlaceholder=true or isAppBadge=true):
${JSON.stringify(crawledImageManifest, null, 2)}
Extracted Page Text:
${mainPageText}`;
  }

  const trimmedPrompt = prompt.trim();
  const requestHeader = isFaithfulUrlImport
    ? `Faithfully import ONLY the content that actually exists on this single URL (${crawled!.rootUrl}) for "${churchName}".
Do NOT add extra sections, do NOT invent copy or CTAs, and do NOT replace simple outbound link buttons with full interactive Barnabas widgets unless explicitly requested below.${
        trimmedPrompt ? `\nUSER_NOTES: ${trimmedPrompt}` : ''
      }`
    : crawled
    ? `Recreate the crawled page (${crawled.rootUrl}) for "${churchName}", upgrading matching links or sections to native Barnabas widgets where appropriate — while staying STRICTLY scoped to the topics present on that crawled page (never add unrelated sections or unrequested tools).${
        trimmedPrompt ? `\nUSER_NOTES: ${trimmedPrompt}` : ''
      }`
    : `Build a church webpage for "${churchName}" based on this request:
REQUEST: ${trimmedPrompt || 'Create a welcoming church page.'}`;

  const inventoryBlock =
    isFaithfulUrlImport && Object.keys(tenantInventory).length <= 1
      ? `\nCHURCH_CONTEXT: ${JSON.stringify(tenantInventory)}`
      : `\nTENANT_INVENTORY:\n${JSON.stringify(tenantInventory, null, 2)}`;

  const userPrompt = `${requestHeader}
${requestedTitle ? `REQUESTED TITLE: ${requestedTitle}` : ''}
${requestedSlug ? `REQUESTED SLUG: ${requestedSlug}` : ''}
${preferredWidgets.length > 0 ? `PREFERRED_WIDGETS (MUST INCLUDE ALL): ${JSON.stringify(preferredWidgets)}` : ''}
${inventoryBlock}
${crawledContext}

Return STRICT JSON with this exact shape:
{
  "title": "Page Title",
  "navLabel": "Short Nav Label (<= 24 chars)",
  "slug": "/url-slug",
  "metaDescription": "SEO summary <= 160 chars",
  "summary": "1-sentence summary of what you built",
  "blocks": [
    {
      "type": "<one of the 10 content blocks or 24 tool_* blocks>",
      "eyebrow": "SHORT LABEL (omit if none on source page)",
      "heading": "Section Heading",
      "subheading": "Optional concise subheading",
      "variant": "default" | "alt" | "dark" | "accent",
      "data": { ... }
    }
  ]
}`;

  return {
    systemInstruction: isFaithfulUrlImport
      ? URL_IMPORT_FAITHFUL_SYSTEM_PROMPT
      : PAGE_BUILDER_SYSTEM_PROMPT,
    userPrompt,
    tenantInventory,
    resolvedImportMode,
  };
}

/**
 * Generates a complete, reviewable church webpage for a tenant using Gemini 2.5 Flash
 * + live Barnabas tool inventory + optional single-page URL crawl & media import.
 */
export async function generateAiTenantPage(params: {
  churchId: string;
  prompt: string;
  sourceUrl?: string;
  importMode?: AiPageImportMode;
  requestedTitle?: string;
  requestedSlug?: string;
  preferredWidgets?: SiteBlockType[];
  allowExistingSlug?: boolean;
  config: ChurchSiteConfig | null;
  existingPages: SitePage[];
  tools: BoundBarnabasToolsInventory;
  sermons: SiteSermon[];
  playlists: SiteYoutubePlaylist[];
}): Promise<{
  page: SitePage;
  summary: string;
  toolsBound: string[];
  imagesImported: number;
  crawledSourceUrl?: string;
  importMode?: AiPageImportMode;
  usedFallback: boolean;
}> {
  const {
    churchId,
    prompt,
    sourceUrl,
    importMode,
    requestedTitle,
    requestedSlug,
    preferredWidgets = [],
    allowExistingSlug = false,
    config,
    existingPages,
    tools,
    sermons,
    playlists,
  } = params;

  const churchName = config?.brand?.churchName || tools.churchNameFromDb || 'Our Church';

  let crawled: SiteCrawlResult | null = null;
  let hostedMediaMap = new Map<string, string>();
  if (sourceUrl && sourceUrl.trim()) {
    crawled = await crawlSingleChurchPage(sourceUrl.trim());
    const mediaCandidates: Array<{ url: string; category: 'logo' | 'hero' | 'gallery' }> = [];
    const seenCandidate = new Set<string>();
    const pushCandidate = (url: string, category: 'logo' | 'hero' | 'gallery') => {
      if (!url || seenCandidate.has(url)) return;
      seenCandidate.add(url);
      mediaCandidates.push({ url, category });
    };
    const { placeholderUrls: repeatedPlaceholders, appBadgeUrls } = buildCrawledImageManifest(crawled);
    const pageImages = crawled.pages?.[0]?.images || [];
    for (const img of pageImages) {
      if (!img?.url || img.context === 'logo') continue;
      if (repeatedPlaceholders.has(img.url) || appBadgeUrls.has(img.url)) continue;
      pushCandidate(img.url, img.context === 'hero' ? 'hero' : 'gallery');
      if (mediaCandidates.length >= 16) break;
    }
    for (const u of crawled.heroCandidates.slice(0, 4)) {
      if (!repeatedPlaceholders.has(u) && !appBadgeUrls.has(u)) pushCandidate(u, 'hero');
    }
    for (const u of crawled.galleryCandidates.slice(0, 12)) {
      if (mediaCandidates.length >= 16) break;
      if (!repeatedPlaceholders.has(u) && !appBadgeUrls.has(u)) pushCandidate(u, 'gallery');
    }
    if (mediaCandidates.length > 0) {
      hostedMediaMap = await importDiscoveredMedia(churchId, mediaCandidates);
    }
  }

  const existingSlugs = existingPages.map(p => p.slug);
  const { systemInstruction, userPrompt, resolvedImportMode } = buildPageBuilderPromptPayload({
    churchName,
    prompt,
    crawled,
    hostedMediaMap,
    importMode,
    requestedTitle,
    requestedSlug,
    preferredWidgets,
    config,
    existingSlugs,
    tools,
    sermons,
    playlists,
  });

  try {
    const result = await generateGeminiContent({
      model: 'gemini-2.5-flash',
      systemInstruction,
      prompt: userPrompt,
      config: {
        responseMimeType: 'application/json',
        temperature: resolvedImportMode === 'faithful' ? 0.15 : 0.3,
      },
    });

    const rawText = (result.text || '').trim().replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
    const parsed = JSON.parse(rawText);

    const normalized = normalizeAiGeneratedPage({
      raw: parsed,
      churchName,
      tools,
      config,
      sermons,
      playlists,
      crawled,
      hostedMediaMap,
      existingSlugs,
      allowExistingSlug,
      preferredWidgets,
      requestedTitle,
      requestedSlug,
      importMode: resolvedImportMode,
    });

    return {
      ...normalized,
      imagesImported: hostedMediaMap.size,
      crawledSourceUrl: crawled?.rootUrl,
      ...(resolvedImportMode ? { importMode: resolvedImportMode } : {}),
      usedFallback: false,
    };
  } catch (err: any) {
    console.warn('[SitePageBuilder] Gemini generation failed, using deterministic builder:', err?.message || err);
    const fallback = buildDeterministicFallbackPage({
      prompt,
      churchName,
      tools,
      config,
      sermons,
      playlists,
      crawled,
      hostedMediaMap,
      existingSlugs,
      allowExistingSlug,
      preferredWidgets,
      requestedTitle,
      requestedSlug,
      importMode: resolvedImportMode,
    });
    return {
      ...fallback,
      imagesImported: hostedMediaMap.size,
      crawledSourceUrl: crawled?.rootUrl,
      ...(resolvedImportMode ? { importMode: resolvedImportMode } : {}),
      usedFallback: true,
    };
  }
}
