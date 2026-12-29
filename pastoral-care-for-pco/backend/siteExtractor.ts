/**
 * Gemini 2.5 Flash structured church website extractor + YouTube sermon importer.
 *
 * Uses your existing `generateGeminiContent` proxy helper (`backend/geminiProxy.ts`)
 * and validates all structured output through `validateExtractedSitePayload`
 * (including strict street/city/state/zip validation).
 */
import { getDb } from './firebase';
import { generateGeminiContent } from './geminiProxy';
import { safeFetchText, type SiteCrawlResult } from './siteCrawler';
import { validateExtractedSitePayload } from '../shared/siteValidation';
import type { ExtractedSitePayload, SiteSermon } from '../types/siteBuilder';

const EXTRACTION_SYSTEM_PROMPT = `You are a precision church website migration specialist.
Your job is to extract structured church information from crawled website pages and return STRICT JSON matching the requested schema.

CRITICAL ACCURACY RULES:
1. NEVER put the church's name inside the "city" field of "address". For example, if the address is "6821 Lakeview Parkway, Rowlett, TX 75089", then street="6821 Lakeview Parkway", city="Rowlett", state="TX", zip="75089".
2. Preserve authentic church voice, mission copy, doctrinal beliefs, staff names/roles, ministries, service times, and real image URLs from the provided crawl data. Do NOT invent fake staff names, fake addresses, or fake URLs.
3. For "legacyRedirects", map every discovered non-home path from the old site to the best modern canonical route among: "/", "/visit", "/sermons", "/about", "/events", "/ministries", "/groups", "/staff", "/contact".
4. Output ONLY valid JSON — no markdown code fences or prose.`;

export async function extractStructuredChurchSite(
  crawl: SiteCrawlResult,
  fallbackChurchName: string
): Promise<ExtractedSitePayload> {
  const discoveredPaths = crawl.pages.map(p => p.path).filter(Boolean);
  const imageSummary = {
    logoCandidates: crawl.logoCandidates,
    heroCandidates: crawl.heroCandidates,
    galleryCandidates: crawl.galleryCandidates.slice(0, 20),
  };

  const prompt = `Analyze the following crawled pages from ${crawl.rootUrl} and return a single JSON object with these exact keys:
{
  "churchName": string,
  "tagline": string,
  "primaryColor": "#RRGGBB hex color matching the church brand",
  "heroEyebrow": "Short service-times eyebrow like 'SUNDAYS AT 8:45 & 11 AM'",
  "heroHeadline": "Compelling 3-8 word hero headline from the site",
  "heroSubheadline": "1-2 welcoming sentences",
  "welcomeEyebrow": "Short label like 'Why We Exist'",
  "welcomeHeadline": "Section heading like 'What's It Like at ...?'",
  "welcomeBody": "2-4 inviting sentences blending their own welcome/mission message",
  "address": { "street": string, "city": string, "state": "2-letter code", "zip": "5-digit zip" },
  "phone": string,
  "email": string,
  "serviceTimes": [{ "day": string, "time": string, "label": string, "description": string }],
  "nurseryNote": string,
  "ministries": [{ "name": string, "ageGroup": string, "schedule": string, "description": string, "sourceImageUrl": string }],
  "staff": [{ "name": string, "role": string, "bio": string, "email": string, "sourceImageUrl": string }],
  "beliefs": [{ "title": string, "body": string, "scripture": string }],
  "groups": [{ "name": string, "schedule": string, "description": string }],
  "socialLinks": { "facebook": string, "instagram": string, "youtube": string, "podcast": string, "tiktok": string },
  "givingUrl": string,
  "youtubeChannelUrl": string,
  "logoUrl": string,
  "heroImageUrls": string[],
  "galleryImageUrls": string[],
  "legacyRedirects": [{ "fromPath": string, "toPath": string }]
}

DISCOVERED SOCIAL LINKS: ${JSON.stringify(crawl.socialLinks)}
DISCOVERED GIVING LINKS: ${JSON.stringify(crawl.givingUrls)}
DISCOVERED IMAGE CANDIDATES: ${JSON.stringify(imageSummary)}
DISCOVERED PATHS: ${JSON.stringify(discoveredPaths)}

CRAWLED WEBSITE CONTENT:
${crawl.combinedRawText}`;

  try {
    const result = await generateGeminiContent({
      model: 'gemini-2.5-flash',
      systemInstruction: EXTRACTION_SYSTEM_PROMPT,
      prompt,
      config: {
        responseMimeType: 'application/json',
        temperature: 0.2,
      },
    });

    const rawText = (result.text || '').trim().replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
    const parsed = JSON.parse(rawText);

    // Fill in any crawl-discovered social/giving/logo hints the LLM may have omitted
    if (!parsed.socialLinks) parsed.socialLinks = {};
    parsed.socialLinks = { ...crawl.socialLinks, ...parsed.socialLinks };
    if (!parsed.givingUrl && crawl.givingUrls[0]) parsed.givingUrl = crawl.givingUrls[0];
    if (!parsed.logoUrl && crawl.logoCandidates[0]) parsed.logoUrl = crawl.logoCandidates[0];
    if ((!parsed.heroImageUrls || parsed.heroImageUrls.length === 0) && crawl.heroCandidates.length > 0) {
      parsed.heroImageUrls = crawl.heroCandidates.slice(0, 4);
    }
    if ((!parsed.galleryImageUrls || parsed.galleryImageUrls.length === 0) && crawl.galleryCandidates.length > 0) {
      parsed.galleryImageUrls = crawl.galleryCandidates.slice(0, 8);
    }
    if (!parsed.primaryColor && crawl.primaryColorHint) {
      parsed.primaryColor = crawl.primaryColorHint;
    }

    return validateExtractedSitePayload(parsed, fallbackChurchName, crawl.combinedRawText);
  } catch (err: any) {
    console.error('[SiteExtractor] Gemini extraction failed, using deterministic crawl fallback:', err?.message || err);
    return validateExtractedSitePayload(
      {
        churchName: fallbackChurchName || crawl.pages[0]?.title?.split(/[|\-–]/)[0]?.trim() || 'Our Church',
        heroHeadline: crawl.pages[0]?.headings[0] || `Welcome to ${fallbackChurchName || 'Our Church'}`,
        heroSubheadline: crawl.pages[0]?.metaDescription || '',
        socialLinks: crawl.socialLinks,
        givingUrl: crawl.givingUrls[0],
        youtubeChannelUrl: crawl.socialLinks.youtube,
        logoUrl: crawl.logoCandidates[0],
        heroImageUrls: crawl.heroCandidates.slice(0, 4),
        galleryImageUrls: crawl.galleryCandidates.slice(0, 8),
        primaryColor: crawl.primaryColorHint,
      },
      fallbackChurchName,
      crawl.combinedRawText
    );
  }
}

/**
 * Resolves a YouTube channel URL or handle (`@vbcrowlett`, `/channel/UC...`) to a UC... channelId.
 */
export async function resolveYoutubeChannelId(channelUrlOrHandle: string): Promise<string | null> {
  const trimmed = (channelUrlOrHandle || '').trim();
  if (!trimmed) return null;

  const directMatch = trimmed.match(/\b(UC[A-Za-z0-9_-]{22})\b/);
  if (directMatch) return directMatch[1];

  const normalizedUrl = trimmed.startsWith('http')
    ? trimmed
    : trimmed.startsWith('@')
    ? `https://www.youtube.com/${trimmed}`
    : `https://www.youtube.com/@${trimmed}`;

  try {
    const resp = await safeFetchText(normalizedUrl, 8000, 800_000);
    const idMatch =
      resp.body.match(/"channelId"\s*:\s*"(UC[A-Za-z0-9_-]{22})"/) ||
      resp.body.match(/"externalId"\s*:\s*"(UC[A-Za-z0-9_-]{22})"/) ||
      resp.body.match(/youtube\.com\/channel\/(UC[A-Za-z0-9_-]{22})/);
    return idMatch ? idMatch[1] : null;
  } catch {
    return null;
  }
}

function slugifySermon(title: string, publishedAt: string): string {
  const datePart = (publishedAt || '').slice(0, 10);
  const titlePart = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60);
  return datePart ? `${titlePart}-${datePart}` : titlePart || `sermon-${Date.now()}`;
}

function parseSermonMetadataFromText(title: string, description: string): {
  speaker?: string;
  scripture?: string;
  series?: string;
} {
  const combined = `${title}\n${description}`;
  const scriptureMatch = combined.match(
    /\b((?:1|2|3|I|II|III)?\s?(?:Genesis|Exodus|Leviticus|Numbers|Deuteronomy|Joshua|Judges|Ruth|Samuel|Kings|Chronicles|Ezra|Nehemiah|Esther|Job|Psalms?|Proverbs|Ecclesiastes|Isaiah|Jeremiah|Lamentations|Ezekiel|Daniel|Hosea|Joel|Amos|Obadiah|Jonah|Micah|Nahum|Habakkuk|Zephaniah|Haggai|Zechariah|Malachi|Matthew|Mark|Luke|John|Acts|Romans|Corinthians|Galatians|Ephesians|Philippians|Colossians|Thessalonians|Timothy|Titus|Philemon|Hebrews|James|Peter|Jude|Revelation)\s+\d{1,3}(?::\d{1,3}(?:-\d{1,3})?)?)\b/i
  );
  const speakerMatch = combined.match(
    /(?:Pastor|Preacher|Speaker|By)\s*[:\-]?\s*([A-Z][a-z]+(?:\s+[A-Z][a-z]+){1,2})/
  );
  return {
    scripture: scriptureMatch ? scriptureMatch[1].trim() : undefined,
    speaker: speakerMatch ? speakerMatch[1].trim() : undefined,
  };
}

function parseIso8601DurationSeconds(iso?: string): number | undefined {
  if (!iso) return undefined;
  const m = iso.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/);
  if (!m) return undefined;
  const h = Number(m[1] || 0);
  const min = Number(m[2] || 0);
  const s = Number(m[3] || 0);
  return h * 3600 + min * 60 + s;
}

/**
 * Fetches recent sermons from a church's YouTube channel.
 * - Uses `system/settings.youtubeApiKey` (YouTube Data API v3) when configured to pull up to 45
 *   full-length sermons with exact video duration filtering (excluding Shorts < 3 min).
 * - Falls back cleanly to YouTube's public XML Atom feed when no API key is configured.
 */
export async function fetchYoutubeSermons(
  channelUrlOrId: string,
  options: { excludeShorts?: boolean; maxItems?: number } = {}
): Promise<{ channelId: string | null; sermons: SiteSermon[] }> {
  const excludeShorts = options.excludeShorts !== false;
  const maxItems = options.maxItems || 40;

  let apiKey = process.env.YOUTUBE_API_KEY?.trim() || '';
  if (!apiKey) {
    try {
      const sysSnap = await getDb().doc('system/settings').get();
      if (sysSnap.exists && sysSnap.data()?.youtubeApiKey) {
        apiKey = String(sysSnap.data()!.youtubeApiKey).trim();
      }
    } catch {
      // Non-fatal
    }
  }

  // Path A: Official YouTube Data API v3 (supports handles, UC IDs, up to 50 videos, exact durations)
  if (apiKey) {
    try {
      const clean = (channelUrlOrId || '').trim();
      const idMatch = clean.match(/\b(UC[A-Za-z0-9_-]{22})\b/);
      const handleMatch = clean.match(/(?:youtube\.com\/|youtu\.be\/)?@([A-Za-z0-9_.-]+)/);
      const queryParam = idMatch
        ? `id=${encodeURIComponent(idMatch[1])}`
        : handleMatch
        ? `forHandle=${encodeURIComponent(`@${handleMatch[1]}`)}`
        : !clean.startsWith('http') && clean
        ? `forHandle=${encodeURIComponent(clean.startsWith('@') ? clean : `@${clean}`)}`
        : '';

      let resolvedChannelId = idMatch ? idMatch[1] : null;
      let uploadsPlaylistId = '';

      if (queryParam) {
        const chResp = await fetch(
          `https://www.googleapis.com/youtube/v3/channels?part=contentDetails,snippet&${queryParam}&key=${encodeURIComponent(apiKey)}`
        );
        if (chResp.ok) {
          const chJson: any = await chResp.json();
          const chItem = chJson?.items?.[0];
          if (chItem) {
            resolvedChannelId = chItem.id || resolvedChannelId;
            uploadsPlaylistId = chItem.contentDetails?.relatedPlaylists?.uploads || '';
          }
        }
      }

      if (!uploadsPlaylistId && !resolvedChannelId) {
        resolvedChannelId = await resolveYoutubeChannelId(channelUrlOrId);
      }
      if (!uploadsPlaylistId && resolvedChannelId && resolvedChannelId.startsWith('UC')) {
        uploadsPlaylistId = `UU${resolvedChannelId.slice(2)}`;
      }

      if (uploadsPlaylistId) {
        const plResp = await fetch(
          `https://www.googleapis.com/youtube/v3/playlistItems?part=snippet,contentDetails&playlistId=${encodeURIComponent(
            uploadsPlaylistId
          )}&maxResults=50&key=${encodeURIComponent(apiKey)}`
        );
        if (plResp.ok) {
          const plJson: any = await plResp.json();
          const rawItems: any[] = Array.isArray(plJson?.items) ? plJson.items : [];
          const videoIds = rawItems
            .map(it => it.contentDetails?.videoId || it.snippet?.resourceId?.videoId)
            .filter(Boolean) as string[];

          const durationMap = new Map<string, number>();
          if (videoIds.length > 0) {
            const vidResp = await fetch(
              `https://www.googleapis.com/youtube/v3/videos?part=contentDetails&id=${encodeURIComponent(
                videoIds.slice(0, 50).join(',')
              )}&key=${encodeURIComponent(apiKey)}`
            );
            if (vidResp.ok) {
              const vidJson: any = await vidResp.json();
              for (const v of vidJson?.items || []) {
                const sec = parseIso8601DurationSeconds(v.contentDetails?.duration);
                if (typeof sec === 'number') durationMap.set(v.id, sec);
              }
            }
          }

          const sermons: SiteSermon[] = [];
          for (const item of rawItems) {
            const videoId = item.contentDetails?.videoId || item.snippet?.resourceId?.videoId;
            const title = String(item.snippet?.title || '').trim();
            if (!videoId || !title || title === 'Deleted video' || title === 'Private video') continue;

            const description = String(item.snippet?.description || '');
            const publishedAt = String(item.snippet?.publishedAt || new Date().toISOString());
            const durationSec = durationMap.get(videoId);
            const isShort =
              /#shorts?\b/i.test(`${title} ${description}`) ||
              (typeof durationSec === 'number' && durationSec > 0 && durationSec < 180);

            if (excludeShorts && isShort) continue;

            const meta = parseSermonMetadataFromText(title, description);
            const thumb =
              item.snippet?.thumbnails?.maxres?.url ||
              item.snippet?.thumbnails?.standard?.url ||
              item.snippet?.thumbnails?.high?.url ||
              `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

            sermons.push({
              id: videoId,
              videoId,
              title,
              slug: slugifySermon(title, publishedAt),
              description: description.slice(0, 600),
              thumbnailUrl: thumb,
              publishedAt,
              speaker: meta.speaker,
              scripture: meta.scripture,
              series: meta.series,
              durationSec,
              isShort,
              youtubeUrl: `https://www.youtube.com/watch?v=${videoId}`,
            });

            if (sermons.length >= maxItems) break;
          }

          if (sermons.length > 0) {
            return { channelId: resolvedChannelId, sermons };
          }
        }
      }
    } catch (err: any) {
      console.warn('[SiteExtractor] YouTube Data API v3 fetch failed, falling back to RSS:', err?.message || err);
    }
  }

  // Path B: Zero-quota YouTube XML Atom RSS fallback
  const channelId = await resolveYoutubeChannelId(channelUrlOrId);
  if (!channelId) return { channelId: null, sermons: [] };

  try {
    const feedUrl = `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(channelId)}`;
    const resp = await safeFetchText(feedUrl, 8000, 1_000_000);
    if (resp.status !== 200 || !resp.body.includes('<entry>')) {
      return { channelId, sermons: [] };
    }

    const entries = resp.body.match(/<entry>[\s\S]*?<\/entry>/gi) || [];
    const sermons: SiteSermon[] = [];

    for (const entry of entries) {
      const videoId = entry.match(/<yt:videoId>([^<]+)<\/yt:videoId>/)?.[1]?.trim();
      const rawTitle = entry.match(/<title>([\s\S]*?)<\/title>/)?.[1]?.trim() || '';
      const publishedAt = entry.match(/<published>([^<]+)<\/published>/)?.[1]?.trim() || new Date().toISOString();
      const description = entry.match(/<media:description>([\s\S]*?)<\/media:description>/)?.[1]?.trim() || '';
      if (!videoId || !rawTitle) continue;

      const title = rawTitle
        .replace(/&amp;/g, '&')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>');

      const isShort = /#shorts?\b/i.test(`${title} ${description}`);
      if (excludeShorts && isShort) continue;

      const meta = parseSermonMetadataFromText(title, description);

      sermons.push({
        id: videoId,
        videoId,
        title,
        slug: slugifySermon(title, publishedAt),
        description: description.slice(0, 600),
        thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
        publishedAt,
        speaker: meta.speaker,
        scripture: meta.scripture,
        series: meta.series,
        isShort,
        youtubeUrl: `https://www.youtube.com/watch?v=${videoId}`,
      });

      if (sermons.length >= maxItems) break;
    }

    return { channelId, sermons };
  } catch (err: any) {
    console.warn('[SiteExtractor] YouTube RSS sermon import failed:', err?.message || err);
    return { channelId, sermons: [] };
  }
}
