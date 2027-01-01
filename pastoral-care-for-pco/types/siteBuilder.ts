/**
 * Shared TypeScript types for the AI Church Website Scanner,
 * WYSIWYG Website Studio, and Multi-Tenant Public Site Renderer.
 */

export type SiteThemeId =
  | 'beacon'
  | 'cornerstone'
  | 'cathedral'
  | 'revival'
  | 'table'
  | 'editorial'
  | 'bento'
  | 'meadow'
  | 'stillwater'
  | 'monolith'
  | 'northshore'
  | 'citylight'
  | 'foothills'
  | 'parish'
  | 'commons'
  | 'meridian'
  // Legacy aliases preserved for backward compatibility
  | 'sanctuary'
  | 'harbor'
  | 'evergreen'
  | 'midnight';

export type ContentBlockType =
  | 'hero'
  | 'split_feature'
  | 'service_times_map'
  | 'ministries_grid'
  | 'photo_cards'
  | 'staff_grid'
  | 'history_timeline'
  | 'social_links'
  | 'beliefs_accordion'
  | 'next_steps'
  | 'cta_banner'
  | 'button_links'
  | 'rich_text';

export type NativeToolBlockType =
  | 'tool_events'
  | 'tool_featured_event'
  | 'tool_registrations'
  | 'tool_groups'
  | 'tool_form'
  | 'tool_forms_directory'
  | 'tool_sermons'
  | 'tool_youtube_live'
  | 'tool_youtube_featured'
  | 'tool_youtube_shorts'
  | 'tool_youtube_playlists'
  | 'tool_livestream_banner'
  | 'tool_podcast'
  | 'tool_bulletin'
  | 'tool_poll'
  | 'tool_assessment'
  | 'tool_sermon_notes'
  | 'tool_prayer_request'
  | 'tool_pledge_campaign'
  | 'tool_newsletter'
  | 'tool_photo_gallery'
  | 'tool_photo_upload'
  | 'tool_giving'
  | 'tool_custom_html';

export type SiteBlockType = ContentBlockType | NativeToolBlockType;

export type ServiceTimesMapLayout =
  | 'split_cards'
  | 'map_backdrop'
  | 'stacked_banner'
  | 'dark_spotlight'
  | 'editorial_rows'
  | 'bento_campus';

export type GivingSectionLayout =
  | 'accent_banner'
  | 'split_story'
  | 'ways_to_give'
  | 'dark_spotlight'
  | 'editorial_scripture'
  | 'bento_impact';

export interface GivingImpactItem {
  id: string;
  title: string;
  description: string;
}

export type MinistriesListLayout =
  | 'theme_auto'
  | 'alternating_rows'
  | 'cards_grid'
  | 'spotlight_grid'
  | 'horizontal_cards'
  | 'editorial_list'
  | 'tabbed_showcase'
  | 'accent_cards'
  | 'portrait_tiles'
  | 'flip_carousel';

export type MinistriesGridColumns = 'auto' | '2' | '3' | '4';
export type MinistriesImageRatio = '16:9' | '4:3' | '1:1';

export type SiteBadgeIconKey =
  | 'baby'
  | 'crown'
  | 'zap'
  | 'send'
  | 'users'
  | 'heart'
  | 'music'
  | 'book'
  | 'compass'
  | 'sparkles'
  | 'star'
  | 'globe';

export type PhotoCardsLayout =
  | 'bento_mosaic'
  | 'portrait_overlay'
  | 'flip_rail'
  | 'numbered_split'
  | 'photo_strip';

export type PhotoCardStyle =
  | 'auto'
  | 'tall_photo'
  | 'short_photo'
  | 'tinted_card'
  | 'clean_card';

export type NextStepsLayout = 'cards' | 'bento_mosaic' | 'numbered_split';

export interface SitePhotoCardItem {
  id: string;
  title: string;
  eyebrow?: string;
  subtitle?: string;
  description?: string;
  imageUrl?: string;
  imageFocus?: SiteImageFocus;
  ctaLabel?: string;
  ctaHref?: string;
  openInNewTab?: boolean;
  accentColor?: string;
  icon?: SiteBadgeIconKey;
  cardStyle?: PhotoCardStyle;
}

export type StaffGridLayout =
  | 'avatar_cards'
  | 'portrait_cards'
  | 'pastor_spotlight'
  | 'centered_circles'
  | 'magazine_overlay'
  | 'editorial_rows';

export type StaffGridColumns = 'auto' | '2' | '3' | '4';
export type StaffImageRatio = '3:4' | '1:1' | '4:3';

export type HistoryTimelineLayout =
  | 'center_spine'
  | 'alternating_editorial'
  | 'left_rail';

export type HistoryTimelineSortOrder = 'manual' | 'chronological' | 'reverse';

export interface HistoryTimelineItem {
  id: string;
  year: string;
  day?: string;
  month?: string;
  title: string;
  subtitle?: string;
  description?: string;
  imageUrl?: string;
  imageFocus?: SiteImageFocus;
  videoUrl?: string;
  ctaLabel?: string;
  ctaHref?: string;
}

export type SocialPlatformKey =
  | 'facebook'
  | 'instagram'
  | 'youtube'
  | 'x'
  | 'tiktok'
  | 'threads'
  | 'vimeo'
  | 'podcast'
  | 'spotify'
  | 'applePodcasts'
  | 'linkedin'
  | 'churchApp';

export type SocialLinksLayout =
  | 'icon_cards'
  | 'pill_bar'
  | 'icon_circles'
  | 'split_spotlight'
  | 'brand_tiles'
  | 'compact_banner';

export type SocialLinksColumns = 'auto' | '2' | '3' | '4';
export type SocialLinksAlign = 'left' | 'center' | 'right';
export type SocialLinksSize = 'sm' | 'md' | 'lg';

export interface SocialCustomLinkItem {
  id: string;
  platform: SocialPlatformKey | 'website';
  label: string;
  url: string;
  handle?: string;
}

export type FooterSocialPlacement =
  | 'join_column'
  | 'brand_column'
  | 'dedicated_bar'
  | 'bottom_bar';

export type FooterSocialStyle =
  | 'icons_circle'
  | 'brand_circles'
  | 'icons_rounded'
  | 'pills';

export interface SiteFooterSocialConfig {
  enabled: boolean;
  placement: FooterSocialPlacement;
  style: FooterSocialStyle;
  heading?: string;
}

export interface SiteCta {
  label: string;
  href: string;
  openInNewTab?: boolean;
  style?: 'primary' | 'secondary' | 'outline';
}

export type SiteSectionCtaStyle = 'primary' | 'outline' | 'link';
export type SiteSectionCtaAlign = 'left' | 'center' | 'right';

export interface SiteSectionCta {
  label: string;
  href: string;
  style?: SiteSectionCtaStyle;
  align?: SiteSectionCtaAlign;
  openInNewTab?: boolean;
}

export type ButtonLinksLayout = 'stack' | 'grid_2' | 'inline';
export type ButtonLinksStyle = 'primary' | 'secondary' | 'outline' | 'card' | 'link';
export type ButtonLinksSize = 'compact' | 'comfortable' | 'large';
export type ButtonLinksWidth = 'mobile' | 'medium' | 'wide';
export type ButtonLinksPadding = 'compact' | 'standard';
export type ButtonLinksAlign = 'left' | 'center' | 'right';
export type ButtonLinksTextPosition = 'above' | 'below';

export interface SiteButtonLinkItem {
  id: string;
  label: string;
  subtitle?: string;
  href: string;
  icon?: string;
  style?: ButtonLinksStyle;
  openInNewTab?: boolean;
}

export type PledgeCampaignViewMode = 'campaign_card' | 'studio_native' | 'embed_widget';
export type PledgeCampaignGraphicStyle =
  | 'auto'
  | 'progress_bar'
  | 'thermometer'
  | 'radial_gauge'
  | 'card_hero'
  | 'minimal';
export type PledgeCampaignProgressBasis = 'auto' | 'both' | 'received' | 'pledged';

export type YoutubeLiveLayout = 'cinema_player' | 'player_with_chat' | 'split_live';
export type YoutubeLiveOfflineBehavior = 'hide' | 'latest_sermon' | 'countdown' | 'offline_message';

export interface SiteYoutubeLiveStatus {
  isLive: boolean;
  isUpcoming?: boolean;
  liveVideoId: string | null;
  liveTitle: string | null;
  liveThumbnailUrl?: string | null;
  concurrentViewers?: number | null;
  startedAt?: string | null;
  upcomingVideoId?: string | null;
  upcomingTitle?: string | null;
  upcomingThumbnailUrl?: string | null;
  scheduledStartTime?: string | null;
  channelId?: string | null;
  watchUrl: string | null;
  embedUrl?: string | null;
  source?: 'youtube_live_page' | 'youtube_api' | 'unconfigured' | 'fallback';
  checkedAt: string;
}

export interface PledgeCampaignCustomButton {
  id: string;
  label: string;
  href: string;
  style?: 'primary' | 'secondary' | 'outline' | 'link';
  openInNewTab?: boolean;
}

export interface SiteServiceTime {
  id: string;
  day: string;          // e.g. "Sundays", "Wednesdays"
  time: string;         // e.g. "8:45 AM & 11:00 AM"
  label: string;        // e.g. "Worship Service & Kids Church"
  description?: string;
}

export interface SiteImageFocus {
  /** Horizontal focal point percentage (0 = left, 50 = center, 100 = right) */
  x: number;
  /** Vertical focal point percentage (0 = top, 50 = center, 100 = bottom) */
  y: number;
  /** Optional zoom multiplier (1 = default cover, up to 2.2 = 220%) */
  zoom?: number;
}

export interface SiteMinistryItem {
  id: string;
  name: string;
  ageGroup?: string;
  schedule?: string;
  description: string;
  imageUrl?: string;
  imageFocus?: SiteImageFocus;
  ctaLabel?: string;
  ctaHref?: string;
  accentColor?: string;
  icon?: SiteBadgeIconKey;
  category?: string;
}

export interface SiteStaffItem {
  id: string;
  name: string;
  role: string;
  bio?: string;
  email?: string;
  imageUrl?: string;
  imageFocus?: SiteImageFocus;
}

export interface SiteBeliefItem {
  id: string;
  title: string;
  body: string;
  scripture?: string;
}

export interface SiteNextStepItem {
  id: string;
  stepNumber: string;
  title: string;
  description: string;
  ctaLabel: string;
  ctaHref: string;
  openInNewTab?: boolean;
  imageUrl?: string;
  imageFocus?: SiteImageFocus;
  cardStyle?: PhotoCardStyle;
  accentColor?: string;
}

export interface SiteBlock {
  id: string;
  type: SiteBlockType;
  visible: boolean;
  eyebrow?: string;
  heading?: string;
  subheading?: string;
  variant?: 'default' | 'alt' | 'dark' | 'accent';
  data: Record<string, any>;
}

export type SiteSectionTransferMode = 'move' | 'copy';
export type SiteSectionInsertPosition = 'bottom' | 'top' | 'after_hero';

export interface SiteSavedSection {
  id: string;
  name: string;
  description?: string;
  blockType: SiteBlockType;
  block: SiteBlock;
  sourcePageId?: string;
  sourcePageTitle?: string;
  sourcePageSlug?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SitePageManagedSource {
  kind: 'youtube_sermons' | 'youtube_playlists_hub' | 'youtube_shorts' | 'youtube_playlist';
  playlistId?: string;
}

export interface SitePage {
  id: string;
  slug: string; // e.g. '/', '/visit', '/sermons', '/playlists', '/shorts', '/playlists/:slug', '/about', '/events', '/ministries', '/groups', '/staff', '/contact'
  title: string;
  navLabel?: string;
  metaDescription?: string;
  enabled?: boolean; // Defaults to true; false hides page from live site, nav, footer, and sitemap without losing edits
  managedSource?: SitePageManagedSource;
  showInNav: boolean;
  navOrder: number;
  draftBlocks: SiteBlock[];
  publishedBlocks: SiteBlock[];
  updatedAt: string;
}

export interface SiteColorOverrides {
  primary?: string;
  accent?: string;
  background?: string;
  surface?: string;
  footerBg?: string;
  text?: string;
}

export interface SiteBrandConfig {
  churchName: string;
  tagline?: string;
  logoUrl?: string;
  logoDarkUrl?: string;
  faviconUrl?: string;
  primaryColor: string;
  accentColor?: string;
  /** Optional custom palette overrides applied across all 15 templates */
  colorOverrides?: SiteColorOverrides;
  headingFont?: string;
  bodyFont?: string;
  borderRadius?: 'sharp' | 'rounded' | 'pill';
}

export interface SiteAddress {
  street: string;
  city: string;
  state: string;
  zip: string;
  country?: string;
  lat?: number;
  lng?: number;
}

export interface SiteSocialLinks {
  facebook?: string;
  instagram?: string;
  youtube?: string;
  x?: string;
  tiktok?: string;
  threads?: string;
  vimeo?: string;
  podcast?: string;
  spotify?: string;
  applePodcasts?: string;
  linkedin?: string;
  churchApp?: string;
}

export interface SiteChurchInfo {
  address: SiteAddress;
  phone?: string;
  email?: string;
  serviceTimes: SiteServiceTime[];
  nurseryNote?: string;
  socialLinks: SiteSocialLinks;
  givingUrl?: string;
  youtubeChannelUrl?: string;
  youtubeChannelId?: string;
}

export interface SiteNavChildItem {
  id: string;
  label: string;
  href: string;
  description?: string;
  isExternal?: boolean;
}

export interface SiteNavItem {
  id: string;
  label: string;
  href: string;
  isExternal?: boolean;
  isCta?: boolean;
  isFolder?: boolean;
  children?: SiteNavChildItem[];
}

export interface SiteFooterLink {
  label: string;
  href: string;
  isExternal?: boolean;
}

export interface SiteFooterColumn {
  title: string;
  links: SiteFooterLink[];
}

export interface SiteFloatingWidget {
  enabled: boolean;
  mode?: 'text' | 'icon';
  label: string;
  hoverLabel?: string;
  icon?: string;
  position: 'left' | 'right';
  formId?: string;
  fallbackHref?: string;
  quickLinks?: Array<{ label: string; href: string; description?: string }>;
}

export interface SiteRedirectRule {
  id: string;
  fromPath: string;
  toPath: string;
  statusCode: 301 | 302;
}

export type DomainVerificationStatus =
  | 'pending_dns'
  | 'pending_ssl'
  | 'active'
  | 'error';

export interface SiteDomainEntry {
  hostname: string;
  isPrimary: boolean;
  redirectToPrimary?: boolean;
  status: DomainVerificationStatus;
  cfHostnameId?: string;
  cnameTarget: string;
  txtVerificationName?: string;
  txtVerificationValue?: string;
  sslValidationName?: string;
  sslValidationValue?: string;
  sslStatus?: string;
  lastCheckedAt?: string;
  verifiedAt?: string;
  errorMessage?: string;
}

export interface SiteSeoConfig {
  defaultTitle: string;
  defaultDescription: string;
  ogImageUrl?: string;
  googleAnalyticsId?: string;
  googleSiteVerification?: string;
}

export interface SiteAnnouncementBar {
  enabled: boolean;
  message: string;
  ctaLabel?: string;
  ctaHref?: string;
  style: 'brand' | 'info' | 'warm' | 'urgent';
  dismissible?: boolean;
  expiresAt?: string; // ISO date YYYY-MM-DD or timestamp
}

export interface SiteHeaderTopBar {
  /** Defaults to true when omitted. Set false to hide the theme's built-in top utility strip. */
  enabled: boolean;
  /** Optional custom text override. When empty, auto-generates from Service Times #1 + City, ST. */
  customText?: string;
}

export interface SiteCustomCode {
  headHtml?: string;
  bodyEndHtml?: string;
}

export type SiteYoutubeHomepageMode = 'recent_single' | 'featured_grid' | 'custom';
export type SiteYoutubeNavGrouping = 'watch_dropdown' | 'flat';

export interface SiteYoutubeSettings {
  homepageMode: SiteYoutubeHomepageMode;
  highlightedVideoId?: string;
  defaultSermonsPlaylistId?: string;
  enableSermonsPage: boolean;
  enablePlaylistsHubPage: boolean;
  enableShortsPage: boolean;
  enabledPlaylistPageIds: string[];
  navGrouping: SiteYoutubeNavGrouping;
  autoSyncEnabled: boolean;
  lastSyncedAt?: string;
}

export interface SiteYoutubePlaylist {
  id: string;            // YouTube playlistId (PL...)
  playlistId: string;
  title: string;
  slug: string;          // e.g. 'book-of-romans'
  description?: string;
  thumbnailUrl?: string;
  itemCount: number;
  publishedAt?: string;
  youtubeUrl: string;
  videoIds: string[];    // Ordered video IDs cached in snapshot
  hidden?: boolean;      // Hide from playlists gallery/hub
  featured?: boolean;    // Highlight at top of playlists hub
  pageEnabled?: boolean; // Toggle ON to expose dedicated /playlists/:slug page
  showInNav?: boolean;   // Toggle ON to include in nav / Watch dropdown
}

export interface ChurchSiteConfig {
  churchId: string;
  status: 'draft' | 'published';
  subdomain: string; // e.g. 'vbcrowlett' -> vbcrowlett.barnabassites.com
  themeId: SiteThemeId;
  brand: SiteBrandConfig;
  churchInfo: SiteChurchInfo;
  youtubeSettings?: SiteYoutubeSettings;
  navigation: SiteNavItem[];
  hideHeaderCta?: boolean;
  headerTopBar?: SiteHeaderTopBar;
  customNavigationManaged?: boolean;
  footerColumns?: SiteFooterColumn[];
  footerSocial?: SiteFooterSocialConfig;
  floatingWidget: SiteFloatingWidget;
  announcementBar?: SiteAnnouncementBar;
  customCode?: SiteCustomCode;
  redirects: SiteRedirectRule[];
  domains: SiteDomainEntry[];
  seo: SiteSeoConfig;
  previewToken: string;
  sourceUrl?: string;
  lastScannedAt?: string;
  draftVersion: number;
  publishedVersion: number;
  publishedAt?: string;
  updatedAt: string;
}

export interface SiteSermon {
  id: string;
  videoId: string;
  title: string;
  slug: string;
  description?: string;
  thumbnailUrl: string;
  publishedAt: string;
  speaker?: string;
  series?: string;
  scripture?: string;
  durationSec?: number;
  isShort?: boolean;
  isLivestream?: boolean;
  playlistIds?: string[];
  viewCount?: number;
  youtubeUrl: string;
}

export interface SitePublishedSnapshot {
  version: number;
  churchId: string;
  publishedAt: string;
  publishedByUid?: string;
  subdomain: string;
  themeId: SiteThemeId;
  brand: SiteBrandConfig;
  churchInfo: SiteChurchInfo;
  youtubeSettings?: SiteYoutubeSettings;
  navigation: SiteNavItem[];
  hideHeaderCta?: boolean;
  headerTopBar?: SiteHeaderTopBar;
  footerColumns?: SiteFooterColumn[];
  footerSocial?: SiteFooterSocialConfig;
  floatingWidget: SiteFloatingWidget;
  announcementBar?: SiteAnnouncementBar;
  customCode?: SiteCustomCode;
  redirects: SiteRedirectRule[];
  seo: SiteSeoConfig;
  pages: Array<{
    id: string;
    slug: string;
    title: string;
    navLabel?: string;
    metaDescription?: string;
    enabled?: boolean;
    managedSource?: SitePageManagedSource;
    showInNav: boolean;
    navOrder: number;
    blocks: SiteBlock[];
  }>;
  sermons: SiteSermon[];
  youtubePlaylists?: SiteYoutubePlaylist[];
}

export type SiteScanStatus =
  | 'queued'
  | 'crawling'
  | 'extracting'
  | 'importing_media'
  | 'importing_sermons'
  | 'binding_tools'
  | 'assembling'
  | 'completed'
  | 'failed';

export interface SiteScanJob {
  id: string;
  churchId: string;
  sourceUrl: string;
  status: SiteScanStatus;
  progress: number; // 0..100
  currentStepMessage: string;
  discoveredUrls: string[];
  stats: {
    pagesCrawled: number;
    pagesBuilt?: number;
    imagesImported: number;
    sermonsImported: number;
    shortsImported?: number;
    playlistsImported?: number;
    staffFound: number;
    ministriesFound: number;
    beliefsFound: number;
    toolsBound: string[];
  };
  previewToken?: string;
  error?: string;
  createdAt: string;
  updatedAt: string;
  completedAt?: string;
}

export interface SiteScanOptions {
  /** Auto-build smart pages for discovered content & active Barnabas tools (default true) */
  buildSmartPages?: boolean;
  /** Preserve existing custom pages not overwritten by the scan (default true) */
  preserveCustomPages?: boolean;
}

export interface ExtractedPodcastInfo {
  rssFeedUrl?: string;
  applePodcastsUrl?: string;
  spotifyUrl?: string;
}

export interface ExtractedCustomEmbed {
  pagePath: string;
  label: string;
  html: string;
  sourceUrl?: string;
}

export interface ExtractedCustomPage {
  slug: string;
  title: string;
  navLabel?: string;
  metaDescription?: string;
  eyebrow?: string;
  heading?: string;
  subheading?: string;
  bodyHtml: string;
  sourcePath?: string;
  imageUrls?: string[];
  suggestedWidgets?: SiteBlockType[];
}

export interface ExtractedSitePayload {
  churchName: string;
  tagline?: string;
  primaryColor?: string;
  heroEyebrow?: string;
  heroHeadline?: string;
  heroSubheadline?: string;
  welcomeEyebrow?: string;
  welcomeHeadline?: string;
  welcomeBody?: string;
  address: {
    street: string;
    city: string;
    state: string;
    zip: string;
  };
  phone?: string;
  email?: string;
  serviceTimes: Array<{ day: string; time: string; label: string; description?: string }>;
  nurseryNote?: string;
  ministries: Array<{ name: string; ageGroup?: string; schedule?: string; description: string; sourceImageUrl?: string }>;
  staff: Array<{ name: string; role: string; bio?: string; email?: string; sourceImageUrl?: string }>;
  beliefs: Array<{ title: string; body: string; scripture?: string }>;
  groups: Array<{ name: string; schedule?: string; description: string }>;
  nextSteps?: Array<{ stepNumber: string; title: string; description: string; ctaLabel: string; ctaHref: string }>;
  socialLinks: SiteSocialLinks;
  givingUrl?: string;
  youtubeChannelUrl?: string;
  featuredYoutubeVideoId?: string;
  livestreamUrl?: string;
  podcast?: ExtractedPodcastInfo;
  hasPrayerPage?: boolean;
  hasBulletinOrNotesPage?: boolean;
  hasAssessmentOrServePage?: boolean;
  announcementBanner?: {
    message: string;
    ctaLabel?: string;
    ctaHref?: string;
    style?: 'brand' | 'info' | 'warm' | 'urgent';
  };
  customEmbeds?: ExtractedCustomEmbed[];
  customPages?: ExtractedCustomPage[];
  logoUrl?: string;
  heroImageUrls: string[];
  galleryImageUrls: string[];
  legacyRedirects: Array<{ fromPath: string; toPath: string }>;
}

export interface AiPageBlueprintSuggestion {
  id: string;
  title: string;
  slug: string;
  navLabel: string;
  tagline: string;
  reason: string;
  prompt: string;
  recommendedWidgets: SiteBlockType[];
  alreadyExists?: boolean;
  priority: 'high' | 'medium' | 'low';
}

export type SiteReviewCategoryId =
  | 'visitor_experience'
  | 'pages_architecture'
  | 'barnabas_features'
  | 'content_design'
  | 'seo_readiness';

export type SiteReviewRecommendationKind = 'feature' | 'page' | 'improvement';

export type SiteReviewPriority = 'high' | 'medium' | 'low';

export type SiteReviewActionType =
  | 'create_page'
  | 'add_section'
  | 'improve_page'
  | 'configure_announcement_bar'
  | 'configure_floating_widget'
  | 'fix_seo'
  | 'optimize_navigation';

export interface SiteReviewCategoryScore {
  id: SiteReviewCategoryId;
  label: string;
  score: number; // 0..100
  summary: string;
}

export interface SiteReviewRecommendation {
  id: string;
  kind: SiteReviewRecommendationKind;
  priority: SiteReviewPriority;
  category: SiteReviewCategoryId;
  title: string;
  summary: string;
  rationale: string;
  impact: string;
  actionType: SiteReviewActionType;
  targetPageId?: string;
  targetPageSlug?: string;
  targetPageTitle?: string;
  suggestedSlug?: string;
  suggestedNavLabel?: string;
  recommendedWidgets?: SiteBlockType[];
  buildPrompt: string;
  builtAt?: string;
  builtSummary?: string;
  builtPageId?: string;
  builtBlockId?: string;
}

export interface SiteReviewMetrics {
  totalPages: number;
  enabledPages: number;
  totalBlocks: number;
  liveWidgetsUsed: number;
  unusedActiveTools: string[];
  pagesMissingMeta: number;
  brokenInternalLinks: number;
  hasServiceTimes: boolean;
  hasAddress: boolean;
  hasLogo: boolean;
  hasFloatingWidget: boolean;
  hasAnnouncementBar: boolean;
  hasUnpublishedChanges: boolean;
  hasCustomDomain: boolean;
}

export interface SiteReviewReport {
  id: string;
  churchId: string;
  createdAt: string;
  focus?: string;
  overallScore: number; // 0..100
  grade: 'A' | 'B' | 'C' | 'D' | 'F';
  headline: string;
  executiveSummary: string;
  strengths: string[];
  categoryScores: SiteReviewCategoryScore[];
  recommendations: SiteReviewRecommendation[];
  metrics: SiteReviewMetrics;
  usedFallback?: boolean;
}

export interface SiteReviewBuildChange {
  id: string;
  recommendationId?: string;
  actionType: SiteReviewActionType;
  title: string;
  summary: string;
  pageId?: string;
  pageSlug?: string;
  pageTitle?: string;
  blockId?: string;
  toolsBound?: string[];
}

export interface SiteReviewBuildResult {
  summary: string;
  changes: SiteReviewBuildChange[];
  builtRecommendationIds: string[];
  config?: ChurchSiteConfig;
  pages?: SitePage[];
  review?: SiteReviewReport | null;
  focusPageId?: string;
  focusBlockId?: string;
  usedFallback?: boolean;
}
