/**
 * Quota-Safe YouTube Live Stream Detection for Barnabas Website Studio & `church-sites`.
 *
 * Uses a two-layer strategy so Sunday-morning church websites stay fast, accurate, and
 * resilient without blowing through YouTube Data API daily quota:
 *
 * 1. Primary (0 API quota units, real-time):
 *    Fetches YouTube's permanent live endpoint `https://www.youtube.com/channel/{UC...}/live`
 *    and inspects `ytInitialPlayerResponse` + `<link rel="canonical">` to distinguish
 *    actively live broadcasts (`isLiveNow === true`), scheduled/upcoming broadcasts,
 *    clean offline channel responses, and blocked/consent interstitials.
 *
 * 2. Fallback (2-3 API quota units — 50x cheaper than `search.list`'s 100 units):
 *    If the `/live` HTML probe is blocked (e.g. consent wall / HTTP 429 / timeout) or
 *    unparseable, falls back to official YouTube Data API v3 `playlistItems.list` on
 *    `UULV{suffix}` (Live streams) and `UU{suffix}` (Uploads) + `videos.list`
 *    (`part=snippet,liveStreamingDetails`) with referrer headers.
 */
import { sanitizeYoutubeChannelInput } from '../shared/siteToolHelpers';
import type { SiteYoutubeLiveStatus } from '../types/siteBuilder';
import { getYoutubeApiKey, resolveYoutubeChannelId, YOUTUBE_API_HEADERS } from './siteExtractor';

const YOUTUBE_VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const YOUTUBE_CHANNEL_ID_RE = /^UC[A-Za-z0-9_-]{22}$/;

const LIVE_PAGE_HEADERS: Record<string, string> = {
  'User-Agent':
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Accept-Language': 'en-US,en;q=0.9',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  Cookie: 'SOCS=CAI; CONSENT=YES+cb.20210328-17-p0.en+FX+667',
};

export interface ParsedYoutubeLivePage {
  state: 'live' | 'upcoming' | 'offline' | 'indeterminate';
  videoId?: string;
  title?: string;
  thumbnailUrl?: string;
  startedAt?: string | null;
  scheduledStartTime?: string | null;
  concurrentViewers?: number | null;
}

/**
 * Extracts a balanced JSON object starting after a marker like `ytInitialPlayerResponse =`.
 */
export function extractBalancedJsonAfter(source: string, markerRegex: RegExp): any | null {
  const m = markerRegex.exec(source);
  if (!m) return null;
  const startIdx = source.indexOf('{', m.index + m[0].length - 1);
  if (startIdx < 0) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;
  const maxScan = Math.min(source.length, startIdx + 1_200_000);

  for (let i = startIdx; i < maxScan; i++) {
    const ch = source[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        const candidate = source.slice(startIdx, i + 1);
        try {
          return JSON.parse(candidate);
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

function pickBestThumbnail(thumbnails: any, videoId?: string): string | undefined {
  if (Array.isArray(thumbnails) && thumbnails.length > 0) {
    const sorted = [...thumbnails]
      .filter(t => t && typeof t.url === 'string' && /^https?:\/\//i.test(t.url))
      .sort((a, b) => Number(b.width || 0) - Number(a.width || 0));
    if (sorted[0]?.url) return sorted[0].url;
  } else if (thumbnails && typeof thumbnails === 'object') {
    const cand =
      thumbnails.maxres?.url ||
      thumbnails.standard?.url ||
      thumbnails.high?.url ||
      thumbnails.medium?.url ||
      thumbnails.default?.url;
    if (typeof cand === 'string' && /^https?:\/\//i.test(cand)) return cand;
  }
  return videoId && YOUTUBE_VIDEO_ID_RE.test(videoId)
    ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`
    : undefined;
}

function parsePositiveInt(val: any): number | null {
  if (val === undefined || val === null || val === '') return null;
  const n = Number(String(val).replace(/,/g, ''));
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : null;
}

/**
 * Pure parser for HTML returned by `https://www.youtube.com/channel/{UC...}/live`.
 * Distinguishes active live broadcasts, scheduled/upcoming broadcasts, clean offline
 * channel pages, and consent/bot-interstitial responses (`indeterminate`).
 */
export function parseYoutubeLivePageHtml(html: string): ParsedYoutubeLivePage {
  if (!html || html.length < 200) {
    return { state: 'indeterminate' };
  }

  // Detect EU/datacenter consent wall or bot challenge interstitials
  if (
    /consent\.youtube\.com|Before you continue to YouTube|Our systems have detected unusual traffic/i.test(
      html.slice(0, 60_000)
    ) &&
    !/ytInitialPlayerResponse|ytInitialData/.test(html)
  ) {
    return { state: 'indeterminate' };
  }

  const canonicalMatch =
    html.match(/<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)["']/i) ||
    html.match(/<link[^>]+href=["']([^"']+)["'][^>]+rel=["']canonical["']/i);
  const canonicalUrl = canonicalMatch?.[1] || '';
  const canonicalVideoId = canonicalUrl.match(/[?&]v=([A-Za-z0-9_-]{11})\b/)?.[1] || '';

  const player = extractBalancedJsonAfter(
    html,
    /(?:var\s+)?ytInitialPlayerResponse\s*=\s*\{/
  );

  if (player && typeof player === 'object') {
    const vd = player.videoDetails || {};
    const micro = player.microformat?.playerMicroformatRenderer || {};
    const lbd = micro.liveBroadcastDetails || {};
    const playability = player.playabilityStatus || {};

    const videoId = String(vd.videoId || canonicalVideoId || '').trim();
    const title = String(vd.title || micro.title?.simpleText || '').trim();
    const thumbnailUrl = pickBestThumbnail(
      vd.thumbnail?.thumbnails || micro.thumbnail?.thumbnails,
      videoId
    );
    const playStatus = String(playability.status || '').toUpperCase();
    const isEnded = Boolean(lbd.endTimestamp);
    const isLiveNowFlag = lbd.isLiveNow === true;
    const isLiveVideoDetails = vd.isLive === true && !vd.isUpcoming && !isEnded;
    const isPlayable = !playStatus || playStatus === 'OK';

    if (
      YOUTUBE_VIDEO_ID_RE.test(videoId) &&
      !isEnded &&
      (isLiveNowFlag || (isLiveVideoDetails && isPlayable))
    ) {
      return {
        state: 'live',
        videoId,
        title: title || 'Live Worship Service',
        thumbnailUrl,
        startedAt: typeof lbd.startTimestamp === 'string' ? lbd.startTimestamp : null,
        concurrentViewers: parsePositiveInt(vd.viewCount),
      };
    }

    const isUpcoming =
      Boolean(vd.isUpcoming) ||
      playStatus === 'LIVE_STREAM_OFFLINE' ||
      (Boolean(lbd.startTimestamp) && !isLiveNowFlag && !isEnded && Boolean(vd.isLiveContent));

    if (YOUTUBE_VIDEO_ID_RE.test(videoId) && isUpcoming) {
      return {
        state: 'upcoming',
        videoId,
        title: title || 'Upcoming Live Broadcast',
        thumbnailUrl,
        scheduledStartTime:
          typeof lbd.startTimestamp === 'string' ? lbd.startTimestamp : null,
      };
    }

    // Valid YouTube player response (e.g. finished VOD replay) — definitely not live right now
    return { state: 'offline' };
  }

  // No player response — if this is a clean YouTube channel page (offline redirect), return offline
  if (
    /ytInitialData\s*=/.test(html) &&
    (/youtube\.com\/(?:channel\/UC|@)/i.test(canonicalUrl) || !canonicalVideoId)
  ) {
    return { state: 'offline' };
  }

  return { state: 'indeterminate' };
}

export interface ApiLiveSelection {
  live: {
    videoId: string;
    title: string;
    thumbnailUrl: string;
    startedAt: string | null;
    concurrentViewers: number | null;
  } | null;
  upcoming: {
    videoId: string;
    title: string;
    thumbnailUrl: string;
    scheduledStartTime: string | null;
  } | null;
}

/**
 * Pure selector for YouTube Data API v3 `videos.list(part=snippet,liveStreamingDetails)` items.
 */
export function selectLiveAndUpcomingFromVideoItems(
  items: any[],
  nowMs: number = Date.now()
): ApiLiveSelection {
  let live: ApiLiveSelection['live'] = null;
  const upcomingCandidates: Array<{
    videoId: string;
    title: string;
    thumbnailUrl: string;
    scheduledStartTime: string | null;
    sortMs: number;
  }> = [];

  for (const item of Array.isArray(items) ? items : []) {
    const videoId = String(item?.id || '').trim();
    if (!YOUTUBE_VIDEO_ID_RE.test(videoId)) continue;

    const snippet = item?.snippet || {};
    const details = item?.liveStreamingDetails || {};
    const broadcastContent = String(snippet.liveBroadcastContent || '').toLowerCase();
    const actualStart = typeof details.actualStartTime === 'string' ? details.actualStartTime : null;
    const actualEnd = typeof details.actualEndTime === 'string' ? details.actualEndTime : null;
    const scheduledStart =
      typeof details.scheduledStartTime === 'string' ? details.scheduledStartTime : null;

    const isActiveLive =
      !actualEnd && (broadcastContent === 'live' || Boolean(actualStart));

    if (isActiveLive && !live) {
      live = {
        videoId,
        title: String(snippet.title || 'Live Worship Service').trim(),
        thumbnailUrl:
          pickBestThumbnail(snippet.thumbnails, videoId) ||
          `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
        startedAt: actualStart,
        concurrentViewers: parsePositiveInt(details.concurrentViewers),
      };
      continue;
    }

    const schedMs = scheduledStart ? Date.parse(scheduledStart) : Number.NaN;
    const isUpcoming =
      !actualStart &&
      !actualEnd &&
      (broadcastContent === 'upcoming' ||
        (Number.isFinite(schedMs) && schedMs > nowMs - 2 * 60 * 60 * 1000));

    if (isUpcoming) {
      upcomingCandidates.push({
        videoId,
        title: String(snippet.title || 'Upcoming Live Broadcast').trim(),
        thumbnailUrl:
          pickBestThumbnail(snippet.thumbnails, videoId) ||
          `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
        scheduledStartTime: scheduledStart,
        sortMs: Number.isFinite(schedMs) ? schedMs : Number.MAX_SAFE_INTEGER,
      });
    }
  }

  upcomingCandidates.sort((a, b) => a.sortMs - b.sortMs);
  const upcoming = upcomingCandidates[0]
    ? {
        videoId: upcomingCandidates[0].videoId,
        title: upcomingCandidates[0].title,
        thumbnailUrl: upcomingCandidates[0].thumbnailUrl,
        scheduledStartTime: upcomingCandidates[0].scheduledStartTime,
      }
    : null;

  return { live, upcoming };
}

// In-memory 6-hour handle/URL -> UC channelId cache
const channelIdResolutionCache = new Map<string, { channelId: string | null; expiresAt: number }>();

async function resolveChannelIdWithApiOrHtml(
  rawInput: string,
  apiKey: string,
  fetchFn: typeof fetch
): Promise<string | null> {
  const safe = sanitizeYoutubeChannelInput(rawInput);
  if (!safe) return null;
  if (YOUTUBE_CHANNEL_ID_RE.test(safe)) return safe;

  const cacheKey = safe.toLowerCase();
  const cached = channelIdResolutionCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.channelId;
  }

  let resolved: string | null = null;

  // Prefer 1-unit official channels.list?forHandle= when API key is available
  if (apiKey && safe.startsWith('@')) {
    try {
      const url = `https://www.googleapis.com/youtube/v3/channels?part=id&forHandle=${encodeURIComponent(
        safe
      )}&key=${encodeURIComponent(apiKey)}`;
      const resp = await fetchFn(url, { headers: YOUTUBE_API_HEADERS });
      if (resp.ok) {
        const json: any = await resp.json();
        const cid = String(json?.items?.[0]?.id || '').trim();
        if (YOUTUBE_CHANNEL_ID_RE.test(cid)) {
          resolved = cid;
        }
      }
    } catch {
      // Fall through to HTML handle resolution
    }
  }

  if (!resolved) {
    resolved = await resolveYoutubeChannelId(safe).catch(() => null);
  }

  channelIdResolutionCache.set(cacheKey, {
    channelId: resolved,
    expiresAt: Date.now() + (resolved ? 6 * 60 * 60 * 1000 : 5 * 60 * 1000),
  });
  return resolved;
}

async function fetchLiveViaPlaylistApi(
  channelId: string,
  apiKey: string,
  fetchFn: typeof fetch
): Promise<ApiLiveSelection | null> {
  if (!apiKey || !YOUTUBE_CHANNEL_ID_RE.test(channelId)) return null;
  const suffix = channelId.slice(2);

  const fetchListVideoIds = async (playlistId: string): Promise<string[]> => {
    try {
      const url = `https://www.googleapis.com/youtube/v3/playlistItems?part=contentDetails&playlistId=${encodeURIComponent(
        playlistId
      )}&maxResults=6&key=${encodeURIComponent(apiKey)}`;
      const r = await fetchFn(url, { headers: YOUTUBE_API_HEADERS });
      if (!r.ok) return [];
      const j: any = await r.json();
      return (Array.isArray(j?.items) ? j.items : [])
        .map((it: any) => String(it?.contentDetails?.videoId || '').trim())
        .filter((id: string) => YOUTUBE_VIDEO_ID_RE.test(id));
    } catch {
      return [];
    }
  };

  // 1 unit: Live streams playlist (UULV). Only query Uploads (UU) if UULV is empty.
  let candidateIds = await fetchListVideoIds(`UULV${suffix}`);
  if (candidateIds.length === 0) {
    candidateIds = await fetchListVideoIds(`UU${suffix}`);
  }
  if (candidateIds.length === 0) {
    return { live: null, upcoming: null };
  }

  // 1 unit: Inspect liveStreamingDetails + liveBroadcastContent
  try {
    const uniqueIds = Array.from(new Set(candidateIds)).slice(0, 10);
    const url = `https://www.googleapis.com/youtube/v3/videos?part=snippet,liveStreamingDetails&id=${encodeURIComponent(
      uniqueIds.join(',')
    )}&key=${encodeURIComponent(apiKey)}`;
    const r = await fetchFn(url, { headers: YOUTUBE_API_HEADERS });
    if (!r.ok) return null;
    const j: any = await r.json();
    return selectLiveAndUpcomingFromVideoItems(j?.items || []);
  } catch {
    return null;
  }
}

export async function detectYoutubeChannelLiveStatus(params: {
  channelId?: string | null;
  channelUrl?: string | null;
  fallbackChannelInput?: string | null;
  apiKey?: string | null;
  fetchFn?: typeof fetch;
}): Promise<SiteYoutubeLiveStatus> {
  const fetchFn = params.fetchFn || fetch;
  const checkedAt = new Date().toISOString();
  const apiKey =
    typeof params.apiKey === 'string'
      ? params.apiKey.trim()
      : await getYoutubeApiKey().catch(() => '');

  // Resolve UC... channel ID from explicit ID, URL, or fallback (church metricsSettings)
  const rawCandidates = [
    params.channelId,
    params.channelUrl,
    params.fallbackChannelInput,
  ]
    .map(v => String(v || '').trim())
    .filter(Boolean);

  let resolvedChannelId: string | null = null;
  for (const cand of rawCandidates) {
    if (YOUTUBE_CHANNEL_ID_RE.test(cand)) {
      resolvedChannelId = cand;
      break;
    }
  }
  if (!resolvedChannelId) {
    for (const cand of rawCandidates) {
      resolvedChannelId = await resolveChannelIdWithApiOrHtml(cand, apiKey, fetchFn);
      if (resolvedChannelId) break;
    }
  }

  if (!resolvedChannelId) {
    const fallbackUrl =
      params.channelUrl && /^https?:\/\/(?:www\.)?youtube\.com\//i.test(params.channelUrl)
        ? params.channelUrl
        : null;
    return {
      isLive: false,
      isUpcoming: false,
      liveVideoId: null,
      liveTitle: null,
      liveThumbnailUrl: null,
      concurrentViewers: null,
      startedAt: null,
      upcomingVideoId: null,
      upcomingTitle: null,
      upcomingThumbnailUrl: null,
      scheduledStartTime: null,
      channelId: null,
      watchUrl: fallbackUrl,
      embedUrl: null,
      source: 'unconfigured',
      checkedAt,
    };
  }

  const defaultWatchUrl = `https://www.youtube.com/channel/${resolvedChannelId}/live`;

  // Layer 1 (0 API quota units, real-time): Probe YouTube's permanent `/channel/{UC}/live` page
  let htmlResult: ParsedYoutubeLivePage = { state: 'indeterminate' };
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    try {
      const resp = await fetchFn(defaultWatchUrl, {
        headers: LIVE_PAGE_HEADERS,
        redirect: 'follow',
        signal: controller.signal,
      });
      if (resp.ok) {
        const text = (await resp.text()).slice(0, 2_200_000);
        htmlResult = parseYoutubeLivePageHtml(text);
      }
    } finally {
      clearTimeout(timer);
    }
  } catch {
    htmlResult = { state: 'indeterminate' };
  }

  if (htmlResult.state === 'live' && htmlResult.videoId) {
    return {
      isLive: true,
      isUpcoming: false,
      liveVideoId: htmlResult.videoId,
      liveTitle: htmlResult.title || 'Live Worship Service',
      liveThumbnailUrl:
        htmlResult.thumbnailUrl ||
        `https://i.ytimg.com/vi/${htmlResult.videoId}/hqdefault.jpg`,
      concurrentViewers: htmlResult.concurrentViewers ?? null,
      startedAt: htmlResult.startedAt ?? null,
      upcomingVideoId: null,
      upcomingTitle: null,
      upcomingThumbnailUrl: null,
      scheduledStartTime: null,
      channelId: resolvedChannelId,
      watchUrl: `https://www.youtube.com/watch?v=${htmlResult.videoId}`,
      embedUrl: `https://www.youtube-nocookie.com/embed/${htmlResult.videoId}?autoplay=1&mute=1&rel=0&modestbranding=1&playsinline=1`,
      source: 'youtube_live_page',
      checkedAt,
    };
  }

  if (htmlResult.state === 'upcoming' && htmlResult.videoId) {
    return {
      isLive: false,
      isUpcoming: true,
      liveVideoId: null,
      liveTitle: null,
      liveThumbnailUrl: null,
      concurrentViewers: null,
      startedAt: null,
      upcomingVideoId: htmlResult.videoId,
      upcomingTitle: htmlResult.title || 'Upcoming Live Broadcast',
      upcomingThumbnailUrl:
        htmlResult.thumbnailUrl ||
        `https://i.ytimg.com/vi/${htmlResult.videoId}/hqdefault.jpg`,
      scheduledStartTime: htmlResult.scheduledStartTime ?? null,
      channelId: resolvedChannelId,
      watchUrl: `https://www.youtube.com/watch?v=${htmlResult.videoId}`,
      embedUrl: `https://www.youtube-nocookie.com/embed/${htmlResult.videoId}?rel=0&modestbranding=1&playsinline=1`,
      source: 'youtube_live_page',
      checkedAt,
    };
  }

  if (htmlResult.state === 'offline') {
    return {
      isLive: false,
      isUpcoming: false,
      liveVideoId: null,
      liveTitle: null,
      liveThumbnailUrl: null,
      concurrentViewers: null,
      startedAt: null,
      upcomingVideoId: null,
      upcomingTitle: null,
      upcomingThumbnailUrl: null,
      scheduledStartTime: null,
      channelId: resolvedChannelId,
      watchUrl: defaultWatchUrl,
      embedUrl: null,
      source: 'youtube_live_page',
      checkedAt,
    };
  }

  // Layer 2 (2-3 API quota units): Official YouTube Data API v3 fallback when HTML probe was blocked/errored
  if (apiKey) {
    const apiResult = await fetchLiveViaPlaylistApi(resolvedChannelId, apiKey, fetchFn);
    if (apiResult) {
      if (apiResult.live) {
        return {
          isLive: true,
          isUpcoming: false,
          liveVideoId: apiResult.live.videoId,
          liveTitle: apiResult.live.title,
          liveThumbnailUrl: apiResult.live.thumbnailUrl,
          concurrentViewers: apiResult.live.concurrentViewers,
          startedAt: apiResult.live.startedAt,
          upcomingVideoId: null,
          upcomingTitle: null,
          upcomingThumbnailUrl: null,
          scheduledStartTime: null,
          channelId: resolvedChannelId,
          watchUrl: `https://www.youtube.com/watch?v=${apiResult.live.videoId}`,
          embedUrl: `https://www.youtube-nocookie.com/embed/${apiResult.live.videoId}?autoplay=1&mute=1&rel=0&modestbranding=1&playsinline=1`,
          source: 'youtube_api',
          checkedAt,
        };
      }
      if (apiResult.upcoming) {
        return {
          isLive: false,
          isUpcoming: true,
          liveVideoId: null,
          liveTitle: null,
          liveThumbnailUrl: null,
          concurrentViewers: null,
          startedAt: null,
          upcomingVideoId: apiResult.upcoming.videoId,
          upcomingTitle: apiResult.upcoming.title,
          upcomingThumbnailUrl: apiResult.upcoming.thumbnailUrl,
          scheduledStartTime: apiResult.upcoming.scheduledStartTime,
          channelId: resolvedChannelId,
          watchUrl: `https://www.youtube.com/watch?v=${apiResult.upcoming.videoId}`,
          embedUrl: `https://www.youtube-nocookie.com/embed/${apiResult.upcoming.videoId}?rel=0&modestbranding=1&playsinline=1`,
          source: 'youtube_api',
          checkedAt,
        };
      }
      return {
        isLive: false,
        isUpcoming: false,
        liveVideoId: null,
        liveTitle: null,
        liveThumbnailUrl: null,
        concurrentViewers: null,
        startedAt: null,
        upcomingVideoId: null,
        upcomingTitle: null,
        upcomingThumbnailUrl: null,
        scheduledStartTime: null,
        channelId: resolvedChannelId,
        watchUrl: defaultWatchUrl,
        embedUrl: null,
        source: 'youtube_api',
        checkedAt,
      };
    }
  }

  return {
    isLive: false,
    isUpcoming: false,
    liveVideoId: null,
    liveTitle: null,
    liveThumbnailUrl: null,
    concurrentViewers: null,
    startedAt: null,
    upcomingVideoId: null,
    upcomingTitle: null,
    upcomingThumbnailUrl: null,
    scheduledStartTime: null,
    channelId: resolvedChannelId,
    watchUrl: defaultWatchUrl,
    embedUrl: null,
    source: 'fallback',
    checkedAt,
  };
}
