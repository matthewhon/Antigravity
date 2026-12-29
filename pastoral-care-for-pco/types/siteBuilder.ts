/**
 * Shared TypeScript types for the AI Church Website Scanner,
 * WYSIWYG Website Studio, and Multi-Tenant Public Site Renderer.
 */

export type SiteThemeId = 'beacon' | 'sanctuary' | 'harbor' | 'evergreen' | 'midnight';

export type ContentBlockType =
  | 'hero'
  | 'split_feature'
  | 'service_times_map'
  | 'ministries_grid'
  | 'staff_grid'
  | 'beliefs_accordion'
  | 'next_steps'
  | 'cta_banner'
  | 'rich_text';

export type NativeToolBlockType =
  | 'tool_events'
  | 'tool_registrations'
  | 'tool_groups'
  | 'tool_form'
  | 'tool_sermons'
  | 'tool_pledge_campaign'
  | 'tool_newsletter'
  | 'tool_photo_gallery'
  | 'tool_giving';

export type SiteBlockType = ContentBlockType | NativeToolBlockType;

export interface SiteCta {
  label: string;
  href: string;
  openInNewTab?: boolean;
  style?: 'primary' | 'secondary' | 'outline';
}

export interface SiteServiceTime {
  id: string;
  day: string;          // e.g. "Sundays", "Wednesdays"
  time: string;         // e.g. "8:45 AM & 11:00 AM"
  label: string;        // e.g. "Worship Service & Kids Church"
  description?: string;
}

export interface SiteMinistryItem {
  id: string;
  name: string;
  ageGroup?: string;
  schedule?: string;
  description: string;
  imageUrl?: string;
  ctaLabel?: string;
  ctaHref?: string;
}

export interface SiteStaffItem {
  id: string;
  name: string;
  role: string;
  bio?: string;
  email?: string;
  imageUrl?: string;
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

export interface SitePage {
  id: string;
  slug: string; // e.g. '/', '/visit', '/sermons', '/about', '/events', '/ministries', '/groups', '/staff', '/contact'
  title: string;
  navLabel?: string;
  metaDescription?: string;
  showInNav: boolean;
  navOrder: number;
  draftBlocks: SiteBlock[];
  publishedBlocks: SiteBlock[];
  updatedAt: string;
}

export interface SiteBrandConfig {
  churchName: string;
  tagline?: string;
  logoUrl?: string;
  logoDarkUrl?: string;
  faviconUrl?: string;
  primaryColor: string;
  accentColor?: string;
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
  podcast?: string;
  tiktok?: string;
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

export interface SiteNavItem {
  id: string;
  label: string;
  href: string;
  isExternal?: boolean;
  isCta?: boolean;
}

export interface SiteFloatingWidget {
  enabled: boolean;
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

export interface ChurchSiteConfig {
  churchId: string;
  status: 'draft' | 'published';
  subdomain: string; // e.g. 'vbcrowlett' -> vbcrowlett.barnabassites.com
  themeId: SiteThemeId;
  brand: SiteBrandConfig;
  churchInfo: SiteChurchInfo;
  navigation: SiteNavItem[];
  footerColumns?: Array<{
    title: string;
    links: Array<{ label: string; href: string; isExternal?: boolean }>;
  }>;
  floatingWidget: SiteFloatingWidget;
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
  navigation: SiteNavItem[];
  footerColumns?: ChurchSiteConfig['footerColumns'];
  floatingWidget: SiteFloatingWidget;
  redirects: SiteRedirectRule[];
  seo: SiteSeoConfig;
  pages: Array<{
    id: string;
    slug: string;
    title: string;
    navLabel?: string;
    metaDescription?: string;
    showInNav: boolean;
    navOrder: number;
    blocks: SiteBlock[];
  }>;
  sermons: SiteSermon[];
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
    imagesImported: number;
    sermonsImported: number;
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
  socialLinks: SiteSocialLinks;
  givingUrl?: string;
  youtubeChannelUrl?: string;
  logoUrl?: string;
  heroImageUrls: string[];
  galleryImageUrls: string[];
  legacyRedirects: Array<{ fromPath: string; toPath: string }>;
}
