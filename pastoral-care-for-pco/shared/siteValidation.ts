/**
 * Shared validation, SSRF safety, address normalization, and schema guards
 * for the AI Website Scanner, Site Builder, and Multi-Tenant Domain Router.
 */
import {
  extractTimelineYoutubeId,
  normalizeButtonLinksBlockData,
  normalizeImageFocus,
  resolveFooterSocialConfig,
  sanitizeHeroPills,
  sanitizeHexAccentColor,
  sanitizePledgeActionHref,
  sanitizePledgeCustomButtons,
  sanitizeSectionCtaDraft,
  sanitizeSectionCtaHref,
  SOCIAL_PLATFORM_CATALOG,
  VALID_SITE_BADGE_ICONS,
} from './siteToolHelpers';
import type {
  ExtractedCustomEmbed,
  ExtractedCustomPage,
  ExtractedPodcastInfo,
  ExtractedSitePayload,
  GivingImpactItem,
  GivingSectionLayout,
  HistoryTimelineLayout,
  HistoryTimelineSortOrder,
  MinistriesGridColumns,
  MinistriesImageRatio,
  MinistriesListLayout,
  NextStepsLayout,
  PhotoCardsLayout,
  PhotoCardStyle,
  ServiceTimesMapLayout,
  SiteAddress,
  SiteAnnouncementBar,
  SiteBadgeIconKey,
  SiteBlock,
  SiteBlockType,
  SiteChurchInfo,
  SiteColorOverrides,
  SiteCustomCode,
  SiteFooterSocialConfig,
  SiteHeaderTopBar,
  SiteImageFocus,
  SitePhotoCardItem,
  SiteServiceTime,
  SiteSocialLinks,
  SiteThemeId,
  SiteYoutubeSettings,
  SocialLinksAlign,
  SocialLinksColumns,
  SocialLinksLayout,
  SocialLinksSize,
  SocialPlatformKey,
  StaffGridColumns,
  StaffGridLayout,
  StaffImageRatio,
} from '../types/siteBuilder';

const VALID_THEMES = new Set<SiteThemeId>([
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
  // Legacy aliases
  'sanctuary',
  'harbor',
  'evergreen',
  'midnight',
]);

const VALID_BLOCK_TYPES = new Set<SiteBlockType>([
  'hero',
  'split_feature',
  'service_times_map',
  'ministries_grid',
  'photo_cards',
  'staff_grid',
  'history_timeline',
  'social_links',
  'beliefs_accordion',
  'next_steps',
  'cta_banner',
  'button_links',
  'rich_text',
  'tool_events',
  'tool_featured_event',
  'tool_registrations',
  'tool_groups',
  'tool_form',
  'tool_forms_directory',
  'tool_sermons',
  'tool_youtube_live',
  'tool_youtube_featured',
  'tool_youtube_shorts',
  'tool_youtube_playlists',
  'tool_livestream_banner',
  'tool_podcast',
  'tool_bulletin',
  'tool_poll',
  'tool_assessment',
  'tool_sermon_notes',
  'tool_prayer_request',
  'tool_pledge_campaign',
  'tool_newsletter',
  'tool_photo_gallery',
  'tool_photo_upload',
  'tool_giving',
  'tool_custom_html',
]);

export const MAX_CUSTOM_HTML_LENGTH = 50000;
export const MAX_SITE_CUSTOM_CODE_LENGTH = 50000;

const RESERVED_SUBDOMAINS = new Set([
  'www',
  'app',
  'api',
  'admin',
  'auth',
  'login',
  'mail',
  'smtp',
  'imap',
  'pop',
  'ftp',
  'cdn',
  'static',
  'assets',
  'media',
  'studio',
  'sites',
  'preview',
  'staging',
  'dev',
  'test',
  'status',
  'docs',
  'help',
  'support',
  'billing',
  'dashboard',
  'pastoralcare',
  'barnabas',
]);

const US_STATES = new Set([
  'AL','AK','AZ','AR','CA','CO','CT','DE','FL','GA','HI','ID','IL','IN','IA','KS','KY','LA','ME','MD',
  'MA','MI','MN','MS','MO','MT','NE','NV','NH','NJ','NM','NY','NC','ND','OH','OK','OR','PA','RI','SC',
  'SD','TN','TX','UT','VT','VA','WA','WV','WI','WY','DC',
]);

export function isValidThemeId(val: string): val is SiteThemeId {
  return VALID_THEMES.has(val as SiteThemeId);
}

export function isValidBlockType(val: string): val is SiteBlockType {
  return VALID_BLOCK_TYPES.has(val as SiteBlockType);
}

const YOUTUBE_VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const YOUTUBE_PLAYLIST_ID_RE = /^[A-Za-z0-9_-]{10,64}$/;

export function isValidYoutubeVideoId(id?: string): boolean {
  return typeof id === 'string' && YOUTUBE_VIDEO_ID_RE.test(id.trim());
}

export function extractYoutubeVideoId(raw?: string): string | null {
  const trimmed = (raw || '').trim();
  if (!trimmed) return null;
  if (YOUTUBE_VIDEO_ID_RE.test(trimmed)) return trimmed;
  try {
    const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const u = new URL(withProto);
    const host = u.hostname.toLowerCase();
    if (!/(^|\.)(youtube\.com|youtu\.be|youtube-nocookie\.com)$/.test(host)) return null;
    if (host.endsWith('youtu.be')) {
      const seg = u.pathname.replace(/^\/+/, '').split('/')[0];
      return YOUTUBE_VIDEO_ID_RE.test(seg) ? seg : null;
    }
    const vParam = u.searchParams.get('v');
    if (vParam && YOUTUBE_VIDEO_ID_RE.test(vParam)) return vParam;
    const pathMatch = u.pathname.match(/^\/(?:embed|shorts|live|v)\/([A-Za-z0-9_-]{11})(?:[/?#]|$)/);
    if (pathMatch) return pathMatch[1];
  } catch {
    const fallback = trimmed.match(/(?:v=|youtu\.be\/|\/embed\/|\/shorts\/|\/live\/)([A-Za-z0-9_-]{11})/);
    if (fallback) return fallback[1];
  }
  return null;
}

export function isValidYoutubePlaylistId(id?: string): boolean {
  return typeof id === 'string' && YOUTUBE_PLAYLIST_ID_RE.test(id.trim());
}

export function extractYoutubePlaylistId(raw?: string): string | null {
  const trimmed = (raw || '').trim();
  if (!trimmed) return null;
  if (/^(?:PL|OL|UU|FL|LL|RD|WL)[A-Za-z0-9_-]{8,62}$/.test(trimmed)) return trimmed;
  try {
    const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const u = new URL(withProto);
    const host = u.hostname.toLowerCase();
    if (!/(^|\.)(youtube\.com|youtu\.be|youtube-nocookie\.com)$/.test(host)) return null;
    const listParam = u.searchParams.get('list');
    if (listParam && YOUTUBE_PLAYLIST_ID_RE.test(listParam)) return listParam;
  } catch {
    const m = trimmed.match(/[?&]list=([A-Za-z0-9_-]{10,64})/);
    if (m) return m[1];
  }
  return null;
}

export function slugifyYoutubePlaylist(title: string, playlistId?: string): string {
  const base = (title || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 52);
  if (base) return base;
  const fallbackSuffix = (playlistId || 'playlist').toLowerCase().replace(/[^a-z0-9]/g, '').slice(-8);
  return `playlist-${fallbackSuffix || 'series'}`;
}

export function normalizeYoutubeSettings(
  raw?: Partial<SiteYoutubeSettings> | null
): SiteYoutubeSettings {
  const homepageMode =
    raw?.homepageMode === 'recent_single' ||
    raw?.homepageMode === 'featured_grid' ||
    raw?.homepageMode === 'custom'
      ? raw.homepageMode
      : 'recent_single';

  const navGrouping = raw?.navGrouping === 'flat' ? 'flat' : 'watch_dropdown';

  const enabledPlaylistPageIds = Array.isArray(raw?.enabledPlaylistPageIds)
    ? Array.from(
        new Set(
          raw.enabledPlaylistPageIds
            .map(id => String(id || '').trim())
            .filter(id => isValidYoutubePlaylistId(id))
        )
      ).slice(0, 40)
    : [];

  const highlightedVideoId = extractYoutubeVideoId(raw?.highlightedVideoId) || undefined;
  const defaultSermonsPlaylistId =
    raw?.defaultSermonsPlaylistId && isValidYoutubePlaylistId(raw.defaultSermonsPlaylistId)
      ? raw.defaultSermonsPlaylistId.trim()
      : undefined;

  return {
    homepageMode,
    ...(highlightedVideoId ? { highlightedVideoId } : {}),
    ...(defaultSermonsPlaylistId ? { defaultSermonsPlaylistId } : {}),
    enableSermonsPage: raw?.enableSermonsPage !== false,
    enablePlaylistsHubPage: Boolean(raw?.enablePlaylistsHubPage),
    enableShortsPage: Boolean(raw?.enableShortsPage),
    enabledPlaylistPageIds,
    navGrouping,
    autoSyncEnabled: raw?.autoSyncEnabled !== false,
    ...(typeof raw?.lastSyncedAt === 'string' ? { lastSyncedAt: raw.lastSyncedAt } : {}),
  };
}

/**
 * Checks whether an IPv4 or IPv6 literal belongs to a private, loopback, link-local,
 * carrier-grade NAT, or cloud metadata address range.
 */
export function isPrivateOrReservedIp(ip: string): boolean {
  const clean = ip.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!clean) return true;

  // IPv6 checks
  if (clean.includes(':')) {
    if (clean === '::' || clean === '::1') return true;
    if (clean.startsWith('fe80:') || clean.startsWith('fc') || clean.startsWith('fd')) return true;
    if (clean.startsWith('::ffff:')) {
      const mapped = clean.slice(7);
      return isPrivateOrReservedIp(mapped);
    }
    return false;
  }

  // IPv4 checks
  const parts = clean.split('.').map(p => Number(p));
  if (parts.length !== 4 || parts.some(n => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true;                           // 0.0.0.0/8
  if (a === 10) return true;                          // 10.0.0.0/8
  if (a === 127) return true;                         // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true;            // 169.254.0.0/16 link-local & GCP metadata
  if (a === 172 && b >= 16 && b <= 31) return true;   // 172.16.0.0/12
  if (a === 192 && b === 168) return true;            // 192.168.0.0/16
  if (a === 100 && b >= 64 && b <= 127) return true;  // 100.64.0.0/10 CGNAT
  if (a >= 224) return true;                          // multicast & reserved
  return false;
}

export type ExternalCrawlUrlValidation =
  | { ok: true; url: URL; error?: undefined }
  | { ok: false; url?: undefined; error: string };

/**
 * Validates and normalizes an external church website URL for safe crawling (SSRF guard).
 */
export function validateExternalCrawlUrl(rawInput: string): ExternalCrawlUrlValidation {
  const trimmed = (rawInput || '').trim();
  if (!trimmed) return { ok: false, error: 'Please enter a website URL.' };

  const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(withProtocol);
  } catch {
    return { ok: false, error: 'Invalid website URL format.' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: 'Only http:// and https:// URLs are allowed.' };
  }

  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    !host.includes('.') ||
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost') ||
    host === 'metadata.google.internal'
  ) {
    return { ok: false, error: 'Private or local hostnames cannot be scanned.' };
  }

  // Block raw IP addresses that are private/loopback/metadata
  if (/^[\d.]+$/.test(host) || host.includes(':')) {
    if (isPrivateOrReservedIp(host)) {
      return { ok: false, error: 'Private IP addresses cannot be scanned.' };
    }
  }

  if (parsed.username || parsed.password) {
    return { ok: false, error: 'URLs with embedded credentials are not allowed.' };
  }

  return { ok: true, url: parsed };
}

export function normalizePageSlug(raw: string): string {
  const trimmed = (raw || '/').trim().toLowerCase();
  if (!trimmed || trimmed === '/' || trimmed === 'home' || trimmed === '/home') return '/';
  const cleaned = trimmed
    .replace(/^https?:\/\/[^/]+/i, '')
    .replace(/[?#].*$/, '')
    .replace(/\/+/g, '/')
    .replace(/\/$/, '')
    .replace(/[^a-z0-9/_-]/g, '-');
  if (!cleaned || cleaned === '/') return '/';
  return cleaned.startsWith('/') ? cleaned : `/${cleaned}`;
}

export function normalizeSubdomain(raw: string): string {
  return (raw || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
}

export function isValidSubdomain(slug: string): { ok: boolean; error?: string } {
  const normalized = normalizeSubdomain(slug);
  if (normalized.length < 3) return { ok: false, error: 'Subdomain must be at least 3 characters.' };
  if (RESERVED_SUBDOMAINS.has(normalized)) return { ok: false, error: `"${normalized}" is a reserved subdomain.` };
  if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/.test(normalized)) {
    return { ok: false, error: 'Subdomain may only contain lowercase letters, numbers, and hyphens.' };
  }
  return { ok: true };
}

export function normalizeCustomHostname(raw: string): string {
  return (raw || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//i, '')
    .replace(/\/.*$/, '')
    .replace(/:\d+$/, '')
    .replace(/\.$/, '');
}

export function isValidCustomHostname(raw: string): { ok: boolean; hostname: string; error?: string } {
  const hostname = normalizeCustomHostname(raw);
  if (!hostname || hostname.length > 253) {
    return { ok: false, hostname, error: 'Please enter a valid domain name (e.g. www.mychurch.org).' };
  }
  if (
    hostname.includes('localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    /^[\d.]+$/.test(hostname)
  ) {
    return { ok: false, hostname, error: 'Custom domain must be a public domain name, not an IP or local host.' };
  }
  const labels = hostname.split('.');
  if (labels.length < 2) {
    return { ok: false, hostname, error: 'Domain must include a top-level domain (e.g. .org or .com).' };
  }
  const validLabel = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;
  if (labels.some(l => !validLabel.test(l))) {
    return { ok: false, hostname, error: 'Domain contains invalid characters.' };
  }
  return { ok: true, hostname };
}

/**
 * Normalizes and validates an extracted church address, specifically guarding against
 * LLM extraction artifacts where the church name leaks into the `city` field
 * (e.g., "6821 Lakeview Parkway · Victory Baptist Church, TX · 75089" instead of "Rowlett, TX 75089").
 */
export function normalizeAndValidateAddress(
  raw: Partial<SiteAddress> | undefined,
  churchName: string,
  fallbackRawText?: string
): SiteAddress {
  let street = (raw?.street || '').trim();
  let city = (raw?.city || '').trim();
  let state = (raw?.state || '').trim().toUpperCase();
  let zip = (raw?.zip || '').trim();

  // Guard 1: If city matches or contains the church name or words like "Church"/"Baptist"/"Fellowship"/"Ministry", reject it.
  const churchLower = (churchName || '').trim().toLowerCase();
  const cityLower = city.toLowerCase();
  const looksLikeChurchName =
    Boolean(cityLower) &&
    ((churchLower.length >= 4 && (cityLower.includes(churchLower) || churchLower.includes(cityLower))) ||
      /\b(church|baptist|fellowship|chapel|ministries|ministry|cathedral|parish|assembly|tabernacle)\b/i.test(city));

  if (looksLikeChurchName) {
    city = '';
  }

  // Guard 2: Normalize US state abbreviation if valid 2-letter code appears in string
  if (state.length > 2) {
    const stateMatch = state.match(/\b([A-Z]{2})\b/);
    if (stateMatch && US_STATES.has(stateMatch[1])) {
      state = stateMatch[1];
    }
  }

  // Guard 3: Normalize ZIP to 5 digits (or 5+4)
  const zipMatch = zip.match(/\b(\d{5}(?:-\d{4})?)\b/);
  zip = zipMatch ? zipMatch[1] : '';

  // Guard 4: Try recovering street/city/state/zip from fallback raw page text when city or street is missing
  if ((!city || !state || !zip) && fallbackRawText) {
    // Match patterns like "6821 Lakeview Pkwy, Rowlett, TX 75089" or "Rowlett, TX 75089"
    const fullAddrRegex =
      /(\d{1,6}\s+[A-Za-z0-9.\s'-]{3,50}(?:St|Street|Ave|Avenue|Rd|Road|Dr|Drive|Ln|Lane|Blvd|Boulevard|Pkwy|Parkway|Way|Ct|Court|Hwy|Highway|Pl|Place|Cir|Circle|Trl|Trail)\.?)[,\s]+([A-Za-z][A-Za-z.\s'-]{1,30}),\s*([A-Z]{2})\s+(\d{5}(?:-\d{4})?)/gi;
    const match = fullAddrRegex.exec(fallbackRawText);
    if (match) {
      if (!street) street = match[1].trim();
      const candidateCity = match[2].trim();
      if (!city && !/\b(church|baptist|fellowship|chapel|ministry)\b/i.test(candidateCity)) {
        city = candidateCity;
      }
      if (!state && US_STATES.has(match[3].toUpperCase())) state = match[3].toUpperCase();
      if (!zip) zip = match[4].trim();
    } else if (!city) {
      const cityStateZipRegex = /\b([A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,2}),\s*([A-Z]{2})\s+(\d{5})\b/g;
      let m: RegExpExecArray | null;
      while ((m = cityStateZipRegex.exec(fallbackRawText)) !== null) {
        const candidateCity = m[1].trim();
        if (
          US_STATES.has(m[2]) &&
          !/\b(church|baptist|fellowship|chapel|ministry)\b/i.test(candidateCity) &&
          (!churchLower || !candidateCity.toLowerCase().includes(churchLower))
        ) {
          city = candidateCity;
          if (!state) state = m[2];
          if (!zip) zip = m[3];
          break;
        }
      }
    }
  }

  return {
    street,
    city,
    state,
    zip,
    country: raw?.country || 'US',
    ...(typeof raw?.lat === 'number' ? { lat: raw.lat } : {}),
    ...(typeof raw?.lng === 'number' ? { lng: raw.lng } : {}),
  };
}

export function isValidHexColor(val?: string): boolean {
  return Boolean(val && /^#[0-9a-fA-F]{6}$/.test(val.trim()));
}

export function normalizeHexColor(val?: string): string | undefined {
  if (typeof val !== 'string') return undefined;
  const trimmed = val.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed.toUpperCase();
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    const [, r, g, b] = trimmed;
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  return undefined;
}

export function sanitizeSiteColorOverrides(raw: any): SiteColorOverrides | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const next: SiteColorOverrides = {};
  const keys: Array<keyof SiteColorOverrides> = [
    'primary',
    'accent',
    'background',
    'surface',
    'footerBg',
    'text',
  ];
  for (const key of keys) {
    const clean = normalizeHexColor(raw[key]);
    if (clean) next[key] = clean;
  }
  return Object.keys(next).length > 0 ? next : undefined;
}

/**
 * Validates and cleans a raw Gemini extraction JSON object into a deterministic ExtractedSitePayload.
 */
export function validateExtractedSitePayload(
  raw: any,
  fallbackChurchName: string,
  fallbackRawText?: string
): ExtractedSitePayload {
  const safeObj = raw && typeof raw === 'object' ? raw : {};
  const churchName =
    typeof safeObj.churchName === 'string' && safeObj.churchName.trim()
      ? safeObj.churchName.trim().slice(0, 120)
      : fallbackChurchName || 'Our Church';

  const cleanStr = (v: any, max = 500): string | undefined =>
    typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined;

  const cleanUrl = (v: any): string | undefined => {
    if (typeof v !== 'string' || !v.trim()) return undefined;
    try {
      const u = new URL(v.trim());
      if (u.protocol === 'http:' || u.protocol === 'https:') return u.toString();
    } catch {
      return undefined;
    }
    return undefined;
  };

  const address = normalizeAndValidateAddress(safeObj.address, churchName, fallbackRawText);

  const serviceTimes = Array.isArray(safeObj.serviceTimes)
    ? safeObj.serviceTimes
        .filter((s: any) => s && (s.day || s.time))
        .slice(0, 12)
        .map((s: any) => ({
          day: cleanStr(s.day, 40) || 'Sundays',
          time: cleanStr(s.time, 60) || '',
          label: cleanStr(s.label, 100) || 'Worship Service',
          description: cleanStr(s.description, 240),
        }))
    : [];

  const ministries = Array.isArray(safeObj.ministries)
    ? safeObj.ministries
        .filter((m: any) => m && typeof m.name === 'string' && m.name.trim())
        .slice(0, 16)
        .map((m: any) => ({
          name: cleanStr(m.name, 100)!,
          ageGroup: cleanStr(m.ageGroup, 60),
          schedule: cleanStr(m.schedule, 100),
          description: cleanStr(m.description, 500) || '',
          sourceImageUrl: cleanUrl(m.sourceImageUrl),
        }))
    : [];

  const staff = Array.isArray(safeObj.staff)
    ? safeObj.staff
        .filter((s: any) => s && typeof s.name === 'string' && s.name.trim())
        .slice(0, 30)
        .map((s: any) => ({
          name: cleanStr(s.name, 100)!,
          role: cleanStr(s.role, 120) || 'Ministry Leader',
          bio: cleanStr(s.bio, 600),
          email: cleanStr(s.email, 120),
          sourceImageUrl: cleanUrl(s.sourceImageUrl),
        }))
    : [];

  const beliefs = Array.isArray(safeObj.beliefs)
    ? safeObj.beliefs
        .filter((b: any) => b && typeof b.title === 'string' && b.title.trim())
        .slice(0, 25)
        .map((b: any) => ({
          title: cleanStr(b.title, 120)!,
          body: cleanStr(b.body, 2000) || '',
          scripture: cleanStr(b.scripture, 160),
        }))
    : [];

  const groups = Array.isArray(safeObj.groups)
    ? safeObj.groups
        .filter((g: any) => g && typeof g.name === 'string' && g.name.trim())
        .slice(0, 16)
        .map((g: any) => ({
          name: cleanStr(g.name, 100)!,
          schedule: cleanStr(g.schedule, 100),
          description: cleanStr(g.description, 400) || '',
        }))
    : [];

  const socialRaw = safeObj.socialLinks && typeof safeObj.socialLinks === 'object' ? safeObj.socialLinks : {};

  const nextSteps = Array.isArray(safeObj.nextSteps)
    ? safeObj.nextSteps
        .filter((st: any) => st && typeof st.title === 'string' && st.title.trim())
        .slice(0, 6)
        .map((st: any, idx: number) => ({
          stepNumber: cleanStr(st.stepNumber, 8) || String(idx + 1).padStart(2, '0'),
          title: cleanStr(st.title, 80)!,
          description: cleanStr(st.description, 320) || '',
          ctaLabel: cleanStr(st.ctaLabel, 40) || 'Learn More',
          ctaHref:
            typeof st.ctaHref === 'string' && /^(https?:\/\/|\/|#)/i.test(st.ctaHref.trim())
              ? st.ctaHref.trim().slice(0, 300)
              : '/visit',
        }))
    : undefined;

  const podcastRaw = safeObj.podcast && typeof safeObj.podcast === 'object' ? safeObj.podcast : {};
  const podcast: ExtractedPodcastInfo | undefined = (() => {
    const rssFeedUrl = cleanUrl(podcastRaw.rssFeedUrl);
    const applePodcastsUrl =
      cleanUrl(podcastRaw.applePodcastsUrl) ||
      (cleanUrl(socialRaw.podcast)?.includes('podcasts.apple.com') ? cleanUrl(socialRaw.podcast) : undefined);
    const spotifyUrl =
      cleanUrl(podcastRaw.spotifyUrl) ||
      (cleanUrl(socialRaw.podcast)?.includes('spotify.com') ? cleanUrl(socialRaw.podcast) : undefined);
    if (!rssFeedUrl && !applePodcastsUrl && !spotifyUrl) return undefined;
    return {
      ...(rssFeedUrl ? { rssFeedUrl } : {}),
      ...(applePodcastsUrl ? { applePodcastsUrl } : {}),
      ...(spotifyUrl ? { spotifyUrl } : {}),
    };
  })();

  const featuredYoutubeVideoId = extractYoutubeVideoId(safeObj.featuredYoutubeVideoId) || undefined;
  const livestreamUrl = cleanUrl(safeObj.livestreamUrl);

  const announcementRaw =
    safeObj.announcementBanner && typeof safeObj.announcementBanner === 'object'
      ? safeObj.announcementBanner
      : null;
  const announcementBanner =
    announcementRaw && typeof announcementRaw.message === 'string' && announcementRaw.message.trim()
      ? (() => {
          const norm = normalizeAnnouncementBar({ ...announcementRaw, enabled: true });
          return {
            message: norm.message,
            ...(norm.ctaLabel ? { ctaLabel: norm.ctaLabel } : {}),
            ...(norm.ctaHref ? { ctaHref: norm.ctaHref } : {}),
            style: norm.style,
          };
        })()
      : undefined;

  const customEmbeds: ExtractedCustomEmbed[] | undefined = Array.isArray(safeObj.customEmbeds)
    ? safeObj.customEmbeds
        .filter((e: any) => e && (typeof e.html === 'string' || typeof e.sourceUrl === 'string'))
        .slice(0, 8)
        .map((e: any) => {
          const srcUrl = cleanUrl(e.sourceUrl);
          const rawHtml = typeof e.html === 'string' ? e.html.trim().slice(0, MAX_CUSTOM_HTML_LENGTH) : '';
          const safeHtml =
            rawHtml ||
            (srcUrl
              ? `<iframe src="${srcUrl.replace(/"/g, '&quot;')}" style="width:100%;height:520px;border:0" loading="lazy" allowfullscreen></iframe>`
              : '');
          return {
            pagePath: normalizePageSlug(typeof e.pagePath === 'string' ? e.pagePath : '/'),
            label: cleanStr(e.label, 80) || 'Embedded Widget',
            html: safeHtml,
            ...(srcUrl ? { sourceUrl: srcUrl } : {}),
          };
        })
        .filter((e: ExtractedCustomEmbed) => Boolean(e.html))
    : undefined;

  const customPages: ExtractedCustomPage[] | undefined = Array.isArray(safeObj.customPages)
    ? safeObj.customPages
        .filter((p: any) => p && typeof p.title === 'string' && p.title.trim())
        .slice(0, 8)
        .map((p: any) => {
          const slug = normalizePageSlug(
            typeof p.slug === 'string' && p.slug.trim() ? p.slug : p.title.replace(/\s+/g, '-')
          );
          const suggestedWidgets = Array.isArray(p.suggestedWidgets)
            ? (p.suggestedWidgets.filter((w: any) => typeof w === 'string' && isValidBlockType(w)) as SiteBlockType[]).slice(0, 4)
            : undefined;
          return {
            slug,
            title: cleanStr(p.title, 100)!,
            navLabel: cleanStr(p.navLabel || p.title, 36),
            metaDescription: cleanStr(p.metaDescription, 280),
            eyebrow: cleanStr(p.eyebrow, 80),
            heading: cleanStr(p.heading || p.title, 140),
            subheading: cleanStr(p.subheading, 320),
            bodyHtml: typeof p.bodyHtml === 'string' ? p.bodyHtml.trim().slice(0, 8000) : '',
            sourcePath: typeof p.sourcePath === 'string' ? normalizePageSlug(p.sourcePath) : undefined,
            imageUrls: Array.isArray(p.imageUrls)
              ? (p.imageUrls.map(cleanUrl).filter(Boolean).slice(0, 4) as string[])
              : undefined,
            ...(suggestedWidgets && suggestedWidgets.length > 0 ? { suggestedWidgets } : {}),
          };
        })
        .filter((p: ExtractedCustomPage) => p.slug !== '/' && Boolean(p.bodyHtml || (p.suggestedWidgets && p.suggestedWidgets.length > 0)))
    : undefined;

  const legacyRedirects = Array.isArray(safeObj.legacyRedirects)
    ? safeObj.legacyRedirects
        .filter((r: any) => r && typeof r.fromPath === 'string' && typeof r.toPath === 'string')
        .slice(0, 40)
        .map((r: any) => ({
          fromPath: normalizePageSlug(r.fromPath),
          toPath: normalizePageSlug(r.toPath),
        }))
        .filter((r: { fromPath: string; toPath: string }) => r.fromPath !== r.toPath && r.fromPath !== '/')
    : [];

  return {
    churchName,
    tagline: cleanStr(safeObj.tagline, 180),
    primaryColor: isValidHexColor(safeObj.primaryColor) ? safeObj.primaryColor.trim() : undefined,
    heroEyebrow: cleanStr(safeObj.heroEyebrow, 80),
    heroHeadline: cleanStr(safeObj.heroHeadline, 140),
    heroSubheadline: cleanStr(safeObj.heroSubheadline, 360),
    welcomeEyebrow: cleanStr(safeObj.welcomeEyebrow, 80),
    welcomeHeadline: cleanStr(safeObj.welcomeHeadline, 140),
    welcomeBody: cleanStr(safeObj.welcomeBody, 1400),
    address,
    phone: cleanStr(safeObj.phone, 40),
    email: cleanStr(safeObj.email, 120),
    serviceTimes,
    nurseryNote: cleanStr(safeObj.nurseryNote, 160),
    ministries,
    staff,
    beliefs,
    groups,
    ...(nextSteps && nextSteps.length > 0 ? { nextSteps } : {}),
    socialLinks: {
      facebook: cleanUrl(socialRaw.facebook),
      instagram: cleanUrl(socialRaw.instagram),
      youtube: cleanUrl(socialRaw.youtube),
      x: cleanUrl(socialRaw.x || socialRaw.twitter),
      tiktok: cleanUrl(socialRaw.tiktok),
      threads: cleanUrl(socialRaw.threads),
      vimeo: cleanUrl(socialRaw.vimeo),
      podcast: cleanUrl(socialRaw.podcast) || podcast?.rssFeedUrl || podcast?.applePodcastsUrl || podcast?.spotifyUrl,
      spotify: cleanUrl(socialRaw.spotify) || podcast?.spotifyUrl,
      applePodcasts: cleanUrl(socialRaw.applePodcasts) || podcast?.applePodcastsUrl,
      linkedin: cleanUrl(socialRaw.linkedin),
      churchApp: cleanUrl(socialRaw.churchApp),
    },
    givingUrl: cleanUrl(safeObj.givingUrl),
    youtubeChannelUrl: cleanUrl(safeObj.youtubeChannelUrl || socialRaw.youtube),
    ...(featuredYoutubeVideoId ? { featuredYoutubeVideoId } : {}),
    ...(livestreamUrl ? { livestreamUrl } : {}),
    ...(podcast ? { podcast } : {}),
    ...(safeObj.hasPrayerPage ? { hasPrayerPage: true } : {}),
    ...(safeObj.hasBulletinOrNotesPage ? { hasBulletinOrNotesPage: true } : {}),
    ...(safeObj.hasAssessmentOrServePage ? { hasAssessmentOrServePage: true } : {}),
    ...(announcementBanner ? { announcementBanner } : {}),
    ...(customEmbeds && customEmbeds.length > 0 ? { customEmbeds } : {}),
    ...(customPages && customPages.length > 0 ? { customPages } : {}),
    logoUrl: cleanUrl(safeObj.logoUrl),
    heroImageUrls: Array.isArray(safeObj.heroImageUrls)
      ? safeObj.heroImageUrls.map(cleanUrl).filter(Boolean).slice(0, 6) as string[]
      : [],
    galleryImageUrls: Array.isArray(safeObj.galleryImageUrls)
      ? safeObj.galleryImageUrls.map(cleanUrl).filter(Boolean).slice(0, 12) as string[]
      : [],
    legacyRedirects,
  };
}

/**
 * Normalizes data fields for `tool_custom_html` blocks to enforce safe bounds.
 */
export function normalizeCustomHtmlBlockData(raw: any): {
  html: string;
  renderMode: 'sandboxed' | 'inline';
  containerWidth: 'contained' | 'narrow' | 'full';
  height: number;
  autoHeight: boolean;
  framed: boolean;
  label: string;
} {
  const obj = raw && typeof raw === 'object' ? raw : {};
  const rawHeight = Number(obj.height);
  const height = Number.isFinite(rawHeight)
    ? Math.max(100, Math.min(2400, Math.round(rawHeight)))
    : 360;
  const renderMode = obj.renderMode === 'inline' ? 'inline' : 'sandboxed';
  const containerWidth =
    obj.containerWidth === 'narrow' || obj.containerWidth === 'full'
      ? obj.containerWidth
      : 'contained';
  const label =
    typeof obj.label === 'string' && obj.label.trim()
      ? obj.label.trim().slice(0, 80)
      : 'Custom Embed';

  return {
    html: typeof obj.html === 'string' ? obj.html.slice(0, MAX_CUSTOM_HTML_LENGTH) : '',
    renderMode,
    containerWidth,
    height,
    autoHeight: obj.autoHeight !== false,
    framed: Boolean(obj.framed),
    label,
  };
}

/**
 * Normalizes site-wide alert/announcement banner settings.
 */
export function normalizeAnnouncementBar(raw: any): SiteAnnouncementBar {
  const obj = raw && typeof raw === 'object' ? raw : {};
  const style: SiteAnnouncementBar['style'] =
    obj.style === 'info' || obj.style === 'warm' || obj.style === 'urgent'
      ? obj.style
      : 'brand';
  const rawHref = typeof obj.ctaHref === 'string' ? obj.ctaHref.trim().slice(0, 500) : '';
  const safeHref =
    rawHref && (/^(https?:\/\/|\/|#|mailto:|tel:)/i.test(rawHref) ? rawHref : `/${rawHref.replace(/^\/+/, '')}`);
  const rawExpires = typeof obj.expiresAt === 'string' ? obj.expiresAt.trim().slice(0, 40) : '';

  return {
    enabled: Boolean(obj.enabled),
    message: typeof obj.message === 'string' ? obj.message.trim().slice(0, 280) : '',
    ...(typeof obj.ctaLabel === 'string' && obj.ctaLabel.trim()
      ? { ctaLabel: obj.ctaLabel.trim().slice(0, 50) }
      : {}),
    ...(safeHref ? { ctaHref: safeHref } : {}),
    style,
    dismissible: obj.dismissible !== false,
    ...(rawExpires ? { expiresAt: rawExpires } : {}),
  };
}

/**
 * Normalizes the theme's built-in top utility/service-time bar configuration.
 */
export function normalizeHeaderTopBar(raw: any): SiteHeaderTopBar {
  const obj = raw && typeof raw === 'object' ? raw : {};
  const customText =
    typeof obj.customText === 'string' ? obj.customText.trim().slice(0, 180) : '';
  return {
    enabled: obj.enabled !== false,
    customText,
  };
}

/**
 * Sanitizes editable church service time entries saved from Website Studio Settings.
 */
export function sanitizeServiceTimes(raw: any): SiteServiceTime[] {
  if (!Array.isArray(raw)) return [];
  const out: SiteServiceTime[] = [];
  for (let idx = 0; idx < raw.length && out.length < 12; idx++) {
    const item = raw[idx];
    if (!item || typeof item !== 'object') continue;
    const day = typeof item.day === 'string' ? item.day.trim().slice(0, 60) : '';
    const time = typeof item.time === 'string' ? item.time.trim().slice(0, 80) : '';
    const label = typeof item.label === 'string' ? item.label.trim().slice(0, 100) : '';
    const description =
      typeof item.description === 'string' ? item.description.trim().slice(0, 240) : '';
    if (!day && !time && !label) continue;
    const rawId = typeof item.id === 'string' ? item.id.trim().slice(0, 48) : '';
    out.push({
      id: rawId || `svc_${out.length + 1}`,
      day,
      time,
      label,
      ...(description ? { description } : {}),
    });
  }
  return out;
}

/**
 * Resolves the visibility and display text of the theme's built-in top header bar
 * so Studio preview and live SSR render identically.
 */
export function resolveHeaderTopBarText(params: {
  headerTopBar?: SiteHeaderTopBar | null;
  churchInfo?: Partial<SiteChurchInfo> | null;
  churchName?: string;
}): { visible: boolean; text: string; isCustom: boolean; autoText: string } {
  const { headerTopBar, churchInfo, churchName } = params;
  const firstSvc = Array.isArray(churchInfo?.serviceTimes) ? churchInfo!.serviceTimes[0] : undefined;
  const svcSummary = firstSvc
    ? [firstSvc.day, firstSvc.time].map(s => String(s || '').trim()).filter(Boolean).join(' · ')
    : '';
  const cityState = [churchInfo?.address?.city, churchInfo?.address?.state]
    .map(s => String(s || '').trim())
    .filter(Boolean)
    .join(', ');
  const autoText =
    [svcSummary, cityState].filter(Boolean).join(' · ') ||
    String(churchName || '').trim() ||
    'Join Us This Sunday';

  if (headerTopBar?.enabled === false) {
    return { visible: false, text: '', isCustom: false, autoText };
  }
  const custom = typeof headerTopBar?.customText === 'string' ? headerTopBar.customText.trim() : '';
  if (custom) {
    return { visible: true, text: custom, isCustom: true, autoText };
  }
  return { visible: true, text: autoText, isCustom: false, autoText };
}

/**
 * Normalizes site-wide <head> and before-</body> custom code injections.
 */
export function normalizeSiteCustomCode(raw: any): SiteCustomCode {
  const obj = raw && typeof raw === 'object' ? raw : {};
  return {
    headHtml: typeof obj.headHtml === 'string' ? obj.headHtml.slice(0, MAX_SITE_CUSTOM_CODE_LENGTH) : '',
    bodyEndHtml: typeof obj.bodyEndHtml === 'string' ? obj.bodyEndHtml.slice(0, MAX_SITE_CUSTOM_CODE_LENGTH) : '',
  };
}

export const VALID_SERVICE_TIMES_MAP_LAYOUTS = new Set<ServiceTimesMapLayout>([
  'split_cards',
  'map_backdrop',
  'stacked_banner',
  'dark_spotlight',
  'editorial_rows',
  'bento_campus',
]);

export const VALID_GIVING_SECTION_LAYOUTS = new Set<GivingSectionLayout>([
  'accent_banner',
  'split_story',
  'ways_to_give',
  'dark_spotlight',
  'editorial_scripture',
  'bento_impact',
]);

export function normalizeGivingBlockData(raw: any): Record<string, any> {
  const obj = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const layout: GivingSectionLayout = VALID_GIVING_SECTION_LAYOUTS.has(obj.layout)
    ? obj.layout
    : 'accent_banner';

  const next: Record<string, any> = {
    ...obj,
    layout,
    openInModal: Boolean(obj.openInModal),
    reverseColumns: Boolean(obj.reverseColumns),
    showTrustBadges: obj.showTrustBadges !== false,
    showInPerson: obj.showInPerson !== false,
    showMail: obj.showMail !== false,
  };

  if (typeof obj.givingUrl === 'string') {
    const cleanGivingUrl = sanitizeSectionCtaHref(obj.givingUrl);
    next.givingUrl = cleanGivingUrl;
  }
  if (typeof obj.ctaLabel === 'string') {
    next.ctaLabel = obj.ctaLabel.slice(0, 60);
  }
  if (typeof obj.secondaryNote === 'string') {
    next.secondaryNote = obj.secondaryNote.slice(0, 240);
  }
  if (typeof obj.secondaryCtaLabel === 'string') {
    next.secondaryCtaLabel = obj.secondaryCtaLabel.slice(0, 60);
  }
  if (typeof obj.secondaryCtaHref === 'string') {
    next.secondaryCtaHref = sanitizeSectionCtaHref(obj.secondaryCtaHref);
  }
  if (typeof obj.scriptureQuote === 'string') {
    next.scriptureQuote = obj.scriptureQuote.slice(0, 420);
  }
  if (typeof obj.scriptureRef === 'string') {
    next.scriptureRef = obj.scriptureRef.slice(0, 80);
  }
  if (typeof obj.showScripture === 'boolean') {
    next.showScripture = obj.showScripture;
  }
  if (typeof obj.inPersonTitle === 'string') {
    next.inPersonTitle = obj.inPersonTitle.slice(0, 80);
  }
  if (typeof obj.inPersonNote === 'string') {
    next.inPersonNote = obj.inPersonNote.slice(0, 260);
  }
  if (typeof obj.textToGive === 'string') {
    next.textToGive = obj.textToGive.slice(0, 120);
  }
  if (typeof obj.textToGiveNote === 'string') {
    next.textToGiveNote = obj.textToGiveNote.slice(0, 200);
  }
  if (typeof obj.mailAddress === 'string') {
    next.mailAddress = obj.mailAddress.slice(0, 240);
  }
  if (typeof obj.mailPayableTo === 'string') {
    next.mailPayableTo = obj.mailPayableTo.slice(0, 120);
  }
  if (typeof obj.impactHeading === 'string') {
    next.impactHeading = obj.impactHeading.slice(0, 80);
  }

  if (Array.isArray(obj.highlights)) {
    next.highlights = obj.highlights
      .filter((it: any) => it && typeof it === 'object')
      .slice(0, 4)
      .map((it: any, idx: number): GivingImpactItem => ({
        id:
          typeof it.id === 'string' && it.id.trim()
            ? it.id.trim().slice(0, 64)
            : `impact_${idx + 1}`,
        title: typeof it.title === 'string' ? it.title.slice(0, 80) : '',
        description: typeof it.description === 'string' ? it.description.slice(0, 220) : '',
      }));
  }

  return next;
}

export function normalizeServiceTimesMapData(raw: any): Record<string, any> {
  const obj = raw && typeof raw === 'object' ? raw : {};
  const layout: ServiceTimesMapLayout = VALID_SERVICE_TIMES_MAP_LAYOUTS.has(obj.layout)
    ? obj.layout
    : 'split_cards';
  const mapHeight =
    obj.mapHeight === 'compact' || obj.mapHeight === 'tall' ? obj.mapHeight : 'standard';
  return {
    ...obj,
    layout,
    showMap: obj.showMap !== false,
    mapHeight,
    reverseColumns: Boolean(obj.reverseColumns),
    showExpectNote: obj.showExpectNote !== false,
    ...(typeof obj.expectNote === 'string' ? { expectNote: obj.expectNote.slice(0, 240) } : {}),
    ...(typeof obj.directionsLabel === 'string'
      ? { directionsLabel: obj.directionsLabel.slice(0, 50) }
      : {}),
  };
}

export const VALID_MINISTRIES_LIST_LAYOUTS = new Set<MinistriesListLayout>([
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
]);

export const VALID_PHOTO_CARDS_LAYOUTS = new Set<PhotoCardsLayout>([
  'bento_mosaic',
  'portrait_overlay',
  'flip_rail',
  'numbered_split',
  'photo_strip',
]);

export const VALID_PHOTO_CARD_STYLES = new Set<PhotoCardStyle>([
  'auto',
  'tall_photo',
  'short_photo',
  'tinted_card',
  'clean_card',
]);

export const VALID_NEXT_STEPS_LAYOUTS = new Set<NextStepsLayout>([
  'cards',
  'bento_mosaic',
  'numbered_split',
]);

function sanitizeSafeActionHref(raw: any): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim().slice(0, 500);
  if (!trimmed) return undefined;
  if (/^(https?:\/\/|\/|#|mailto:|tel:)/i.test(trimmed)) return trimmed;
  return undefined;
}

function sanitizeSafeImageUrl(raw: any): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  return /^https?:\/\//i.test(trimmed) ? trimmed.slice(0, 1000) : undefined;
}

function sanitizeBadgeIconKey(raw: any): SiteBadgeIconKey | undefined {
  if (typeof raw !== 'string') return undefined;
  const key = raw.trim() as SiteBadgeIconKey;
  return VALID_SITE_BADGE_ICONS.has(key) ? key : undefined;
}

export function normalizeMinistriesGridData(raw: any): Record<string, any> {
  const obj = raw && typeof raw === 'object' ? raw : {};
  const layout: MinistriesListLayout = VALID_MINISTRIES_LIST_LAYOUTS.has(obj.layout)
    ? obj.layout
    : 'theme_auto';
  const columns: MinistriesGridColumns =
    obj.columns === '2' || obj.columns === '3' || obj.columns === '4' || obj.columns === 'auto'
      ? obj.columns
      : 'auto';
  const imageRatio: MinistriesImageRatio =
    obj.imageRatio === '16:9' || obj.imageRatio === '4:3' || obj.imageRatio === '1:1'
      ? obj.imageRatio
      : '4:3';
  const viewAllHref = sanitizeSafeActionHref(obj.viewAllHref);

  const rawItems = Array.isArray(obj.items) ? obj.items : [];
  const items = rawItems
    .filter((it: any) => it && typeof it === 'object')
    .slice(0, 30)
    .map((it: any, idx: number) => {
      const cleanImg = sanitizeSafeImageUrl(it.imageUrl);
      const cleanCtaHref = sanitizeSafeActionHref(it.ctaHref);
      const cleanCtaLabel =
        typeof it.ctaLabel === 'string' && it.ctaLabel.trim()
          ? it.ctaLabel.trim().slice(0, 60)
          : undefined;
      const cleanAccent = sanitizeHexAccentColor(it.accentColor);
      const cleanIcon = sanitizeBadgeIconKey(it.icon);
      const cleanCategory =
        typeof it.category === 'string' && it.category.trim()
          ? it.category.trim().slice(0, 40)
          : undefined;
      return {
        id: typeof it.id === 'string' && it.id.trim() ? it.id.trim().slice(0, 64) : `item_${idx + 1}`,
        name: typeof it.name === 'string' ? it.name.slice(0, 140) : '',
        ...(typeof it.ageGroup === 'string' && it.ageGroup.trim()
          ? { ageGroup: it.ageGroup.trim().slice(0, 80) }
          : {}),
        ...(typeof it.schedule === 'string' && it.schedule.trim()
          ? { schedule: it.schedule.trim().slice(0, 120) }
          : {}),
        description: typeof it.description === 'string' ? it.description.slice(0, 1600) : '',
        ...(cleanImg ? { imageUrl: cleanImg } : {}),
        ...(it.imageFocus && typeof it.imageFocus === 'object'
          ? { imageFocus: normalizeImageFocus(it.imageFocus) }
          : {}),
        ...(cleanCtaLabel ? { ctaLabel: cleanCtaLabel } : {}),
        ...(cleanCtaHref ? { ctaHref: cleanCtaHref } : {}),
        ...(cleanAccent ? { accentColor: cleanAccent } : {}),
        ...(cleanIcon ? { icon: cleanIcon } : {}),
        ...(cleanCategory ? { category: cleanCategory } : {}),
      };
    });

  const cleanBannerImg = sanitizeSafeImageUrl(obj.bannerImageUrl);
  const cleanBannerHref = sanitizeSafeActionHref(obj.bannerHref);

  const next: Record<string, any> = {
    ...obj,
    layout,
    columns,
    showImages: obj.showImages !== false,
    imageRatio,
    alternateSides: obj.alternateSides !== false,
    showFilterChips: Boolean(obj.showFilterChips),
    ...(typeof obj.filterPrompt === 'string' && obj.filterPrompt.trim()
      ? { filterPrompt: obj.filterPrompt.trim().slice(0, 120) }
      : {}),
    showBannerTile: Boolean(obj.showBannerTile),
    ...(typeof obj.bannerTitle === 'string' && obj.bannerTitle.trim()
      ? { bannerTitle: obj.bannerTitle.trim().slice(0, 120) }
      : {}),
    ...(typeof obj.bannerSubtitle === 'string' && obj.bannerSubtitle.trim()
      ? { bannerSubtitle: obj.bannerSubtitle.trim().slice(0, 200) }
      : {}),
    ...(cleanBannerHref ? { bannerHref: cleanBannerHref } : {}),
    ...(cleanBannerImg ? { bannerImageUrl: cleanBannerImg } : {}),
    ...(obj.bannerImageFocus && typeof obj.bannerImageFocus === 'object'
      ? { bannerImageFocus: normalizeImageFocus(obj.bannerImageFocus) }
      : {}),
    items,
  };
  if (viewAllHref) next.viewAllHref = viewAllHref;
  else delete next.viewAllHref;
  if (!cleanBannerHref) delete next.bannerHref;
  if (!cleanBannerImg) delete next.bannerImageUrl;
  return next;
}

export function normalizePhotoCardsBlockData(raw: any): Record<string, any> {
  const obj = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const layout: PhotoCardsLayout = VALID_PHOTO_CARDS_LAYOUTS.has(obj.layout)
    ? obj.layout
    : 'bento_mosaic';
  const columns: MinistriesGridColumns =
    obj.columns === '2' || obj.columns === '3' || obj.columns === '4' || obj.columns === 'auto'
      ? obj.columns
      : '3';
  const rawItems = Array.isArray(obj.items) ? obj.items : [];
  const items: SitePhotoCardItem[] = rawItems
    .filter((it: any) => it && typeof it === 'object')
    .slice(0, 24)
    .map((it: any, idx: number): SitePhotoCardItem => {
      const cleanImg = sanitizeSafeImageUrl(it.imageUrl);
      const cleanCtaHref = sanitizeSectionCtaHref(it.ctaHref);
      const cleanCtaLabel =
        typeof it.ctaLabel === 'string' && it.ctaLabel.trim()
          ? it.ctaLabel.trim().slice(0, 60)
          : undefined;
      const cleanAccent = sanitizeHexAccentColor(it.accentColor);
      const cleanIcon = sanitizeBadgeIconKey(it.icon);
      const cardStyle: PhotoCardStyle = VALID_PHOTO_CARD_STYLES.has(it.cardStyle)
        ? it.cardStyle
        : 'auto';
      const openInNewTab =
        typeof it.openInNewTab === 'boolean'
          ? it.openInNewTab
          : Boolean(cleanCtaHref && /^https?:\/\//i.test(cleanCtaHref));
      return {
        id:
          typeof it.id === 'string' && it.id.trim()
            ? it.id.trim().slice(0, 64)
            : `card_${idx + 1}`,
        title: typeof it.title === 'string' ? it.title.slice(0, 140) : '',
        ...(typeof it.eyebrow === 'string' && it.eyebrow.trim()
          ? { eyebrow: it.eyebrow.trim().slice(0, 60) }
          : {}),
        ...(typeof it.subtitle === 'string' && it.subtitle.trim()
          ? { subtitle: it.subtitle.trim().slice(0, 220) }
          : {}),
        ...(typeof it.description === 'string' && it.description.trim()
          ? { description: it.description.trim().slice(0, 800) }
          : {}),
        ...(cleanImg ? { imageUrl: cleanImg } : {}),
        ...(it.imageFocus && typeof it.imageFocus === 'object'
          ? { imageFocus: normalizeImageFocus(it.imageFocus) }
          : {}),
        ...(cleanCtaLabel ? { ctaLabel: cleanCtaLabel } : {}),
        ...(cleanCtaHref ? { ctaHref: cleanCtaHref } : {}),
        ...(openInNewTab ? { openInNewTab: true } : {}),
        ...(cleanAccent ? { accentColor: cleanAccent } : {}),
        ...(cleanIcon ? { icon: cleanIcon } : {}),
        cardStyle,
      };
    });

  const cleanFeatureImg = sanitizeSafeImageUrl(obj.featureImageUrl);
  const cleanBannerImg = sanitizeSafeImageUrl(obj.bannerImageUrl);
  const cleanBannerHref = sanitizeSafeActionHref(obj.bannerHref);
  const cleanViewAllHref = sanitizeSafeActionHref(obj.viewAllHref);
  const primaryCta =
    obj.primaryCta && typeof obj.primaryCta === 'object'
      ? {
          label: typeof obj.primaryCta.label === 'string' ? obj.primaryCta.label.trim().slice(0, 60) : '',
          href: sanitizeSectionCtaHref(obj.primaryCta.href),
          openInNewTab: Boolean(obj.primaryCta.openInNewTab),
        }
      : undefined;

  const next: Record<string, any> = {
    ...obj,
    layout,
    columns,
    reverseColumns: Boolean(obj.reverseColumns),
    showBannerTile: Boolean(obj.showBannerTile),
    ...(typeof obj.bannerTitle === 'string' && obj.bannerTitle.trim()
      ? { bannerTitle: obj.bannerTitle.trim().slice(0, 120) }
      : {}),
    ...(typeof obj.bannerSubtitle === 'string' && obj.bannerSubtitle.trim()
      ? { bannerSubtitle: obj.bannerSubtitle.trim().slice(0, 200) }
      : {}),
    ...(cleanBannerHref ? { bannerHref: cleanBannerHref } : {}),
    ...(cleanBannerImg ? { bannerImageUrl: cleanBannerImg } : {}),
    ...(obj.bannerImageFocus && typeof obj.bannerImageFocus === 'object'
      ? { bannerImageFocus: normalizeImageFocus(obj.bannerImageFocus) }
      : {}),
    ...(cleanFeatureImg ? { featureImageUrl: cleanFeatureImg } : {}),
    ...(obj.featureImageFocus && typeof obj.featureImageFocus === 'object'
      ? { featureImageFocus: normalizeImageFocus(obj.featureImageFocus) }
      : {}),
    ...(primaryCta && (primaryCta.label || primaryCta.href) ? { primaryCta } : {}),
    ...(cleanViewAllHref ? { viewAllHref: cleanViewAllHref } : {}),
    ...(typeof obj.viewAllLabel === 'string' && obj.viewAllLabel.trim()
      ? { viewAllLabel: obj.viewAllLabel.trim().slice(0, 60) }
      : {}),
    items,
  };
  if (!cleanFeatureImg) delete next.featureImageUrl;
  if (!cleanBannerImg) delete next.bannerImageUrl;
  if (!cleanBannerHref) delete next.bannerHref;
  if (!cleanViewAllHref) delete next.viewAllHref;
  if (!primaryCta || (!primaryCta.label && !primaryCta.href)) delete next.primaryCta;
  return next;
}

export const VALID_STAFF_GRID_LAYOUTS = new Set<StaffGridLayout>([
  'avatar_cards',
  'portrait_cards',
  'pastor_spotlight',
  'centered_circles',
  'magazine_overlay',
  'editorial_rows',
]);

export function normalizeStaffGridData(raw: any): Record<string, any> {
  const obj = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const layout: StaffGridLayout = VALID_STAFF_GRID_LAYOUTS.has(obj.layout)
    ? obj.layout
    : 'avatar_cards';
  const columns: StaffGridColumns =
    obj.columns === '2' || obj.columns === '3' || obj.columns === '4' || obj.columns === 'auto'
      ? obj.columns
      : 'auto';
  const imageRatio: StaffImageRatio =
    obj.imageRatio === '3:4' || obj.imageRatio === '1:1' || obj.imageRatio === '4:3'
      ? obj.imageRatio
      : '3:4';

  const rawItems = Array.isArray(obj.items) ? obj.items : [];
  const items = rawItems
    .filter((it: any) => it && typeof it === 'object')
    .slice(0, 40)
    .map((it: any, idx: number) => {
      const cleanImg =
        typeof it.imageUrl === 'string' && /^https?:\/\//i.test(it.imageUrl.trim())
          ? it.imageUrl.trim().slice(0, 1000)
          : undefined;
      const rawEmail = typeof it.email === 'string' ? it.email.trim().slice(0, 160) : '';
      const cleanEmail = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(rawEmail) ? rawEmail : undefined;
      return {
        id: typeof it.id === 'string' && it.id.trim() ? it.id.trim().slice(0, 64) : `stf_${idx + 1}`,
        name: typeof it.name === 'string' ? it.name.slice(0, 140) : '',
        role: typeof it.role === 'string' ? it.role.slice(0, 140) : '',
        ...(typeof it.bio === 'string' && it.bio.trim() ? { bio: it.bio.slice(0, 1600) } : {}),
        ...(cleanEmail ? { email: cleanEmail } : {}),
        ...(cleanImg ? { imageUrl: cleanImg } : {}),
        ...(it.imageFocus && typeof it.imageFocus === 'object'
          ? { imageFocus: normalizeImageFocus(it.imageFocus) }
          : {}),
      };
    });

  return {
    ...obj,
    layout,
    columns,
    imageRatio,
    showImages: obj.showImages !== false,
    showBio: obj.showBio !== false,
    showEmail: obj.showEmail !== false,
    alternateSides: obj.alternateSides !== false,
    items,
  };
}

export const VALID_HISTORY_TIMELINE_LAYOUTS = new Set<HistoryTimelineLayout>([
  'center_spine',
  'alternating_editorial',
  'left_rail',
]);

export function normalizeHistoryTimelineData(raw: any): Record<string, any> {
  const obj = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const layout: HistoryTimelineLayout = VALID_HISTORY_TIMELINE_LAYOUTS.has(obj.layout)
    ? obj.layout
    : 'center_spine';
  const sortOrder: HistoryTimelineSortOrder =
    obj.sortOrder === 'chronological' || obj.sortOrder === 'reverse'
      ? obj.sortOrder
      : 'manual';

  const rawItems = Array.isArray(obj.items) ? obj.items : [];
  const items = rawItems
    .filter((it: any) => it && typeof it === 'object')
    .slice(0, 120)
    .map((it: any, idx: number) => {
      const cleanImg =
        typeof it.imageUrl === 'string' && /^https?:\/\//i.test(it.imageUrl.trim())
          ? it.imageUrl.trim().slice(0, 1000)
          : undefined;
      const ytId = extractTimelineYoutubeId(it.videoUrl);
      const cleanVideoUrl = ytId ? `https://www.youtube.com/watch?v=${ytId}` : undefined;
      const cleanCtaHref = sanitizeSectionCtaHref(it.ctaHref) || undefined;
      const cleanCtaLabel =
        typeof it.ctaLabel === 'string' && it.ctaLabel.trim()
          ? it.ctaLabel.trim().slice(0, 60)
          : undefined;
      const cleanDay =
        typeof it.day === 'string' && it.day.trim() ? it.day.trim().slice(0, 12) : undefined;
      const cleanMonth =
        typeof it.month === 'string' && it.month.trim()
          ? it.month.trim().slice(0, 16)
          : undefined;
      const cleanSubtitle =
        typeof it.subtitle === 'string' && it.subtitle.trim()
          ? it.subtitle.slice(0, 180)
          : undefined;
      return {
        id: typeof it.id === 'string' && it.id.trim() ? it.id.trim().slice(0, 64) : `tl_${idx + 1}`,
        year: typeof it.year === 'string' ? it.year.slice(0, 24) : '',
        ...(cleanDay ? { day: cleanDay } : {}),
        ...(cleanMonth ? { month: cleanMonth } : {}),
        title: typeof it.title === 'string' ? it.title.slice(0, 180) : '',
        ...(cleanSubtitle ? { subtitle: cleanSubtitle } : {}),
        ...(typeof it.description === 'string' && it.description.trim()
          ? { description: it.description.slice(0, 2400) }
          : {}),
        ...(cleanImg ? { imageUrl: cleanImg } : {}),
        ...(it.imageFocus && typeof it.imageFocus === 'object'
          ? { imageFocus: normalizeImageFocus(it.imageFocus) }
          : {}),
        ...(cleanVideoUrl ? { videoUrl: cleanVideoUrl } : {}),
        ...(cleanCtaLabel ? { ctaLabel: cleanCtaLabel } : {}),
        ...(cleanCtaHref ? { ctaHref: cleanCtaHref } : {}),
      };
    });

  return {
    ...obj,
    layout,
    sortOrder,
    showMedia: obj.showMedia !== false,
    showYearNav: obj.showYearNav === true,
    alternateSingleYears: obj.alternateSingleYears !== false,
    items,
  };
}

export const VALID_SOCIAL_LINKS_LAYOUTS = new Set<SocialLinksLayout>([
  'icon_cards',
  'pill_bar',
  'icon_circles',
  'split_spotlight',
  'brand_tiles',
  'compact_banner',
]);

const VALID_SOCIAL_PLATFORMS = new Set<string>([
  ...SOCIAL_PLATFORM_CATALOG.map(p => p.key),
  'website',
]);

function sanitizeExternalSocialUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim().slice(0, 500);
  if (!trimmed) return '';
  if (/^(javascript|data|vbscript):/i.test(trimmed)) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^[a-z0-9.-]+\.[a-z]{2,}(\/|$)/i.test(trimmed)) return `https://${trimmed}`;
  return '';
}

/**
 * Sanitizes all 12 church social links. Always writes explicit `''` for cleared fields
 * so Firestore `{ merge: true }` cleanly clears removed URLs instead of preserving stale ones.
 */
export function sanitizeSocialLinks(raw: unknown): SiteSocialLinks {
  const obj = raw && typeof raw === 'object' && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : {};
  const result: Record<string, string> = {};
  for (const meta of SOCIAL_PLATFORM_CATALOG) {
    const val = obj[meta.key] ?? (meta.key === 'x' ? obj.twitter : undefined);
    result[meta.key] = sanitizeExternalSocialUrl(val);
  }
  return result as SiteSocialLinks;
}

export function normalizeFooterSocial(raw: unknown): SiteFooterSocialConfig {
  const obj = raw && typeof raw === 'object' && !Array.isArray(raw)
    ? (raw as Partial<SiteFooterSocialConfig>)
    : {};
  return resolveFooterSocialConfig(obj);
}

export function normalizeSocialLinksBlockData(raw: any): Record<string, any> {
  const obj = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const layout: SocialLinksLayout = VALID_SOCIAL_LINKS_LAYOUTS.has(obj.layout)
    ? obj.layout
    : 'icon_cards';
  const columns: SocialLinksColumns =
    obj.columns === '2' || obj.columns === '3' || obj.columns === '4' || obj.columns === 'auto'
      ? obj.columns
      : 'auto';
  const align: SocialLinksAlign =
    obj.align === 'left' || obj.align === 'right' ? obj.align : 'center';
  const size: SocialLinksSize =
    obj.size === 'sm' || obj.size === 'lg' ? obj.size : 'md';

  const hiddenPlatforms = Array.isArray(obj.hiddenPlatforms)
    ? Array.from(
        new Set(
          obj.hiddenPlatforms
            .map((p: unknown) => String(p || '').trim())
            .filter(p => VALID_SOCIAL_PLATFORMS.has(p) && p !== 'website')
        )
      ) as SocialPlatformKey[]
    : [];

  const rawCustom = Array.isArray(obj.customItems) ? obj.customItems : [];
  const customItems = rawCustom
    .filter((it: any) => it && typeof it === 'object')
    .slice(0, 20)
    .map((it: any, idx: number) => {
      const platform = VALID_SOCIAL_PLATFORMS.has(String(it.platform || ''))
        ? (String(it.platform) as SocialPlatformKey | 'website')
        : 'website';
      const url = sanitizeExternalSocialUrl(it.url);
      const label = typeof it.label === 'string' ? it.label.slice(0, 60) : '';
      const handle =
        typeof it.handle === 'string' && it.handle.trim()
          ? it.handle.trim().slice(0, 80)
          : undefined;
      return {
        id: typeof it.id === 'string' && it.id.trim() ? it.id.trim().slice(0, 64) : `soc_${idx + 1}`,
        platform,
        label,
        url,
        ...(handle ? { handle } : {}),
      };
    });

  return {
    ...obj,
    layout,
    useChurchInfo: obj.useChurchInfo !== false,
    columns,
    align,
    size,
    useBrandColors: obj.useBrandColors !== false,
    showLabels: obj.showLabels !== false,
    showHandles: obj.showHandles !== false,
    hiddenPlatforms,
    customItems,
  };
}

export function normalizeNextStepsBlockData(raw: any): Record<string, any> {
  const obj = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const layout: NextStepsLayout = VALID_NEXT_STEPS_LAYOUTS.has(obj.layout) ? obj.layout : 'cards';
  const rawSteps = Array.isArray(obj.steps) ? obj.steps : [];
  const steps = rawSteps
    .filter((st: any) => st && typeof st === 'object')
    .slice(0, 12)
    .map((st: any, idx: number) => {
      const id =
        typeof st.id === 'string' && st.id.trim()
          ? st.id.trim().slice(0, 64)
          : `st_${idx + 1}`;
      const stepNumber =
        typeof st.stepNumber === 'string'
          ? st.stepNumber.trim().slice(0, 16)
          : String(idx + 1).padStart(2, '0');
      const title = typeof st.title === 'string' ? st.title.slice(0, 140) : '';
      const description = typeof st.description === 'string' ? st.description.slice(0, 1000) : '';
      const ctaLabel = typeof st.ctaLabel === 'string' ? st.ctaLabel.slice(0, 60) : '';
      const ctaHref = sanitizeSectionCtaHref(st.ctaHref);
      const openInNewTab =
        typeof st.openInNewTab === 'boolean' ? st.openInNewTab : /^https?:\/\//i.test(ctaHref);
      const cleanImg = sanitizeSafeImageUrl(st.imageUrl);
      const cleanAccent = sanitizeHexAccentColor(st.accentColor);
      const cardStyle: PhotoCardStyle | undefined = VALID_PHOTO_CARD_STYLES.has(st.cardStyle)
        ? st.cardStyle
        : undefined;
      return {
        id,
        stepNumber,
        title,
        description,
        ctaLabel,
        ctaHref,
        ...(openInNewTab ? { openInNewTab: true } : {}),
        ...(cleanImg ? { imageUrl: cleanImg } : {}),
        ...(st.imageFocus && typeof st.imageFocus === 'object'
          ? { imageFocus: normalizeImageFocus(st.imageFocus) }
          : {}),
        ...(cardStyle ? { cardStyle } : {}),
        ...(cleanAccent ? { accentColor: cleanAccent } : {}),
      };
    });

  const cleanFeatureImg = sanitizeSafeImageUrl(obj.featureImageUrl);
  const primaryCta =
    obj.primaryCta && typeof obj.primaryCta === 'object'
      ? {
          label: typeof obj.primaryCta.label === 'string' ? obj.primaryCta.label.trim().slice(0, 60) : '',
          href: sanitizeSectionCtaHref(obj.primaryCta.href),
          openInNewTab: Boolean(obj.primaryCta.openInNewTab),
        }
      : undefined;

  const next: Record<string, any> = {
    ...obj,
    layout,
    reverseColumns: Boolean(obj.reverseColumns),
    ...(cleanFeatureImg ? { featureImageUrl: cleanFeatureImg } : {}),
    ...(obj.featureImageFocus && typeof obj.featureImageFocus === 'object'
      ? { featureImageFocus: normalizeImageFocus(obj.featureImageFocus) }
      : {}),
    ...(primaryCta && (primaryCta.label || primaryCta.href) ? { primaryCta } : {}),
    steps,
  };
  if (!cleanFeatureImg) delete next.featureImageUrl;
  if (!primaryCta || (!primaryCta.label && !primaryCta.href)) delete next.primaryCta;
  return next;
}

export function sanitizeImageFocusMap(raw: any): Record<string, SiteImageFocus> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out: Record<string, SiteImageFocus> = {};
  let count = 0;
  for (const [k, v] of Object.entries(raw)) {
    if (count >= 40) break;
    if (!k || k.length > 1000 || !v || typeof v !== 'object') continue;
    out[k] = normalizeImageFocus(v as Partial<SiteImageFocus>);
    count++;
  }
  return count > 0 ? out : undefined;
}

function sanitizeBlockImageFraming(data: Record<string, any>): Record<string, any> {
  const next: Record<string, any> = { ...data };
  if (next.backgroundFocus && typeof next.backgroundFocus === 'object') {
    next.backgroundFocus = normalizeImageFocus(next.backgroundFocus);
  }
  if (next.featureImageFocus && typeof next.featureImageFocus === 'object') {
    next.featureImageFocus = normalizeImageFocus(next.featureImageFocus);
  }
  if (next.bannerImageFocus && typeof next.bannerImageFocus === 'object') {
    next.bannerImageFocus = normalizeImageFocus(next.bannerImageFocus);
  }
  if (next.imageFocuses) {
    const cleanMap = sanitizeImageFocusMap(next.imageFocuses);
    if (cleanMap) next.imageFocuses = cleanMap;
    else delete next.imageFocuses;
  }
  if (Array.isArray(next.items)) {
    next.items = next.items.map((item: any) =>
      item && typeof item === 'object' && item.imageFocus
        ? { ...item, imageFocus: normalizeImageFocus(item.imageFocus) }
        : item
    );
  }
  if (Array.isArray(next.steps)) {
    next.steps = next.steps.map((step: any) =>
      step && typeof step === 'object' && step.imageFocus
        ? { ...step, imageFocus: normalizeImageFocus(step.imageFocus) }
        : step
    );
  }
  if ('sectionCta' in next) {
    const cleanCta = sanitizeSectionCtaDraft(next.sectionCta);
    if (cleanCta) next.sectionCta = cleanCta;
    else delete next.sectionCta;
  }
  if ('photoSize' in next) {
    const rawSize = Number(next.photoSize);
    if (Number.isFinite(rawSize) && rawSize > 0) {
      next.photoSize = Math.max(48, Math.min(480, Math.round(rawSize)));
    } else {
      delete next.photoSize;
    }
  }
  return next;
}

/**
 * Ensures blocks saved by clients or AI conform to valid SiteBlock shapes.
 */
export function sanitizeSiteBlocks(blocks: any[]): SiteBlock[] {
  if (!Array.isArray(blocks)) return [];
  return blocks
    .filter((b): b is SiteBlock => Boolean(b && typeof b === 'object' && isValidBlockType(b.type)))
    .slice(0, 50)
    .map((b, idx) => ({
      id: typeof b.id === 'string' && b.id.trim() ? b.id.trim() : `blk_${Date.now()}_${idx}`,
      type: b.type,
      visible: b.visible !== false,
      ...(typeof b.eyebrow === 'string' ? { eyebrow: b.eyebrow.slice(0, 120) } : {}),
      ...(typeof b.heading === 'string' ? { heading: b.heading.slice(0, 200) } : {}),
      ...(typeof b.subheading === 'string' ? { subheading: b.subheading.slice(0, 600) } : {}),
      variant: ['default', 'alt', 'dark', 'accent'].includes(String(b.variant))
        ? b.variant
        : 'default',
      data:
        b.type === 'tool_custom_html'
          ? normalizeCustomHtmlBlockData(b.data)
          : b.type === 'service_times_map'
          ? sanitizeBlockImageFraming(normalizeServiceTimesMapData(b.data))
          : b.type === 'ministries_grid'
          ? sanitizeBlockImageFraming(normalizeMinistriesGridData(b.data))
          : b.type === 'photo_cards'
          ? sanitizeBlockImageFraming(normalizePhotoCardsBlockData(b.data))
          : b.type === 'staff_grid'
          ? sanitizeBlockImageFraming(normalizeStaffGridData(b.data))
          : b.type === 'history_timeline'
          ? sanitizeBlockImageFraming(normalizeHistoryTimelineData(b.data))
          : b.type === 'social_links'
          ? sanitizeBlockImageFraming(normalizeSocialLinksBlockData(b.data))
          : b.type === 'next_steps'
          ? sanitizeBlockImageFraming(normalizeNextStepsBlockData(b.data))
          : b.type === 'button_links'
          ? sanitizeBlockImageFraming(normalizeButtonLinksBlockData(b.data))
          : b.type === 'tool_giving'
          ? sanitizeBlockImageFraming(normalizeGivingBlockData(b.data))
          : b.type === 'hero' && b.data && typeof b.data === 'object'
          ? sanitizeBlockImageFraming({
              ...b.data,
              ...(typeof b.data.showPills === 'boolean' ? { showPills: b.data.showPills } : {}),
              ...(Array.isArray(b.data.pills) ? { pills: sanitizeHeroPills(b.data.pills) || [] } : {}),
            })
          : b.type === 'tool_pledge_campaign' && b.data && typeof b.data === 'object'
          ? sanitizeBlockImageFraming({
              ...b.data,
              ...(typeof b.data.givingButtonUrl === 'string'
                ? { givingButtonUrl: sanitizePledgeActionHref(b.data.givingButtonUrl) }
                : {}),
              ...(Array.isArray(b.data.customButtons)
                ? { customButtons: sanitizePledgeCustomButtons(b.data.customButtons) }
                : {}),
            })
          : b.data && typeof b.data === 'object'
          ? sanitizeBlockImageFraming(b.data)
          : {},
    }));
}
