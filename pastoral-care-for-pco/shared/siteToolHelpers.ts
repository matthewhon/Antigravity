/**
 * Pure, dependency-free helpers shared across Website Studio, backend APIs,
 * and unit tests (Podcast RSS XML parser, Service Time countdown parser,
 * and Announcement Bar expiration checks).
 */
import type { SiteAnnouncementBar, SiteServiceTime } from '../types/siteBuilder';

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
