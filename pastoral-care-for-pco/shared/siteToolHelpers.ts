/**
 * Pure, dependency-free helpers shared across Website Studio, backend APIs,
 * and unit tests (Podcast RSS XML parser, Service Time countdown parser,
 * and Announcement Bar expiration checks).
 */
import type {
  ButtonLinksAlign,
  ButtonLinksLayout,
  ButtonLinksPadding,
  ButtonLinksSize,
  ButtonLinksStyle,
  ButtonLinksTextPosition,
  ButtonLinksWidth,
  FooterSocialPlacement,
  FooterSocialStyle,
  GivingImpactItem,
  PhotoCardStyle,
  PledgeCampaignCustomButton,
  PledgeCampaignGraphicStyle,
  PledgeCampaignProgressBasis,
  PledgeCampaignViewMode,
  SiteAddress,
  SiteAnnouncementBar,
  SiteBadgeIconKey,
  SiteBlock,
  SiteBlockType,
  SiteButtonLinkItem,
  SiteChurchInfo,
  SiteFooterSocialConfig,
  SiteImageFocus,
  SiteSectionCta,
  SiteSectionCtaAlign,
  SiteSectionCtaStyle,
  SiteServiceTime,
  SiteSocialLinks,
  SocialCustomLinkItem,
  SocialPlatformKey,
  YoutubeLiveLayout,
  YoutubeLiveOfflineBehavior,
} from '../types/siteBuilder';

export interface ParsedPodcastEpisode {
  id: string;
  title: string;
  audioUrl: string;
  publishedAt?: string;
  duration?: string;
  description?: string;
  link?: string;
  imageUrl?: string;
}

export interface ParsedPodcastFeed {
  title: string;
  description: string;
  imageUrl?: string;
  link?: string;
  episodes: ParsedPodcastEpisode[];
}

function decodeXmlEntities(input: string): string {
  return input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, n) => {
      const code = Number(n);
      return Number.isFinite(code) && code > 0 && code < 0x10ffff ? String.fromCodePoint(code) : '';
    });
}

function stripTags(input: string): string {
  return decodeXmlEntities(input)
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractTagValue(xmlBlock: string, tagPattern: string): string {
  const re = new RegExp(`<${tagPattern}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tagPattern}>`, 'i');
  const m = xmlBlock.match(re);
  return m ? decodeXmlEntities(m[1]).trim() : '';
}

function extractAttrValue(tagStr: string, attrName: string): string {
  const re = new RegExp(`${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i');
  const m = tagStr.match(re);
  return m ? decodeXmlEntities(m[1] ?? m[2] ?? '').trim() : '';
}

function safeHttpUrl(raw?: string): string {
  const s = (raw || '').trim();
  if (!s) return '';
  return /^https?:\/\//i.test(s) ? s : '';
}

export function parsePodcastRssXml(xml: string, maxEpisodes = 20): ParsedPodcastFeed {
  const raw = String(xml || '');
  const channelMatch = raw.match(/<channel\b[^>]*>([\s\S]*?)<\/channel>/i);
  const channelContent = channelMatch ? channelMatch[1] : raw;
  const firstItemIdx = channelContent.search(/<item\b/i);
  const channelHeader = firstItemIdx >= 0 ? channelContent.slice(0, firstItemIdx) : channelContent;

  const title = stripTags(extractTagValue(channelHeader, 'title')) || 'Church Podcast';
  const description = stripTags(
    extractTagValue(channelHeader, 'itunes:summary') || extractTagValue(channelHeader, 'description')
  ).slice(0, 400);
  const link = safeHttpUrl(extractTagValue(channelHeader, 'link'));

  let imageUrl = '';
  const itunesImgTag = channelHeader.match(/<itunes:image\b[^>]*>/i);
  if (itunesImgTag) {
    imageUrl = safeHttpUrl(extractAttrValue(itunesImgTag[0], 'href'));
  }
  if (!imageUrl) {
    const imageBlock = extractTagValue(channelHeader, 'image');
    if (imageBlock) imageUrl = safeHttpUrl(extractTagValue(imageBlock, 'url'));
  }

  const itemMatches = Array.from(channelContent.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi));
  const episodes: ParsedPodcastEpisode[] = [];

  for (let idx = 0; idx < itemMatches.length && episodes.length < Math.max(1, Math.min(40, maxEpisodes)); idx++) {
    const itemXml = itemMatches[idx][1];
    const encMatch = itemXml.match(/<enclosure\b[^>]*>/i);
    let audioUrl = encMatch ? safeHttpUrl(extractAttrValue(encMatch[0], 'url')) : '';
    if (!audioUrl) {
      const mediaMatch = itemXml.match(/<media:content\b[^>]*>/i);
      if (mediaMatch) audioUrl = safeHttpUrl(extractAttrValue(mediaMatch[0], 'url'));
    }
    if (!audioUrl) continue;

    const epTitle = stripTags(extractTagValue(itemXml, 'title')) || `Episode ${episodes.length + 1}`;
    const pubDate = stripTags(extractTagValue(itemXml, 'pubDate'));
    const duration = stripTags(extractTagValue(itemXml, 'itunes:duration'));
    const epDesc = stripTags(
      extractTagValue(itemXml, 'itunes:subtitle') ||
        extractTagValue(itemXml, 'itunes:summary') ||
        extractTagValue(itemXml, 'description')
    ).slice(0, 260);
    const epLink = safeHttpUrl(extractTagValue(itemXml, 'link'));
    const epImgTag = itemXml.match(/<itunes:image\b[^>]*>/i);
    const epImage = epImgTag ? safeHttpUrl(extractAttrValue(epImgTag[0], 'href')) : '';
    const guid = stripTags(extractTagValue(itemXml, 'guid')) || `ep_${idx}_${audioUrl.slice(-16)}`;

    episodes.push({
      id: guid.slice(0, 120),
      title: epTitle.slice(0, 200),
      audioUrl,
      ...(pubDate ? { publishedAt: pubDate } : {}),
      ...(duration ? { duration: duration.slice(0, 32) } : {}),
      ...(epDesc ? { description: epDesc } : {}),
      ...(epLink ? { link: epLink } : {}),
      ...(epImage ? { imageUrl: epImage } : {}),
    });
  }

  return {
    title: title.slice(0, 160),
    description,
    ...(imageUrl ? { imageUrl } : {}),
    ...(link ? { link } : {}),
    episodes,
  };
}

const DAY_NAME_MAP: Array<{ pattern: RegExp; dayIdx: number }> = [
  { pattern: /\bsun/i, dayIdx: 0 },
  { pattern: /\bmon/i, dayIdx: 1 },
  { pattern: /\btue/i, dayIdx: 2 },
  { pattern: /\bwed/i, dayIdx: 3 },
  { pattern: /\bthu/i, dayIdx: 4 },
  { pattern: /\bfri/i, dayIdx: 5 },
  { pattern: /\bsat/i, dayIdx: 6 },
];

export interface NextServiceInfo {
  label: string;
  day: string;
  timeText: string;
  targetDate: Date;
}

/**
 * Computes the next upcoming weekly church service Date from human-entered
 * `churchInfo.serviceTimes` entries (e.g. "Sundays" + "9:00 AM & 11:00 AM").
 */
export function computeNextServiceOccurrence(
  serviceTimes: SiteServiceTime[] | undefined,
  now: Date = new Date()
): NextServiceInfo | null {
  if (!Array.isArray(serviceTimes) || serviceTimes.length === 0) return null;

  const candidates: NextServiceInfo[] = [];

  for (const svc of serviceTimes) {
    const dayStr = String(svc?.day || '');
    const timeStr = String(svc?.time || '');
    const matchedDay = DAY_NAME_MAP.find(d => d.pattern.test(dayStr));
    if (!matchedDay) continue;

    // Extract all times like "9:00 AM", "10:30am", "7 PM"
    const timeMatches = Array.from(timeStr.matchAll(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/gi));
    const parsedTimes: Array<{ hours: number; minutes: number; raw: string }> = [];

    // Infer AM/PM when omitted on first of a pair like "9:00 & 11:00 AM"
    let fallbackMeridiem = '';
    for (let i = timeMatches.length - 1; i >= 0; i--) {
      const mer = (timeMatches[i][3] || '').toLowerCase();
      if (mer) fallbackMeridiem = mer;
      let hr = Number(timeMatches[i][1]);
      const min = Number(timeMatches[i][2] || '0');
      if (!Number.isFinite(hr) || hr < 1 || hr > 23 || min < 0 || min > 59) continue;
      const effectiveMer = mer || fallbackMeridiem || (hr >= 7 && hr <= 11 ? 'am' : 'pm');
      if (effectiveMer === 'pm' && hr < 12) hr += 12;
      if (effectiveMer === 'am' && hr === 12) hr = 0;
      parsedTimes.push({ hours: hr, minutes: min, raw: timeMatches[i][0].trim() });
    }

    for (const pt of parsedTimes) {
      const target = new Date(now.getTime());
      const deltaDays = (matchedDay.dayIdx - now.getDay() + 7) % 7;
      target.setDate(now.getDate() + deltaDays);
      target.setHours(pt.hours, pt.minutes, 0, 0);
      if (target.getTime() <= now.getTime()) {
        target.setDate(target.getDate() + 7);
      }
      candidates.push({
        label: svc.label || 'Worship Service',
        day: svc.day,
        timeText: pt.raw,
        targetDate: target,
      });
    }
  }

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => a.targetDate.getTime() - b.targetDate.getTime());
  return candidates[0];
}

export function formatCountdownParts(
  targetMs: number,
  nowMs: number
): { days: number; hours: number; mins: number; secs: number } | null {
  const diff = targetMs - nowMs;
  if (diff <= 0) return null;
  const totalSec = Math.floor(diff / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  return { days, hours, mins, secs };
}

export function isAnnouncementBarActive(bar?: SiteAnnouncementBar | null, now: Date = new Date()): boolean {
  if (!bar || !bar.enabled || !String(bar.message || '').trim()) return false;
  if (bar.expiresAt) {
    const raw = String(bar.expiresAt).trim();
    const parsed = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? new Date(`${raw}T23:59:59`) : new Date(raw);
    if (!Number.isNaN(parsed.getTime()) && parsed.getTime() < now.getTime()) {
      return false;
    }
  }
  return true;
}

export const BANNER_BG_BLOCK_TYPES = new Set<SiteBlockType>([
  'tool_giving',
  'cta_banner',
  'tool_livestream_banner',
  'tool_newsletter',
  'tool_pledge_campaign',
  'tool_assessment',
]);

export const NO_SECTION_BG_BLOCK_TYPES = new Set<SiteBlockType>([
  'hero',
  'tool_photo_gallery',
  'tool_custom_html',
]);

export type BlockBackgroundOverlay = 'dark' | 'brand' | 'light';
export type BlockBackgroundPosition = 'center' | 'top' | 'bottom';
export type BlockBackgroundPlacement = 'card' | 'section';

export interface BlockBackgroundConfig {
  imageUrl: string;
  overlay: BlockBackgroundOverlay;
  opacity: number;
  opacityPct: number;
  objectPosition: BlockBackgroundPosition;
  focus: SiteImageFocus;
  placement: BlockBackgroundPlacement;
  isLightOverlay: boolean;
}

export function normalizeImageFocus(
  raw?: Partial<SiteImageFocus> | null,
  legacyPosition?: BlockBackgroundPosition | string
): SiteImageFocus {
  const defaultY =
    legacyPosition === 'top' ? 15 : legacyPosition === 'bottom' ? 85 : 50;
  if (!raw || typeof raw !== 'object') {
    return { x: 50, y: defaultY, zoom: 1 };
  }
  const rx = Number(raw.x);
  const ry = Number(raw.y);
  const rz = Number(raw.zoom);
  const x = Number.isFinite(rx) ? Math.max(0, Math.min(100, Math.round(rx * 10) / 10)) : 50;
  const y = Number.isFinite(ry) ? Math.max(0, Math.min(100, Math.round(ry * 10) / 10)) : defaultY;
  const zoom = Number.isFinite(rz) ? Math.max(1, Math.min(2.2, Math.round(rz * 100) / 100)) : 1;
  return { x, y, zoom };
}

export function isCustomImageFocus(focus?: Partial<SiteImageFocus> | null): boolean {
  if (!focus) return false;
  const norm = normalizeImageFocus(focus);
  return norm.x !== 50 || norm.y !== 50 || (norm.zoom ?? 1) > 1.005;
}

export function getBlockImageFocus(
  data: Record<string, any> | undefined,
  imageUrl?: string,
  index?: number
): SiteImageFocus {
  const map = data?.imageFocuses && typeof data.imageFocuses === 'object' ? data.imageFocuses : null;
  if (map) {
    if (imageUrl && map[imageUrl]) return normalizeImageFocus(map[imageUrl]);
    if (typeof index === 'number' && map[String(index)]) return normalizeImageFocus(map[String(index)]);
  }
  return { x: 50, y: 50, zoom: 1 };
}

export function getImageFocusCssStyle(focus?: Partial<SiteImageFocus> | null): {
  objectPosition: string;
  transform?: string;
  transformOrigin?: string;
} {
  const norm = normalizeImageFocus(focus);
  const pos = `${norm.x}% ${norm.y}%`;
  const zoom = norm.zoom ?? 1;
  if (zoom > 1.005) {
    return {
      objectPosition: pos,
      transform: `scale(${zoom})`,
      transformOrigin: pos,
    };
  }
  return { objectPosition: pos };
}

export function supportsBlockBackgroundImage(type: SiteBlockType): boolean {
  return !NO_SECTION_BG_BLOCK_TYPES.has(type);
}

const NO_SECTION_CTA_BLOCK_TYPES = new Set<SiteBlockType>([
  'hero',
  'cta_banner',
  'button_links',
  'split_feature',
  'service_times_map',
  'tool_giving',
  'tool_custom_html',
]);

export function supportsSectionCta(type: SiteBlockType): boolean {
  return !NO_SECTION_CTA_BLOCK_TYPES.has(type);
}

export function sanitizeSectionCtaHref(raw?: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim().slice(0, 500);
  if (!trimmed) return '';
  if (/^(javascript|data|vbscript):/i.test(trimmed)) return '';
  if (/^(https?:\/\/|\/|#|mailto:|tel:)/i.test(trimmed)) return trimmed;
  if (/^[a-z0-9.-]+\.[a-z]{2,}(\/|$)/i.test(trimmed)) return `https://${trimmed}`;
  if (/^[a-z0-9/_-]+$/i.test(trimmed)) return `/${trimmed.replace(/^\/+/, '')}`;
  return '';
}

export function sanitizeSectionCtaDraft(raw: unknown): SiteSectionCta | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const label = typeof obj.label === 'string' ? obj.label.trim().slice(0, 80) : '';
  const href = sanitizeSectionCtaHref(obj.href);
  if (!label && !href) return undefined;
  const style: SiteSectionCtaStyle =
    obj.style === 'outline' || obj.style === 'link' ? obj.style : 'primary';
  const align: SiteSectionCtaAlign =
    obj.align === 'left' || obj.align === 'right' ? obj.align : 'center';
  const openInNewTab =
    typeof obj.openInNewTab === 'boolean' ? obj.openInNewTab : /^https?:\/\//i.test(href);
  return { label, href, style, align, openInNewTab };
}

export function getBlockSectionCta(
  block?: Pick<SiteBlock, 'type' | 'data'> | null
): SiteSectionCta | null {
  if (!block || !supportsSectionCta(block.type)) return null;
  const clean = sanitizeSectionCtaDraft(block.data?.sectionCta);
  if (!clean || !clean.label || !clean.href) return null;
  return clean;
}

export function isBannerBackgroundBlock(type: SiteBlockType): boolean {
  return BANNER_BG_BLOCK_TYPES.has(type);
}

export function getBlockBackgroundConfig(block?: Pick<SiteBlock, 'type' | 'data'> | null): BlockBackgroundConfig | null {
  if (!block || !supportsBlockBackgroundImage(block.type)) return null;
  const rawUrl = typeof block.data?.backgroundImageUrl === 'string' ? block.data.backgroundImageUrl.trim() : '';
  if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) return null;

  const overlay: BlockBackgroundOverlay =
    block.data?.backgroundOverlay === 'brand' || block.data?.backgroundOverlay === 'light'
      ? block.data.backgroundOverlay
      : 'dark';
  const rawPct = Number(block.data?.backgroundOverlayOpacity);
  const opacityPct = Number.isFinite(rawPct) ? Math.max(15, Math.min(90, Math.round(rawPct))) : 60;
  const objectPosition: BlockBackgroundPosition =
    block.data?.backgroundPosition === 'top' || block.data?.backgroundPosition === 'bottom'
      ? block.data.backgroundPosition
      : 'center';
  const focus = normalizeImageFocus(block.data?.backgroundFocus, objectPosition);

  const canUseCard =
    isBannerBackgroundBlock(block.type) &&
    !(block.type === 'tool_assessment' && block.data?.displayMode === 'inline_embed') &&
    !(block.type === 'tool_pledge_campaign' && block.data?.viewMode === 'embed_widget');
  const placement: BlockBackgroundPlacement =
    canUseCard && block.data?.backgroundPlacement !== 'section' ? 'card' : 'section';

  return {
    imageUrl: rawUrl,
    overlay,
    opacity: opacityPct / 100,
    opacityPct,
    objectPosition,
    focus,
    placement,
    isLightOverlay: overlay === 'light',
  };
}

export function getBlockSectionContrastVars(
  bg: BlockBackgroundConfig | null,
  variant?: SiteBlock['variant']
): Record<string, string> {
  if (bg && bg.placement === 'section') {
    return bg.isLightOverlay
      ? {
          '--site-section-fg': '#0f172a',
          '--site-section-muted': '#334155',
          '--site-section-eyebrow': 'var(--site-primary)',
        }
      : {
          '--site-section-fg': '#ffffff',
          '--site-section-muted': 'rgba(255,255,255,0.88)',
          '--site-section-eyebrow': 'rgba(255,255,255,0.92)',
        };
  }
  if (variant === 'dark') {
    return {
      '--site-section-fg': 'var(--site-footer-fg)',
      '--site-section-muted': 'rgba(248,250,252,0.78)',
      '--site-section-eyebrow': 'var(--site-footer-fg)',
    };
  }
  return {};
}

export type BlockVideoProvider = 'youtube' | 'vimeo' | 'direct';
export type BlockVideoMode = 'ambient' | 'playable';

export interface ParsedBlockVideo {
  rawUrl: string;
  provider: BlockVideoProvider;
  videoId?: string;
  vimeoHash?: string;
  directUrl?: string;
  embedAmbientUrl?: string;
  embedPlayableUrl?: string;
  posterUrl?: string;
  mode: BlockVideoMode;
}

export function extractVimeoVideoInfo(raw?: string): { id: string; hash?: string } | null {
  const s = (raw || '').trim();
  if (!s) return null;
  try {
    const withProto = /^https?:\/\//i.test(s) ? s : `https://${s}`;
    const u = new URL(withProto);
    const host = u.hostname.toLowerCase();
    if (!/(^|\.)vimeo\.com$/.test(host)) return null;
    const hParam = u.searchParams.get('h') || undefined;
    const segs = u.pathname.split('/').filter(Boolean);
    // Formats: /123456789, /123456789/abcdef, /video/123456789, /channels/staffpicks/123456789
    for (let i = 0; i < segs.length; i++) {
      if (/^\d{5,14}$/.test(segs[i])) {
        const nextSeg = segs[i + 1];
        const pathHash = nextSeg && /^[a-z0-9]{6,20}$/i.test(nextSeg) ? nextSeg : undefined;
        return { id: segs[i], ...(hParam || pathHash ? { hash: hParam || pathHash } : {}) };
      }
    }
  } catch {
    return null;
  }
  return null;
}

function extractYoutubeIdLoose(raw?: string): string | null {
  const trimmed = (raw || '').trim();
  if (!trimmed) return null;
  if (/^[A-Za-z0-9_-]{11}$/.test(trimmed)) return trimmed;
  try {
    const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const u = new URL(withProto);
    const host = u.hostname.toLowerCase();
    if (!/(^|\.)(youtube\.com|youtu\.be|youtube-nocookie\.com)$/.test(host)) return null;
    if (host.endsWith('youtu.be')) {
      const seg = u.pathname.replace(/^\/+/, '').split('/')[0];
      return /^[A-Za-z0-9_-]{11}$/.test(seg) ? seg : null;
    }
    const vParam = u.searchParams.get('v');
    if (vParam && /^[A-Za-z0-9_-]{11}$/.test(vParam)) return vParam;
    const m = u.pathname.match(/^\/(?:embed|shorts|live|v)\/([A-Za-z0-9_-]{11})(?:[/?#]|$)/);
    if (m) return m[1];
  } catch {
    return null;
  }
  return null;
}

export function getBlockVideoConfig(
  block?: Pick<SiteBlock, 'type' | 'data'> | null
): ParsedBlockVideo | null {
  if (!block || (block.type !== 'hero' && block.type !== 'split_feature')) return null;
  const rawUrl = typeof block.data?.videoUrl === 'string' ? block.data.videoUrl.trim() : '';
  if (!rawUrl) return null;

  const defaultMode: BlockVideoMode = block.type === 'hero' ? 'ambient' : 'playable';
  const mode: BlockVideoMode =
    block.data?.videoMode === 'ambient' || block.data?.videoMode === 'playable'
      ? block.data.videoMode
      : defaultMode;

  const explicitPoster =
    typeof block.data?.videoPosterUrl === 'string' && /^https?:\/\//i.test(block.data.videoPosterUrl.trim())
      ? block.data.videoPosterUrl.trim()
      : undefined;
  const firstImg =
    Array.isArray(block.data?.images) && typeof block.data.images[0] === 'string' && /^https?:\/\//i.test(block.data.images[0])
      ? block.data.images[0]
      : undefined;

  const ytId = extractYoutubeIdLoose(rawUrl);
  if (ytId) {
    const enc = encodeURIComponent(ytId);
    return {
      rawUrl,
      provider: 'youtube',
      videoId: ytId,
      embedAmbientUrl: `https://www.youtube-nocookie.com/embed/${enc}?autoplay=1&mute=1&loop=1&playlist=${enc}&controls=0&showinfo=0&rel=0&modestbranding=1&playsinline=1&disablekb=1`,
      embedPlayableUrl: `https://www.youtube-nocookie.com/embed/${enc}?autoplay=1&rel=0&modestbranding=1&playsinline=1`,
      posterUrl: explicitPoster || firstImg || `https://i.ytimg.com/vi/${enc}/hqdefault.jpg`,
      mode,
    };
  }

  const vimeo = extractVimeoVideoInfo(rawUrl);
  if (vimeo) {
    const hashQ = vimeo.hash ? `h=${encodeURIComponent(vimeo.hash)}&` : '';
    return {
      rawUrl,
      provider: 'vimeo',
      videoId: vimeo.id,
      ...(vimeo.hash ? { vimeoHash: vimeo.hash } : {}),
      embedAmbientUrl: `https://player.vimeo.com/video/${encodeURIComponent(vimeo.id)}?${hashQ}background=1&autoplay=1&loop=1&muted=1&autopause=0&dnt=1`,
      embedPlayableUrl: `https://player.vimeo.com/video/${encodeURIComponent(vimeo.id)}?${hashQ}autoplay=1&dnt=1`,
      posterUrl: explicitPoster || firstImg,
      mode,
    };
  }

  if (/^https?:\/\//i.test(rawUrl)) {
    return {
      rawUrl,
      provider: 'direct',
      directUrl: rawUrl,
      posterUrl: explicitPoster || firstImg,
      mode,
    };
  }

  return null;
}

export const PLEDGE_ACCENT_PALETTES: Record<
  string,
  { primary: string; gradientEnd: string; softBg: string; softText: string; pledgedBar: string }
> = {
  indigo: { primary: '#4f46e5', gradientEnd: '#818cf8', softBg: 'rgba(79,70,229,0.12)', softText: '#4338ca', pledgedBar: 'rgba(99,102,241,0.42)' },
  blue: { primary: '#2563eb', gradientEnd: '#60a5fa', softBg: 'rgba(37,99,235,0.12)', softText: '#1d4ed8', pledgedBar: 'rgba(59,130,246,0.42)' },
  emerald: { primary: '#059669', gradientEnd: '#34d399', softBg: 'rgba(5,150,105,0.12)', softText: '#047857', pledgedBar: 'rgba(16,185,129,0.38)' },
  amber: { primary: '#d97706', gradientEnd: '#fbbf24', softBg: 'rgba(217,119,6,0.12)', softText: '#b45309', pledgedBar: 'rgba(245,158,11,0.38)' },
  rose: { primary: '#e11d48', gradientEnd: '#fb7185', softBg: 'rgba(225,29,72,0.12)', softText: '#be123c', pledgedBar: 'rgba(244,63,94,0.38)' },
  violet: { primary: '#7c3aed', gradientEnd: '#a78bfa', softBg: 'rgba(124,58,237,0.12)', softText: '#6d28d9', pledgedBar: 'rgba(139,92,246,0.42)' },
};

export function sanitizePledgeActionHref(raw?: unknown): string {
  const trimmed = typeof raw === 'string' ? raw.trim().slice(0, 600) : '';
  if (!trimmed) return '';
  if (/^(https?:\/\/|\/|#|mailto:|tel:)/i.test(trimmed)) return trimmed;
  if (/^[a-z0-9][a-z0-9.-]*\.[a-z]{2,}(\/|$)/i.test(trimmed)) return `https://${trimmed}`;
  return '';
}

export function sanitizePledgeCustomButtons(raw: unknown): PledgeCampaignCustomButton[] {
  if (!Array.isArray(raw)) return [];
  const validStyles = new Set(['primary', 'secondary', 'outline', 'link']);
  const out: PledgeCampaignCustomButton[] = [];
  for (let i = 0; i < raw.length && out.length < 8; i++) {
    const item = raw[i];
    if (!item || typeof item !== 'object') continue;
    const label = String((item as any).label || '').trim().slice(0, 60);
    const href = sanitizePledgeActionHref((item as any).href);
    if (!label || !href) continue;
    const rawStyle = String((item as any).style || 'outline').trim();
    const style = (validStyles.has(rawStyle) ? rawStyle : 'outline') as PledgeCampaignCustomButton['style'];
    const id =
      typeof (item as any).id === 'string' && (item as any).id.trim()
        ? (item as any).id.trim().slice(0, 64)
        : `pbtn_${i + 1}`;
    const isExternal = /^https?:\/\//i.test(href);
    out.push({
      id,
      label,
      href,
      style,
      openInNewTab:
        typeof (item as any).openInNewTab === 'boolean' ? (item as any).openInNewTab : isExternal,
    });
  }
  return out;
}

export interface ResolvedPledgeCampaignDisplay {
  viewMode: PledgeCampaignViewMode;
  graphicStyle: Exclude<PledgeCampaignGraphicStyle, 'auto'>;
  progressBasis: Exclude<PledgeCampaignProgressBasis, 'auto'>;
  colorTheme: string; // 'site' | 'indigo' | 'blue' | 'emerald' | 'amber' | 'rose' | 'violet'
  themeMode: 'site' | 'light' | 'dark';
  showBanner: boolean;
  showCountdown: boolean;
  showDates: boolean;
  showMilestones: boolean;
  showGivingButton: boolean;
  givingButtonText: string;
  givingUrl: string;
  givingEmbedMode: 'modal' | 'direct_link';
  allowOnlinePledging: boolean;
  pledgeButtonText: string;
  customButtons: PledgeCampaignCustomButton[];
  goalDollars: number;
  receivedDollars: number;
  pledgedDollars: number;
  receivedPctNum: number;
  pledgedPctNum: number;
  receivedPctStr: string;
  pledgedPctStr: string;
  primaryDollars: number;
  primaryPctNum: number;
  primaryPctStr: string;
  primaryLabel: string;
}

const VALID_PLEDGE_GRAPHICS = new Set(['progress_bar', 'thermometer', 'radial_gauge', 'card_hero', 'minimal']);
const VALID_PLEDGE_BASIS = new Set(['both', 'received', 'pledged']);
const VALID_PLEDGE_VIEWS = new Set(['campaign_card', 'studio_native', 'embed_widget']);

/**
 * Resolves effective layout, visual graphic style, metric focus, colors, and action buttons
 * by combining Website Studio block settings with the campaign's saved Campaign Pledges config.
 */
export function resolvePledgeCampaignDisplayConfig(
  blockData: Record<string, any> | undefined | null,
  campaign: Record<string, any> | undefined | null
): ResolvedPledgeCampaignDisplay {
  const d = blockData || {};
  const c = campaign || {};

  const rawView = String(d.viewMode || 'campaign_card');
  const viewMode = (VALID_PLEDGE_VIEWS.has(rawView) ? rawView : 'campaign_card') as PledgeCampaignViewMode;

  const rawGraphic = String(d.graphicStyle || 'auto');
  const campGraphic = String(c.graphicStyle || 'progress_bar');
  const graphicStyle = (
    rawGraphic !== 'auto' && VALID_PLEDGE_GRAPHICS.has(rawGraphic)
      ? rawGraphic
      : VALID_PLEDGE_GRAPHICS.has(campGraphic)
      ? campGraphic
      : 'progress_bar'
  ) as Exclude<PledgeCampaignGraphicStyle, 'auto'>;

  const rawBasis = String(d.progressBasis || 'auto');
  const campBasis = String(c.progressBasis || 'both');
  const progressBasis = (
    rawBasis !== 'auto' && VALID_PLEDGE_BASIS.has(rawBasis)
      ? rawBasis
      : VALID_PLEDGE_BASIS.has(campBasis)
      ? campBasis
      : 'both'
  ) as Exclude<PledgeCampaignProgressBasis, 'auto'>;

  const rawColor = String(d.colorTheme || 'auto');
  const colorTheme =
    rawColor === 'auto'
      ? c.colorTheme && PLEDGE_ACCENT_PALETTES[String(c.colorTheme)]
        ? String(c.colorTheme)
        : viewMode === 'studio_native'
        ? 'site'
        : 'indigo'
      : rawColor === 'site' || PLEDGE_ACCENT_PALETTES[rawColor]
      ? rawColor
      : 'site';

  const rawTheme = String(d.themeMode || 'auto');
  const themeMode: 'site' | 'light' | 'dark' =
    rawTheme === 'light' || rawTheme === 'dark' || rawTheme === 'site'
      ? rawTheme
      : viewMode === 'studio_native'
      ? 'site'
      : c.themeMode === 'dark' || c.theme === 'dark'
      ? 'dark'
      : 'light';

  const goalDollars = Number(
    c.goalCents != null
      ? Number(c.goalCents) / 100
      : c.goalAmount || c.goal || 0
  );
  const receivedDollars = Number(
    c.totalReceivedCents != null
      ? Number(c.totalReceivedCents) / 100
      : c.totalRaised || 0
  );
  const pledgedDollars = Number(
    c.totalPledgedCents != null
      ? Number(c.totalPledgedCents) / 100
      : c.totalPledged || 0
  );

  const receivedPctExact = goalDollars > 0 ? (receivedDollars / goalDollars) * 100 : 0;
  const pledgedPctExact = goalDollars > 0 ? (pledgedDollars / goalDollars) * 100 : 0;
  const receivedPctNum = Math.min(100, Math.max(0, Math.round(receivedPctExact)));
  const pledgedPctNum = Math.min(100, Math.max(0, Math.round(pledgedPctExact)));
  const receivedPctStr = goalDollars > 0 ? receivedPctExact.toFixed(1) : '0';
  const pledgedPctStr = goalDollars > 0 ? pledgedPctExact.toFixed(1) : '0';

  const isPledgedPrimary = progressBasis === 'pledged' || (receivedDollars === 0 && pledgedDollars > 0 && progressBasis !== 'received');
  const primaryDollars = isPledgedPrimary ? pledgedDollars : receivedDollars;
  const primaryPctNum = isPledgedPrimary ? pledgedPctNum : receivedPctNum;
  const primaryPctStr = isPledgedPrimary ? pledgedPctStr : receivedPctStr;
  const primaryLabel = isPledgedPrimary ? 'Pledged' : 'Given';

  const blockGiveUrl = sanitizePledgeActionHref(d.givingButtonUrl);
  const campGiveUrl = sanitizePledgeActionHref(c.givingButtonUrl);
  const pcoGiveUrl = sanitizePledgeActionHref(c.churchCenterUrl);
  const givingUrl = blockGiveUrl || campGiveUrl || pcoGiveUrl;

  const showGivingButton =
    typeof d.showGivingButton === 'boolean'
      ? d.showGivingButton
      : c.showGivingButton !== false;

  const allowOnlinePledging =
    typeof d.allowOnlinePledging === 'boolean'
      ? d.allowOnlinePledging
      : c.allowOnlinePledging !== false;

  const givingEmbedMode: 'modal' | 'direct_link' =
    blockGiveUrl
      ? d.givingEmbedMode === 'modal' && /churchcenter\.com/i.test(blockGiveUrl)
        ? 'modal'
        : 'direct_link'
      : d.givingEmbedMode === 'modal' || d.givingEmbedMode === 'direct_link'
      ? d.givingEmbedMode
      : c.givingEmbedMode === 'direct_link'
      ? 'direct_link'
      : 'modal';

  const blockCustomButtons = sanitizePledgeCustomButtons(d.customButtons);
  const campaignCustomButtons = sanitizePledgeCustomButtons(c.customButtons);
  const customButtons =
    Array.isArray(d.customButtons) && d.customButtons.length > 0
      ? blockCustomButtons
      : d.hideCampaignCustomButtons
      ? []
      : campaignCustomButtons;

  return {
    viewMode,
    graphicStyle,
    progressBasis,
    colorTheme,
    themeMode,
    showBanner: d.showBanner !== false,
    showCountdown: d.showCountdown !== false,
    showDates: d.showDates !== false,
    showMilestones: d.showMilestones !== false,
    showGivingButton: showGivingButton && Boolean(givingUrl),
    givingButtonText: String(d.givingButtonText || c.givingButtonText || 'Give Toward Campaign').trim() || 'Give Toward Campaign',
    givingUrl,
    givingEmbedMode,
    allowOnlinePledging: allowOnlinePledging && Boolean(c.id || d.campaignId),
    pledgeButtonText: String(d.pledgeButtonText || c.pledgeButtonText || 'Make a Faith Pledge').trim() || 'Make a Faith Pledge',
    customButtons,
    goalDollars,
    receivedDollars,
    pledgedDollars,
    receivedPctNum,
    pledgedPctNum,
    receivedPctStr,
    pledgedPctStr,
    primaryDollars,
    primaryPctNum,
    primaryPctStr,
    primaryLabel,
  };
}

export interface NormalizedYoutubeLiveConfig {
  channelUrl: string;
  layout: YoutubeLiveLayout;
  offlineBehavior: YoutubeLiveOfflineBehavior;
  showUpcoming: boolean;
  autoplayMuted: boolean;
  showLiveChatButton: boolean;
  showViewerCount: boolean;
  liveBadgeLabel: string;
  offlineHeading: string;
  offlineMessage: string;
  offlineCtaLabel: string;
  offlineCtaHref: string;
  actionCtaLabel: string;
  actionCtaHref: string;
  pollIntervalSec: number;
}

/**
 * Accepts only a safe YouTube channel ID (`UC...`), `@handle`, or youtube.com channel URL.
 * Rejects arbitrary external URLs to prevent SSRF when passed to the live-status API.
 */
export function sanitizeYoutubeChannelInput(raw?: string): string {
  const clean = String(raw || '').trim();
  if (!clean) return '';

  const directId = clean.match(/^(UC[A-Za-z0-9_-]{22})$/);
  if (directId) return directId[1];

  const directHandle = clean.match(/^@([A-Za-z0-9_.-]{2,60})$/);
  if (directHandle) return `@${directHandle[1]}`;

  try {
    const u = new URL(/^https?:\/\//i.test(clean) ? clean : `https://${clean}`);
    const host = u.hostname.toLowerCase();
    if (!/(^|\.)(youtube\.com|youtu\.be)$/.test(host)) return '';

    const chMatch = u.pathname.match(/\/channel\/(UC[A-Za-z0-9_-]{22})/i);
    if (chMatch) return chMatch[1];

    const hMatch = u.pathname.match(/\/@([A-Za-z0-9_.-]{2,60})/i);
    if (hMatch) return `@${hMatch[1]}`;

    const customMatch = u.pathname.match(/^\/(?:c|user)\/([A-Za-z0-9_.-]{2,60})/i);
    if (customMatch) return `https://www.youtube.com${u.pathname.replace(/\/+$/, '')}`;
  } catch {
    return '';
  }
  return '';
}

export function normalizeYoutubeLiveBlockData(raw?: Record<string, any> | null): NormalizedYoutubeLiveConfig {
  const d = raw && typeof raw === 'object' ? raw : {};
  const layout: YoutubeLiveLayout =
    d.layout === 'player_with_chat' || d.layout === 'split_live' ? d.layout : 'cinema_player';
  const offlineBehavior: YoutubeLiveOfflineBehavior =
    d.offlineBehavior === 'latest_sermon' ||
    d.offlineBehavior === 'countdown' ||
    d.offlineBehavior === 'offline_message'
      ? d.offlineBehavior
      : 'hide';
  const rawPoll = Number(d.pollIntervalSec);
  const pollIntervalSec = Number.isFinite(rawPoll)
    ? Math.max(30, Math.min(300, Math.round(rawPoll)))
    : 60;

  return {
    channelUrl: String(d.channelUrl || '').trim(),
    layout,
    offlineBehavior,
    showUpcoming: Boolean(d.showUpcoming),
    autoplayMuted: d.autoplayMuted !== false,
    showLiveChatButton: d.showLiveChatButton !== false,
    showViewerCount: d.showViewerCount !== false,
    liveBadgeLabel: String(d.liveBadgeLabel || 'LIVE NOW').trim().slice(0, 40) || 'LIVE NOW',
    offlineHeading:
      String(d.offlineHeading || 'We’re Not Live Right Now').trim().slice(0, 140) ||
      'We’re Not Live Right Now',
    offlineMessage:
      String(
        d.offlineMessage ||
          'Our live worship broadcast appears here automatically whenever we go live on YouTube.'
      )
        .trim()
        .slice(0, 320),
    offlineCtaLabel:
      String(d.offlineCtaLabel || 'Watch Recent Sermons').trim().slice(0, 60) ||
      'Watch Recent Sermons',
    offlineCtaHref: String(d.offlineCtaHref || '/sermons').trim() || '/sermons',
    actionCtaLabel: String(d.actionCtaLabel || '').trim().slice(0, 60),
    actionCtaHref: String(d.actionCtaHref || '').trim(),
    pollIntervalSec,
  };
}

export function buildYoutubeLiveEmbedUrl(
  videoId: string,
  options: { autoplay?: boolean; muted?: boolean; useStandardDomain?: boolean } = {}
): string {
  const clean = String(videoId || '').trim();
  if (!/^[A-Za-z0-9_-]{11}$/.test(clean)) return '';
  const host = options.useStandardDomain ? 'https://www.youtube.com' : 'https://www.youtube-nocookie.com';
  const params = new URLSearchParams({
    rel: '0',
    modestbranding: '1',
    playsinline: '1',
  });
  if (options.autoplay) {
    params.set('autoplay', '1');
    if (options.muted) params.set('mute', '1');
  }
  return `${host}/embed/${encodeURIComponent(clean)}?${params.toString()}`;
}

export function buildYoutubeLiveChatUrl(videoId: string, embedDomain?: string): string {
  const clean = String(videoId || '').trim();
  const domain = String(embedDomain || '').trim().toLowerCase().replace(/:\d+$/, '');
  if (!/^[A-Za-z0-9_-]{11}$/.test(clean) || !domain || !/^[a-z0-9.-]+$/.test(domain)) return '';
  return `https://www.youtube.com/live_chat?v=${encodeURIComponent(clean)}&embed_domain=${encodeURIComponent(domain)}`;
}

/**
 * Normalizes a widget-level unified `photoSize` value (in px) so all photos
 * in a widget scale together smoothly. Returns `undefined` when unset / Auto.
 */
export function normalizeWidgetPhotoSize(
  raw: unknown,
  min = 120,
  max = 440
): number | undefined {
  if (raw === null || raw === undefined || raw === '' || raw === 0 || raw === '0') {
    return undefined;
  }
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return undefined;
  return Math.max(min, Math.min(max, Math.round(n)));
}

export function getMinistriesAspectRatioCss(ratio?: string): string {
  if (ratio === '16:9') return '16 / 9';
  if (ratio === '1:1') return '1 / 1';
  return '4 / 3';
}

/**
 * Scales a custom widget `photoSize` height proportionally to the selected
 * aspect ratio so changing Photo Shape / Image Frame Ratio still visibly
 * reshapes photos even when a custom Photo Size slider value is active.
 */
export function resolveRatioScaledPhotoHeight(
  photoSize: number | undefined,
  ratio?: string,
  opts?: { baseline?: '4:3' | '16:9'; multiplier?: number; min?: number; max?: number }
): number | undefined {
  if (!photoSize || !Number.isFinite(photoSize) || photoSize <= 0) return undefined;
  const baseline = opts?.baseline || '4:3';
  const multiplier = opts?.multiplier ?? 1;
  const min = opts?.min ?? 96;
  const max = opts?.max ?? 560;
  let scale = 1;
  if (baseline === '4:3') {
    if (ratio === '16:9') scale = 0.75;
    else if (ratio === '1:1') scale = 1.333;
    else if (ratio === '3:4') scale = 1.6;
  } else {
    if (ratio === '1:1') scale = 1.45;
    else if (ratio === '4:3') scale = 1.25;
    else if (ratio === '3:4') scale = 1.85;
  }
  return Math.max(min, Math.min(max, Math.round(photoSize * scale * multiplier)));
}

export function getStaffAspectRatioCss(ratio?: string): string {
  if (ratio === '1:1') return '1 / 1';
  if (ratio === '4:3') return '4 / 3';
  return '3 / 4';
}

export interface NormalizedButtonLinksData {
  body: string;
  textPosition: ButtonLinksTextPosition;
  layout: ButtonLinksLayout;
  buttonSize: ButtonLinksSize;
  align: ButtonLinksAlign;
  containerWidth: ButtonLinksWidth;
  padding: ButtonLinksPadding;
  showArrows: boolean;
  buttons: SiteButtonLinkItem[];
}

const VALID_BUTTON_LINK_STYLES = new Set<ButtonLinksStyle>([
  'primary',
  'secondary',
  'outline',
  'card',
  'link',
]);

/**
 * Normalizes data fields for `button_links` ("Buttons & Custom Text") blocks
 * so both Studio preview and published SSR render identically and safely.
 */
export function normalizeButtonLinksBlockData(
  raw: unknown
): Record<string, any> & NormalizedButtonLinksData {
  const obj = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, any>) : {};
  const layout: ButtonLinksLayout =
    obj.layout === 'grid_2' || obj.layout === 'inline' ? obj.layout : 'stack';
  const buttonSize: ButtonLinksSize =
    obj.buttonSize === 'compact' || obj.buttonSize === 'large' ? obj.buttonSize : 'comfortable';
  const align: ButtonLinksAlign =
    obj.align === 'left' || obj.align === 'right' ? obj.align : 'center';
  const containerWidth: ButtonLinksWidth =
    obj.containerWidth === 'medium' || obj.containerWidth === 'wide' ? obj.containerWidth : 'mobile';
  const padding: ButtonLinksPadding = obj.padding === 'standard' ? 'standard' : 'compact';
  const textPosition: ButtonLinksTextPosition = obj.textPosition === 'below' ? 'below' : 'above';
  const body = typeof obj.body === 'string' ? obj.body.slice(0, 4000) : '';
  const showArrows = obj.showArrows !== false;

  const rawButtons = Array.isArray(obj.buttons) ? obj.buttons : [];
  const buttons: SiteButtonLinkItem[] = rawButtons
    .filter((it: any) => it && typeof it === 'object')
    .slice(0, 24)
    .map((it: any, idx: number): SiteButtonLinkItem => {
      const id =
        typeof it.id === 'string' && it.id.trim()
          ? it.id.trim().slice(0, 64)
          : `btn_${idx + 1}`;
      const label = typeof it.label === 'string' ? it.label.slice(0, 80) : '';
      const subtitle = typeof it.subtitle === 'string' ? it.subtitle.slice(0, 140) : '';
      const icon = typeof it.icon === 'string' ? it.icon.trim().slice(0, 16) : '';
      const href = sanitizeSectionCtaHref(it.href);
      const style: ButtonLinksStyle = VALID_BUTTON_LINK_STYLES.has(it.style)
        ? (it.style as ButtonLinksStyle)
        : 'primary';
      const openInNewTab =
        typeof it.openInNewTab === 'boolean' ? it.openInNewTab : /^https?:\/\//i.test(href);
      return {
        id,
        label,
        ...(subtitle ? { subtitle } : {}),
        href,
        ...(icon ? { icon } : {}),
        style,
        openInNewTab,
      };
    });

  return {
    ...obj,
    body,
    textPosition,
    layout,
    buttonSize,
    align,
    containerWidth,
    padding,
    showArrows,
    buttons,
  };
}

export const DEFAULT_GIVING_SCRIPTURE = {
  quote:
    'Each of you should give what you have decided in your heart to give, not reluctantly or under compulsion, for God loves a cheerful giver.',
  ref: '2 Corinthians 9:7',
};

export const DEFAULT_GIVING_HIGHLIGHTS: GivingImpactItem[] = [
  {
    id: 'impact_local',
    title: 'Local Community Care',
    description: 'Supporting families in need, benevolence care, and local outreach partners.',
  },
  {
    id: 'impact_nextgen',
    title: 'Next Generation',
    description: 'Investing in kids, students, and young adults growing in faith each week.',
  },
  {
    id: 'impact_global',
    title: 'Global Mission',
    description: 'Partnering with missionaries, church planters, and relief efforts worldwide.',
  },
];

export function isChurchCenterGivingUrl(url?: string | null): boolean {
  return typeof url === 'string' && /churchcenter\.com/i.test(url.trim());
}

export function formatChurchGivingAddress(address?: Partial<SiteAddress> | null): string {
  if (!address || typeof address !== 'object') return '';
  const street = typeof address.street === 'string' ? address.street.trim() : '';
  const city = typeof address.city === 'string' ? address.city.trim() : '';
  const state = typeof address.state === 'string' ? address.state.trim() : '';
  const zip = typeof address.zip === 'string' ? address.zip.trim() : '';
  const cityState = [city, state].filter(Boolean).join(', ');
  const cityStateZip = [cityState, zip].filter(Boolean).join(' ');
  return [street, cityStateZip].filter(Boolean).join(', ');
}

export const DIRECT_EXTERNAL_IFRAME_SANDBOX =
  'allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-downloads allow-modals allow-presentation allow-storage-access-by-user-activation';

export const DIRECT_EXTERNAL_IFRAME_ALLOW =
  'accelerometer; autoplay; clipboard-write; encrypted-media; fullscreen; gyroscope; picture-in-picture; payment; web-share';

export type DirectIframeReferrerPolicy =
  | 'no-referrer'
  | 'no-referrer-when-downgrade'
  | 'origin'
  | 'origin-when-cross-origin'
  | 'strict-origin'
  | 'strict-origin-when-cross-origin';

export interface ParsedDirectExternalIframe {
  src: string;
  title?: string;
  width?: string;
  maxWidth?: string;
  heightPx?: number;
  aspectPaddingBottom?: string;
  aspectRatio?: string;
  borderRadius?: string;
  align: 'left' | 'center' | 'right';
  referrerPolicy: DirectIframeReferrerPolicy;
}

const ALLOWED_DIRECT_IFRAME_REFERRER_POLICIES = new Set<DirectIframeReferrerPolicy>([
  'no-referrer',
  'no-referrer-when-downgrade',
  'origin',
  'origin-when-cross-origin',
  'strict-origin',
  'strict-origin-when-cross-origin',
]);

function decodeHtmlAttrEntities(val: string): string {
  return val.replace(/&(?:amp|lt|gt|quot|apos|#39|#x27|#(\d+)|#x([0-9a-f]+));/gi, (match, dec, hex) => {
    const lower = match.toLowerCase();
    if (lower === '&amp;') return '&';
    if (lower === '&lt;') return '<';
    if (lower === '&gt;') return '>';
    if (lower === '&quot;') return '"';
    if (lower === '&apos;' || lower === '&#39;' || lower === '&#x27;') return "'";
    const code = dec ? Number(dec) : hex ? parseInt(hex, 16) : NaN;
    return Number.isFinite(code) && code > 0 && code < 0x10ffff ? String.fromCodePoint(code) : match;
  });
}

function parseSafeHtmlTagAttributes(attrStr: string): Record<string, string> | null {
  const attrs: Record<string, string> = {};
  let i = 0;
  const len = attrStr.length;
  while (i < len) {
    while (i < len && /\s/.test(attrStr[i])) i++;
    if (i >= len) break;
    const nameStart = i;
    while (i < len && /[A-Za-z0-9_:-]/.test(attrStr[i])) i++;
    if (i === nameStart) return null;
    const name = attrStr.slice(nameStart, i).toLowerCase();
    if (name.startsWith('on') || name === 'srcdoc' || name === 'sandbox') {
      return null;
    }
    while (i < len && /\s/.test(attrStr[i])) i++;
    if (i < len && attrStr[i] === '=') {
      i++;
      while (i < len && /\s/.test(attrStr[i])) i++;
      if (i >= len) return null;
      const quote = attrStr[i];
      let val = '';
      if (quote === '"' || quote === "'") {
        i++;
        const valStart = i;
        while (i < len && attrStr[i] !== quote) i++;
        if (i >= len) return null;
        val = attrStr.slice(valStart, i);
        i++;
      } else {
        const valStart = i;
        while (i < len && !/[\s"'=<>`]/.test(attrStr[i])) i++;
        if (i === valStart) return null;
        val = attrStr.slice(valStart, i);
      }
      attrs[name] = decodeHtmlAttrEntities(val);
    } else {
      attrs[name] = '';
    }
  }
  return attrs;
}

function parseInlineStyleMap(raw?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!raw) return out;
  for (const decl of raw.split(';')) {
    const colonIdx = decl.indexOf(':');
    if (colonIdx <= 0) continue;
    const prop = decl.slice(0, colonIdx).trim().toLowerCase();
    const val = decl
      .slice(colonIdx + 1)
      .replace(/!important\s*$/i, '')
      .trim();
    if (prop && val) out[prop] = val;
  }
  return out;
}

function parseClampedPx(raw?: string, min = 100, max = 2400): number | undefined {
  if (!raw) return undefined;
  const m = raw.trim().match(/^(\d+(?:\.\d+)?)\s*(?:px)?$/i);
  if (!m) return undefined;
  const n = Number(m[1]);
  if (!Number.isFinite(n) || n <= 0) return undefined;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function parseSafeWidthCss(raw?: string): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  const pct = trimmed.match(/^(\d+(?:\.\d+)?)%$/);
  if (pct) {
    const n = Number(pct[1]);
    if (Number.isFinite(n) && n > 0 && n <= 100) return `${n}%`;
    return undefined;
  }
  const px = parseClampedPx(trimmed, 120, 2400);
  return px ? `${px}px` : undefined;
}

function parseSafeAspectPadding(raw?: string): string | undefined {
  if (!raw) return undefined;
  const m = raw.trim().match(/^(\d+(?:\.\d+)?)%$/);
  if (!m) return undefined;
  const n = Number(m[1]);
  if (!Number.isFinite(n) || n < 10 || n > 250) return undefined;
  return `${n}%`;
}

function parseSafeAspectRatio(raw?: string): string | undefined {
  if (!raw) return undefined;
  const m = raw.trim().match(/^(\d+(?:\.\d+)?)\s*(?:\/\s*(\d+(?:\.\d+)?))?$/);
  if (!m) return undefined;
  const a = Number(m[1]);
  const b = m[2] !== undefined ? Number(m[2]) : 1;
  if (!Number.isFinite(a) || !Number.isFinite(b) || a <= 0 || b <= 0) return undefined;
  return m[2] !== undefined ? `${a} / ${b}` : String(a);
}

function parseSafeBorderRadius(raw?: string): string | undefined {
  if (!raw) return undefined;
  const m = raw.trim().match(/^(\d+(?:\.\d+)?)(px|rem|em|%)$/i);
  if (!m) return undefined;
  const n = Number(m[1]);
  if (!Number.isFinite(n) || n < 0 || n > 999) return undefined;
  return `${n}${m[2].toLowerCase()}`;
}

function isPrivateOrLocalEmbedHost(hostname: string): boolean {
  const clean = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!clean) return true;
  if (
    clean === 'localhost' ||
    clean.endsWith('.localhost') ||
    clean.endsWith('.local') ||
    clean.endsWith('.internal') ||
    clean === 'metadata.google.internal'
  ) {
    return true;
  }
  if (clean.includes(':')) {
    if (clean === '::' || clean === '::1') return true;
    if (clean.startsWith('fe80:') || clean.startsWith('fc') || clean.startsWith('fd')) return true;
    if (clean.startsWith('::ffff:')) {
      return isPrivateOrLocalEmbedHost(clean.slice(7));
    }
    return false;
  }
  if (!clean.includes('.')) return true;
  if (/^[\d.]+$/.test(clean)) {
    const parts = clean.split('.').map(p => Number(p));
    if (parts.length !== 4 || parts.some(n => !Number.isInteger(n) || n < 0 || n > 255)) {
      return true;
    }
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127 || a >= 224) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }
  return false;
}

function validateCrossOriginHttpsEmbedUrl(rawUrl: string, currentOrigin?: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:') return null;
  if (parsed.username || parsed.password) return null;
  if (parsed.origin === 'null') return null;
  if (isPrivateOrLocalEmbedHost(parsed.hostname)) return null;

  if (currentOrigin && currentOrigin.trim()) {
    try {
      const originCtor = (
        globalThis as {
          Origin?: {
            from: (value: unknown) => {
              opaque?: boolean;
              isSameOrigin: (other: unknown) => boolean;
            };
          };
        }
      ).Origin;
      if (originCtor && typeof originCtor.from === 'function') {
        const targetOrigin = originCtor.from(parsed);
        const pageOrigin = originCtor.from(currentOrigin);
        if (targetOrigin.opaque || pageOrigin.opaque || targetOrigin.isSameOrigin(pageOrigin)) {
          return null;
        }
      } else {
        const pageUrl = new URL(currentOrigin);
        if (pageUrl.origin === 'null' || parsed.origin === pageUrl.origin) {
          return null;
        }
      }
    } catch {
      return null;
    }
  }

  return parsed.toString();
}

/**
 * Detects standalone cross-origin HTTPS `<iframe>` embeds (optionally wrapped in up to two
 * simple layout containers like a responsive 16:9 `<div>` or `<center>`).
 *
 * Rendering these directly rather than inside a `srcdoc` iframe without `allow-same-origin`
 * prevents third-party embeds (such as BreezeChMS calendars or Google Forms/Calendars) from
 * inheriting an opaque (`null`) origin that breaks their own cookies and same-origin AJAX calls,
 * while strictly verifying cross-origin HTTPS isolation and reconstructing the element safely.
 */
export function extractDirectExternalIframeEmbed(
  rawHtml: string,
  currentOrigin?: string
): ParsedDirectExternalIframe | null {
  if (typeof rawHtml !== 'string' || !rawHtml.trim()) return null;
  // Strip standard HTML comments outside tags
  let body = rawHtml.replace(/<!--[\s\S]*?-->/g, '').trim();
  if (!body) return null;

  let wrapperAspectPadding: string | undefined;
  let wrapperAspectRatio: string | undefined;
  let wrapperBorderRadius: string | undefined;
  let wrapperWidth: string | undefined;
  let wrapperMaxWidth: string | undefined;
  let wrapperHeightPx: number | undefined;
  let align: 'left' | 'center' | 'right' | undefined;

  // Unwrap up to 2 simple container tags (e.g. centered/responsive <div> wrappers)
  for (let depth = 0; depth < 2; depth++) {
    const wrapMatch = body.match(/^<(div|p|center|section|figure)\b([^<>]*)>([\s\S]*)<\/\1>$/i);
    if (!wrapMatch) break;
    const tagName = wrapMatch[1].toLowerCase();
    const wrapAttrs = parseSafeHtmlTagAttributes(wrapMatch[2] || '');
    if (!wrapAttrs) return null;

    if (tagName === 'center') align = 'center';
    const wStyle = parseInlineStyleMap(wrapAttrs.style);
    if (wStyle['text-align'] === 'left' || wStyle['text-align'] === 'center' || wStyle['text-align'] === 'right') {
      align = wStyle['text-align'];
    } else if (
      wStyle['justify-content'] === 'center' ||
      wStyle['margin-inline'] === 'auto' ||
      (wStyle['margin-left'] === 'auto' && wStyle['margin-right'] === 'auto') ||
      /\bauto\b/i.test(wStyle.margin || '')
    ) {
      align = 'center';
    }

    const isRatioBox =
      wStyle.position === 'relative' || wStyle.height === '0' || wStyle.height === '0px';
    if (isRatioBox && !wrapperAspectPadding) {
      wrapperAspectPadding =
        parseSafeAspectPadding(wStyle['padding-bottom']) ||
        parseSafeAspectPadding(wStyle['padding-top']);
    }
    if (!wrapperAspectRatio) {
      wrapperAspectRatio = parseSafeAspectRatio(wStyle['aspect-ratio']);
    }
    if (!wrapperBorderRadius) {
      wrapperBorderRadius = parseSafeBorderRadius(wStyle['border-radius']);
    }
    if (!wrapperWidth) {
      wrapperWidth = parseSafeWidthCss(wStyle.width);
    }
    if (!wrapperMaxWidth) {
      wrapperMaxWidth = parseSafeWidthCss(wStyle['max-width']);
    }
    if (!wrapperHeightPx && wStyle.height !== '0' && wStyle.height !== '0px') {
      wrapperHeightPx = parseClampedPx(wStyle.height);
    }

    body = wrapMatch[3].trim();
  }

  // Remaining content must be strictly a single <iframe> with no nested HTML tags
  const iframeMatch = body.match(/^<iframe\b([^<>]*)>([^<]*)<\/iframe>$/i);
  if (!iframeMatch) return null;

  const iframeAttrs = parseSafeHtmlTagAttributes(iframeMatch[1] || '');
  if (!iframeAttrs || !iframeAttrs.src) return null;

  const safeSrc = validateCrossOriginHttpsEmbedUrl(iframeAttrs.src, currentOrigin);
  if (!safeSrc) return null;

  const iStyle = parseInlineStyleMap(iframeAttrs.style);
  const iframeWidth =
    parseSafeWidthCss(iStyle.width) || parseSafeWidthCss(iframeAttrs.width) || wrapperWidth;
  const maxWidth = parseSafeWidthCss(iStyle['max-width']) || wrapperMaxWidth;
  const heightPx =
    parseClampedPx(iStyle.height) ||
    parseClampedPx(iframeAttrs.height) ||
    parseClampedPx(iStyle['min-height']) ||
    wrapperHeightPx;
  const aspectRatio = parseSafeAspectRatio(iStyle['aspect-ratio']) || wrapperAspectRatio;
  const borderRadius = parseSafeBorderRadius(iStyle['border-radius']) || wrapperBorderRadius;

  const rawTitle = typeof iframeAttrs.title === 'string' ? iframeAttrs.title.trim().slice(0, 120) : '';
  const rawRefPolicy = (iframeAttrs.referrerpolicy || '').trim().toLowerCase() as DirectIframeReferrerPolicy;
  const referrerPolicy: DirectIframeReferrerPolicy = ALLOWED_DIRECT_IFRAME_REFERRER_POLICIES.has(rawRefPolicy)
    ? rawRefPolicy
    : 'strict-origin-when-cross-origin';

  const resolvedWidth = iframeWidth || '100%';
  const resolvedAlign: 'left' | 'center' | 'right' =
    align || (resolvedWidth.endsWith('px') ? 'center' : 'left');

  return {
    src: safeSrc,
    ...(rawTitle ? { title: rawTitle } : {}),
    width: resolvedWidth,
    ...(maxWidth ? { maxWidth } : {}),
    ...(heightPx ? { heightPx } : {}),
    ...(wrapperAspectPadding ? { aspectPaddingBottom: wrapperAspectPadding } : {}),
    ...(aspectRatio ? { aspectRatio } : {}),
    ...(borderRadius ? { borderRadius } : {}),
    align: resolvedAlign,
    referrerPolicy,
  };
}

/**
 * Sanitizes optional custom Hero pill / bubble strings (`block.data.pills`).
 * Returns `undefined` when pills are not customized (auto mode).
 */
export function sanitizeHeroPills(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  return raw
    .map(item => (typeof item === 'string' ? item.trim().slice(0, 100) : ''))
    .filter(Boolean)
    .slice(0, 4);
}

/**
 * Resolves Hero bubble/pill labels across Studio preview, Inspector, and SSR parity.
 * - `blockData.showPills === false` hides pills completely.
 * - `Array.isArray(blockData.pills)` uses the pastor's explicit custom bubbles.
 * - Otherwise auto-generates from `churchInfo.serviceTimes` (and city/state where applicable).
 */
export function resolveHeroPills(params: {
  heroVariant: string;
  blockData?: Record<string, any> | null;
  serviceTimes?: Array<{ day?: string; time?: string }> | null;
  cityState?: string;
}): {
  supportsAutoPills: boolean;
  visible: boolean;
  pills: string[];
  autoPills: string[];
  isCustom: boolean;
} {
  const { heroVariant, blockData, serviceTimes = [], cityState = '' } = params;
  const times = Array.isArray(serviceTimes) ? serviceTimes : [];
  let autoPills: string[] = [];
  let supportsAutoPills = false;

  if (heroVariant === 'centered_pills') {
    supportsAutoPills = true;
    const src = times.length > 0 ? times.slice(0, 2) : [{ day: 'Sundays', time: '9:00 & 11:00 AM' }];
    autoPills = src
      .map(s => [String(s?.day || '').trim(), String(s?.time || '').trim()].filter(Boolean).join(' at '))
      .filter(Boolean);
  } else if (heroVariant === 'fullbleed_community') {
    supportsAutoPills = true;
    autoPills = [
      ...times
        .slice(0, 2)
        .map(s => [String(s?.day || '').trim(), String(s?.time || '').trim()].filter(Boolean).join(' · '))
        .filter(Boolean),
      ...(cityState.trim() ? [cityState.trim()] : []),
    ];
  } else if (heroVariant === 'editorial_card_stage') {
    supportsAutoPills = true;
    const svcLine =
      times
        .slice(0, 2)
        .map(s => [String(s?.day || '').trim(), String(s?.time || '').trim()].filter(Boolean).join(' · '))
        .filter(Boolean)
        .join('  •  ') || 'Sundays at 9:00 & 11:00 AM';
    autoPills = [[svcLine, cityState.trim()].filter(Boolean).join(' · ')];
  }

  if (blockData?.showPills === false) {
    return { supportsAutoPills, visible: false, pills: [], autoPills, isCustom: false };
  }

  if (Array.isArray(blockData?.pills)) {
    const clean = sanitizeHeroPills(blockData.pills) || [];
    return {
      supportsAutoPills,
      visible: clean.length > 0,
      pills: clean,
      autoPills,
      isCustom: true,
    };
  }

  return {
    supportsAutoPills,
    visible: autoPills.length > 0,
    pills: autoPills,
    autoPills,
    isCustom: false,
  };
}

const TIMELINE_MONTH_MAP: Record<string, number> = {
  jan: 0, january: 0, '1': 0, '01': 0,
  feb: 1, february: 1, '2': 1, '02': 1,
  mar: 2, march: 2, '3': 2, '03': 2,
  apr: 3, april: 3, '4': 3, '04': 3,
  may: 4, '5': 4, '05': 4,
  jun: 5, june: 5, '6': 5, '06': 5,
  jul: 6, july: 6, '7': 6, '07': 6,
  aug: 7, august: 7, '8': 7, '08': 7,
  sep: 8, sept: 8, september: 8, '9': 8, '09': 8,
  oct: 9, october: 9, '10': 9,
  nov: 10, november: 10, '11': 10,
  dec: 11, december: 11, '12': 11,
};

export function parseTimelineMonthIndex(month?: string): number {
  const key = String(month || '').trim().toLowerCase().replace(/\.$/, '');
  return key in TIMELINE_MONTH_MAP ? TIMELINE_MONTH_MAP[key] : 99;
}

export function extractTimelineYoutubeId(raw?: string): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (/^[A-Za-z0-9_-]{11}$/.test(s)) return s;
  try {
    const parsed = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    if (host === 'youtu.be') {
      const id = parsed.pathname.split('/').filter(Boolean)[0] || '';
      return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : '';
    }
    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtube-nocookie.com') {
      const v = parsed.searchParams.get('v');
      if (v && /^[A-Za-z0-9_-]{11}$/.test(v)) return v;
      const parts = parsed.pathname.split('/').filter(Boolean);
      if (
        (parts[0] === 'embed' || parts[0] === 'shorts' || parts[0] === 'live') &&
        parts[1] &&
        /^[A-Za-z0-9_-]{11}$/.test(parts[1])
      ) {
        return parts[1];
      }
    }
  } catch {
    return '';
  }
  return '';
}

export interface TimelineEntryWithIndex<T> {
  item: T;
  originalIndex: number;
}

export interface TimelineYearGroup<T> {
  year: string;
  anchorSlug: string;
  entries: TimelineEntryWithIndex<T>[];
}

export function sortTimelineItems<
  T extends { year?: string; month?: string; day?: string }
>(items: T[], sortOrder?: string): TimelineEntryWithIndex<T>[] {
  const indexed = (Array.isArray(items) ? items : []).map((item, originalIndex) => ({
    item,
    originalIndex,
  }));
  if (sortOrder !== 'chronological' && sortOrder !== 'reverse') {
    return indexed;
  }
  const dir = sortOrder === 'reverse' ? -1 : 1;
  const parseYearNum = (y?: string) => {
    const m = String(y || '').match(/\d{3,4}/);
    return m ? Number(m[0]) : 99999;
  };
  const parseDayNum = (d?: string) => {
    const n = Number(String(d || '').replace(/[^\d]/g, ''));
    return Number.isFinite(n) && n > 0 ? n : 99;
  };
  return [...indexed].sort((a, b) => {
    const ya = parseYearNum(a.item?.year);
    const yb = parseYearNum(b.item?.year);
    if (ya !== yb) return (ya - yb) * dir;
    const ma = parseTimelineMonthIndex(a.item?.month);
    const mb = parseTimelineMonthIndex(b.item?.month);
    if (ma !== mb) return (ma - mb) * dir;
    const da = parseDayNum(a.item?.day);
    const db = parseDayNum(b.item?.day);
    if (da !== db) return (da - db) * dir;
    return a.originalIndex - b.originalIndex;
  });
}

export function groupTimelineItemsByYear<
  T extends { year?: string; month?: string; day?: string }
>(items: T[], sortOrder?: string): TimelineYearGroup<T>[] {
  const ordered = sortTimelineItems(items, sortOrder);
  const groups: TimelineYearGroup<T>[] = [];
  const usedSlugs = new Set<string>();

  for (const entry of ordered) {
    const label = String(entry.item?.year || '').trim() || 'Milestone';
    const norm = label.toLowerCase();
    const prev = groups[groups.length - 1];
    if (prev && prev.year.toLowerCase() === norm) {
      prev.entries.push(entry);
    } else {
      const baseSlug =
        label
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '') || `group-${groups.length + 1}`;
      let anchorSlug = baseSlug;
      let suffix = 2;
      while (usedSlugs.has(anchorSlug)) {
        anchorSlug = `${baseSlug}-${suffix++}`;
      }
      usedSlugs.add(anchorSlug);
      groups.push({
        year: label,
        anchorSlug,
        entries: [entry],
      });
    }
  }
  return groups;
}

export interface SocialPlatformMeta {
  key: SocialPlatformKey;
  label: string;
  shortLabel: string;
  placeholder: string;
  brandColor: string;
  brandGradient: string;
  defaultSubtitle: string;
  group: 'primary' | 'more';
}

export const SOCIAL_PLATFORM_CATALOG: SocialPlatformMeta[] = [
  {
    key: 'facebook',
    label: 'Facebook',
    shortLabel: 'Facebook',
    placeholder: 'https://facebook.com/yourchurch',
    brandColor: '#1877F2',
    brandGradient: 'linear-gradient(135deg, #1877F2 0%, #0C5DC7 100%)',
    defaultSubtitle: 'Events, photos & community updates',
    group: 'primary',
  },
  {
    key: 'instagram',
    label: 'Instagram',
    shortLabel: 'Instagram',
    placeholder: 'https://instagram.com/yourchurch',
    brandColor: '#E1306C',
    brandGradient: 'linear-gradient(135deg, #F58529 0%, #DD2A7B 50%, #8134AF 100%)',
    defaultSubtitle: 'Sunday moments, reels & stories',
    group: 'primary',
  },
  {
    key: 'youtube',
    label: 'YouTube',
    shortLabel: 'YouTube',
    placeholder: 'https://youtube.com/@yourchurch',
    brandColor: '#FF0000',
    brandGradient: 'linear-gradient(135deg, #FF0000 0%, #C80000 100%)',
    defaultSubtitle: 'Sermons, livestreams & teaching',
    group: 'primary',
  },
  {
    key: 'x',
    label: 'X (Twitter)',
    shortLabel: 'X',
    placeholder: 'https://x.com/yourchurch',
    brandColor: '#111827',
    brandGradient: 'linear-gradient(135deg, #1F2937 0%, #030712 100%)',
    defaultSubtitle: 'Encouragement & quick updates',
    group: 'primary',
  },
  {
    key: 'tiktok',
    label: 'TikTok',
    shortLabel: 'TikTok',
    placeholder: 'https://tiktok.com/@yourchurch',
    brandColor: '#111827',
    brandGradient: 'linear-gradient(135deg, #18181B 0%, #09090B 60%, #1E293B 100%)',
    defaultSubtitle: 'Short clips & sermon highlights',
    group: 'primary',
  },
  {
    key: 'podcast',
    label: 'Podcast / RSS',
    shortLabel: 'Podcast',
    placeholder: 'https://yourchurch.org/podcast',
    brandColor: '#7C3AED',
    brandGradient: 'linear-gradient(135deg, #8B5CF6 0%, #6D28D9 100%)',
    defaultSubtitle: 'Listen to weekly messages anywhere',
    group: 'primary',
  },
  {
    key: 'threads',
    label: 'Threads',
    shortLabel: 'Threads',
    placeholder: 'https://threads.net/@yourchurch',
    brandColor: '#18181B',
    brandGradient: 'linear-gradient(135deg, #27272A 0%, #09090B 100%)',
    defaultSubtitle: 'Midweek reflections & conversation',
    group: 'more',
  },
  {
    key: 'vimeo',
    label: 'Vimeo',
    shortLabel: 'Vimeo',
    placeholder: 'https://vimeo.com/yourchurch',
    brandColor: '#1AB7EA',
    brandGradient: 'linear-gradient(135deg, #1AB7EA 0%, #0E8AB8 100%)',
    defaultSubtitle: 'Church stories, baptisms & videos',
    group: 'more',
  },
  {
    key: 'spotify',
    label: 'Spotify',
    shortLabel: 'Spotify',
    placeholder: 'https://open.spotify.com/show/...',
    brandColor: '#1DB954',
    brandGradient: 'linear-gradient(135deg, #1ED760 0%, #15803D 100%)',
    defaultSubtitle: 'Sermon audio & worship playlists',
    group: 'more',
  },
  {
    key: 'applePodcasts',
    label: 'Apple Podcasts',
    shortLabel: 'Apple Podcasts',
    placeholder: 'https://podcasts.apple.com/...',
    brandColor: '#9933CC',
    brandGradient: 'linear-gradient(135deg, #B150E2 0%, #7E22CE 100%)',
    defaultSubtitle: 'Subscribe on Apple Podcasts',
    group: 'more',
  },
  {
    key: 'linkedin',
    label: 'LinkedIn',
    shortLabel: 'LinkedIn',
    placeholder: 'https://linkedin.com/company/yourchurch',
    brandColor: '#0A66C2',
    brandGradient: 'linear-gradient(135deg, #0A66C2 0%, #004182 100%)',
    defaultSubtitle: 'Ministry careers & community partnerships',
    group: 'more',
  },
  {
    key: 'churchApp',
    label: 'Church App',
    shortLabel: 'Church App',
    placeholder: 'https://yourchurch.churchcenter.com',
    brandColor: '#0D9488',
    brandGradient: 'linear-gradient(135deg, #14B8A6 0%, #0F766E 100%)',
    defaultSubtitle: 'Events, groups & giving on your phone',
    group: 'more',
  },
];

export const SOCIAL_PLATFORM_MAP: Record<SocialPlatformKey, SocialPlatformMeta> =
  SOCIAL_PLATFORM_CATALOG.reduce(
    (acc, meta) => {
      acc[meta.key] = meta;
      return acc;
    },
    {} as Record<SocialPlatformKey, SocialPlatformMeta>
  );

export function getSocialPlatformMeta(
  platform: string
): Omit<SocialPlatformMeta, 'key'> & { key: SocialPlatformKey | 'website' } {
  if (platform in SOCIAL_PLATFORM_MAP) {
    return SOCIAL_PLATFORM_MAP[platform as SocialPlatformKey];
  }
  return {
    key: 'website',
    label: 'Website',
    shortLabel: 'Link',
    placeholder: 'https://...',
    brandColor: '#4F46E5',
    brandGradient: 'linear-gradient(135deg, #4F46E5 0%, #3730A3 100%)',
    defaultSubtitle: 'Connect with us online',
    group: 'more',
  };
}

export function extractSocialHandle(platform: string, rawUrl?: string): string {
  const s = String(rawUrl || '').trim();
  if (!s) return '';
  try {
    const parsed = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
    const segs = parsed.pathname
      .split('/')
      .map(seg => seg.trim())
      .filter(Boolean);
    if (segs.length === 0) return parsed.hostname.replace(/^www\./i, '');
    const first = segs[0];
    if (first.startsWith('@')) return first;
    if (
      (platform === 'youtube' && (first === 'c' || first === 'user' || first === 'channel') && segs[1]) ||
      (platform === 'linkedin' && (first === 'company' || first === 'in') && segs[1])
    ) {
      return first === 'channel' ? 'YouTube Channel' : `@${segs[1]}`;
    }
    if (platform === 'instagram' || platform === 'tiktok' || platform === 'x' || platform === 'threads') {
      return `@${first.replace(/^@/, '')}`;
    }
    if (platform === 'facebook' || platform === 'vimeo') {
      return `/${first}`;
    }
    return parsed.hostname.replace(/^www\./i, '');
  } catch {
    return '';
  }
}

export interface ResolvedSocialLink {
  id: string;
  platform: SocialPlatformKey | 'website';
  label: string;
  shortLabel: string;
  url: string;
  handle: string;
  subtitle: string;
  brandColor: string;
  brandGradient: string;
}

export function resolveChurchSocialLinks(
  churchInfo?: Pick<SiteChurchInfo, 'socialLinks' | 'youtubeChannelUrl'> | null
): ResolvedSocialLink[] {
  const sl: SiteSocialLinks = churchInfo?.socialLinks || {};
  const results: ResolvedSocialLink[] = [];
  for (const meta of SOCIAL_PLATFORM_CATALOG) {
    let raw = typeof sl[meta.key] === 'string' ? String(sl[meta.key]).trim() : '';
    if (!raw && meta.key === 'youtube' && typeof churchInfo?.youtubeChannelUrl === 'string') {
      raw = churchInfo.youtubeChannelUrl.trim();
    }
    if (!raw || !/^https?:\/\//i.test(raw)) continue;
    results.push({
      id: `info_${meta.key}`,
      platform: meta.key,
      label: meta.label,
      shortLabel: meta.shortLabel,
      url: raw,
      handle: extractSocialHandle(meta.key, raw),
      subtitle: meta.defaultSubtitle,
      brandColor: meta.brandColor,
      brandGradient: meta.brandGradient,
    });
  }
  return results;
}

export function resolveSocialLinksBlockItems(
  blockData: Record<string, any> | undefined,
  churchInfo?: Pick<SiteChurchInfo, 'socialLinks' | 'youtubeChannelUrl'> | null
): ResolvedSocialLink[] {
  const useChurchInfo = blockData?.useChurchInfo !== false;
  const hiddenSet = new Set<string>(
    Array.isArray(blockData?.hiddenPlatforms)
      ? blockData.hiddenPlatforms.map((x: unknown) => String(x))
      : []
  );
  const resolved: ResolvedSocialLink[] = [];
  const seenUrls = new Set<string>();

  if (useChurchInfo) {
    for (const item of resolveChurchSocialLinks(churchInfo)) {
      if (hiddenSet.has(item.platform)) continue;
      seenUrls.add(item.url.toLowerCase());
      resolved.push(item);
    }
  }

  const customItems: SocialCustomLinkItem[] = Array.isArray(blockData?.customItems)
    ? blockData.customItems
    : [];
  for (let i = 0; i < customItems.length; i++) {
    const it = customItems[i];
    if (!it || typeof it !== 'object') continue;
    const rawUrl = typeof it.url === 'string' ? it.url.trim() : '';
    if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) continue;
    if (seenUrls.has(rawUrl.toLowerCase())) continue;
    seenUrls.add(rawUrl.toLowerCase());
    const meta = getSocialPlatformMeta(String(it.platform || 'website'));
    const label = typeof it.label === 'string' && it.label.trim() ? it.label.trim() : meta.label;
    const handle =
      typeof it.handle === 'string' && it.handle.trim()
        ? it.handle.trim()
        : extractSocialHandle(meta.key, rawUrl);
    resolved.push({
      id: it.id || `custom_${i + 1}`,
      platform: meta.key,
      label,
      shortLabel: label,
      url: rawUrl,
      handle,
      subtitle: handle || meta.defaultSubtitle,
      brandColor: meta.brandColor,
      brandGradient: meta.brandGradient,
    });
  }

  return resolved;
}

export function resolveFooterSocialConfig(
  raw?: Partial<SiteFooterSocialConfig> | null
): SiteFooterSocialConfig {
  const placement: FooterSocialPlacement =
    raw?.placement === 'brand_column' ||
    raw?.placement === 'dedicated_bar' ||
    raw?.placement === 'bottom_bar'
      ? raw.placement
      : 'join_column';
  const style: FooterSocialStyle =
    raw?.style === 'brand_circles' ||
    raw?.style === 'icons_rounded' ||
    raw?.style === 'pills'
      ? raw.style
      : 'icons_circle';
  return {
    enabled: raw?.enabled !== false,
    placement,
    style,
    heading:
      typeof raw?.heading === 'string' && raw.heading.trim()
        ? raw.heading.trim().slice(0, 60)
        : 'Follow Us',
  };
}

const DEFAULT_VERTICAL_RAIL_LABELS: Partial<Record<SiteBlockType, string>> = {
  service_times_map: 'SERVICE TIMES',
  ministries_grid: 'CHURCH LIFE',
  photo_cards: 'EXPLORE',
  staff_grid: 'OUR TEAM',
  history_timeline: 'OUR HISTORY',
  social_links: 'GET CONNECTED',
  beliefs_accordion: 'WHAT WE BELIEVE',
  next_steps: 'OUR PROCESS',
  split_feature: 'ABOUT US',
  cta_banner: 'JOIN US',
  button_links: 'QUICK LINKS',
  rich_text: 'STORY',
  tool_events: 'UPCOMING EVENTS',
  tool_featured_event: 'FEATURED EVENT',
  tool_registrations: 'REGISTRATIONS',
  tool_groups: 'SMALL GROUPS',
  tool_form: 'CONNECT',
  tool_forms_directory: 'FORMS & SIGNUPS',
  tool_sermons: 'OUR SERMONS',
  tool_youtube_live: 'WATCH LIVE',
  tool_youtube_featured: 'OUR SERMONS',
  tool_youtube_shorts: 'SHORT CLIPS',
  tool_youtube_playlists: 'SERMON SERIES',
  tool_livestream_banner: 'WATCH LIVE',
  tool_podcast: 'PODCAST',
  tool_bulletin: 'SUNDAY BULLETIN',
  tool_poll: 'CHURCH POLL',
  tool_assessment: 'NEXT STEPS',
  tool_sermon_notes: 'SERMON NOTES',
  tool_prayer_request: 'PRAYER WALL',
  tool_pledge_campaign: 'BUILDING TOGETHER',
  tool_newsletter: 'STAY UPDATED',
  tool_photo_gallery: 'CHURCH LIFE',
  tool_photo_upload: 'SHARE PHOTOS',
  tool_giving: 'GENEROSITY',
};

/**
 * Resolves the uppercase vertical side-rail label rendered along the left gutter
 * of non-hero sections in the Meridian (`verticalSectionRails: true`) template.
 * Uses the block's custom `eyebrow` when present so pastors can edit any side label.
 */
export function getSectionVerticalRailLabel(
  block?: Pick<SiteBlock, 'type' | 'eyebrow'> | null
): string {
  if (!block || block.type === 'hero') return '';
  const custom = typeof block.eyebrow === 'string' ? block.eyebrow.trim() : '';
  if (custom) return custom.slice(0, 32).toUpperCase();
  return DEFAULT_VERTICAL_RAIL_LABELS[block.type] || 'CHURCH LIFE';
}

export interface SiteBadgeIconDef {
  key: SiteBadgeIconKey;
  label: string;
  svgInner: string;
}

/**
 * Curated minimal 24x24 stroke icons for Ministry / Photo Card circular icon badges.
 * Shared verbatim between Website Studio React components and `church-sites` SSR HTML.
 */
export const SITE_BADGE_ICONS: SiteBadgeIconDef[] = [
  {
    key: 'baby',
    label: 'Nursery',
    svgInner:
      '<circle cx="12" cy="12" r="9"/><path d="M9 12h.01M15 12h.01"/><path d="M9.5 15.5a3.5 3.5 0 0 0 5 0"/><path d="M12 3c1 1.5 1 3-1 3.5"/>',
  },
  {
    key: 'crown',
    label: 'Kids / Crown',
    svgInner:
      '<path d="M3 18h18l-1.5-10-4.5 4-3-6-3 6-4.5-4z"/><path d="M4 21h16"/>',
  },
  {
    key: 'zap',
    label: 'Teens / Energy',
    svgInner: '<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>',
  },
  {
    key: 'send',
    label: 'Young Adults',
    svgInner: '<path d="M22 2 11 13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/>',
  },
  {
    key: 'users',
    label: 'Community',
    svgInner:
      '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  },
  {
    key: 'heart',
    label: 'Care / Serve',
    svgInner:
      '<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/>',
  },
  {
    key: 'music',
    label: 'Worship',
    svgInner:
      '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
  },
  {
    key: 'book',
    label: 'Bible / Study',
    svgInner:
      '<path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/>',
  },
  {
    key: 'compass',
    label: 'Next Steps',
    svgInner:
      '<circle cx="12" cy="12" r="10"/><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"/>',
  },
  {
    key: 'sparkles',
    label: 'Seniors / Legacy',
    svgInner:
      '<path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3Z"/>',
  },
  {
    key: 'star',
    label: 'Highlight',
    svgInner:
      '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>',
  },
  {
    key: 'globe',
    label: 'Outreach',
    svgInner:
      '<circle cx="12" cy="12" r="10"/><path d="M2 12h20"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>',
  },
];

export const SITE_BADGE_ICON_MAP: Record<SiteBadgeIconKey, SiteBadgeIconDef> = Object.fromEntries(
  SITE_BADGE_ICONS.map(def => [def.key, def])
) as Record<SiteBadgeIconKey, SiteBadgeIconDef>;

export const VALID_SITE_BADGE_ICONS = new Set<SiteBadgeIconKey>(
  SITE_BADGE_ICONS.map(def => def.key)
);

export const DEFAULT_MINISTRY_ACCENT_PALETTE = [
  '#38BDF8', // Sky (Nursery)
  '#F97316', // Warm Orange (Kids)
  '#DC2626', // Crimson (Teens)
  '#0D9488', // Teal (Young Adults)
  '#4F46E5', // Indigo (Adults)
  '#CA8A04', // Gold (Seniors)
  '#EC4899', // Rose (Women/Care)
  '#059669', // Emerald (Outreach)
] as const;

export function sanitizeHexAccentColor(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed.toUpperCase();
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    const [, r, g, b] = trimmed;
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  return undefined;
}

export function resolveItemAccentColor(accentColor: unknown, index: number): string {
  const clean = sanitizeHexAccentColor(accentColor);
  if (clean) return clean;
  return DEFAULT_MINISTRY_ACCENT_PALETTE[index % DEFAULT_MINISTRY_ACCENT_PALETTE.length];
}

/**
 * Resolves the Victory-style asymmetric 2-column Bento Mosaic card treatment.
 * Auto-pattern creates balanced 4-row blocks for 6 items (and balanced 2-row blocks for 3 items):
 *   0: tall_photo (Col 1, span 2)
 *   1: tinted_card (Col 2, row 1 — warm brand lead card)
 *   2: short_photo (Col 2, row 2)
 *   3: clean_card  (Col 1, row 3)
 *   4: tall_photo  (Col 2, span 2)
 *   5: clean_card  (Col 1, row 4)
 */
export function resolvePhotoCardBentoStyle(
  cardStyle: PhotoCardStyle | string | undefined,
  index: number,
  hasImage: boolean
): 'tall_photo' | 'short_photo' | 'tinted_card' | 'clean_card' {
  if (
    cardStyle === 'tall_photo' ||
    cardStyle === 'short_photo' ||
    cardStyle === 'tinted_card' ||
    cardStyle === 'clean_card'
  ) {
    return cardStyle;
  }
  const slot = index % 6;
  if (slot === 0 || slot === 4) return hasImage ? 'tall_photo' : slot === 0 ? 'tinted_card' : 'clean_card';
  if (slot === 1) return 'tinted_card';
  if (slot === 2) return hasImage ? 'short_photo' : 'clean_card';
  return 'clean_card';
}
