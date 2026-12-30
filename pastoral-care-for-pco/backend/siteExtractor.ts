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
import {
  extractYoutubePlaylistId,
  extractYoutubeVideoId,
  slugifyYoutubePlaylist,
  validateExtractedSitePayload,
} from '../shared/siteValidation';
import type {
  ExtractedSitePayload,
  SiteSermon,
  SiteYoutubePlaylist,
} from '../types/siteBuilder';

const EXTRACTION_SYSTEM_PROMPT = `You are a precision church website migration specialist.
Your job is to extract structured church information from crawled website pages and return STRICT JSON matching the requested schema.

CRITICAL ACCURACY RULES:
1. NEVER put the church's name inside the "city" field of "address". For example, if the address is "6821 Lakeview Parkway, Rowlett, TX 75089", then street="6821 Lakeview Parkway", city="Rowlett", state="TX", zip="75089".
2. Preserve authentic church voice, mission copy, doctrinal beliefs, staff names/roles, ministries, service times, next steps, podcast/livestream links, and real image URLs from the provided crawl data. Do NOT invent fake staff names, fake addresses, or fake URLs.
3. For "legacyRedirects", map every discovered non-home path from the old site to the best modern canonical route among: "/", "/visit", "/sermons", "/playlists", "/shorts", "/podcast", "/events", "/ministries", "/groups", "/about", "/staff", "/contact", "/prayer", "/sunday", "/next-steps", "/forms", "/photos", "/give", OR a custom page slug you created in "customPages".
4. For "customPages", extract up to 5 distinctive pages from the crawled site that are NOT already covered by the core routes above (for example: "/kids", "/youth", "/missions", "/baptism", "/preschool", "/school", "/resources", "/our-story"). Each customPage can also suggest native widgets from: "tool_events", "tool_featured_event", "tool_registrations", "tool_groups", "tool_form", "tool_forms_directory", "tool_sermons", "tool_youtube_live", "tool_youtube_featured", "tool_youtube_shorts", "tool_youtube_playlists", "tool_livestream_banner", "tool_podcast", "tool_bulletin", "tool_poll", "tool_assessment", "tool_sermon_notes", "tool_prayer_request", "tool_pledge_campaign", "tool_newsletter", "tool_photo_gallery", "tool_photo_upload", "tool_giving", "tool_custom_html".
5. Output ONLY valid JSON — no markdown code fences or prose.`;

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

  // Deterministic signals detected directly from crawled paths & links
  const pathsJoined = discoveredPaths.join(' ');
  const detectedPrayerPath = /\/(prayer|pray|prayer-request|care)/i.test(pathsJoined);
  const detectedBulletinOrNotesPath = /\/(bulletin|sunday|notes|sermon-notes|study-guide|weekly-guide)/i.test(pathsJoined);
  const detectedServeOrNextStepsPath = /\/(next-?steps?|serve|volunteer|gifts|growth-?track|get-involved|baptism)/i.test(pathsJoined);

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
  "nextSteps": [{ "stepNumber": "01", "title": string, "description": string, "ctaLabel": string, "ctaHref": string }],
  "socialLinks": { "facebook": string, "instagram": string, "youtube": string, "podcast": string, "tiktok": string },
  "givingUrl": string,
  "youtubeChannelUrl": string,
  "featuredYoutubeVideoId": "11-char YouTube video ID if the homepage/welcome section embeds a specific featured welcome or sermon video, else empty",
  "livestreamUrl": "Direct watch-live URL if the church livestreams services (Church Online, BoxCast, YouTube Live, Vimeo Live, etc.)",
  "podcast": { "rssFeedUrl": string, "applePodcastsUrl": string, "spotifyUrl": string },
  "hasPrayerPage": boolean,
  "hasBulletinOrNotesPage": boolean,
  "hasAssessmentOrServePage": boolean,
  "announcementBanner": { "message": "Only if the crawled site has a prominent active top announcement/holiday banner", "ctaLabel": string, "ctaHref": string, "style": "brand" | "info" | "warm" | "urgent" } | null,
  "customPages": [
    {
      "slug": "/example-page",
      "title": "Page Title",
      "navLabel": "Short Nav Label",
      "metaDescription": string,
      "eyebrow": string,
      "heading": string,
      "subheading": string,
      "bodyHtml": "<p>Clean HTML paragraphs preserving the page's real church copy</p>",
      "sourcePath": "/original-crawled-path",
      "imageUrls": string[],
      "suggestedWidgets": ["tool_events" | "tool_form" | "tool_prayer_request" | "..."]
    }
  ],
  "logoUrl": string,
  "heroImageUrls": string[],
  "galleryImageUrls": string[],
  "legacyRedirects": [{ "fromPath": string, "toPath": string }]
}

DISCOVERED SOCIAL LINKS: ${JSON.stringify(crawl.socialLinks)}
DISCOVERED GIVING LINKS: ${JSON.stringify(crawl.givingUrls)}
DISCOVERED PODCAST LINKS: ${JSON.stringify(crawl.podcastLinks || {})}
DISCOVERED LIVESTREAM LINKS: ${JSON.stringify(crawl.livestreamUrls || [])}
DISCOVERED EMBEDDED YOUTUBE VIDEO IDS: ${JSON.stringify(crawl.embeddedYoutubeIds || [])}
DISCOVERED THIRD-PARTY EMBEDS (IFRAMES): ${JSON.stringify(crawl.customEmbeds || [])}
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

    // Fill in any crawl-discovered hints the LLM may have omitted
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
    if (!parsed.livestreamUrl && crawl.livestreamUrls?.[0]) {
      parsed.livestreamUrl = crawl.livestreamUrls[0];
    }
    if (!parsed.featuredYoutubeVideoId && crawl.embeddedYoutubeIds?.[0]) {
      parsed.featuredYoutubeVideoId = crawl.embeddedYoutubeIds[0];
    }
    if (crawl.podcastLinks) {
      parsed.podcast = {
        ...crawl.podcastLinks,
        ...(parsed.podcast && typeof parsed.podcast === 'object' ? parsed.podcast : {}),
      };
    }
    if (detectedPrayerPath && parsed.hasPrayerPage === undefined) {
      parsed.hasPrayerPage = true;
    }
    if (detectedBulletinOrNotesPath && parsed.hasBulletinOrNotesPage === undefined) {
      parsed.hasBulletinOrNotesPage = true;
    }
    if (detectedServeOrNextStepsPath && parsed.hasAssessmentOrServePage === undefined) {
      parsed.hasAssessmentOrServePage = true;
    }
    if ((!Array.isArray(parsed.customEmbeds) || parsed.customEmbeds.length === 0) && crawl.customEmbeds?.length) {
      parsed.customEmbeds = crawl.customEmbeds.slice(0, 5).map(e => ({
        pagePath: e.pagePath,
        label: e.label,
        sourceUrl: e.src,
        html: `<iframe src="${e.src.replace(/"/g, '&quot;')}" style="width:100%;height:520px;border:0" loading="lazy" allowfullscreen></iframe>`,
      }));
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
        featuredYoutubeVideoId: crawl.embeddedYoutubeIds?.[0],
        livestreamUrl: crawl.livestreamUrls?.[0],
        podcast: crawl.podcastLinks,
        hasPrayerPage: detectedPrayerPath,
        hasBulletinOrNotesPage: detectedBulletinOrNotesPath,
        hasAssessmentOrServePage: detectedServeOrNextStepsPath,
        customEmbeds: crawl.customEmbeds?.slice(0, 5).map(e => ({
          pagePath: e.pagePath,
          label: e.label,
          sourceUrl: e.src,
          html: `<iframe src="${e.src.replace(/"/g, '&quot;')}" style="width:100%;height:520px;border:0" loading="lazy" allowfullscreen></iframe>`,
        })),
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
 * Uses a 2.5 MB read ceiling because modern YouTube `@handle` pages exceed 1 MB before
 * emitting `externalId` / `browseId` / `youtube.com/channel/UC...`.
 */
export async function resolveYoutubeChannelId(channelUrlOrHandle: string): Promise<string | null> {
  const trimmed = (channelUrlOrHandle || '').trim();
  if (!trimmed) return null;

  const directMatch = trimmed.match(/\b(UC[A-Za-z0-9_-]{22})\b/);
  if (directMatch) return directMatch[1];

  const handleMatch = trimmed.match(/(?:youtube\.com\/|youtu\.be\/)?@([A-Za-z0-9_.-]+)/);
  const normalizedUrl = handleMatch
    ? `https://www.youtube.com/@${handleMatch[1]}`
    : trimmed.startsWith('http')
    ? trimmed
    : trimmed.startsWith('@')
    ? `https://www.youtube.com/${trimmed}`
    : `https://www.youtube.com/@${trimmed}`;

  try {
    const resp = await safeFetchText(normalizedUrl, 10_000, 2_500_000);
    const idMatch =
      resp.body.match(/"channelId"\s*:\s*"(UC[A-Za-z0-9_-]{22})"/) ||
      resp.body.match(/"externalId"\s*:\s*"(UC[A-Za-z0-9_-]{22})"/) ||
      resp.body.match(/"browseId"\s*:\s*"(UC[A-Za-z0-9_-]{22})"/) ||
      resp.body.match(/youtube\.com\/channel\/(UC[A-Za-z0-9_-]{22})/);
    return idMatch ? idMatch[1] : null;
  } catch (err: any) {
    console.warn('[SiteExtractor] resolveYoutubeChannelId failed:', err?.message || err);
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
  const namePart = `[A-Z][A-Za-z'-]+`;
  const speakerMatch =
    combined.match(
      new RegExp(`(?:Pastor|Preacher|Speaker|By)\\s*[:\\-]?\\s*((?:(?:Dr|Pastor|Bro|Rev)\\.?\\s+)?${namePart}(?:\\s+${namePart}){1,2})`)
    ) ||
    title.match(
      new RegExp(`\\|\\s*((?:(?:Dr|Pastor|Bro|Rev)\\.?\\s+)?${namePart}(?:\\s+${namePart}){1,2})\\s*$`)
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

export const YOUTUBE_API_HEADERS: Record<string, string> = {
  Referer: (process.env.PUBLIC_APP_URL || 'https://pastoralcare.barnabassoftware.com').replace(/\/?$/, '/'),
};

export async function getYoutubeApiKey(): Promise<string> {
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
  return apiKey;
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function parseAtomFeedVideos(
  xmlBody: string,
  options: { playlistId?: string; playlistTitle?: string } = {}
): SiteSermon[] {
  const entries = xmlBody.match(/<entry>[\s\S]*?<\/entry>/gi) || [];
  const videos: SiteSermon[] = [];

  for (const entry of entries) {
    const videoId = entry.match(/<yt:videoId>([^<]+)<\/yt:videoId>/)?.[1]?.trim();
    const rawTitle = entry.match(/<title>([\s\S]*?)<\/title>/)?.[1]?.trim() || '';
    const publishedAt =
      entry.match(/<published>([^<]+)<\/published>/)?.[1]?.trim() || new Date().toISOString();
    const description = decodeXmlEntities(
      entry.match(/<media:description>([\s\S]*?)<\/media:description>/)?.[1]?.trim() || ''
    );
    if (!videoId || !rawTitle) continue;

    const title = decodeXmlEntities(rawTitle);
    const isShort = /#shorts?\b/i.test(`${title} ${description}`);
    const meta = parseSermonMetadataFromText(title, description);

    videos.push({
      id: videoId,
      videoId,
      title,
      slug: slugifySermon(title, publishedAt),
      description: description.slice(0, 600),
      thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      publishedAt,
      speaker: meta.speaker,
      scripture: meta.scripture,
      series: meta.series || options.playlistTitle,
      isShort,
      ...(options.playlistId ? { playlistIds: [options.playlistId] } : {}),
      youtubeUrl: isShort
        ? `https://www.youtube.com/shorts/${videoId}`
        : `https://www.youtube.com/watch?v=${videoId}`,
    });
  }

  return videos;
}

export interface SiteYoutubeChannelSyncResult {
  channelId: string | null;
  sermons: SiteSermon[];
  playlists: SiteYoutubePlaylist[];
  stats: {
    longFormCount: number;
    shortsCount: number;
    playlistCount: number;
  };
}

/**
 * Fetches rich channel YouTube data:
 * - Long-form sermons via `UULF{suffix}` (with `UU{suffix}` fallback) so frequent Shorts never
 *   push recent sermons out of the sync window.
 * - Canonical Shorts via `UUSH{suffix}` (plus duration/hashtag detection).
 * - Public channel Playlists + top items per playlist (up to 20 playlists) so churches can
 *   showcase series grids, tabbed playlist browsers, stacked rows, and dedicated playlist pages.
 * - Falls back cleanly to YouTube's public XML Atom RSS feed when no API key is configured.
 */
export async function fetchYoutubeChannelData(
  channelUrlOrId: string,
  options: {
    maxLongForm?: number;
    maxShorts?: number;
    maxPlaylists?: number;
    maxVideosPerPlaylist?: number;
    priorityPlaylistIds?: string[];
  } = {}
): Promise<SiteYoutubeChannelSyncResult> {
  const maxLongForm = options.maxLongForm || 45;
  const maxShorts = options.maxShorts || 24;
  const maxPlaylists = options.maxPlaylists || 20;
  const maxVideosPerPlaylist = options.maxVideosPerPlaylist || 20;
  const prioritySet = new Set(options.priorityPlaylistIds || []);

  const apiKey = await getYoutubeApiKey();

  // Path A: Official YouTube Data API v3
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
          `https://www.googleapis.com/youtube/v3/channels?part=contentDetails,snippet&${queryParam}&key=${encodeURIComponent(
            apiKey
          )}`,
          { headers: YOUTUBE_API_HEADERS }
        );
        if (chResp.ok) {
          const chJson: any = await chResp.json();
          const chItem = chJson?.items?.[0];
          if (chItem) {
            resolvedChannelId = chItem.id || resolvedChannelId;
            uploadsPlaylistId = chItem.contentDetails?.relatedPlaylists?.uploads || '';
          }
        } else {
          const errText = await chResp.text().catch(() => '');
          console.warn(
            `[SiteExtractor] YouTube channels.list failed (HTTP ${chResp.status}): ${errText.slice(0, 220)}`
          );
        }
      }

      if (!uploadsPlaylistId && !resolvedChannelId) {
        resolvedChannelId = await resolveYoutubeChannelId(channelUrlOrId);
      }
      if (!uploadsPlaylistId && resolvedChannelId && resolvedChannelId.startsWith('UC')) {
        uploadsPlaylistId = `UU${resolvedChannelId.slice(2)}`;
      }

      const fetchPlaylistItemsApi = async (playlistId: string, maxResults: number): Promise<any[]> => {
        if (!playlistId) return [];
        try {
          const resp = await fetch(
            `https://www.googleapis.com/youtube/v3/playlistItems?part=snippet,contentDetails&playlistId=${encodeURIComponent(
              playlistId
            )}&maxResults=${Math.min(50, Math.max(1, maxResults))}&key=${encodeURIComponent(apiKey)}`,
            { headers: YOUTUBE_API_HEADERS }
          );
          if (!resp.ok) return [];
          const data: any = await resp.json();
          return Array.isArray(data?.items) ? data.items : [];
        } catch {
          return [];
        }
      };

      const fetchPlaylistsApi = async (channelId: string): Promise<any[]> => {
        if (!channelId) return [];
        try {
          const resp = await fetch(
            `https://www.googleapis.com/youtube/v3/playlists?part=snippet,contentDetails,status&channelId=${encodeURIComponent(
              channelId
            )}&maxResults=50&key=${encodeURIComponent(apiKey)}`,
            { headers: YOUTUBE_API_HEADERS }
          );
          if (!resp.ok) return [];
          const data: any = await resp.json();
          return Array.isArray(data?.items) ? data.items : [];
        } catch {
          return [];
        }
      };

      if (resolvedChannelId || uploadsPlaylistId) {
        const suffix = resolvedChannelId?.startsWith('UC') ? resolvedChannelId.slice(2) : '';
        const longFormListId = suffix ? `UULF${suffix}` : '';
        const livestreamsListId = suffix ? `UULV${suffix}` : '';
        const shortsListId = suffix ? `UUSH${suffix}` : '';

        // Fetch livestreams (UULV), long-form uploads (UULF), all uploads (UU), Shorts (UUSH),
        // and public playlists in parallel so livestreamed Sunday sermons are never missed.
        const [livestreamsRaw, longFormRaw, allUploadsRaw, shortsRaw, rawPlaylists] = await Promise.all([
          livestreamsListId ? fetchPlaylistItemsApi(livestreamsListId, Math.min(50, maxLongForm)) : Promise.resolve([]),
          longFormListId ? fetchPlaylistItemsApi(longFormListId, Math.min(50, maxLongForm)) : Promise.resolve([]),
          uploadsPlaylistId ? fetchPlaylistItemsApi(uploadsPlaylistId, Math.min(50, maxLongForm)) : Promise.resolve([]),
          shortsListId ? fetchPlaylistItemsApi(shortsListId, Math.min(50, maxShorts)) : Promise.resolve([]),
          resolvedChannelId ? fetchPlaylistsApi(resolvedChannelId) : Promise.resolve([]),
        ]);

        const canonicalShortIds = new Set<string>();
        for (const item of shortsRaw) {
          const vid = item.contentDetails?.videoId || item.snippet?.resourceId?.videoId;
          if (vid) canonicalShortIds.add(vid);
        }
        const canonicalLivestreamIds = new Set<string>();
        for (const item of livestreamsRaw) {
          const vid = item.contentDetails?.videoId || item.snippet?.resourceId?.videoId;
          if (vid) canonicalLivestreamIds.add(vid);
        }

        // Filter & prioritize public playlists with at least 1 video
        const eligiblePlaylists = rawPlaylists
          .filter(pl => {
            const privacy = pl.status?.privacyStatus;
            const count = Number(pl.contentDetails?.itemCount || 0);
            const title = String(pl.snippet?.title || '').trim();
            return (!privacy || privacy === 'public') && count > 0 && Boolean(title);
          })
          .sort((a, b) => {
            const aPri = prioritySet.has(a.id) ? 1 : 0;
            const bPri = prioritySet.has(b.id) ? 1 : 0;
            if (aPri !== bPri) return bPri - aPri;
            return String(b.snippet?.publishedAt || '').localeCompare(String(a.snippet?.publishedAt || ''));
          })
          .slice(0, maxPlaylists);

        // Fetch items for playlists in small batches of 5 to avoid bursts
        const playlistItemsById = new Map<string, any[]>();
        for (let i = 0; i < eligiblePlaylists.length; i += 5) {
          const slice = eligiblePlaylists.slice(i, i + 5);
          const results = await Promise.all(
            slice.map(async pl => ({
              playlistId: String(pl.id),
              items: await fetchPlaylistItemsApi(String(pl.id), maxVideosPerPlaylist),
            }))
          );
          for (const r of results) {
            playlistItemsById.set(r.playlistId, r.items);
          }
        }

        // Build unified video map (preserving playlist memberships)
        type RawVideoAcc = {
          videoId: string;
          title: string;
          description: string;
          publishedAt: string;
          thumbnailUrl: string;
          playlistIds: Set<string>;
          firstPlaylistTitle?: string;
        };
        const videoMap = new Map<string, RawVideoAcc>();

        const ingestRawItem = (item: any, playlistMeta?: { id: string; title: string }) => {
          const videoId = String(item.contentDetails?.videoId || item.snippet?.resourceId?.videoId || '').trim();
          const title = String(item.snippet?.title || '').trim();
          if (!videoId || !title || title === 'Deleted video' || title === 'Private video') return;

          const existing = videoMap.get(videoId);
          if (existing) {
            if (playlistMeta) {
              existing.playlistIds.add(playlistMeta.id);
              if (!existing.firstPlaylistTitle) existing.firstPlaylistTitle = playlistMeta.title;
            }
            return;
          }

          const description = String(item.snippet?.description || '');
          const publishedAt = String(
            item.contentDetails?.videoPublishedAt || item.snippet?.publishedAt || new Date().toISOString()
          );
          const thumb =
            item.snippet?.thumbnails?.maxres?.url ||
            item.snippet?.thumbnails?.standard?.url ||
            item.snippet?.thumbnails?.high?.url ||
            item.snippet?.thumbnails?.medium?.url ||
            `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

          const playlistIds = new Set<string>();
          if (playlistMeta) playlistIds.add(playlistMeta.id);

          videoMap.set(videoId, {
            videoId,
            title,
            description,
            publishedAt,
            thumbnailUrl: thumb,
            playlistIds,
            firstPlaylistTitle: playlistMeta?.title,
          });
        };

        for (const item of livestreamsRaw) ingestRawItem(item);
        for (const item of longFormRaw) ingestRawItem(item);
        for (const item of allUploadsRaw) ingestRawItem(item);
        for (const item of shortsRaw) ingestRawItem(item);

        // Build playlists list and ingest playlist videos
        const usedSlugs = new Set<string>();
        const playlists: SiteYoutubePlaylist[] = [];
        for (const pl of eligiblePlaylists) {
          const playlistId = String(pl.id);
          const title = String(pl.snippet?.title || '').trim();
          const plItems = playlistItemsById.get(playlistId) || [];
          const videoIds: string[] = [];

          for (const item of plItems) {
            const vid = String(item.contentDetails?.videoId || item.snippet?.resourceId?.videoId || '').trim();
            const vTitle = String(item.snippet?.title || '').trim();
            if (!vid || !vTitle || vTitle === 'Deleted video' || vTitle === 'Private video') continue;
            if (!videoIds.includes(vid)) videoIds.push(vid);
            ingestRawItem(item, { id: playlistId, title });
          }

          if (videoIds.length === 0) continue;

          let slug = slugifyYoutubePlaylist(title, playlistId);
          if (usedSlugs.has(slug)) {
            slug = `${slug}-${playlistId.slice(-4).toLowerCase()}`;
          }
          usedSlugs.add(slug);

          const thumb =
            pl.snippet?.thumbnails?.maxres?.url ||
            pl.snippet?.thumbnails?.standard?.url ||
            pl.snippet?.thumbnails?.high?.url ||
            pl.snippet?.thumbnails?.medium?.url ||
            videoMap.get(videoIds[0])?.thumbnailUrl ||
            `https://i.ytimg.com/vi/${videoIds[0]}/hqdefault.jpg`;

          playlists.push({
            id: playlistId,
            playlistId,
            title,
            slug,
            description: String(pl.snippet?.description || '').trim().slice(0, 400) || undefined,
            thumbnailUrl: thumb,
            itemCount: Number(pl.contentDetails?.itemCount || videoIds.length),
            publishedAt: String(pl.snippet?.publishedAt || '') || undefined,
            youtubeUrl: `https://www.youtube.com/playlist?list=${encodeURIComponent(playlistId)}`,
            videoIds,
          });
        }

        // Batch-fetch video details (duration, livestream flag, views) in chunks of 50
        const allVideoIds = Array.from(videoMap.keys());
        const durationMap = new Map<string, number>();
        const livestreamSet = new Set<string>();
        const viewCountMap = new Map<string, number>();

        for (let i = 0; i < allVideoIds.length; i += 50) {
          const chunk = allVideoIds.slice(i, i + 50);
          try {
            const vidResp = await fetch(
              `https://www.googleapis.com/youtube/v3/videos?part=contentDetails,liveStreamingDetails,statistics&id=${encodeURIComponent(
                chunk.join(',')
              )}&key=${encodeURIComponent(apiKey)}`,
              { headers: YOUTUBE_API_HEADERS }
            );
            if (vidResp.ok) {
              const vidJson: any = await vidResp.json();
              for (const v of vidJson?.items || []) {
                const sec = parseIso8601DurationSeconds(v.contentDetails?.duration);
                if (typeof sec === 'number') durationMap.set(v.id, sec);
                if (v.liveStreamingDetails) livestreamSet.add(v.id);
                const vc = Number(v.statistics?.viewCount);
                if (Number.isFinite(vc) && vc >= 0) viewCountMap.set(v.id, vc);
              }
            }
          } catch {
            // Non-fatal
          }
        }

        const sermons: SiteSermon[] = [];
        let longFormCount = 0;
        let shortsCount = 0;

        for (const acc of videoMap.values()) {
          const durationSec = durationMap.get(acc.videoId);
          const isLivestream = canonicalLivestreamIds.has(acc.videoId) || livestreamSet.has(acc.videoId);
          const isShort =
            canonicalShortIds.has(acc.videoId) ||
            (!isLivestream &&
              (/#shorts?\b/i.test(`${acc.title} ${acc.description}`) ||
                (typeof durationSec === 'number' && durationSec > 0 && durationSec <= 180)));

          if (isShort) shortsCount += 1;
          else longFormCount += 1;

          const meta = parseSermonMetadataFromText(acc.title, acc.description);
          const plIds = Array.from(acc.playlistIds);

          sermons.push({
            id: acc.videoId,
            videoId: acc.videoId,
            title: acc.title,
            slug: slugifySermon(acc.title, acc.publishedAt),
            description: acc.description.slice(0, 600),
            thumbnailUrl: acc.thumbnailUrl,
            publishedAt: acc.publishedAt,
            speaker: meta.speaker,
            scripture: meta.scripture,
            series: meta.series || acc.firstPlaylistTitle,
            durationSec,
            isShort,
            ...(isLivestream ? { isLivestream: true } : {}),
            ...(plIds.length > 0 ? { playlistIds: plIds } : {}),
            ...(viewCountMap.has(acc.videoId) ? { viewCount: viewCountMap.get(acc.videoId) } : {}),
            youtubeUrl: isShort
              ? `https://www.youtube.com/shorts/${acc.videoId}`
              : `https://www.youtube.com/watch?v=${acc.videoId}`,
          });
        }

        sermons.sort((a, b) => String(b.publishedAt || '').localeCompare(String(a.publishedAt || '')));

        if (sermons.length > 0 || playlists.length > 0) {
          return {
            channelId: resolvedChannelId,
            sermons,
            playlists,
            stats: {
              longFormCount,
              shortsCount,
              playlistCount: playlists.length,
            },
          };
        }
      }
    } catch (err: any) {
      console.warn('[SiteExtractor] YouTube Data API v3 sync failed, falling back to RSS:', err?.message || err);
    }
  }

  // Path B: Zero-quota YouTube Public Atom RSS + Channel Playlists Discovery
  // Pulls Livestreams (UULV), Long-form Uploads (UULF), Shorts (UUSH), All Uploads,
  // and discovers public channel playlists from `/channel/{id}/playlists` + playlist RSS feeds.
  const channelId = await resolveYoutubeChannelId(channelUrlOrId);
  if (!channelId) {
    return {
      channelId: null,
      sermons: [],
      playlists: [],
      stats: { longFormCount: 0, shortsCount: 0, playlistCount: 0 },
    };
  }

  try {
    const suffix = channelId.startsWith('UC') ? channelId.slice(2) : '';
    const fetchAtomSafely = async (
      url: string,
      opts: { playlistId?: string; playlistTitle?: string } = {}
    ): Promise<{ title?: string; videos: SiteSermon[] }> => {
      try {
        const resp = await safeFetchText(url, 8000, 1_200_000);
        if (resp.status !== 200 || !resp.body.includes('<entry>')) return { videos: [] };
        const feedTitle = decodeXmlEntities(
          resp.body.match(/<feed[\s\S]*?<title>([\s\S]*?)<\/title>/i)?.[1]?.trim() || ''
        );
        return {
          title: feedTitle || undefined,
          videos: parseAtomFeedVideos(resp.body, {
            playlistId: opts.playlistId,
            // Only populate `series` from real user playlists (never system feeds like "Live streams" / "Videos")
            playlistTitle: opts.playlistId ? opts.playlistTitle || feedTitle || undefined : undefined,
          }),
        };
      } catch {
        return { videos: [] };
      }
    };

    const discoverPublicPlaylistIds = async (): Promise<string[]> => {
      try {
        const plPage = await safeFetchText(
          `https://www.youtube.com/channel/${encodeURIComponent(channelId)}/playlists`,
          10_000,
          2_500_000
        );
        if (plPage.status !== 200) return [];
        const matches = [...plPage.body.matchAll(/"playlistId"\s*:\s*"(PL[A-Za-z0-9_-]{10,64})"/g)].map(m => m[1]);
        const unique = Array.from(new Set(matches));
        // Put prioritized (already-enabled) playlist IDs first
        unique.sort((a, b) => Number(prioritySet.has(b)) - Number(prioritySet.has(a)));
        return unique.slice(0, maxPlaylists);
      } catch {
        return [];
      }
    };

    const [uulvRes, uulfRes, uushRes, channelRes, discoveredPlIds] = await Promise.all([
      suffix
        ? fetchAtomSafely(`https://www.youtube.com/feeds/videos.xml?playlist_id=UULV${encodeURIComponent(suffix)}`)
        : Promise.resolve({ videos: [] }),
      suffix
        ? fetchAtomSafely(`https://www.youtube.com/feeds/videos.xml?playlist_id=UULF${encodeURIComponent(suffix)}`)
        : Promise.resolve({ videos: [] }),
      suffix
        ? fetchAtomSafely(`https://www.youtube.com/feeds/videos.xml?playlist_id=UUSH${encodeURIComponent(suffix)}`)
        : Promise.resolve({ videos: [] }),
      fetchAtomSafely(`https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(channelId)}`),
      discoverPublicPlaylistIds(),
    ]);

    const shortIdSet = new Set(uushRes.videos.map(v => v.videoId));
    const liveIdSet = new Set(uulvRes.videos.map(v => v.videoId));
    const videoMap = new Map<string, SiteSermon>();

    const mergeVideo = (v: SiteSermon, flags?: { isShort?: boolean; isLivestream?: boolean; playlistId?: string; playlistTitle?: string }) => {
      const existing = videoMap.get(v.videoId);
      const isLivestream = Boolean(flags?.isLivestream || liveIdSet.has(v.videoId) || existing?.isLivestream);
      const isShort =
        flags?.isShort === true ||
        shortIdSet.has(v.videoId) ||
        (!isLivestream && Boolean(v.isShort || existing?.isShort));
      const mergedPlaylistIds = Array.from(
        new Set([...(existing?.playlistIds || []), ...(v.playlistIds || []), ...(flags?.playlistId ? [flags.playlistId] : [])])
      );

      videoMap.set(v.videoId, {
        ...(existing || v),
        series: existing?.series || v.series || flags?.playlistTitle,
        isShort,
        ...(isLivestream ? { isLivestream: true } : {}),
        ...(mergedPlaylistIds.length > 0 ? { playlistIds: mergedPlaylistIds } : {}),
        youtubeUrl: isShort
          ? `https://www.youtube.com/shorts/${v.videoId}`
          : `https://www.youtube.com/watch?v=${v.videoId}`,
      });
    };

    for (const v of uulvRes.videos) mergeVideo(v, { isLivestream: true, isShort: false });
    for (const v of uulfRes.videos) mergeVideo(v, { isShort: false });
    for (const v of channelRes.videos) mergeVideo(v);
    for (const v of uushRes.videos) mergeVideo(v, { isShort: true });

    // Fetch public playlist Atom feeds in batches of 5
    const playlists: SiteYoutubePlaylist[] = [];
    const usedSlugs = new Set<string>();
    for (let i = 0; i < discoveredPlIds.length; i += 5) {
      const batchIds = discoveredPlIds.slice(i, i + 5);
      const results = await Promise.all(
        batchIds.map(async plId => {
          const feed = await fetchAtomSafely(
            `https://www.youtube.com/feeds/videos.xml?playlist_id=${encodeURIComponent(plId)}`,
            { playlistId: plId }
          );
          return { plId, feed };
        })
      );
      for (const { plId, feed } of results) {
        if (!feed.videos.length) continue;
        const title = feed.title || 'YouTube Playlist';
        let slug = slugifyYoutubePlaylist(title, plId);
        if (usedSlugs.has(slug)) slug = `${slug}-${plId.slice(-4).toLowerCase()}`;
        usedSlugs.add(slug);

        const videoIds: string[] = [];
        for (const v of feed.videos) {
          if (!videoIds.includes(v.videoId)) videoIds.push(v.videoId);
          mergeVideo(v, { playlistId: plId, playlistTitle: title });
        }

        playlists.push({
          id: plId,
          playlistId: plId,
          title,
          slug,
          thumbnailUrl: feed.videos[0]?.thumbnailUrl,
          itemCount: videoIds.length,
          publishedAt: feed.videos[0]?.publishedAt,
          youtubeUrl: `https://www.youtube.com/playlist?list=${encodeURIComponent(plId)}`,
          videoIds,
        });
      }
    }

    const sermons = Array.from(videoMap.values()).sort((a, b) =>
      String(b.publishedAt || '').localeCompare(String(a.publishedAt || ''))
    );
    const shortsCount = sermons.filter(s => s.isShort).length;

    return {
      channelId,
      sermons,
      playlists,
      stats: {
        longFormCount: sermons.length - shortsCount,
        shortsCount,
        playlistCount: playlists.length,
      },
    };
  } catch (err: any) {
    console.warn('[SiteExtractor] YouTube RSS sermon import failed:', err?.message || err);
    return {
      channelId,
      sermons: [],
      playlists: [],
      stats: { longFormCount: 0, shortsCount: 0, playlistCount: 0 },
    };
  }
}

/**
 * Resolves a single YouTube video URL or ID (for Highlighted / Pinned Sermon blocks).
 * Uses YouTube Data API v3 when configured and falls back to YouTube's public oEmbed API.
 */
export async function fetchSingleYoutubeVideo(videoUrlOrId: string): Promise<SiteSermon | null> {
  const videoId = extractYoutubeVideoId(videoUrlOrId);
  if (!videoId) return null;

  const apiKey = await getYoutubeApiKey();
  if (apiKey) {
    try {
      const resp = await fetch(
        `https://www.googleapis.com/youtube/v3/videos?part=snippet,contentDetails,liveStreamingDetails,statistics&id=${encodeURIComponent(
          videoId
        )}&key=${encodeURIComponent(apiKey)}`,
        { headers: YOUTUBE_API_HEADERS }
      );
      if (resp.ok) {
        const json: any = await resp.json();
        const v = json?.items?.[0];
        if (v) {
          const title = String(v.snippet?.title || 'Featured Message').trim();
          const description = String(v.snippet?.description || '');
          const publishedAt = String(v.snippet?.publishedAt || new Date().toISOString());
          const durationSec = parseIso8601DurationSeconds(v.contentDetails?.duration);
          const isLivestream = Boolean(v.liveStreamingDetails);
          const isShort =
            /#shorts?\b/i.test(`${title} ${description}`) ||
            (!isLivestream && typeof durationSec === 'number' && durationSec > 0 && durationSec <= 180);
          const meta = parseSermonMetadataFromText(title, description);
          const thumb =
            v.snippet?.thumbnails?.maxres?.url ||
            v.snippet?.thumbnails?.standard?.url ||
            v.snippet?.thumbnails?.high?.url ||
            `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

          return {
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
            ...(isLivestream ? { isLivestream: true } : {}),
            youtubeUrl: isShort
              ? `https://www.youtube.com/shorts/${videoId}`
              : `https://www.youtube.com/watch?v=${videoId}`,
          };
        }
      }
    } catch {
      // Fallback to oEmbed below
    }
  }

  // Fallback: public oEmbed endpoint (no API key needed)
  try {
    const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(
      `https://www.youtube.com/watch?v=${videoId}`
    )}&format=json`;
    const resp = await safeFetchText(oembedUrl, 6000, 100_000);
    if (resp.status === 200) {
      const data = JSON.parse(resp.body);
      const title = String(data?.title || 'Featured Message').trim();
      const publishedAt = new Date().toISOString();
      return {
        id: videoId,
        videoId,
        title,
        slug: slugifySermon(title, publishedAt),
        thumbnailUrl: String(data?.thumbnail_url || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`),
        publishedAt,
        isShort: /#shorts?\b/i.test(title),
        youtubeUrl: `https://www.youtube.com/watch?v=${videoId}`,
      };
    }
  } catch {
    // Minimal deterministic fallback so valid videoId still works
  }

  const now = new Date().toISOString();
  return {
    id: videoId,
    videoId,
    title: 'Featured Video',
    slug: slugifySermon('featured-video', now),
    thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    publishedAt: now,
    isShort: false,
    youtubeUrl: `https://www.youtube.com/watch?v=${videoId}`,
  };
}

/**
 * Imports a single YouTube playlist by URL or ID (supports API key AND zero-key Atom RSS fallback).
 */
export async function fetchYoutubePlaylistByUrl(
  playlistUrlOrId: string
): Promise<{ playlist: SiteYoutubePlaylist; videos: SiteSermon[] } | null> {
  const playlistId = extractYoutubePlaylistId(playlistUrlOrId);
  if (!playlistId) return null;

  const apiKey = await getYoutubeApiKey();
  if (apiKey) {
    try {
      const [metaResp, itemsResp] = await Promise.all([
        fetch(
          `https://www.googleapis.com/youtube/v3/playlists?part=snippet,contentDetails&id=${encodeURIComponent(
            playlistId
          )}&key=${encodeURIComponent(apiKey)}`,
          { headers: YOUTUBE_API_HEADERS }
        ),
        fetch(
          `https://www.googleapis.com/youtube/v3/playlistItems?part=snippet,contentDetails&playlistId=${encodeURIComponent(
            playlistId
          )}&maxResults=30&key=${encodeURIComponent(apiKey)}`,
          { headers: YOUTUBE_API_HEADERS }
        ),
      ]);

      if (metaResp.ok && itemsResp.ok) {
        const metaJson: any = await metaResp.json();
        const itemsJson: any = await itemsResp.json();
        const pl = metaJson?.items?.[0];
        const rawItems: any[] = Array.isArray(itemsJson?.items) ? itemsJson.items : [];
        if (pl && rawItems.length > 0) {
          const title = String(pl.snippet?.title || 'YouTube Playlist').trim();
          const videoIds: string[] = [];
          const videos: SiteSermon[] = [];

          for (const item of rawItems) {
            const vid = String(item.contentDetails?.videoId || item.snippet?.resourceId?.videoId || '').trim();
            const vTitle = String(item.snippet?.title || '').trim();
            if (!vid || !vTitle || vTitle === 'Deleted video' || vTitle === 'Private video') continue;
            if (videoIds.includes(vid)) continue;
            videoIds.push(vid);

            const description = String(item.snippet?.description || '');
            const publishedAt = String(
              item.contentDetails?.videoPublishedAt || item.snippet?.publishedAt || new Date().toISOString()
            );
            const isShort = /#shorts?\b/i.test(`${vTitle} ${description}`);
            const meta = parseSermonMetadataFromText(vTitle, description);
            const thumb =
              item.snippet?.thumbnails?.maxres?.url ||
              item.snippet?.thumbnails?.standard?.url ||
              item.snippet?.thumbnails?.high?.url ||
              `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`;

            videos.push({
              id: vid,
              videoId: vid,
              title: vTitle,
              slug: slugifySermon(vTitle, publishedAt),
              description: description.slice(0, 600),
              thumbnailUrl: thumb,
              publishedAt,
              speaker: meta.speaker,
              scripture: meta.scripture,
              series: meta.series || title,
              isShort,
              playlistIds: [playlistId],
              youtubeUrl: `https://www.youtube.com/watch?v=${vid}`,
            });
          }

          const thumb =
            pl.snippet?.thumbnails?.maxres?.url ||
            pl.snippet?.thumbnails?.standard?.url ||
            pl.snippet?.thumbnails?.high?.url ||
            videos[0]?.thumbnailUrl;

          return {
            playlist: {
              id: playlistId,
              playlistId,
              title,
              slug: slugifyYoutubePlaylist(title, playlistId),
              description: String(pl.snippet?.description || '').trim().slice(0, 400) || undefined,
              thumbnailUrl: thumb,
              itemCount: Number(pl.contentDetails?.itemCount || videos.length),
              publishedAt: String(pl.snippet?.publishedAt || '') || undefined,
              youtubeUrl: `https://www.youtube.com/playlist?list=${encodeURIComponent(playlistId)}`,
              videoIds,
            },
            videos,
          };
        }
      }
    } catch {
      // Fall through to RSS
    }
  }

  // Zero-key Atom RSS playlist fallback
  try {
    const feedUrl = `https://www.youtube.com/feeds/videos.xml?playlist_id=${encodeURIComponent(playlistId)}`;
    const resp = await safeFetchText(feedUrl, 8000, 1_000_000);
    if (resp.status !== 200 || !resp.body.includes('<entry>')) return null;

    const feedTitle = decodeXmlEntities(
      resp.body.match(/<feed[\s\S]*?<title>([\s\S]*?)<\/title>/i)?.[1]?.trim() || 'YouTube Playlist'
    );
    const videos = parseAtomFeedVideos(resp.body, { playlistId, playlistTitle: feedTitle });
    if (videos.length === 0) return null;

    return {
      playlist: {
        id: playlistId,
        playlistId,
        title: feedTitle,
        slug: slugifyYoutubePlaylist(feedTitle, playlistId),
        thumbnailUrl: videos[0].thumbnailUrl,
        itemCount: videos.length,
        publishedAt: videos[0].publishedAt,
        youtubeUrl: `https://www.youtube.com/playlist?list=${encodeURIComponent(playlistId)}`,
        videoIds: videos.map(v => v.videoId),
      },
      videos,
    };
  } catch {
    return null;
  }
}

/**
 * Backward-compatible wrapper returning recent sermons from a YouTube channel.
 */
export async function fetchYoutubeSermons(
  channelUrlOrId: string,
  options: { excludeShorts?: boolean; maxItems?: number } = {}
): Promise<{ channelId: string | null; sermons: SiteSermon[] }> {
  const excludeShorts = options.excludeShorts !== false;
  const maxItems = options.maxItems || 40;
  const res = await fetchYoutubeChannelData(channelUrlOrId, { maxLongForm: maxItems });
  const filtered = excludeShorts ? res.sermons.filter(s => !s.isShort) : res.sermons;
  return {
    channelId: res.channelId,
    sermons: filtered.slice(0, maxItems),
  };
}
