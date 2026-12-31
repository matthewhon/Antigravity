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
  GivingImpactItem,
  PledgeCampaignCustomButton,
  PledgeCampaignGraphicStyle,
  PledgeCampaignProgressBasis,
  PledgeCampaignViewMode,
  SiteAddress,
  SiteAnnouncementBar,
  SiteBlock,
  SiteBlockType,
  SiteButtonLinkItem,
  SiteImageFocus,
  SiteSectionCta,
  SiteSectionCtaAlign,
  SiteSectionCtaStyle,
  SiteServiceTime,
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
