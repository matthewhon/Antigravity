/**
 * Dedicated Lightweight Multi-Tenant Public Church Website Renderer (`church-sites`).
 *
 * Designed for Sunday-morning resilience behind Cloudflare for SaaS:
 * - Zero heavy admin/media dependencies -> ultra-fast cold starts and horizontal scale.
 * - Reads ONLY immutable compiled snapshots (`published_sites/{churchId}`) via `site_domains/{hostname}`.
 * - Server-renders full themed HTML + Open Graph + JSON-LD `Church` structured data + `/sitemap.xml` + `/robots.txt` + 301 redirects.
 * - Progressively hydrates live Barnabas Website Tools (PCO Events, Groups, Forms, Pledge Campaigns, Newsletter, Photo Galleries)
 *   via edge-cached server APIs on `BARNABAS_API_ORIGIN`.
 */
import express, { Request, Response } from 'express';
import admin from 'firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';

const PORT = Number(process.env.PORT) || 8080;
const RENDERER_REVISION = process.env.K_REVISION || 'local';
const BARNABAS_API_ORIGIN = (
  process.env.BARNABAS_API_ORIGIN || 'https://pastoralcare.barnabassoftware.com'
).replace(/\/$/, '');

if (!admin.apps.length) {
  admin.initializeApp({ projectId: 'pastoral-care-for-pco' });
}
const db = getFirestore(admin.app(), 'pcforpco');

// Lightweight in-memory TTL cache for host lookups + real-time Firestore onSnapshot cache for published sites
interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}
const HOST_CACHE_TTL_MS = 15_000;
const SNAPSHOT_FALLBACK_TTL_MS = 5_000;
const MAX_SNAPSHOT_WATCHERS = 400;
const WATCHER_IDLE_MS = 15 * 60_000;
const hostCache = new Map<string, CacheEntry<string | null>>();
const snapshotCache = new Map<string, CacheEntry<any | null>>();
const snapshotWatchers = new Map<string, { unsubscribe: () => void; lastAccessedAt: number }>();

function ensureSnapshotWatcher(churchId: string): void {
  const now = Date.now();
  const existing = snapshotWatchers.get(churchId);
  if (existing) {
    existing.lastAccessedAt = now;
    return;
  }

  // Evict oldest idle watchers if map grows large
  if (snapshotWatchers.size >= MAX_SNAPSHOT_WATCHERS) {
    let oldestId: string | null = null;
    let oldestAt = Infinity;
    for (const [id, entry] of snapshotWatchers.entries()) {
      if (entry.lastAccessedAt < oldestAt) {
        oldestAt = entry.lastAccessedAt;
        oldestId = id;
      }
    }
    if (oldestId) {
      try {
        snapshotWatchers.get(oldestId)?.unsubscribe();
      } catch {
        // ignore
      }
      snapshotWatchers.delete(oldestId);
      snapshotCache.delete(oldestId);
    }
  }

  const unsubscribe = db
    .collection('published_sites')
    .doc(churchId)
    .onSnapshot(
      docSnap => {
        const data = docSnap.exists ? docSnap.data() : null;
        snapshotCache.set(churchId, {
          value: data,
          expiresAt: Date.now() + WATCHER_IDLE_MS,
        });
      },
      err => {
        console.warn(`[church-sites] Snapshot watcher error for ${churchId}:`, err?.message || err);
        snapshotWatchers.delete(churchId);
        snapshotCache.delete(churchId);
      }
    );

  snapshotWatchers.set(churchId, { unsubscribe, lastAccessedAt: now });
}

// Periodically prune idle snapshot listeners so memory stays bounded
setInterval(() => {
  const cutoff = Date.now() - WATCHER_IDLE_MS;
  for (const [id, entry] of snapshotWatchers.entries()) {
    if (entry.lastAccessedAt < cutoff) {
      try {
        entry.unsubscribe();
      } catch {
        // ignore
      }
      snapshotWatchers.delete(id);
      snapshotCache.delete(id);
    }
  }
}, 5 * 60_000).unref();

function normalizeHost(raw: string): string {
  return (raw || '')
    .split(',')[0]
    .trim()
    .toLowerCase()
    .replace(/:\d+$/, '')
    .replace(/\.$/, '');
}

function escapeHtml(val: any): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeUrl(raw?: string, basePrefix = ''): string {
  if (!raw) return '#';
  const trimmed = raw.trim();
  if (trimmed.startsWith('#')) return trimmed;
  if (trimmed.startsWith('/')) {
    if (!basePrefix) return trimmed;
    return trimmed === '/' ? basePrefix : `${basePrefix}${trimmed}`;
  }
  try {
    const u = new URL(trimmed);
    if (u.protocol === 'http:' || u.protocol === 'https:' || u.protocol === 'mailto:' || u.protocol === 'tel:') {
      return u.toString();
    }
  } catch {
    return '#';
  }
  return '#';
}

function safeYoutubeId(raw?: string): string {
  const s = String(raw || '').trim();
  return /^[A-Za-z0-9_-]{11}$/.test(s) ? s : '';
}

function sanitizeRichTextHtml(raw?: string): string {
  if (!raw) return '';
  return String(raw)
    .slice(0, 50000)
    .replace(/<(script|iframe|object|embed|style|form|input|textarea|select|meta|link|base)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<(script|iframe|object|embed|style|form|input|textarea|select|meta|link|base)\b[^>]*\/?>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|src)\s*=\s*(["'])\s*(?:javascript|vbscript|data):[^"']*\2/gi, '$1="#"');
}

function isAlertBarActive(bar: any): boolean {
  if (!bar || !bar.enabled || !String(bar.message || '').trim()) return false;
  if (bar.expiresAt) {
    const raw = String(bar.expiresAt).trim();
    const parsed = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? new Date(`${raw}T23:59:59`) : new Date(raw);
    if (!Number.isNaN(parsed.getTime()) && parsed.getTime() < Date.now()) return false;
  }
  return true;
}

function formatDuration(sec?: number): string {
  if (!sec || !Number.isFinite(sec) || sec <= 0) return '';
  const total = Math.floor(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function formatDate(raw?: string, style: 'long' | 'short' = 'short'): string {
  if (!raw) return '';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-US', {
    month: style === 'long' ? 'long' : 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function getPlaylistVideosFromSnapshot(pl: any, snapshot: any, maxVideos = 12): any[] {
  const allSermons: any[] = Array.isArray(snapshot.sermons) ? snapshot.sermons : [];
  const byId = new Map<string, any>();
  for (const s of allSermons) {
    if (s?.videoId) byId.set(s.videoId, s);
  }
  const fromIds = (Array.isArray(pl?.videoIds) ? pl.videoIds : [])
    .map((id: string) => byId.get(id))
    .filter(Boolean);
  if (fromIds.length > 0) return fromIds.slice(0, maxVideos);
  return allSermons
    .filter((s: any) => Array.isArray(s.playlistIds) && s.playlistIds.includes(pl?.playlistId))
    .slice(0, maxVideos);
}

function renderVideoCardHtml(s: any, extraAttrs = ''): string {
  const vid = safeYoutubeId(s.videoId);
  const dur = formatDuration(s.durationSec);
  const meta = [s.speaker, formatDate(s.publishedAt), s.scripture].filter(Boolean).join(' · ');
  return `
    <article class="s-card s-yt-card" style="padding:0;overflow:hidden" ${extraAttrs}>
      <button
        type="button"
        class="s-yt-thumb-btn"
        data-yt-play="${escapeHtml(vid)}"
        data-yt-title="${escapeHtml(s.title)}"
        data-yt-meta="${escapeHtml(meta)}"
        data-yt-url="${escapeHtml(safeUrl(s.youtubeUrl))}"
        aria-label="Play ${escapeHtml(s.title)}"
      >
        <img class="s-yt-thumb-img" loading="lazy" src="${escapeHtml(safeUrl(s.thumbnailUrl))}" alt="${escapeHtml(s.title)}" />
        <span class="s-yt-play-overlay"><span class="s-yt-play-circle">&#9654;</span></span>
        ${dur ? `<span class="s-yt-dur">${escapeHtml(dur)}</span>` : ''}
      </button>
      <div style="padding:16px">
        ${s.series ? `<div class="s-role" style="margin-top:0">${escapeHtml(s.series)}</div>` : ''}
        <h3 class="s-h3" style="margin-top:0">${escapeHtml(s.title)}</h3>
        ${meta ? `<p class="s-muted" style="font-size:.8rem;margin:6px 0 0">${escapeHtml(meta)}</p>` : ''}
      </div>
    </article>`;
}

const SSR_BANNER_BG_TYPES = new Set([
  'tool_giving',
  'cta_banner',
  'tool_livestream_banner',
  'tool_newsletter',
  'tool_pledge_campaign',
  'tool_assessment',
]);
const SSR_NO_BG_TYPES = new Set(['hero', 'tool_photo_gallery', 'tool_custom_html']);
const SSR_NO_SECTION_CTA_TYPES = new Set([
  'hero',
  'cta_banner',
  'button_links',
  'split_feature',
  'service_times_map',
  'tool_giving',
  'tool_custom_html',
]);

function renderSsrSectionCta(
  block: any,
  basePrefix = '',
  effectiveVariant?: string,
  sectionBg?: SsrBlockBg | null
): string {
  if (!block || SSR_NO_SECTION_CTA_TYPES.has(String(block.type || ''))) return '';
  const raw = block.data?.sectionCta;
  if (!raw || typeof raw !== 'object') return '';
  const label = typeof raw.label === 'string' ? raw.label.trim().slice(0, 80) : '';
  let href = typeof raw.href === 'string' ? raw.href.trim().slice(0, 500) : '';
  if (!label || !href || /^(javascript|data|vbscript):/i.test(href)) return '';
  if (!/^(https?:\/\/|\/|#|mailto:|tel:)/i.test(href)) {
    if (/^[a-z0-9.-]+\.[a-z]{2,}(\/|$)/i.test(href)) href = `https://${href}`;
    else if (/^[a-z0-9/_-]+$/i.test(href)) href = `/${href.replace(/^\/+/, '')}`;
    else return '';
  }
  const styleMode = raw.style === 'outline' || raw.style === 'link' ? raw.style : 'primary';
  const align = raw.align === 'left' || raw.align === 'right' ? raw.align : 'center';
  const openNewTab = typeof raw.openInNewTab === 'boolean' ? raw.openInNewTab : /^https?:\/\//i.test(href);
  const resolvedHref = safeUrl(href, basePrefix);
  if (!resolvedHref) return '';

  const isDarkSurface = Boolean(
    (sectionBg && sectionBg.placement === 'section' && !sectionBg.isLight) ||
      effectiveVariant === 'dark'
  );
  const justify = align === 'left' ? 'flex-start' : align === 'right' ? 'flex-end' : 'center';
  const wrapStyle =
    block.type === 'rich_text'
      ? 'max-width:780px;margin:32px auto 0;'
      : block.type === 'beliefs_accordion'
      ? 'max-width:820px;margin:32px auto 0;'
      : 'margin-top:32px;';
  const targetAttr = openNewTab ? ' target="_blank" rel="noopener noreferrer"' : '';
  const arrow = openNewTab || /^https?:\/\//i.test(href) ? '&#8599;' : '&rarr;';
  const cls =
    styleMode === 'link'
      ? 's-link-more'
      : styleMode === 'outline'
      ? `s-btn ${isDarkSurface ? 's-btn-outline-light' : 's-btn-outline'}`
      : 's-btn s-btn-primary';

  return `<div style="${wrapStyle}display:flex;flex-wrap:wrap;justify-content:${justify}"><a class="${cls}" href="${escapeHtml(resolvedHref)}"${targetAttr}>${escapeHtml(label)} ${arrow}</a></div>`;
}

interface SsrSocialItem {
  id: string;
  platform: string;
  label: string;
  shortLabel: string;
  url: string;
  handle: string;
  subtitle: string;
  brandGradient: string;
}

const SSR_SOCIAL_CATALOG: Array<{
  key: string;
  label: string;
  shortLabel: string;
  defaultSubtitle: string;
  brandGradient: string;
}> = [
  { key: 'facebook', label: 'Facebook', shortLabel: 'Facebook', defaultSubtitle: 'Events, photos & community updates', brandGradient: 'linear-gradient(135deg,#1877F2 0%,#0C5DC7 100%)' },
  { key: 'instagram', label: 'Instagram', shortLabel: 'Instagram', defaultSubtitle: 'Sunday moments, reels & stories', brandGradient: 'linear-gradient(135deg,#F58529 0%,#DD2A7B 50%,#8134AF 100%)' },
  { key: 'youtube', label: 'YouTube', shortLabel: 'YouTube', defaultSubtitle: 'Sermons, livestreams & teaching', brandGradient: 'linear-gradient(135deg,#FF0000 0%,#C80000 100%)' },
  { key: 'x', label: 'X (Twitter)', shortLabel: 'X', defaultSubtitle: 'Encouragement & quick updates', brandGradient: 'linear-gradient(135deg,#1F2937 0%,#030712 100%)' },
  { key: 'tiktok', label: 'TikTok', shortLabel: 'TikTok', defaultSubtitle: 'Short clips & sermon highlights', brandGradient: 'linear-gradient(135deg,#18181B 0%,#09090B 60%,#1E293B 100%)' },
  { key: 'podcast', label: 'Podcast / RSS', shortLabel: 'Podcast', defaultSubtitle: 'Listen to weekly messages anywhere', brandGradient: 'linear-gradient(135deg,#8B5CF6 0%,#6D28D9 100%)' },
  { key: 'threads', label: 'Threads', shortLabel: 'Threads', defaultSubtitle: 'Midweek reflections & conversation', brandGradient: 'linear-gradient(135deg,#27272A 0%,#09090B 100%)' },
  { key: 'vimeo', label: 'Vimeo', shortLabel: 'Vimeo', defaultSubtitle: 'Church stories, baptisms & videos', brandGradient: 'linear-gradient(135deg,#1AB7EA 0%,#0E8AB8 100%)' },
  { key: 'spotify', label: 'Spotify', shortLabel: 'Spotify', defaultSubtitle: 'Sermon audio & worship playlists', brandGradient: 'linear-gradient(135deg,#1ED760 0%,#15803D 100%)' },
  { key: 'applePodcasts', label: 'Apple Podcasts', shortLabel: 'Apple Podcasts', defaultSubtitle: 'Subscribe on Apple Podcasts', brandGradient: 'linear-gradient(135deg,#B150E2 0%,#7E22CE 100%)' },
  { key: 'linkedin', label: 'LinkedIn', shortLabel: 'LinkedIn', defaultSubtitle: 'Ministry careers & community partnerships', brandGradient: 'linear-gradient(135deg,#0A66C2 0%,#004182 100%)' },
  { key: 'churchApp', label: 'Church App', shortLabel: 'Church App', defaultSubtitle: 'Events, groups & giving on your phone', brandGradient: 'linear-gradient(135deg,#14B8A6 0%,#0F766E 100%)' },
];

function renderSsrSocialIconSvg(platform: string, size = 18): string {
  const s = Math.max(12, Math.min(36, Math.round(size)));
  const base = `width="${s}" height="${s}" viewBox="0 0 24 24" aria-hidden="true"`;
  switch (platform) {
    case 'facebook':
      return `<svg ${base} fill="currentColor"><path d="M13.5 21v-7.5h2.5l.4-3h-2.9V8.6c0-.9.3-1.5 1.5-1.5h1.5V4.4c-.3 0-1.2-.1-2.3-.1-2.3 0-3.8 1.4-3.8 3.9v2.3H8v3h2.4V21h3.1z"/></svg>`;
    case 'instagram':
      return `<svg ${base} fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="18" x="3" y="3" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none"/></svg>`;
    case 'youtube':
      return `<svg ${base} fill="currentColor"><path d="M21.6 7.2a2.7 2.7 0 0 0-1.9-1.9C18 4.8 12 4.8 12 4.8s-6 0-7.7.5a2.7 2.7 0 0 0-1.9 1.9C2 8.9 2 12 2 12s0 3.1.4 4.8a2.7 2.7 0 0 0 1.9 1.9c1.7.5 7.7.5 7.7.5s6 0 7.7-.5a2.7 2.7 0 0 0 1.9-1.9c.4-1.7.4-4.8.4-4.8s0-3.1-.4-4.8zM10 15.2V8.8L15.5 12 10 15.2z"/></svg>`;
    case 'x':
      return `<svg ${base} fill="currentColor"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>`;
    case 'tiktok':
      return `<svg ${base} fill="currentColor"><path d="M16.6 5.82A4.28 4.28 0 0 1 15.54 3h-3.09v12.4a2.59 2.59 0 0 1-2.59 2.5 2.59 2.59 0 0 1-2.6-2.59 2.59 2.59 0 0 1 2.6-2.59c.27 0 .54.04.79.12V9.66a5.7 5.7 0 0 0-.79-.05A5.68 5.68 0 0 0 4.18 15.3 5.68 5.68 0 0 0 9.86 21a5.68 5.68 0 0 0 5.68-5.68V9.01a7.3 7.3 0 0 0 4.28 1.38V7.3a4.3 4.3 0 0 1-3.22-1.48z"/></svg>`;
    case 'threads':
      return `<svg ${base} fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 12a7 7 0 1 0-3.2 5.9"/><path d="M15.5 11.5c0-2-1.3-3.2-3.3-3.2-1.6 0-2.8.8-3.1 2"/><path d="M15.5 11.5c0 2.5-1.4 4.1-3.6 4.1-1.7 0-2.9-1-2.9-2.3 0-1.4 1.2-2.2 3-2.2 1.4 0 2.6.5 3.5 1.3 1 .9 1.6 2 1.6 3.2"/></svg>`;
    case 'vimeo':
      return `<svg ${base} fill="currentColor"><path d="M21.4 7.1c-.1 2.1-1.6 5-4.4 8.7-2.9 3.8-5.4 5.7-7.4 5.7-1.3 0-2.3-1.2-3.2-3.5l-1.7-6.3C4.1 9.4 3.4 8.2 2.6 8.2c-.2 0-.8.4-1.8 1.1L0 8.2c1.1-1 2.2-1.9 3.3-2.9 1.5-1.3 2.6-2 3.3-2.1 1.7-.2 2.8 1 3.2 3.6.4 2.8.7 4.5.9 5.2.5 2.3 1.1 3.4 1.7 3.4.5 0 1.2-.8 2.2-2.3 1-1.5 1.5-2.7 1.6-3.5.1-1.4-.4-2.1-1.6-2.1-.6 0-1.2.1-1.8.4 1.2-3.9 3.4-5.8 6.8-5.7 2.5.1 3.7 1.7 3.6 4.9z"/></svg>`;
    case 'podcast':
      return `<svg ${base} fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4.9 19.1C1 15.2 1 8.8 4.9 4.9"/><path d="M7.8 16.2c-2.3-2.3-2.3-6.1 0-8.5"/><circle cx="12" cy="12" r="2" fill="currentColor"/><path d="M16.2 7.8c2.3 2.3 2.3 6.1 0 8.5"/><path d="M19.1 4.9C23 8.8 23 15.1 19.1 19"/></svg>`;
    case 'spotify':
      return `<svg ${base} fill="currentColor"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm4.6 14.4a.75.75 0 0 1-1 .25c-2.8-1.7-6.3-2.1-10.5-1.15a.75.75 0 1 1-.33-1.46c4.6-1.05 8.5-.6 11.6 1.3a.75.75 0 0 1 .23 1.06zm1.22-2.73a.94.94 0 0 1-1.28.3c-3.2-1.96-8.06-2.53-11.83-1.39a.94.94 0 0 1-.55-1.8c4.3-1.3 9.66-.67 13.35 1.6a.94.94 0 0 1 .31 1.29zm.11-2.84C14.1 8.55 7.77 8.34 4.1 9.45a1.12 1.12 0 1 1-.65-2.15c4.2-1.28 11.18-1.03 15.6 1.6a1.12 1.12 0 0 1-1.12 1.93z"/></svg>`;
    case 'applePodcasts':
      return `<svg ${base} fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="11" r="2.2" fill="currentColor"/><path d="M10.4 15.2h3.2l-.7 5.8h-1.8l-.7-5.8z" fill="currentColor"/><path d="M7.8 14.4a5.4 5.4 0 1 1 8.4 0"/><path d="M5.2 17a8.8 8.8 0 1 1 13.6 0"/></svg>`;
    case 'linkedin':
      return `<svg ${base} fill="currentColor"><path d="M6.5 8.5a1.75 1.75 0 1 1 0-3.5 1.75 1.75 0 0 1 0 3.5zM5 10h3v9.5H5V10zm5 0h2.85v1.3h.04c.4-.75 1.38-1.55 2.84-1.55 3.04 0 3.6 2 3.6 4.6v5.15h-3v-4.56c0-1.09-.02-2.49-1.52-2.49-1.52 0-1.75 1.19-1.75 2.41v4.64h-3V10z"/></svg>`;
    case 'churchApp':
      return `<svg ${base} fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="12" height="20" x="6" y="2" rx="2.5"/><path d="M12 18h.01"/><path d="M12 7v5"/><path d="M10 9h4"/></svg>`;
    default:
      return `<svg ${base} fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3a14 14 0 0 1 0 18 14 14 0 0 1 0-18z"/></svg>`;
  }
}

function extractSsrSocialHandle(platform: string, rawUrl: string): string {
  try {
    const parsed = new URL(/^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`);
    const segs = parsed.pathname.split('/').map(s => s.trim()).filter(Boolean);
    if (!segs.length) return parsed.hostname.replace(/^www\./i, '');
    const first = segs[0];
    if (first.startsWith('@')) return first;
    if ((platform === 'youtube' && (first === 'c' || first === 'user' || first === 'channel') && segs[1]) || (platform === 'linkedin' && (first === 'company' || first === 'in') && segs[1])) {
      return first === 'channel' ? 'YouTube Channel' : `@${segs[1]}`;
    }
    if (platform === 'instagram' || platform === 'tiktok' || platform === 'x' || platform === 'threads') {
      return `@${first.replace(/^@/, '')}`;
    }
    if (platform === 'facebook' || platform === 'vimeo') return `/${first}`;
    return parsed.hostname.replace(/^www\./i, '');
  } catch {
    return '';
  }
}

function resolveSsrChurchSocialLinks(churchInfo: any): SsrSocialItem[] {
  const sl = churchInfo?.socialLinks && typeof churchInfo.socialLinks === 'object' ? churchInfo.socialLinks : {};
  const out: SsrSocialItem[] = [];
  for (const meta of SSR_SOCIAL_CATALOG) {
    let raw = typeof sl[meta.key] === 'string' ? sl[meta.key].trim() : '';
    if (!raw && meta.key === 'x' && typeof sl.twitter === 'string') raw = sl.twitter.trim();
    if (!raw && meta.key === 'youtube' && typeof churchInfo?.youtubeChannelUrl === 'string') {
      raw = churchInfo.youtubeChannelUrl.trim();
    }
    if (!raw || !/^https?:\/\//i.test(raw)) continue;
    out.push({
      id: `info_${meta.key}`,
      platform: meta.key,
      label: meta.label,
      shortLabel: meta.shortLabel,
      url: raw,
      handle: extractSsrSocialHandle(meta.key, raw),
      subtitle: meta.defaultSubtitle,
      brandGradient: meta.brandGradient,
    });
  }
  return out;
}

function renderSsrFooterSocialHtml(links: SsrSocialItem[], styleMode: string, extraStyle = ''): string {
  if (!links.length) return '';
  const isPill = styleMode === 'pills';
  const isBrand = styleMode === 'brand_circles';
  const isRounded = styleMode === 'icons_rounded';
  const cls = isPill
    ? 's-footer-soc-pill'
    : isBrand
    ? 's-footer-soc-btn is-brand'
    : isRounded
    ? 's-footer-soc-btn is-rounded'
    : 's-footer-soc-btn';
  return `<div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;${extraStyle}">${links
    .map(
      item =>
        `<a class="${cls}"${isBrand ? ` style="background:${item.brandGradient}"` : ''} href="${escapeHtml(safeUrl(item.url))}" target="_blank" rel="noopener noreferrer" title="${escapeHtml(item.label)}" aria-label="${escapeHtml(item.label)}">${renderSsrSocialIconSvg(item.platform, isPill ? 14 : 16)}${isPill ? `<span>${escapeHtml(item.shortLabel)}</span>` : ''}</a>`
    )
    .join('')}</div>`;
}

interface SsrImageFocus {
  x: number;
  y: number;
  zoom: number;
}

function normalizeSsrImageFocus(raw: any, legacyPosition?: string): SsrImageFocus {
  const defaultY = legacyPosition === 'top' ? 15 : legacyPosition === 'bottom' ? 85 : 50;
  if (!raw || typeof raw !== 'object') {
    return { x: 50, y: defaultY, zoom: 1 };
  }
  const rawX = Number(raw.x);
  const rawY = Number(raw.y);
  const rawZoom = Number(raw.zoom);
  return {
    x: Number.isFinite(rawX) ? Math.max(0, Math.min(100, Math.round(rawX * 10) / 10)) : 50,
    y: Number.isFinite(rawY) ? Math.max(0, Math.min(100, Math.round(rawY * 10) / 10)) : defaultY,
    zoom: Number.isFinite(rawZoom) ? Math.max(1, Math.min(2.2, Math.round(rawZoom * 100) / 100)) : 1,
  };
}

function getSsrBlockImageFocus(data: any, imageUrl?: string, index?: number): SsrImageFocus {
  const map = data?.imageFocuses;
  if (map && typeof map === 'object') {
    if (imageUrl && map[imageUrl]) return normalizeSsrImageFocus(map[imageUrl]);
    if (typeof index === 'number' && map[String(index)]) return normalizeSsrImageFocus(map[String(index)]);
  }
  return { x: 50, y: 50, zoom: 1 };
}

function getSsrImageFocusCss(focus?: any, legacyPosition?: string): string {
  const f = normalizeSsrImageFocus(focus, legacyPosition);
  const pos = `${f.x}% ${f.y}%`;
  if (f.zoom > 1.005) {
    return `object-position:${pos};transform:scale(${f.zoom});transform-origin:${pos};`;
  }
  return `object-position:${pos};`;
}

function renderSsrHeroImgBackdrop(
  heroImg: string,
  focus: SsrImageFocus,
  scrimGradient: string,
  opacity?: number
): string {
  if (!heroImg) return '';
  const opCss = typeof opacity === 'number' ? `opacity:${opacity};` : '';
  return `<img class="s-bg-img" fetchpriority="high" decoding="async" alt="" aria-hidden="true" src="${escapeHtml(safeUrl(heroImg))}" style="${opCss}${getSsrImageFocusCss(focus)}" /><div class="s-bg-scrim" aria-hidden="true" style="background:${scrimGradient}"></div>`;
}

interface SsrBlockBg {
  imageUrl: string;
  overlay: 'dark' | 'brand' | 'light';
  opacity: number;
  objectPosition: 'top' | 'center' | 'bottom';
  focus: SsrImageFocus;
  placement: 'card' | 'section';
  isLight: boolean;
}

function getSsrBlockBg(block: any): SsrBlockBg | null {
  if (!block || SSR_NO_BG_TYPES.has(String(block.type || ''))) return null;
  const raw = typeof block.data?.backgroundImageUrl === 'string' ? block.data.backgroundImageUrl.trim() : '';
  if (!raw || !/^https?:\/\//i.test(raw)) return null;
  const overlay: 'dark' | 'brand' | 'light' =
    block.data?.backgroundOverlay === 'brand' || block.data?.backgroundOverlay === 'light'
      ? block.data.backgroundOverlay
      : 'dark';
  const rawPct = Number(block.data?.backgroundOverlayOpacity);
  const pct = Number.isFinite(rawPct) ? Math.max(15, Math.min(90, Math.round(rawPct))) : 60;
  const objectPosition: 'top' | 'center' | 'bottom' =
    block.data?.backgroundPosition === 'top' || block.data?.backgroundPosition === 'bottom'
      ? block.data.backgroundPosition
      : 'center';
  const focus = normalizeSsrImageFocus(block.data?.backgroundFocus, objectPosition);
  const canCard =
    SSR_BANNER_BG_TYPES.has(String(block.type || '')) &&
    !(block.type === 'tool_assessment' && block.data?.displayMode === 'inline_embed');
  const placement: 'card' | 'section' =
    canCard && block.data?.backgroundPlacement !== 'section' ? 'card' : 'section';
  return {
    imageUrl: raw,
    overlay,
    opacity: pct / 100,
    objectPosition,
    focus,
    placement,
    isLight: overlay === 'light',
  };
}

function renderSsrBgLayers(bg: SsrBlockBg, extraDarken = false): string {
  const img = `<img class="s-bg-img" alt="" aria-hidden="true" loading="lazy" decoding="async" src="${escapeHtml(bg.imageUrl)}" style="${getSsrImageFocusCss(bg.focus, bg.objectPosition)}" />`;
  if (bg.overlay === 'brand') {
    const vig = extraDarken
      ? 'linear-gradient(180deg,rgba(127,29,29,.55) 0%,rgba(15,23,42,.55) 100%)'
      : 'linear-gradient(180deg,rgba(15,23,42,.14) 0%,rgba(15,23,42,.34) 100%)';
    return `${img}<div class="s-bg-scrim" aria-hidden="true" style="background:var(--primary);opacity:${bg.opacity}"></div><div class="s-bg-scrim" aria-hidden="true" style="background:${vig}"></div>`;
  }
  if (bg.overlay === 'light') {
    return `${img}<div class="s-bg-scrim" aria-hidden="true" style="background:#ffffff;opacity:${bg.opacity}"></div>`;
  }
  const darkGrad = extraDarken
    ? 'linear-gradient(180deg,rgba(127,29,29,.88) 0%,rgba(15,23,42,.94) 100%)'
    : 'linear-gradient(180deg,rgba(15,23,42,.82) 0%,rgba(15,23,42,.96) 100%)';
  return `${img}<div class="s-bg-scrim" aria-hidden="true" style="background:${darkGrad};opacity:${bg.opacity}"></div>`;
}

interface SsrBlockVideo {
  provider: 'youtube' | 'vimeo' | 'direct';
  directUrl?: string;
  embedAmbientUrl?: string;
  embedPlayableUrl?: string;
  posterUrl?: string;
  mode: 'ambient' | 'playable';
}

function getSsrBlockVideo(block: any): SsrBlockVideo | null {
  if (!block || (block.type !== 'hero' && block.type !== 'split_feature')) return null;
  const raw = typeof block.data?.videoUrl === 'string' ? block.data.videoUrl.trim() : '';
  if (!raw) return null;

  const mode: 'ambient' | 'playable' =
    block.data?.videoMode === 'ambient' || block.data?.videoMode === 'playable'
      ? block.data.videoMode
      : block.type === 'hero'
      ? 'ambient'
      : 'playable';

  const explicitPoster =
    typeof block.data?.videoPosterUrl === 'string' && /^https?:\/\//i.test(block.data.videoPosterUrl.trim())
      ? block.data.videoPosterUrl.trim()
      : undefined;
  const firstImg =
    Array.isArray(block.data?.images) && typeof block.data.images[0] === 'string' && /^https?:\/\//i.test(block.data.images[0])
      ? block.data.images[0]
      : undefined;

  // YouTube
  let ytId = '';
  if (/^[A-Za-z0-9_-]{11}$/.test(raw)) {
    ytId = raw;
  } else {
    try {
      const u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
      const h = u.hostname.toLowerCase();
      if (/(^|\.)(youtube\.com|youtu\.be|youtube-nocookie\.com)$/.test(h)) {
        if (h.endsWith('youtu.be')) {
          const seg = u.pathname.replace(/^\/+/, '').split('/')[0];
          if (/^[A-Za-z0-9_-]{11}$/.test(seg)) ytId = seg;
        } else {
          const v = u.searchParams.get('v');
          if (v && /^[A-Za-z0-9_-]{11}$/.test(v)) ytId = v;
          else {
            const m = u.pathname.match(/^\/(?:embed|shorts|live|v)\/([A-Za-z0-9_-]{11})(?:[/?#]|$)/);
            if (m) ytId = m[1];
          }
        }
      }
    } catch {
      // ignore
    }
  }
  if (ytId) {
    const enc = encodeURIComponent(ytId);
    return {
      provider: 'youtube',
      embedAmbientUrl: `https://www.youtube-nocookie.com/embed/${enc}?autoplay=1&mute=1&loop=1&playlist=${enc}&controls=0&showinfo=0&rel=0&modestbranding=1&playsinline=1&disablekb=1`,
      embedPlayableUrl: `https://www.youtube-nocookie.com/embed/${enc}?autoplay=1&rel=0&modestbranding=1&playsinline=1`,
      posterUrl: explicitPoster || firstImg || `https://i.ytimg.com/vi/${enc}/hqdefault.jpg`,
      mode,
    };
  }

  // Vimeo
  try {
    const u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    if (/(^|\.)vimeo\.com$/.test(u.hostname.toLowerCase())) {
      const hParam = u.searchParams.get('h') || '';
      const segs = u.pathname.split('/').filter(Boolean);
      for (let i = 0; i < segs.length; i++) {
        if (/^\d{5,14}$/.test(segs[i])) {
          const next = segs[i + 1];
          const hash = hParam || (next && /^[a-z0-9]{6,20}$/i.test(next) ? next : '');
          const hashQ = hash ? `h=${encodeURIComponent(hash)}&` : '';
          return {
            provider: 'vimeo',
            embedAmbientUrl: `https://player.vimeo.com/video/${encodeURIComponent(segs[i])}?${hashQ}background=1&autoplay=1&loop=1&muted=1&autopause=0&dnt=1`,
            embedPlayableUrl: `https://player.vimeo.com/video/${encodeURIComponent(segs[i])}?${hashQ}autoplay=1&dnt=1`,
            posterUrl: explicitPoster || firstImg,
            mode,
          };
        }
      }
    }
  } catch {
    // ignore
  }

  if (/^https?:\/\//i.test(raw)) {
    return {
      provider: 'direct',
      directUrl: raw,
      posterUrl: explicitPoster || firstImg,
      mode,
    };
  }
  return null;
}

function renderSsrAmbientVideo(video: SsrBlockVideo, aboveFold = false, opacity = 1): string {
  const opStyle = opacity < 1 ? `opacity:${opacity};` : '';
  if (video.provider === 'direct' && video.directUrl) {
    const w = aboveFold ? 1280 : 800;
    const h = aboveFold ? 720 : 450;
    const preload = aboveFold ? 'metadata' : 'none';
    const posterAttr = video.posterUrl ? ` poster="${escapeHtml(video.posterUrl)}"` : '';
    return `
      <video class="s-vid-bg" data-ambient-video="1" autoplay muted loop playsinline width="${w}" height="${h}" preload="${preload}"${posterAttr} aria-hidden="true" style="${opStyle}" src="${escapeHtml(video.directUrl)}"></video>
      ${video.mode === 'ambient' ? '<button type="button" class="s-vid-pause" data-vid-toggle aria-label="Pause background video" title="Pause background video">&#10074;&#10074;</button>' : ''}`;
  }
  if (video.embedAmbientUrl) {
    return `
      ${video.posterUrl ? `<img class="s-bg-img" alt="" aria-hidden="true"${aboveFold ? ' fetchpriority="high"' : ' loading="lazy"'} decoding="async" src="${escapeHtml(video.posterUrl)}" style="${opStyle}" />` : ''}
      <iframe class="s-vid-frame-cover" data-ambient-frame="1" title="Background video" tabindex="-1" aria-hidden="true"${aboveFold ? '' : ' loading="lazy"'} src="${escapeHtml(video.embedAmbientUrl)}" allow="autoplay; fullscreen; picture-in-picture" style="${opStyle}"></iframe>`;
  }
  return '';
}

function renderSsrPlayableVideo(video: SsrBlockVideo, title: string, aboveFold = false): string {
  if (video.provider === 'direct' && video.directUrl) {
    const w = aboveFold ? 1280 : 800;
    const h = aboveFold ? 720 : 450;
    const posterAttr = video.posterUrl ? ` poster="${escapeHtml(video.posterUrl)}"` : '';
    return `<div class="s-vid-box"><video controls playsinline width="${w}" height="${h}" preload="metadata"${posterAttr} src="${escapeHtml(video.directUrl)}"></video></div>`;
  }
  if (video.embedPlayableUrl) {
    return `
      <div class="s-vid-box" data-embed-inline-box>
        <button type="button" class="s-yt-thumb-btn" data-embed-inline-src="${escapeHtml(video.embedPlayableUrl)}" data-embed-inline-title="${escapeHtml(title)}" aria-label="Play ${escapeHtml(title)}">
          ${video.posterUrl ? `<img class="s-yt-thumb-img"${aboveFold ? ' fetchpriority="high"' : ' loading="lazy"'} decoding="async" src="${escapeHtml(video.posterUrl)}" alt="${escapeHtml(title)}" />` : `<div style="width:100%;height:100%;background:linear-gradient(135deg,var(--primary),#0f172a);display:flex;align-items:center;justify-content:center;color:#fff;font-weight:800;font-size:.82rem;letter-spacing:.14em;text-transform:uppercase">${video.provider === 'vimeo' ? 'Vimeo Video' : 'Watch Video'}</div>`}
          <span class="s-yt-play-overlay"><span class="s-yt-play-circle s-yt-play-lg">&#9654;</span></span>
        </button>
      </div>`;
  }
  return '';
}

function renderSsrHeroWatchBtn(video: SsrBlockVideo | null, title: string): string {
  if (!video || video.mode !== 'playable') return '';
  const src = video.provider === 'direct' ? video.directUrl : video.embedPlayableUrl;
  if (!src) return '';
  const kind = video.provider === 'direct' ? 'direct' : 'iframe';
  return `<button type="button" class="s-btn" style="background:rgba(255,255,255,.95);color:#0f172a" data-video-modal-src="${escapeHtml(src)}" data-video-modal-kind="${kind}" data-video-modal-title="${escapeHtml(title)}">&#9654; Watch Video</button>`;
}

let subdomainBaseCache: CacheEntry<string> | null = null;

async function getSubdomainBaseDomain(): Promise<string> {
  const now = Date.now();
  if (subdomainBaseCache && subdomainBaseCache.expiresAt > now) {
    return subdomainBaseCache.value;
  }
  const fallback = (process.env.SITE_SUBDOMAIN_BASE || 'barnabassites.com').toLowerCase();
  let resolved = fallback;
  try {
    const snap = await db.doc('system/settings').get();
    const raw = String(snap.data()?.siteSubdomainBase || '')
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .replace(/\/.*$/, '')
      .replace(/^\.+|\.+$/g, '');
    if (raw) resolved = raw;
  } catch {
    // Fallback to env/default
  }
  subdomainBaseCache = { value: resolved, expiresAt: now + HOST_CACHE_TTL_MS };
  return resolved;
}

async function resolveChurchIdBySubdomain(subdomain: string): Promise<string | null> {
  const clean = subdomain.trim().toLowerCase();
  if (!clean) return null;
  const cacheKey = `sub:${clean}`;
  const now = Date.now();
  const hit = hostCache.get(cacheKey);
  if (hit && hit.expiresAt > now) return hit.value;

  // Check default subdomain domain entry first, then query published_sites by subdomain
  const baseDomain = await getSubdomainBaseDomain();
  const domSnap = await db.collection('site_domains').doc(`${clean}.${baseDomain}`).get();
  let churchId = domSnap.exists ? String(domSnap.data()?.churchId || '') || null : null;
  if (!churchId) {
    const q = await db.collection('published_sites').where('subdomain', '==', clean).limit(1).get();
    if (!q.empty) churchId = q.docs[0].id;
  }
  hostCache.set(cacheKey, { value: churchId, expiresAt: now + HOST_CACHE_TTL_MS });
  return churchId;
}

async function resolveChurchIdByHost(hostname: string): Promise<string | null> {
  const now = Date.now();
  const hit = hostCache.get(hostname);
  if (hit && hit.expiresAt > now) return hit.value;

  const snap = await db.collection('site_domains').doc(hostname).get();
  const churchId = snap.exists ? String(snap.data()?.churchId || '') || null : null;
  hostCache.set(hostname, { value: churchId, expiresAt: now + HOST_CACHE_TTL_MS });
  return churchId;
}

async function loadPublishedSnapshot(churchId: string): Promise<any | null> {
  const now = Date.now();
  const watcher = snapshotWatchers.get(churchId);
  if (watcher) {
    watcher.lastAccessedAt = now;
    const hit = snapshotCache.get(churchId);
    if (hit && hit.expiresAt > now) return hit.value;
  } else {
    const hit = snapshotCache.get(churchId);
    if (hit && hit.expiresAt > now) {
      ensureSnapshotWatcher(churchId);
      return hit.value;
    }
  }

  const snap = await db.collection('published_sites').doc(churchId).get();
  const data = snap.exists ? snap.data() : null;
  snapshotCache.set(churchId, {
    value: data,
    expiresAt: now + SNAPSHOT_FALLBACK_TTL_MS,
  });
  ensureSnapshotWatcher(churchId);
  return data;
}

const THEME_TOKENS: Record<string, Record<string, string>> = {
  beacon: {
    bg: '#F5F3EE', surface: '#FFFFFF', surfaceAlt: '#ECE9E1', border: '#E2DDD3',
    text: '#1E2226', muted: '#5D646E', defaultPrimary: '#2F6FED', accent: '#9EB5E5',
    annBg: '#1D2939', annFg: '#F8FAFC', headerMode: 'primary', headerFg: '#FFFFFF',
    footerBg: '#2A2D32', footerFg: '#F3F4F6',
    headingFont: '"Oswald", system-ui, sans-serif', bodyFont: '"Montserrat", system-ui, sans-serif',
    headingTransform: 'uppercase', radiusCard: '20px', radiusBtn: '9999px',
    fontsQuery: 'family=Oswald:wght@500;600;700&family=Montserrat:wght@400;500;600;700',
    headerVariant: 'solid_brand', heroVariant: 'framed', cardVariant: 'soft_card', annPos: 'top',
  },
  cornerstone: {
    bg: '#FAF8F3', surface: '#FFFFFF', surfaceAlt: '#F1ECE1', border: '#E4DCCB',
    text: '#1B2432', muted: '#5A6270', defaultPrimary: '#C6933A', accent: '#1B2432',
    annBg: '#1B2432', annFg: '#FAF8F3', headerMode: 'surface', headerFg: '#1B2432',
    footerBg: '#1B2432', footerFg: '#F1ECE1',
    headingFont: '"Libre Baskerville", Georgia, serif', bodyFont: '"Inter", system-ui, sans-serif',
    headingTransform: 'none', radiusCard: '14px', radiusBtn: '8px',
    fontsQuery: 'family=Libre+Baskerville:ital,wght@0,400;0,700;1,400&family=Inter:wght@400;500;600;700',
    headerVariant: 'classic_center', heroVariant: 'centered_pills', cardVariant: 'classic_band', annPos: 'top',
  },
  cathedral: {
    bg: '#FCFBF8', surface: '#FFFFFF', surfaceAlt: '#EEF2EE', border: '#D7DFD8',
    text: '#1A241F', muted: '#57645C', defaultPrimary: '#274939', accent: '#3F6F58',
    annBg: '#274939', annFg: '#F8FAF8', headerMode: 'surface', headerFg: '#1A241F',
    footerBg: '#192921', footerFg: '#E9EFEA',
    headingFont: '"Playfair Display", Georgia, serif', bodyFont: '"Inter", system-ui, sans-serif',
    headingTransform: 'none', radiusCard: '2px', radiusBtn: '2px',
    fontsQuery: 'family=Playfair+Display:ital,wght@0,500;0,600;0,700;1,500&family=Inter:wght@400;500;600',
    headerVariant: 'three_tier_split', heroVariant: 'editorial_above', cardVariant: 'hairline_editorial', annPos: 'top',
  },
  revival: {
    bg: '#111216', surface: '#1C1D22', surfaceAlt: '#17181E', border: '#2E3038',
    text: '#F8FAFC', muted: '#A1A6B3', defaultPrimary: '#2563EB', accent: '#D4FF2A',
    annBg: '#2563EB', annFg: '#FFFFFF', headerMode: 'dark', headerFg: '#FFFFFF',
    footerBg: '#090A0D', footerFg: '#E5E7EB',
    headingFont: '"Oswald", system-ui, sans-serif', bodyFont: '"Plus Jakarta Sans", system-ui, sans-serif',
    headingTransform: 'uppercase', radiusCard: '14px', radiusBtn: '6px',
    fontsQuery: 'family=Oswald:wght@600;700&family=Plus+Jakarta+Sans:wght@400;500;600;700;800',
    headerVariant: 'dark_full', heroVariant: 'dark_concert', cardVariant: 'contrast_dark', annPos: 'below_hero',
  },
  table: {
    bg: '#F5F2EB', surface: '#FFFFFF', surfaceAlt: '#EFE6DC', border: '#E2D4C6',
    text: '#231915', muted: '#66534A', defaultPrimary: '#A94228', accent: '#E8C5BA',
    annBg: '#A94228', annFg: '#FFF8F5', headerMode: 'surface', headerFg: '#231915',
    footerBg: '#231915', footerFg: '#F5EDE6',
    headingFont: '"Fraunces", Georgia, serif', bodyFont: '"DM Sans", system-ui, sans-serif',
    headingTransform: 'none', radiusCard: '12px', radiusBtn: '9999px',
    fontsQuery: 'family=Fraunces:ital,wght@0,500;0,600;0,700;1,500&family=DM+Sans:wght@400;500;600;700',
    headerVariant: 'under_announcement', heroVariant: 'split_polaroid', cardVariant: 'color_blocks', annPos: 'below_nav',
  },
  editorial: {
    bg: '#EAE8E3', surface: '#FFFFFF', surfaceAlt: '#DFDDD6', border: '#C9C6BE',
    text: '#111111', muted: '#555450', defaultPrimary: '#111111', accent: '#4A4945',
    annBg: '#111111', annFg: '#F5F4F0', headerMode: 'surface', headerFg: '#111111',
    footerBg: '#111111', footerFg: '#EAE8E3',
    headingFont: '"Space Grotesk", system-ui, sans-serif', bodyFont: '"Inter", system-ui, sans-serif',
    headingTransform: 'none', radiusCard: '0px', radiusBtn: '0px',
    fontsQuery: 'family=Space+Grotesk:wght@500;600;700&family=Inter:wght@400;500;600',
    headerVariant: 'minimal_stark', heroVariant: 'floating_corner_rails', cardVariant: 'sharp_architectural', annPos: 'top',
  },
  bento: {
    bg: '#F1F5F9', surface: '#FFFFFF', surfaceAlt: '#E2E8F0', border: '#CBD5E1',
    text: '#0F172A', muted: '#475569', defaultPrimary: '#4F46E5', accent: '#0EA5E9',
    annBg: '#0F172A', annFg: '#FFFFFF', headerMode: 'surface', headerFg: '#0F172A',
    footerBg: '#0F172A', footerFg: '#E2E8F0',
    headingFont: '"Plus Jakarta Sans", system-ui, sans-serif', bodyFont: '"Inter", system-ui, sans-serif',
    headingTransform: 'none', radiusCard: '24px', radiusBtn: '14px',
    fontsQuery: 'family=Plus+Jakarta+Sans:wght@500;600;700;800&family=Inter:wght@400;500;600',
    headerVariant: 'floating_pill', heroVariant: 'bento_hub', cardVariant: 'bento_tile', annPos: 'none',
  },
  meadow: {
    bg: '#F7F3EC', surface: '#FFFFFF', surfaceAlt: '#ECE5D8', border: '#DDD3C2',
    text: '#1F2A1E', muted: '#5A6156', defaultPrimary: '#A15636', accent: '#2D5A3D',
    annBg: '#1F2A1E', annFg: '#F7F3EC', headerMode: 'bg', headerFg: '#1F2A1E',
    footerBg: '#1F2A1E', footerFg: '#EAE4D8',
    headingFont: '"Fraunces", Georgia, serif', bodyFont: '"DM Sans", system-ui, sans-serif',
    headingTransform: 'none', radiusCard: '18px', radiusBtn: '9999px',
    fontsQuery: 'family=Fraunces:ital,wght@0,500;0,600;0,700;1,500&family=DM+Sans:wght@400;500;600;700',
    headerVariant: 'stacked_parchment', heroVariant: 'lower_left_bar', cardVariant: 'circular_rustic', annPos: 'top',
  },
  stillwater: {
    bg: '#F7F5F0', surface: '#FFFFFF', surfaceAlt: '#EEEAE0', border: '#DFD9CC',
    text: '#1E2C36', muted: '#5C6B75', defaultPrimary: '#254457', accent: '#7A9BAE',
    annBg: '#254457', annFg: '#F7F5F0', headerMode: 'bg', headerFg: '#1E2C36',
    footerBg: '#1B313F', footerFg: '#EDEBE6',
    headingFont: '"Cormorant Garamond", Georgia, serif', bodyFont: '"Inter", system-ui, sans-serif',
    headingTransform: 'none', radiusCard: '8px', radiusBtn: '9999px',
    fontsQuery: 'family=Cormorant+Garamond:ital,wght@0,500;0,600;0,700;1,500&family=Inter:wght@400;500;600',
    headerVariant: 'linen_underlined', heroVariant: 'panoramic_below_cta', cardVariant: 'airy_unboxed', annPos: 'top',
  },
  monolith: {
    bg: '#FFFFFF', surface: '#FFFFFF', surfaceAlt: '#F4F4F5', border: '#111111',
    text: '#111111', muted: '#52525B', defaultPrimary: '#1E34C9', accent: '#111111',
    annBg: '#111111', annFg: '#FFFFFF', headerMode: 'surface', headerFg: '#111111',
    footerBg: '#111111', footerFg: '#FFFFFF',
    headingFont: '"Space Grotesk", system-ui, sans-serif', bodyFont: '"Inter", system-ui, sans-serif',
    headingTransform: 'uppercase', radiusCard: '0px', radiusBtn: '0px',
    fontsQuery: 'family=Space+Grotesk:wght@600;700&family=Inter:wght@400;500;600;700',
    headerVariant: 'swiss_flush', heroVariant: 'swiss_poster', cardVariant: 'swiss_rules', annPos: 'top',
  },
  northshore: {
    bg: '#F7F6F2', surface: '#FFFFFF', surfaceAlt: '#EFECE5', border: '#DFDBD2',
    text: '#1B2A38', muted: '#546472', defaultPrimary: '#E85D4A', accent: '#1B2A38',
    annBg: '#1B2A38', annFg: '#F8FAFC', headerMode: 'bg', headerFg: '#1B2A38',
    footerBg: '#1B2A38', footerFg: '#F1F5F9',
    headingFont: '"Plus Jakarta Sans", system-ui, sans-serif', bodyFont: '"Plus Jakarta Sans", system-ui, sans-serif',
    accentFont: '"Caveat", cursive',
    headingTransform: 'none', radiusCard: '20px', radiusBtn: '9999px',
    fontsQuery: 'family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=Caveat:wght@600;700',
    headerVariant: 'northshore_clean', heroVariant: 'editorial_card_stage', cardVariant: 'editorial_rounded',
    annPos: 'none', darkSermonBand: '1',
  },
  citylight: {
    bg: '#FAF8F3', surface: '#FFFFFF', surfaceAlt: '#F2ECE0', border: '#E5DCCB',
    text: '#172B3A', muted: '#52606D', defaultPrimary: '#172B3A', accent: '#E2A03F',
    annBg: '#172B3A', annFg: '#FAF8F3', headerMode: 'bg', headerFg: '#172B3A',
    footerBg: '#172B3A', footerFg: '#F2ECE0',
    headingFont: '"Plus Jakarta Sans", system-ui, sans-serif', bodyFont: '"Plus Jakarta Sans", system-ui, sans-serif',
    accentFont: '"Instrument Serif", Georgia, serif',
    headingTransform: 'none', radiusCard: '18px', radiusBtn: '9999px',
    fontsQuery: 'family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=Instrument+Serif:ital@0;1',
    headerVariant: 'cream_editorial', heroVariant: 'arched_split_bar', cardVariant: 'warm_editorial',
    annPos: 'none', fullBleedHero: '1',
  },
  foothills: {
    bg: '#F6F3EC', surface: '#FFFFFF', surfaceAlt: '#ECE7DC', border: '#DBD3C4',
    text: '#243028', muted: '#57645A', defaultPrimary: '#B85D3B', accent: '#243028',
    annBg: '#243028', annFg: '#F6F3EC', headerMode: 'dark', headerFg: '#FFFFFF',
    footerBg: '#243028', footerFg: '#ECE7DC',
    headingFont: '"Cormorant Garamond", Georgia, serif', bodyFont: '"Inter", system-ui, sans-serif',
    accentFont: '"Cormorant Garamond", Georgia, serif',
    headingTransform: 'none', radiusCard: '2px', radiusBtn: '2px',
    fontsQuery: 'family=Cormorant+Garamond:ital,wght@0,500;0,600;0,700;1,400;1,600&family=Inter:wght@400;500;600;700',
    headerVariant: 'transparent_overlay', heroVariant: 'fullbleed_heritage', cardVariant: 'heritage_sharp',
    annPos: 'none', fullBleedHero: '1', overlayHeader: '1',
  },
  parish: {
    bg: '#F9F6F0', surface: '#FFFFFF', surfaceAlt: '#F0EBE1', border: '#E2DACB',
    text: '#1C2A24', muted: '#59665F', defaultPrimary: '#C15B3E', accent: '#1E3A2F',
    annBg: '#1E3A2F', annFg: '#F9F6F0', headerMode: 'bg', headerFg: '#1C2A24',
    footerBg: '#1E3A2F', footerFg: '#F2EEE6',
    headingFont: '"Plus Jakarta Sans", system-ui, sans-serif', bodyFont: '"Plus Jakarta Sans", system-ui, sans-serif',
    accentFont: '"Playfair Display", Georgia, serif',
    headingTransform: 'none', radiusCard: '16px', radiusBtn: '9999px',
    fontsQuery: 'family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=Playfair+Display:ital,wght@0,600;0,700;1,500',
    headerVariant: 'parish_cream', heroVariant: 'fullbleed_steeple', cardVariant: 'parish_clean',
    annPos: 'none', fullBleedHero: '1',
  },
  commons: {
    bg: '#F8FAFB', surface: '#FFFFFF', surfaceAlt: '#EDF3F5', border: '#DCE6E9',
    text: '#1C242B', muted: '#52626E', defaultPrimary: '#189AA7', accent: '#2563EB',
    annBg: '#1C242B', annFg: '#FFFFFF', headerMode: 'surface', headerFg: '#1C242B',
    footerBg: '#1C242B', footerFg: '#E6EEF1',
    headingFont: '"Plus Jakarta Sans", system-ui, sans-serif', bodyFont: '"Inter", system-ui, sans-serif',
    headingTransform: 'none', radiusCard: '18px', radiusBtn: '9999px',
    fontsQuery: 'family=Plus+Jakarta+Sans:wght@500;600;700;800&family=Inter:wght@400;500;600;700',
    headerVariant: 'frosted_overlay_pill', heroVariant: 'fullbleed_community', cardVariant: 'community_clean',
    annPos: 'none', fullBleedHero: '1', overlayHeader: '1',
  },
  meridian: {
    bg: '#FFFFFF', surface: '#FFFFFF', surfaceAlt: '#F4F6F5', border: '#E4E7E5',
    text: '#383838', muted: '#6E716E', defaultPrimary: '#F15827', accent: '#41ACAF',
    annBg: '#383838', annFg: '#FFFFFF', headerMode: 'surface', headerFg: '#383838',
    footerBg: '#26282A', footerFg: '#F5F6F5',
    headingFont: '"Barlow Condensed", system-ui, sans-serif', bodyFont: '"Plus Jakarta Sans", system-ui, sans-serif',
    accentFont: '"Barlow Condensed", system-ui, sans-serif',
    headingTransform: 'uppercase', radiusCard: '0px', radiusBtn: '0px',
    fontsQuery: 'family=Barlow+Condensed:wght@600;700;800&family=Plus+Jakarta+Sans:wght@400;500;600;700',
    headerVariant: 'meridian_sharp', heroVariant: 'framed_social_rail', cardVariant: 'sharp_architectural',
    annPos: 'none', fullBleedHero: '1', darkSermonBand: '1', verticalSectionRails: '1',
  },
};

const SSR_DEFAULT_VERTICAL_RAIL_LABELS: Record<string, string> = {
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

const SSR_BADGE_ICONS: Record<string, string> = {
  baby: '<circle cx="12" cy="12" r="9"/><path d="M9 12h.01M15 12h.01"/><path d="M9.5 15.5a3.5 3.5 0 0 0 5 0"/><path d="M12 3c1 1.5 1 3-1 3.5"/>',
  crown: '<path d="M3 18h18l-1.5-10-4.5 4-3-6-3 6-4.5-4z"/><path d="M4 21h16"/>',
  zap: '<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>',
  send: '<path d="M22 2 11 13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  heart: '<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/>',
  music: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
  book: '<path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/>',
  compass: '<circle cx="12" cy="12" r="10"/><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"/>',
  sparkles: '<path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3Z"/>',
  star: '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>',
  globe: '<circle cx="12" cy="12" r="10"/><path d="M2 12h20"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>',
};

const SSR_ACCENT_PALETTE = [
  '#38BDF8', '#F97316', '#DC2626', '#0D9488', '#4F46E5', '#CA8A04', '#EC4899', '#059669',
];

function ssrResolveAccent(raw: unknown, idx: number): string {
  if (typeof raw === 'string') {
    const t = raw.trim();
    if (/^#[0-9a-fA-F]{6}$/.test(t)) return t.toUpperCase();
    if (/^#[0-9a-fA-F]{3}$/.test(t)) return `#${t[1]}${t[1]}${t[2]}${t[2]}${t[3]}${t[3]}`.toUpperCase();
  }
  return SSR_ACCENT_PALETTE[idx % SSR_ACCENT_PALETTE.length];
}

function ssrBadgeFg(hex: string): string {
  const m = /^#([0-9a-fA-F]{6})$/.exec(hex);
  if (!m) return '#ffffff';
  const n = parseInt(m[1], 16);
  const yiq = (((n >> 16) & 255) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000;
  return yiq >= 175 ? '#0f172a' : '#ffffff';
}

function ssrBadgeSvg(iconKey: unknown, size = 18): string {
  const inner = typeof iconKey === 'string' ? SSR_BADGE_ICONS[iconKey.trim()] : '';
  if (!inner) return '';
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
}

function ssrResolveBentoStyle(
  cardStyle: unknown,
  idx: number,
  hasImg: boolean
): 'tall_photo' | 'short_photo' | 'tinted_card' | 'clean_card' {
  if (
    cardStyle === 'tall_photo' ||
    cardStyle === 'short_photo' ||
    cardStyle === 'tinted_card' ||
    cardStyle === 'clean_card'
  ) {
    return cardStyle;
  }
  const slot = idx % 6;
  if (slot === 0 || slot === 4) return hasImg ? 'tall_photo' : slot === 0 ? 'tinted_card' : 'clean_card';
  if (slot === 1) return 'tinted_card';
  if (slot === 2) return hasImg ? 'short_photo' : 'clean_card';
  return 'clean_card';
}

function renderSsrAccentCards(
  items: any[],
  opts: {
    colsPref: string;
    showImages: boolean;
    ratioCss: string;
    scaledMinHeight: number;
    showFilterChips: boolean;
    filterPrompt?: string;
    basePrefix: string;
  }
): string {
  const categories: string[] = [];
  const seen = new Set<string>();
  for (const it of items) {
    const label = String(it.category || it.ageGroup || '').trim();
    if (!label) continue;
    const key = label.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      categories.push(label);
    }
  }

  const filterHtml =
    opts.showFilterChips && categories.length > 1
      ? `<div class="s-vbc-filter-box" data-vbc-filter-bar="1">
          <p class="s-vbc-filter-prompt">${escapeHtml(opts.filterPrompt || 'Who are you looking for a place for?')}</p>
          <div class="s-vbc-filter-pills">
            <button type="button" class="s-vbc-pill is-active" data-vbc-filter="all" aria-pressed="true"><span class="s-vbc-pill-chk" aria-hidden="true">&#10003;</span> All</button>
            ${categories
              .map(
                cat =>
                  `<button type="button" class="s-vbc-pill" data-vbc-filter="${escapeHtml(cat.toLowerCase())}" aria-pressed="false">${escapeHtml(cat)}</button>`
              )
              .join('')}
          </div>
          <p class="s-vbc-filter-status" role="status" aria-live="polite" data-vbc-filter-status="1">Showing ${items.length} of ${items.length} ${items.length === 1 ? 'ministry' : 'ministries'}</p>
        </div>`
      : '';

  const colsCls =
    opts.colsPref === '4'
      ? 's-min-cols-4'
      : opts.colsPref === '3'
      ? 's-min-cols-3'
      : 's-min-cols-2';

  const mediaAspect = opts.ratioCss === '1/1' ? '1/1' : opts.ratioCss === '16/9' ? '16/9' : '16/10';
  const mediaStyle = opts.scaledMinHeight
    ? `position:relative;width:100%;height:${opts.scaledMinHeight}px;overflow:hidden;flex-shrink:0`
    : `position:relative;width:100%;aspect-ratio:${mediaAspect};overflow:hidden;flex-shrink:0`;

  const cardsHtml = items
    .map((m, idx) => {
      const accent = ssrResolveAccent(m.accentColor, idx);
      const badgeFg = ssrBadgeFg(accent);
      const badgeLabel = String(m.ageGroup || m.category || '').trim();
      const filterKey = String(m.category || m.ageGroup || '').trim().toLowerCase();
      const hasPhoto = opts.showImages && Boolean(m.imageUrl);
      const rawHref = typeof m.ctaHref === 'string' ? m.ctaHref.trim() : '';
      const href = rawHref ? safeUrl(rawHref, opts.basePrefix) : '';
      const isExt = /^https?:\/\//i.test(rawHref);
      const iconHtml = m.icon ? ssrBadgeSvg(m.icon, 12) : '';

      return `<article class="s-card s-vbc-acard" data-vbc-cat="${escapeHtml(filterKey)}" style="padding:0;overflow:hidden;display:flex;flex-direction:column;border-top:4px solid ${accent}">
        ${
          hasPhoto
            ? `<div style="${mediaStyle};background:linear-gradient(135deg,${accent},#0f172a)"><img loading="lazy" class="s-vbc-zoom" src="${escapeHtml(safeUrl(m.imageUrl))}" alt="${escapeHtml(m.name || '')}" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block;${getSsrImageFocusCss(m.imageFocus)}" /></div>`
            : ''
        }
        <div style="padding:24px;display:flex;flex-direction:column;flex:1">
          <div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-bottom:10px">
            ${
              badgeLabel
                ? `<span class="s-vbc-age-pill" style="background:${accent};color:${badgeFg}">${iconHtml}${escapeHtml(badgeLabel)}</span>`
                : ''
            }
            ${
              m.schedule
                ? `<span class="s-muted" style="font-size:.78rem;font-weight:600">${escapeHtml(m.schedule)}</span>`
                : ''
            }
          </div>
          <h3 class="s-h3" style="font-family:var(--font-h);font-size:1.3rem;margin:0 0 8px">${escapeHtml(m.name || m.title || '')}</h3>
          ${
            m.description
              ? `<p class="s-muted" style="margin:0;white-space:pre-line;flex:1;line-height:1.6">${escapeHtml(m.description)}</p>`
              : ''
          }
          ${
            href
              ? `<div style="margin-top:16px"><a class="s-link-more" style="color:${accent}" href="${escapeHtml(href)}"${isExt ? ' target="_blank" rel="noopener noreferrer"' : ''}>${escapeHtml(m.ctaLabel || 'Learn More')} &rarr;</a></div>`
              : ''
          }
        </div>
      </article>`;
    })
    .join('');

  return `<div data-vbc-filter-wrap="1" data-total="${items.length}">${filterHtml}<div class="${colsCls}">${cardsHtml}</div></div>`;
}

function renderSsrPortraitTiles(
  items: any[],
  opts: {
    colsPref: string;
    showBannerTile?: boolean;
    bannerTitle?: string;
    bannerSubtitle?: string;
    bannerHref?: string;
    bannerImageUrl?: string;
    bannerImageFocus?: any;
    basePrefix: string;
  }
): string {
  const colsCls =
    opts.colsPref === '2'
      ? 's-min-cols-2'
      : opts.colsPref === '4'
      ? 's-min-cols-4'
      : 's-min-cols-3';

  const tilesHtml = items
    .map((it, idx) => {
      const accent = ssrResolveAccent(it.accentColor, idx);
      const iconFg = ssrBadgeFg(accent);
      const iconHtml = it.icon ? ssrBadgeSvg(it.icon, 18) : '';
      const rawHref = typeof it.ctaHref === 'string' ? it.ctaHref.trim() : '';
      const href = rawHref ? safeUrl(rawHref, opts.basePrefix) : '';
      const isExt = /^https?:\/\//i.test(rawHref) || Boolean(it.openInNewTab);
      const title = it.title || it.name || '';
      const meta = [it.ageGroup, it.schedule].filter(Boolean).join(' · ') || it.subtitle || it.description || '';
      const eyebrowTxt = it.eyebrow || it.category || '';
      const inner = `
        ${
          it.imageUrl
            ? `<img loading="lazy" class="s-vbc-zoom" src="${escapeHtml(safeUrl(it.imageUrl))}" alt="${escapeHtml(title)}" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block;${getSsrImageFocusCss(it.imageFocus)}" />`
            : `<div style="position:absolute;inset:0;background:linear-gradient(155deg,${accent} 0%,#1e293b 85%)"></div>`
        }
        <div class="s-vbc-scrim"></div>
        <div class="s-vbc-ptile-body">
          ${iconHtml ? `<span class="s-vbc-icon-dot" style="background:${accent};color:${iconFg}">${iconHtml}</span>` : ''}
          ${eyebrowTxt ? `<div class="s-vbc-ptile-eyebrow">${escapeHtml(eyebrowTxt)}</div>` : ''}
          <h3 class="s-vbc-ptile-title">${escapeHtml(title)}</h3>
          ${meta ? `<p class="s-vbc-ptile-sub">${escapeHtml(meta)}</p>` : ''}
          <span class="s-vbc-ptile-arrow">${it.ctaLabel ? `${escapeHtml(it.ctaLabel)} ` : ''}&rarr;</span>
        </div>`;

      if (href) {
        return `<a class="s-vbc-ptile" href="${escapeHtml(href)}"${isExt ? ' target="_blank" rel="noopener noreferrer"' : ''}>${inner}</a>`;
      }
      return `<article class="s-vbc-ptile">${inner}</article>`;
    })
    .join('');

  let bannerHtml = '';
  if (opts.showBannerTile) {
    const bHref = safeUrl(opts.bannerHref || '/ministries', opts.basePrefix);
    const bExt = /^https?:\/\//i.test(String(opts.bannerHref || ''));
    bannerHtml = `<a class="s-vbc-wide-banner" href="${escapeHtml(bHref)}"${bExt ? ' target="_blank" rel="noopener noreferrer"' : ''}>
      ${
        opts.bannerImageUrl
          ? `<img loading="lazy" class="s-vbc-zoom" src="${escapeHtml(safeUrl(opts.bannerImageUrl))}" alt="${escapeHtml(opts.bannerTitle || 'All Ministries')}" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block;${getSsrImageFocusCss(opts.bannerImageFocus)}" />`
          : `<div style="position:absolute;inset:0;background:linear-gradient(125deg,var(--primary) 0%,#0f172a 100%)"></div>`
      }
      <div class="s-vbc-wide-scrim"></div>
      <div class="s-vbc-wide-body">
        <h3 class="s-vbc-ptile-title" style="font-size:1.75rem">${escapeHtml(opts.bannerTitle || 'All Ministries')}</h3>
        <p class="s-vbc-ptile-sub" style="font-size:.95rem">${escapeHtml(opts.bannerSubtitle || 'Every age and stage — find where you belong.')}</p>
        <span class="s-vbc-ptile-arrow" style="margin-top:8px">Explore &rarr;</span>
      </div>
    </a>`;
  }

  return `<div style="display:grid;gap:24px"><div class="${colsCls}">${tilesHtml}</div>${bannerHtml}</div>`;
}

function renderSsrFlipCarousel(
  items: any[],
  opts: { label: string; basePrefix: string }
): string {
  const count = items.length;
  const slidesHtml = items
    .map((it, idx) => {
      const accent = ssrResolveAccent(it.accentColor, idx);
      const iconFg = ssrBadgeFg(accent);
      const iconHtml = it.icon ? ssrBadgeSvg(it.icon, 18) : '';
      const title = it.title || it.name || '';
      const eyebrowTxt = it.eyebrow || it.category || it.ageGroup || '';
      const frontSub = it.subtitle || it.schedule || '';
      const backBody = it.description || it.subtitle || [it.ageGroup, it.schedule].filter(Boolean).join(' · ');
      const rawHref = typeof it.ctaHref === 'string' ? it.ctaHref.trim() : '';
      const href = rawHref ? safeUrl(rawHref, opts.basePrefix) : '';
      const isExt = /^https?:\/\//i.test(rawHref) || Boolean(it.openInNewTab);

      return `<div class="s-vbc-fliptile" role="group" aria-roledescription="slide" aria-label="${idx + 1} of ${count}">
        <div class="s-vbc-fliptile-in">
          <div class="s-vbc-fliptile-face s-vbc-fliptile-front" style="background:linear-gradient(155deg,${accent} 0%,#0f172a 95%)">
            ${
              it.imageUrl
                ? `<img loading="lazy" src="${escapeHtml(safeUrl(it.imageUrl))}" alt="${escapeHtml(title)}" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block;${getSsrImageFocusCss(it.imageFocus)}" />`
                : ''
            }
            <div class="s-vbc-scrim" style="${it.imageUrl ? '' : 'background:linear-gradient(180deg,rgba(255,255,255,.08),rgba(15,23,42,.45))'}"></div>
            <div style="position:relative;z-index:2;display:flex;justify-content:space-between;align-items:flex-start;gap:8px">
              ${iconHtml ? `<span class="s-vbc-icon-dot" style="background:${accent};color:${iconFg}">${iconHtml}</span>` : '<span></span>'}
              ${eyebrowTxt ? `<span class="s-vbc-chip-dark">${escapeHtml(eyebrowTxt)}</span>` : ''}
            </div>
            <div style="position:relative;z-index:2;display:grid;gap:8px">
              <h3 class="s-vbc-ptile-title" style="font-size:1.55rem">${escapeHtml(title)}</h3>
              ${frontSub ? `<p class="s-vbc-ptile-sub">${escapeHtml(frontSub)}</p>` : ''}
              <button type="button" class="s-vbc-flip-trigger" data-vbc-flip-btn="1" aria-expanded="false">Details &#8635;</button>
            </div>
          </div>
          <div class="s-vbc-fliptile-face s-vbc-fliptile-back" style="background:linear-gradient(160deg,color-mix(in srgb,${accent} 86%,#0f172a) 0%,#0f172a 100%)">
            <div style="display:grid;gap:10px">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
                <span class="s-vbc-ptile-eyebrow">${escapeHtml(eyebrowTxt || 'Explore')}</span>
                <button type="button" class="s-vbc-flip-close" data-vbc-flip-btn="1" aria-label="Flip ${escapeHtml(title)} back">&#8635;</button>
              </div>
              <h3 class="s-vbc-ptile-title">${escapeHtml(title)}</h3>
              ${it.schedule ? `<div style="font-size:.78rem;font-weight:700;opacity:.88">${escapeHtml(it.schedule)}</div>` : ''}
              ${backBody ? `<p style="margin:0;font-size:.9rem;line-height:1.55;opacity:.92">${escapeHtml(backBody)}</p>` : ''}
            </div>
            ${
              href
                ? `<a class="s-vbc-back-cta" href="${escapeHtml(href)}"${isExt ? ' target="_blank" rel="noopener noreferrer"' : ''}>${escapeHtml(it.ctaLabel || 'Learn More')} &rarr;</a>`
                : ''
            }
          </div>
        </div>
      </div>`;
    })
    .join('');

  return `<section class="s-vbc-carousel" data-vbc-carousel="1" aria-roledescription="carousel" aria-label="${escapeHtml(opts.label)}">
    <div class="s-vbc-track" tabindex="0" role="group" aria-label="Cards">${slidesHtml}</div>
    ${
      count > 1
        ? `<div class="s-vbc-car-nav">
            <button type="button" class="s-vbc-car-btn" data-vbc-dir="-1" aria-label="Previous tile">&larr;</button>
            <button type="button" class="s-vbc-car-btn" data-vbc-dir="1" aria-label="Next tile">&rarr;</button>
          </div>`
        : ''
    }
    <p class="s-sr-only" role="status" aria-live="polite" data-vbc-carousel-status="1"></p>
  </section>`;
}

function renderSsrBentoMosaic(items: any[], basePrefix: string): string {
  const cardsHtml = items
    .map((it, idx) => {
      const styleMode = ssrResolveBentoStyle(it.cardStyle, idx, Boolean(it.imageUrl));
      const isPhoto = styleMode === 'tall_photo' || styleMode === 'short_photo';
      const isTall = styleMode === 'tall_photo';
      const isTinted = styleMode === 'tinted_card';
      const accent = typeof it.accentColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(it.accentColor) ? it.accentColor : 'var(--primary)';
      const title = it.title || '';
      const subTxt = it.subtitle || it.description || '';
      const rawHref = typeof it.ctaHref === 'string' ? it.ctaHref.trim() : '';
      const href = rawHref ? safeUrl(rawHref, basePrefix) : '';
      const isExt = /^https?:\/\//i.test(rawHref) || Boolean(it.openInNewTab);

      if (isPhoto) {
        const inner = `
          ${
            it.imageUrl
              ? `<img loading="lazy" class="s-vbc-zoom" src="${escapeHtml(safeUrl(it.imageUrl))}" alt="${escapeHtml(title)}" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block;${getSsrImageFocusCss(it.imageFocus)}" />`
              : `<div style="position:absolute;inset:0;background:linear-gradient(155deg,${accent} 0%,#0f172a 100%)"></div>`
          }
          <div class="s-vbc-scrim"></div>
          <div class="s-vbc-bento-pbody">
            <div style="min-width:0">
              ${it.eyebrow ? `<div class="s-vbc-ptile-eyebrow">${escapeHtml(it.eyebrow)}</div>` : ''}
              <h3 class="s-vbc-ptile-title" style="font-size:1.55rem">${escapeHtml(title)}</h3>
              ${subTxt ? `<p class="s-vbc-ptile-sub">${escapeHtml(subTxt)}</p>` : ''}
            </div>
            <span class="s-vbc-bento-circle" style="color:${accent}" aria-hidden="true">&rarr;</span>
          </div>`;
        const cls = `s-vbc-bento-photo${isTall ? ' is-tall' : ''}`;
        return href
          ? `<a class="${cls}" href="${escapeHtml(href)}"${isExt ? ' target="_blank" rel="noopener noreferrer"' : ''}>${inner}</a>`
          : `<article class="${cls}">${inner}</article>`;
      }

      const bgCss = isTinted
        ? `background:color-mix(in srgb,${accent} 10%,var(--surface));border-color:color-mix(in srgb,${accent} 22%,var(--border))`
        : '';
      const inner = `
        <div class="s-vbc-bento-tbody">
          <div>
            <div class="s-vbc-dash" style="background:${accent}"></div>
            ${it.eyebrow ? `<div class="s-eyebrow" style="color:${accent};margin-bottom:4px">${escapeHtml(it.eyebrow)}</div>` : ''}
            <h3 class="s-h3" style="font-family:var(--font-h);font-size:1.5rem;margin:0 0 6px">${escapeHtml(title)}</h3>
            ${subTxt ? `<p style="margin:0;font-size:.92rem;line-height:1.5;color:${isTinted ? accent : 'var(--muted)'}">${escapeHtml(subTxt)}</p>` : ''}
          </div>
          <span class="s-link-more" style="color:${accent}">${it.ctaLabel ? `${escapeHtml(it.ctaLabel)} ` : ''}&rarr;</span>
        </div>`;

      return href
        ? `<a class="s-card s-vbc-bento-text" style="padding:0;text-decoration:none;color:inherit;${bgCss}" href="${escapeHtml(href)}"${isExt ? ' target="_blank" rel="noopener noreferrer"' : ''}>${inner}</a>`
        : `<article class="s-card s-vbc-bento-text" style="padding:0;${bgCss}">${inner}</article>`;
    })
    .join('');

  return `<div class="s-vbc-bento">${cardsHtml}</div>`;
}

function renderSsrNumberedStepsSplit(
  headerHtml: string,
  items: any[],
  opts: {
    featureImageUrl?: string;
    featureImageFocus?: any;
    reverseColumns?: boolean;
    primaryCta?: { label?: string; href?: string; openInNewTab?: boolean };
    basePrefix: string;
  }
): string {
  const rowsHtml = items
    .map((it, idx) => {
      const num = String(idx + 1);
      const title = it.title || '';
      const body = it.description || it.subtitle || '';
      const rawHref = typeof it.ctaHref === 'string' ? it.ctaHref.trim() : '';
      const href = rawHref ? safeUrl(rawHref, opts.basePrefix) : '';
      const isExt = /^https?:\/\//i.test(rawHref) || Boolean(it.openInNewTab);
      return `<li class="s-vbc-nstep">
        <div class="s-vbc-nchip-wrap">
          <span class="s-vbc-nchip-num" aria-hidden="true">${num}</span>
          <div class="s-vbc-nchip-img">
            ${
              it.imageUrl
                ? `<img loading="lazy" src="${escapeHtml(safeUrl(it.imageUrl))}" alt="${escapeHtml(title)}" style="width:100%;height:100%;object-fit:cover;display:block;${getSsrImageFocusCss(it.imageFocus)}" />`
                : `<span class="s-vbc-nchip-fallback">${num}</span>`
            }
          </div>
        </div>
        <div style="min-width:0;padding-top:6px">
          <h3 class="s-h3" style="font-family:var(--font-h);font-size:1.18rem;margin:0 0 4px">${escapeHtml(title)}</h3>
          ${body ? `<p class="s-muted" style="margin:0;font-size:.92rem;line-height:1.55">${escapeHtml(body)}</p>` : ''}
          ${
            href && it.ctaLabel
              ? `<div style="margin-top:6px"><a class="s-link-more" style="font-size:.82rem" href="${escapeHtml(href)}"${isExt ? ' target="_blank" rel="noopener noreferrer"' : ''}>${escapeHtml(it.ctaLabel)} &rarr;</a></div>`
              : ''
          }
        </div>
      </li>`;
    })
    .join('');

  const ctaLabel = opts.primaryCta?.label ? String(opts.primaryCta.label).trim() : '';
  const ctaRawHref = opts.primaryCta?.href ? String(opts.primaryCta.href).trim() : '';
  const ctaHtml =
    ctaLabel && ctaRawHref
      ? `<div style="margin-top:24px"><a class="s-btn s-btn-primary" href="${escapeHtml(safeUrl(ctaRawHref, opts.basePrefix))}"${opts.primaryCta?.openInNewTab || /^https?:\/\//i.test(ctaRawHref) ? ' target="_blank" rel="noopener noreferrer"' : ''}>${escapeHtml(ctaLabel)} &rarr;</a></div>`
      : '';

  const stepsCol = `<div class="s-vbc-nsplit-steps">${headerHtml}<ol class="s-vbc-nlist">${rowsHtml}</ol>${ctaHtml}</div>`;
  const mediaCol = `<div class="s-vbc-nsplit-media">
    ${
      opts.featureImageUrl
        ? `<img loading="lazy" src="${escapeHtml(safeUrl(opts.featureImageUrl))}" alt="Welcome" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block;${getSsrImageFocusCss(opts.featureImageFocus)}" />`
        : `<div style="position:absolute;inset:0;background:linear-gradient(145deg,var(--primary),#0f172a)"></div>`
    }
  </div>`;

  return `<div class="s-vbc-nsplit${opts.reverseColumns ? ' is-rev' : ''}">${stepsCol}${mediaCol}</div>`;
}

function renderSsrCommunityPhotoStrip(
  items: any[],
  opts: { label: string; basePrefix: string }
): string {
  const count = items.length;
  const slidesHtml = items
    .map((it, idx) => {
      const isWide = idx % 2 === 0;
      const accent = ssrResolveAccent(it.accentColor, idx);
      const title = it.title || '';
      const subTxt = it.subtitle || '';
      const rawHref = typeof it.ctaHref === 'string' ? it.ctaHref.trim() : '';
      const href = rawHref ? safeUrl(rawHref, opts.basePrefix) : '';
      const isExt = /^https?:\/\//i.test(rawHref) || Boolean(it.openInNewTab);
      const inner = `
        ${
          it.imageUrl
            ? `<img loading="lazy" class="s-vbc-zoom" src="${escapeHtml(safeUrl(it.imageUrl))}" alt="${escapeHtml(title || `Photo ${idx + 1}`)}" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block;${getSsrImageFocusCss(it.imageFocus)}" />`
            : `<div style="position:absolute;inset:0;background:linear-gradient(145deg,${accent},#0f172a)"></div>`
        }
        ${
          title || subTxt
            ? `<div class="s-vbc-strip-cap">${title ? `<div style="font-size:.88rem;font-weight:700">${escapeHtml(title)}</div>` : ''}${subTxt ? `<div style="font-size:.76rem;opacity:.82">${escapeHtml(subTxt)}</div>` : ''}</div>`
            : ''
        }`;
      const cls = `s-vbc-strip-card${isWide ? ' is-wide' : ''}`;
      return href
        ? `<a class="${cls}" role="group" aria-roledescription="slide" aria-label="${idx + 1} of ${count}" href="${escapeHtml(href)}"${isExt ? ' target="_blank" rel="noopener noreferrer"' : ''}>${inner}</a>`
        : `<figure class="${cls}" role="group" aria-roledescription="slide" aria-label="${idx + 1} of ${count}">${inner}</figure>`;
    })
    .join('');

  return `<section class="s-vbc-carousel" data-vbc-carousel="1" aria-roledescription="carousel" aria-label="${escapeHtml(opts.label)}">
    <div class="s-vbc-track" tabindex="0" role="group" aria-label="Community photos">${slidesHtml}</div>
    ${
      count > 1
        ? `<div class="s-vbc-car-nav">
            <button type="button" class="s-vbc-car-btn" data-vbc-dir="-1" aria-label="Previous photo">&larr;</button>
            <button type="button" class="s-vbc-car-btn" data-vbc-dir="1" aria-label="Next photo">&rarr;</button>
          </div>`
        : ''
    }
    <p class="s-sr-only" role="status" aria-live="polite" data-vbc-carousel-status="1"></p>
  </section>`;
}

function getSsrVerticalRailLabel(block: any): string {
  if (!block || block.type === 'hero') return '';
  const custom = typeof block.eyebrow === 'string' ? block.eyebrow.trim() : '';
  if (custom) return custom.slice(0, 32).toUpperCase();
  return SSR_DEFAULT_VERTICAL_RAIL_LABELS[String(block.type || '')] || 'CHURCH LIFE';
}

function resolveSsrThemeKey(themeId?: string): string {
  const aliases: Record<string, string> = {
    sanctuary: 'cathedral',
    harbor: 'stillwater',
    evergreen: 'meadow',
    midnight: 'revival',
  };
  const key = (themeId && (THEME_TOKENS[themeId] ? themeId : aliases[themeId])) || 'beacon';
  return THEME_TOKENS[key] ? key : 'beacon';
}

function resolveSsrTheme(themeId?: string): Record<string, string> {
  return THEME_TOKENS[resolveSsrThemeKey(themeId)] || THEME_TOKENS.beacon;
}

function normalizeSsrHex(raw?: string): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed.toUpperCase();
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    const [, r, g, b] = trimmed;
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  return null;
}

function ssrHexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function ssrRelLum(hex: string): number {
  const [r, g, b] = ssrHexToRgb(hex).map(v => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function ssrContrastText(bgHex: string, darkColor = '#111827', lightColor = '#FFFFFF'): string {
  const lumBg = ssrRelLum(bgHex);
  const lumL = ssrRelLum(lightColor);
  const lumD = ssrRelLum(darkColor);
  const rL = (Math.max(lumBg, lumL) + 0.05) / (Math.min(lumBg, lumL) + 0.05);
  const rD = (Math.max(lumBg, lumD) + 0.05) / (Math.min(lumBg, lumD) + 0.05);
  return rL >= rD ? lightColor : darkColor;
}

function ssrMixHex(hexA: string, hexB: string, weightB: number): string {
  const [r1, g1, b1] = ssrHexToRgb(hexA);
  const [r2, g2, b2] = ssrHexToRgb(hexB);
  const w = Math.max(0, Math.min(1, weightB));
  const toH = (n: number) => Math.round(n).toString(16).padStart(2, '0').toUpperCase();
  return `#${toH(r1 + (r2 - r1) * w)}${toH(g1 + (g2 - g1) * w)}${toH(b1 + (b2 - b1) * w)}`;
}

function resolveSsrThemeColors(themeId?: string, brand?: any) {
  const key = resolveSsrThemeKey(themeId);
  const t = THEME_TOKENS[key] || THEME_TOKENS.beacon;
  const ov = brand?.colorOverrides && typeof brand.colorOverrides === 'object' ? brand.colorOverrides : {};

  const ovPrimary = normalizeSsrHex(ov.primary);
  const ovAccent = normalizeSsrHex(ov.accent);
  const ovBg = normalizeSsrHex(ov.background);
  const ovSurface = normalizeSsrHex(ov.surface);
  const ovFooterBg = normalizeSsrHex(ov.footerBg);
  const ovText = normalizeSsrHex(ov.text);

  const beaconBrand = key === 'beacon' ? normalizeSsrHex(brand?.primaryColor) : null;
  const primary = ovPrimary || beaconBrand || t.defaultPrimary;
  const primaryFg = ovPrimary || beaconBrand ? ssrContrastText(primary) : '#FFFFFF';

  const accent = ovAccent || t.accent || primary;
  const accentFg = ssrContrastText(accent, '#172B3A', '#FFFFFF');

  const bg = ovBg || t.bg;
  const bgIsDark = ssrRelLum(bg) < 0.22;

  const surface = ovSurface || (ovBg ? (bgIsDark ? ssrMixHex(bg, '#FFFFFF', 0.07) : '#FFFFFF') : t.surface);
  const surfaceAlt = ovBg
    ? bgIsDark
      ? ssrMixHex(bg, '#FFFFFF', 0.045)
      : ssrMixHex(bg, '#000000', 0.045)
    : t.surfaceAlt;
  const text = ovText || (ovBg ? (bgIsDark ? '#F8FAFC' : '#18212B') : t.text);
  const muted = ovText || ovBg ? ssrMixHex(text, bg, 0.36) : t.muted;
  const border = ovBg || ovSurface || ovText ? ssrMixHex(text, bg, bgIsDark ? 0.8 : 0.86) : t.border;

  const footerBg = ovFooterBg || t.footerBg;
  const footerFg = ovFooterBg ? ssrContrastText(footerBg, '#111827', '#F8FAFC') : t.footerFg;

  const baseAnnBg = t.annBg || t.footerBg;
  let annBg = baseAnnBg;
  if (ovFooterBg && baseAnnBg.toUpperCase() === t.footerBg.toUpperCase()) {
    annBg = footerBg;
  } else if (ovPrimary && baseAnnBg.toUpperCase() === t.defaultPrimary.toUpperCase()) {
    annBg = primary;
  }
  const annFg = annBg.toUpperCase() !== baseAnnBg.toUpperCase() ? ssrContrastText(annBg) : t.annFg || '#FFFFFF';

  const headerBg =
    t.headerMode === 'primary'
      ? primary
      : t.headerMode === 'dark'
      ? footerBg
      : t.headerMode === 'bg'
      ? bg
      : surface;

  const headerChanged =
    (t.headerMode === 'primary' && primary !== t.defaultPrimary) ||
    (t.headerMode === 'dark' && Boolean(ovFooterBg)) ||
    (t.headerMode === 'bg' && Boolean(ovBg)) ||
    (t.headerMode === 'surface' && Boolean(ovSurface || ovBg));
  const headerFg = headerChanged ? ssrContrastText(headerBg, '#111827', '#FFFFFF') : t.headerFg;

  const rCard =
    t.radiusCard === '0px'
      ? '0px'
      : brand?.borderRadius === 'sharp'
      ? '4px'
      : brand?.borderRadius === 'pill'
      ? '24px'
      : t.radiusCard;
  const rBtn =
    t.radiusCard === '0px'
      ? '0px'
      : brand?.borderRadius === 'sharp'
      ? '4px'
      : brand?.borderRadius === 'pill'
      ? '9999px'
      : t.radiusBtn;

  return {
    bg, surface, surfaceAlt, border, text, muted,
    primary, primaryFg, accent, accentFg,
    annBg, annFg, headerBg, headerFg, footerBg, footerFg,
    rCard, rBtn,
  };
}

const SSR_DIRECT_IFRAME_SANDBOX =
  'allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-downloads allow-modals allow-presentation allow-storage-access-by-user-activation';
const SSR_DIRECT_IFRAME_ALLOW =
  'accelerometer; autoplay; clipboard-write; encrypted-media; fullscreen; gyroscope; picture-in-picture; payment; web-share';
const SSR_ALLOWED_REFERRER_POLICIES = new Set([
  'no-referrer',
  'no-referrer-when-downgrade',
  'origin',
  'origin-when-cross-origin',
  'strict-origin',
  'strict-origin-when-cross-origin',
]);

interface SsrDirectExternalIframe {
  src: string;
  title?: string;
  width: string;
  maxWidth?: string;
  heightPx?: number;
  aspectPaddingBottom?: string;
  aspectRatio?: string;
  borderRadius?: string;
  align: 'left' | 'center' | 'right';
  referrerPolicy: string;
}

function decodeSsrHtmlAttrEntities(val: string): string {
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

function parseSsrSafeTagAttrs(attrStr: string): Record<string, string> | null {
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
    if (name.startsWith('on') || name === 'srcdoc' || name === 'sandbox') return null;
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
      attrs[name] = decodeSsrHtmlAttrEntities(val);
    } else {
      attrs[name] = '';
    }
  }
  return attrs;
}

function parseSsrStyleMap(raw?: string): Record<string, string> {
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

function parseSsrClampedPx(raw?: string, min = 100, max = 2400): number | undefined {
  if (!raw) return undefined;
  const m = raw.trim().match(/^(\d+(?:\.\d+)?)\s*(?:px)?$/i);
  if (!m) return undefined;
  const n = Number(m[1]);
  if (!Number.isFinite(n) || n <= 0) return undefined;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function parseSsrSafeWidthCss(raw?: string): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  const pct = trimmed.match(/^(\d+(?:\.\d+)?)%$/);
  if (pct) {
    const n = Number(pct[1]);
    if (Number.isFinite(n) && n > 0 && n <= 100) return `${n}%`;
    return undefined;
  }
  const px = parseSsrClampedPx(trimmed, 120, 2400);
  return px ? `${px}px` : undefined;
}

function isSsrPrivateOrLocalHost(hostname: string): boolean {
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
    if (clean.startsWith('::ffff:')) return isSsrPrivateOrLocalHost(clean.slice(7));
    return false;
  }
  if (!clean.includes('.')) return true;
  if (/^[\d.]+$/.test(clean)) {
    const parts = clean.split('.').map(p => Number(p));
    if (parts.length !== 4 || parts.some(n => !Number.isInteger(n) || n < 0 || n > 255)) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127 || a >= 224) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }
  return false;
}

function extractSsrDirectExternalIframe(rawHtml: string, currentHost?: string): SsrDirectExternalIframe | null {
  if (typeof rawHtml !== 'string' || !rawHtml.trim()) return null;
  let body = rawHtml.replace(/<!--[\s\S]*?-->/g, '').trim();
  if (!body) return null;

  let wrapperAspectPadding: string | undefined;
  let wrapperAspectRatio: string | undefined;
  let wrapperBorderRadius: string | undefined;
  let wrapperWidth: string | undefined;
  let wrapperMaxWidth: string | undefined;
  let wrapperHeightPx: number | undefined;
  let align: 'left' | 'center' | 'right' | undefined;

  for (let depth = 0; depth < 2; depth++) {
    const wrapMatch = body.match(/^<(div|p|center|section|figure)\b([^<>]*)>([\s\S]*)<\/\1>$/i);
    if (!wrapMatch) break;
    const tagName = wrapMatch[1].toLowerCase();
    const wrapAttrs = parseSsrSafeTagAttrs(wrapMatch[2] || '');
    if (!wrapAttrs) return null;

    if (tagName === 'center') align = 'center';
    const wStyle = parseSsrStyleMap(wrapAttrs.style);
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

    const isRatioBox = wStyle.position === 'relative' || wStyle.height === '0' || wStyle.height === '0px';
    if (isRatioBox && !wrapperAspectPadding) {
      const padRaw = wStyle['padding-bottom'] || wStyle['padding-top'];
      const pm = padRaw?.trim().match(/^(\d+(?:\.\d+)?)%$/);
      if (pm) {
        const pn = Number(pm[1]);
        if (Number.isFinite(pn) && pn >= 10 && pn <= 250) wrapperAspectPadding = `${pn}%`;
      }
    }
    if (!wrapperAspectRatio && wStyle['aspect-ratio']) {
      const am = wStyle['aspect-ratio'].trim().match(/^(\d+(?:\.\d+)?)\s*(?:\/\s*(\d+(?:\.\d+)?))?$/);
      if (am) {
        const a = Number(am[1]);
        const b = am[2] !== undefined ? Number(am[2]) : 1;
        if (Number.isFinite(a) && Number.isFinite(b) && a > 0 && b > 0) {
          wrapperAspectRatio = am[2] !== undefined ? `${a} / ${b}` : String(a);
        }
      }
    }
    if (!wrapperBorderRadius && wStyle['border-radius']) {
      const rm = wStyle['border-radius'].trim().match(/^(\d+(?:\.\d+)?)(px|rem|em|%)$/i);
      if (rm && Number(rm[1]) >= 0 && Number(rm[1]) <= 999) {
        wrapperBorderRadius = `${Number(rm[1])}${rm[2].toLowerCase()}`;
      }
    }
    if (!wrapperWidth) wrapperWidth = parseSsrSafeWidthCss(wStyle.width);
    if (!wrapperMaxWidth) wrapperMaxWidth = parseSsrSafeWidthCss(wStyle['max-width']);
    if (!wrapperHeightPx && wStyle.height !== '0' && wStyle.height !== '0px') {
      wrapperHeightPx = parseSsrClampedPx(wStyle.height);
    }

    body = wrapMatch[3].trim();
  }

  const iframeMatch = body.match(/^<iframe\b([^<>]*)>([^<]*)<\/iframe>$/i);
  if (!iframeMatch) return null;

  const iframeAttrs = parseSsrSafeTagAttrs(iframeMatch[1] || '');
  if (!iframeAttrs || !iframeAttrs.src) return null;

  let parsed: URL;
  try {
    parsed = new URL(iframeAttrs.src.trim());
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.origin === 'null') {
    return null;
  }
  if (isSsrPrivateOrLocalHost(parsed.hostname)) return null;

  if (currentHost && currentHost.trim()) {
    try {
      const currentOrigin = /^https?:\/\//i.test(currentHost.trim())
        ? currentHost.trim()
        : `https://${currentHost.trim()}`;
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
        if (pageUrl.origin === 'null' || parsed.origin === pageUrl.origin) return null;
      }
    } catch {
      return null;
    }
  }

  const iStyle = parseSsrStyleMap(iframeAttrs.style);
  const width = parseSsrSafeWidthCss(iStyle.width) || parseSsrSafeWidthCss(iframeAttrs.width) || wrapperWidth || '100%';
  const maxWidth = parseSsrSafeWidthCss(iStyle['max-width']) || wrapperMaxWidth;
  const heightPx =
    parseSsrClampedPx(iStyle.height) ||
    parseSsrClampedPx(iframeAttrs.height) ||
    parseSsrClampedPx(iStyle['min-height']) ||
    wrapperHeightPx;
  let aspectRatio = wrapperAspectRatio;
  if (iStyle['aspect-ratio']) {
    const am = iStyle['aspect-ratio'].trim().match(/^(\d+(?:\.\d+)?)\s*(?:\/\s*(\d+(?:\.\d+)?))?$/);
    if (am) {
      const a = Number(am[1]);
      const b = am[2] !== undefined ? Number(am[2]) : 1;
      if (Number.isFinite(a) && Number.isFinite(b) && a > 0 && b > 0) {
        aspectRatio = am[2] !== undefined ? `${a} / ${b}` : String(a);
      }
    }
  }
  let borderRadius = wrapperBorderRadius;
  if (iStyle['border-radius']) {
    const rm = iStyle['border-radius'].trim().match(/^(\d+(?:\.\d+)?)(px|rem|em|%)$/i);
    if (rm && Number(rm[1]) >= 0 && Number(rm[1]) <= 999) {
      borderRadius = `${Number(rm[1])}${rm[2].toLowerCase()}`;
    }
  }

  const rawTitle = typeof iframeAttrs.title === 'string' ? iframeAttrs.title.trim().slice(0, 120) : '';
  const rawRefPolicy = (iframeAttrs.referrerpolicy || '').trim().toLowerCase();
  const referrerPolicy = SSR_ALLOWED_REFERRER_POLICIES.has(rawRefPolicy)
    ? rawRefPolicy
    : 'strict-origin-when-cross-origin';
  const resolvedAlign: 'left' | 'center' | 'right' = align || (width.endsWith('px') ? 'center' : 'left');

  return {
    src: parsed.toString(),
    ...(rawTitle ? { title: rawTitle } : {}),
    width,
    ...(maxWidth ? { maxWidth } : {}),
    ...(heightPx ? { heightPx } : {}),
    ...(wrapperAspectPadding ? { aspectPaddingBottom: wrapperAspectPadding } : {}),
    ...(aspectRatio ? { aspectRatio } : {}),
    ...(borderRadius ? { borderRadius } : {}),
    align: resolvedAlign,
    referrerPolicy,
  };
}

function renderBlockHtml(block: any, snapshot: any, basePrefix = '', host = ''): string {
  const theme = resolveSsrTheme(snapshot.themeId);
  const hv = theme.heroVariant;
  const cv = theme.cardVariant;
  const heading = block.heading ? `<h2 class="s-h2">${escapeHtml(block.heading)}</h2>` : '';
  const eyebrow = block.eyebrow ? `<p class="s-eyebrow">${escapeHtml(block.eyebrow)}</p>` : '';
  const sub = block.subheading ? `<p class="s-sub">${escapeHtml(block.subheading)}</p>` : '';

  switch (block.type) {
    case 'hero': {
      const imgs: string[] = Array.isArray(block.data?.images) ? block.data.images.filter(Boolean) : [];
      const heroImg = imgs[0] || '';
      const heroFocus = getSsrBlockImageFocus(block.data, heroImg, 0);
      const addr = snapshot.churchInfo?.address || {};
      const cityState = [addr.city, addr.state].filter(Boolean).join(', ');
      const fullAddr = [addr.street, cityState, addr.zip].filter(Boolean).join(' · ');
      const times: any[] = Array.isArray(snapshot.churchInfo?.serviceTimes) ? snapshot.churchInfo.serviceTimes : [];
      const latestSermon = (Array.isArray(snapshot.sermons) ? snapshot.sermons : []).find((s: any) => !s.isShort);
      const pCta = block.data?.primaryCta?.label
        ? `<a class="s-btn s-btn-primary" href="${escapeHtml(safeUrl(block.data.primaryCta.href, basePrefix))}">${escapeHtml(block.data.primaryCta.label)} &rarr;</a>`
        : '';
      const sCta = block.data?.secondaryCta?.label
        ? `<a class="s-btn s-btn-outline-light" href="${escapeHtml(safeUrl(block.data.secondaryCta.href, basePrefix))}">${escapeHtml(block.data.secondaryCta.label)}</a>`
        : '';
      const heroVideo = getSsrBlockVideo(block);
      const watchBtn = renderSsrHeroWatchBtn(heroVideo, block.heading || snapshot.brand?.churchName || 'Hero Video');

      if (hv === 'editorial_card_stage') {
        const svcLine =
          times
            .slice(0, 2)
            .map(t => `${t.day} · ${t.time}`)
            .join('  •  ') || 'Sundays at 9:00 & 11:00 AM';
        const quickCards = [
          {
            eyebrow: 'NEW HERE',
            title: "I'm New",
            sub: 'Plan your visit & what to expect',
            href: safeUrl(block.data?.primaryCta?.href || '/visit', basePrefix),
            img: imgs[1] || heroImg,
            ext: false,
          },
          {
            eyebrow: 'SERMONS',
            title: 'Watch a Message',
            sub: 'Catch up on recent Sunday teaching',
            href: safeUrl(block.data?.secondaryCta?.href || '/sermons', basePrefix),
            img: latestSermon?.thumbnailUrl || imgs[2] || heroImg,
            ext: false,
          },
          {
            eyebrow: 'GENEROSITY',
            title: snapshot.churchInfo?.givingUrl ? 'Give Online' : 'Get Connected',
            sub: snapshot.churchInfo?.givingUrl
              ? 'Partner with our local & global mission'
              : 'Find a small group or ministry team',
            href: safeUrl(snapshot.churchInfo?.givingUrl || '/groups', basePrefix),
            img: imgs[3] || heroImg,
            ext: Boolean(snapshot.churchInfo?.givingUrl),
          },
        ];
        const nsScrim = 'linear-gradient(to top,color-mix(in srgb,var(--footer-bg) 78%,transparent),color-mix(in srgb,var(--footer-bg) 12%,transparent))';
        const stageHtml =
          heroVideo && heroVideo.mode === 'playable'
            ? `<div style="border-radius:26px;overflow:hidden;border:1px solid var(--border);box-shadow:0 20px 50px rgba(27,42,56,.14)">${renderSsrPlayableVideo(heroVideo, block.heading || 'Hero Video', true)}</div>`
            : `<div class="s-hero s-hero-pad-stage s-bg-host" style="border-radius:26px;text-align:left;align-items:flex-end;justify-content:space-between;box-shadow:0 20px 50px rgba(0,0,0,.16);${
                heroVideo || heroImg
                  ? 'background:var(--footer-bg)'
                  : 'background:linear-gradient(135deg,var(--footer-bg),color-mix(in srgb,var(--footer-bg) 75%,#ffffff))'
              }">
                ${
                  heroVideo
                    ? `${renderSsrAmbientVideo(heroVideo, true)}<div class="s-bg-scrim" aria-hidden="true" style="background:${nsScrim}"></div>`
                    : renderSsrHeroImgBackdrop(heroImg, heroFocus, nsScrim)
                }
                <div class="s-bg-inner" style="width:100%;display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:space-between;gap:16px">
                  ${(() => {
                    if (block.data?.showPills === false) return '<div></div>';
                    const customPills = Array.isArray(block.data?.pills)
                      ? block.data.pills.map((x: any) => String(x || '').trim()).filter(Boolean).slice(0, 4)
                      : null;
                    if (customPills) {
                      if (customPills.length === 0) return '<div></div>';
                      return `<div style="display:inline-flex;flex-wrap:wrap;align-items:center;gap:8px;padding:11px 20px;border-radius:999px;background:rgba(255,255,255,.95);color:#0f172a;font-size:.84rem;font-weight:700;box-shadow:0 10px 28px rgba(0,0,0,.22)"><span style="color:var(--primary)">&#128339; ${escapeHtml(customPills.join(' · '))}</span></div>`;
                    }
                    return `<div style="display:inline-flex;flex-wrap:wrap;align-items:center;gap:8px;padding:11px 20px;border-radius:999px;background:rgba(255,255,255,.95);color:#0f172a;font-size:.84rem;font-weight:700;box-shadow:0 10px 28px rgba(0,0,0,.22)">
                    <span style="color:var(--primary)">&#128339; ${escapeHtml(svcLine)}</span>
                    ${cityState ? `<span style="color:#475569">&middot; ${escapeHtml(cityState)}</span>` : ''}
                  </div>`;
                  })()}
                  <a href="${escapeHtml(safeUrl(block.data?.primaryCta?.href || '/visit', basePrefix))}" class="s-ns-stamp">
                    <span>Get</span><span>Connected</span><span>&rarr;</span>
                  </a>
                </div>
              </div>`;

        return `
          <div style="padding:18px 0 8px;display:grid;gap:30px">
            <div style="max-width:740px">
              <p style="font-family:var(--font-accent);color:var(--primary);font-size:1.75rem;font-weight:700;line-height:1.1;margin:0 0 10px">${escapeHtml(block.eyebrow || 'Welcome home')}</p>
              <h1 class="s-h1" style="font-weight:800;letter-spacing:-.025em">${escapeHtml(block.heading || snapshot.brand?.churchName)}</h1>
              ${block.subheading ? `<p class="s-muted" style="font-size:1.08rem;max-width:620px;margin:0 0 24px">${escapeHtml(block.subheading)}</p>` : ''}
              <div class="s-cta-row" style="justify-content:flex-start">
                ${pCta}
                ${block.data?.secondaryCta?.label ? `<a class="s-btn" style="border:2px solid var(--text);color:var(--text);background:transparent" href="${escapeHtml(safeUrl(block.data.secondaryCta.href, basePrefix))}">&#9654; ${escapeHtml(block.data.secondaryCta.label)}</a>` : ''}
                ${watchBtn}
              </div>
            </div>
            ${stageHtml}
            <div class="s-grid-3">
              ${quickCards
                .map(
                  c => `
                <a class="s-ns-qcard s-bg-host" href="${escapeHtml(c.href)}"${c.ext ? ' target="_blank" rel="noopener noreferrer"' : ''}>
                  ${c.img ? `<img class="s-bg-img" loading="lazy" src="${escapeHtml(safeUrl(c.img))}" alt="${escapeHtml(c.title)}" style="opacity:.55;${getSsrImageFocusCss(getSsrBlockImageFocus(block.data, c.img))}" />` : ''}
                  <div class="s-bg-scrim" aria-hidden="true" style="background:linear-gradient(to top,color-mix(in srgb,var(--footer-bg) 94%,transparent),color-mix(in srgb,var(--footer-bg) 52%,transparent),color-mix(in srgb,var(--footer-bg) 20%,transparent))"></div>
                  <div class="s-bg-inner">
                    <div style="font-size:.66rem;font-weight:800;letter-spacing:.18em;text-transform:uppercase;color:color-mix(in srgb,var(--primary) 52%,#ffffff)">${escapeHtml(c.eyebrow)}</div>
                    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:4px">
                      <strong style="font-size:1.25rem;color:#fff">${escapeHtml(c.title)}</strong>
                      <span style="color:#fff">&rarr;</span>
                    </div>
                    <div style="font-size:.8rem;color:rgba(255,255,255,.8);margin-top:3px">${escapeHtml(c.sub)}</div>
                  </div>
                </a>`
                )
                .join('')}
            </div>
          </div>`;
      }

      if (hv === 'arched_split_bar') {
        const rawH = String(block.heading || snapshot.brand?.churchName || 'See you Sunday.').trim();
        const words = rawH.split(/\s+/);
        const leadW = words.length > 1 ? words.slice(0, -1).join(' ') : '';
        const accW = words[words.length - 1] || rawH;
        const insetImg = imgs[1] || heroImg;
        const mapQ = encodeURIComponent([addr.street, addr.city, addr.state, addr.zip].filter(Boolean).join(', '));
        const rightStage = heroVideo
          ? `<div style="border-radius:26px;overflow:hidden;border:1px solid var(--border);box-shadow:0 20px 50px rgba(0,0,0,.16)">${
              heroVideo.mode === 'playable'
                ? renderSsrPlayableVideo(heroVideo, rawH, true)
                : `<div class="s-bg-host" style="aspect-ratio:4/3;min-height:340px;background:var(--footer-bg)">${renderSsrAmbientVideo(heroVideo, true)}</div>`
            }</div>`
          : `<div class="s-cl-stage">
              <div class="s-cl-arch">
                ${heroImg ? `<img src="${escapeHtml(safeUrl(heroImg))}" alt="${escapeHtml(rawH)}" style="${getSsrImageFocusCss(heroFocus)}" />` : ''}
              </div>
              <div class="s-cl-sun" aria-hidden="true">&#10022;</div>
              ${insetImg ? `<div class="s-cl-pol"><span style="display:block;overflow:hidden;aspect-ratio:4/3"><img src="${escapeHtml(safeUrl(insetImg))}" alt="Our church family" style="width:100%;height:100%;object-fit:cover;display:block;${getSsrImageFocusCss(getSsrBlockImageFocus(block.data, insetImg, 1))}" /></span><div>Our church family</div></div>` : ''}
            </div>`;
        return `
          <div style="width:100%">
            <div class="s-wrap s-cl-grid">
              <div>
                <p style="font-size:.74rem;font-weight:800;letter-spacing:.18em;text-transform:uppercase;color:color-mix(in srgb,var(--accent) 72%,var(--text));margin:0 0 14px">${escapeHtml(block.eyebrow || cityState || 'JOIN US THIS WEEKEND')}</p>
                <h1 class="s-h1" style="font-weight:800;letter-spacing:-.02em;font-size:clamp(2rem,1.15rem + 3.5vw,3.8rem)">
                  ${leadW ? `${escapeHtml(leadW)} ` : ''}<span style="position:relative;display:inline-block"><span style="font-family:var(--font-accent);font-style:italic;font-weight:400;font-size:1.12em">${escapeHtml(accW)}</span><svg viewBox="0 0 200 14" preserveAspectRatio="none" aria-hidden="true" style="position:absolute;left:0;bottom:-6px;width:100%;height:12px;pointer-events:none"><path d="M3 10.5C52 3.5 142 2.5 197 8.5" fill="none" stroke="var(--accent)" stroke-width="4.5" stroke-linecap="round" /></svg></span>
                </h1>
                ${block.subheading ? `<p class="s-muted" style="font-size:1.08rem;max-width:540px;margin:16px 0 26px">${escapeHtml(block.subheading)}</p>` : ''}
                <div class="s-cta-row" style="justify-content:flex-start">
                  ${pCta}
                  ${block.data?.secondaryCta?.label ? `<a class="s-btn" style="background:var(--surface);border:1px solid var(--border);color:var(--text)" href="${escapeHtml(safeUrl(block.data.secondaryCta.href, basePrefix))}">&#9654; ${escapeHtml(block.data.secondaryCta.label)}</a>` : ''}
                  ${watchBtn}
                </div>
              </div>
              <div>${rightStage}</div>
            </div>
            <div style="background:var(--footer-bg);color:var(--footer-fg)">
              <div class="s-wrap s-cl-bar">
                <div>
                  <div style="font-size:.68rem;font-weight:800;letter-spacing:.16em;text-transform:uppercase;color:var(--accent)">Service Time</div>
                  <div style="font-size:.92rem;font-weight:700;margin-top:5px">${escapeHtml(times.slice(0, 2).map(t => `${t.day} · ${t.time}`).join(' | ') || 'Sundays at 9:00 & 11:00 AM')}</div>
                </div>
                <div class="s-cl-bar-div">
                  <div style="font-size:.68rem;font-weight:800;letter-spacing:.16em;text-transform:uppercase;color:var(--accent)">Get Directions</div>
                  <div style="font-size:.92rem;font-weight:700;margin-top:5px">${escapeHtml(fullAddr || 'Visit us this Sunday')}</div>
                  ${mapQ ? `<a href="https://www.google.com/maps/search/?api=1&query=${mapQ}" target="_blank" rel="noopener noreferrer" style="display:inline-block;margin-top:5px;font-size:.78rem;font-weight:600;color:var(--footer-fg);opacity:.85">Open in Maps &#8599;</a>` : ''}
                </div>
                <div class="s-cl-bar-div">
                  <div style="font-size:.68rem;font-weight:800;letter-spacing:.16em;text-transform:uppercase;color:var(--accent)">Kids &amp; First-Time Guests</div>
                  <div style="font-size:.9rem;margin-top:5px;opacity:.92">${escapeHtml(snapshot.churchInfo?.nurseryNote || 'Safe, welcoming kids classes every Sunday.')}</div>
                  <a href="${escapeHtml(safeUrl('/visit', basePrefix))}" style="display:inline-block;margin-top:5px;font-size:.78rem;font-weight:700;color:var(--accent);text-decoration:none">Plan your visit &rarr;</a>
                </div>
              </div>
            </div>
          </div>`;
      }

      if (hv === 'fullbleed_heritage') {
        const sundayLine =
          times
            .slice(0, 2)
            .map(t => `${t.day} AT ${t.time}`)
            .join(' · ') || 'SUNDAYS AT 10:00 AM';
        const fhScrim = 'linear-gradient(to bottom,color-mix(in srgb,var(--footer-bg) 72%,transparent),color-mix(in srgb,var(--footer-bg) 48%,transparent),color-mix(in srgb,var(--footer-bg) 78%,transparent))';
        return `
          <div class="s-hero s-hero-pad-fullbleed s-bg-host" style="border-radius:0;background:var(--footer-bg)">
            ${
              heroVideo
                ? `${renderSsrAmbientVideo(heroVideo, true)}<div class="s-bg-scrim" aria-hidden="true" style="background:${fhScrim}"></div>`
                : renderSsrHeroImgBackdrop(heroImg, heroFocus, fhScrim)
            }
            <div class="s-hero-inner s-bg-inner">
              <div style="display:flex;align-items:center;justify-content:center;gap:14px;opacity:.8;margin-bottom:20px" aria-hidden="true">
                <span style="height:1px;width:54px;background:rgba(255,255,255,.55)"></span>
                <span style="font-size:.72rem">&#9670;</span>
                <span style="height:1px;width:54px;background:rgba(255,255,255,.55)"></span>
              </div>
              <h1 class="s-h1" style="font-size:clamp(2.1rem,1.2rem + 4vw,4.4rem);font-weight:600;line-height:1.04">${escapeHtml(block.heading || snapshot.brand?.churchName)}</h1>
              ${block.subheading ? `<p style="font-family:var(--font-h);font-style:italic;font-size:clamp(1.2rem,2.2vw,1.55rem);opacity:.92;margin:0 auto 24px;max-width:640px">${escapeHtml(block.subheading)}</p>` : ''}
              ${
                block.data?.showPills !== false
                  ? `<div style="margin-bottom:26px">
                <span style="display:inline-block;padding:8px 20px;border:1px solid rgba(255,255,255,.6);background:rgba(0,0,0,.22);font-size:.7rem;font-weight:700;letter-spacing:.22em;text-transform:uppercase">${escapeHtml(block.eyebrow || sundayLine)}</span>
              </div>`
                  : ''
              }
              <div class="s-cta-row">
                ${block.data?.primaryCta?.label ? `<a class="s-btn s-btn-primary" style="text-transform:uppercase;letter-spacing:.16em;font-size:.76rem;padding:14px 30px" href="${escapeHtml(safeUrl(block.data.primaryCta.href, basePrefix))}">${escapeHtml(block.data.primaryCta.label)} &rarr;</a>` : ''}
                ${block.data?.secondaryCta?.label ? `<a class="s-btn s-btn-outline-light" style="text-transform:uppercase;letter-spacing:.16em;font-size:.76rem;padding:14px 30px;border-width:1px" href="${escapeHtml(safeUrl(block.data.secondaryCta.href, basePrefix))}">${escapeHtml(block.data.secondaryCta.label)}</a>` : ''}
                ${watchBtn}
              </div>
            </div>
          </div>`;
      }

      if (hv === 'fullbleed_steeple') {
        const timesSummary =
          times
            .slice(0, 2)
            .map(t => `${t.day} at ${t.time}`)
            .join(' · ') || 'Sundays at 9:00 & 11:00 AM';
        const stScrim = 'linear-gradient(to right,color-mix(in srgb,var(--footer-bg) 90%,transparent),color-mix(in srgb,var(--footer-bg) 60%,transparent),color-mix(in srgb,var(--footer-bg) 22%,transparent))';
        return `
          <div class="s-hero s-hero-pad-steeple s-bg-host" style="border-radius:0;text-align:left;justify-content:flex-start;background:var(--footer-bg)">
            ${
              heroVideo
                ? `${renderSsrAmbientVideo(heroVideo, true)}<div class="s-bg-scrim" aria-hidden="true" style="background:${stScrim}"></div>`
                : renderSsrHeroImgBackdrop(heroImg, heroFocus, stScrim)
            }
            <div class="s-wrap s-bg-inner" style="width:100%">
              <div style="max-width:650px">
                <p style="font-size:.74rem;font-weight:800;letter-spacing:.2em;text-transform:uppercase;color:color-mix(in srgb,var(--primary) 42%,#ffffff);margin:0 0 12px">${escapeHtml(block.eyebrow || cityState || 'WELCOME HOME')}</p>
                <h1 class="s-h1" style="font-weight:800;letter-spacing:-.02em">${escapeHtml(block.heading || snapshot.brand?.churchName)}</h1>
                ${block.subheading ? `<p class="s-hero-sub" style="max-width:560px;margin-bottom:18px">${escapeHtml(block.subheading)}</p>` : ''}
                <div style="display:flex;flex-wrap:wrap;gap:16px;font-size:.86rem;font-weight:600;opacity:.9;margin-bottom:26px">
                  <span>&#128339; ${escapeHtml(timesSummary)}</span>
                  ${cityState ? `<span>&#128205; ${escapeHtml(cityState)}</span>` : ''}
                </div>
                <div class="s-cta-row" style="justify-content:flex-start">
                  ${pCta}
                  ${block.data?.secondaryCta?.label ? `<a class="s-btn" style="background:rgba(255,255,255,.16);border:1px solid rgba(255,255,255,.38);color:#fff;backdrop-filter:blur(6px)" href="${escapeHtml(safeUrl(block.data.secondaryCta.href, basePrefix))}">&#9654; ${escapeHtml(block.data.secondaryCta.label)}</a>` : ''}
                  ${watchBtn}
                </div>
              </div>
            </div>
          </div>`;
      }

      if (hv === 'fullbleed_community') {
        const cmScrim = 'linear-gradient(to bottom,color-mix(in srgb,var(--footer-bg) 68%,transparent),color-mix(in srgb,var(--footer-bg) 45%,transparent),color-mix(in srgb,var(--footer-bg) 76%,transparent))';
        return `
          <div class="s-hero s-hero-pad-fullbleed s-bg-host" style="border-radius:0;background:var(--footer-bg)">
            ${
              heroVideo
                ? `${renderSsrAmbientVideo(heroVideo, true)}<div class="s-bg-scrim" aria-hidden="true" style="background:${cmScrim}"></div>`
                : renderSsrHeroImgBackdrop(heroImg, heroFocus, cmScrim)
            }
            <div class="s-hero-inner s-bg-inner" style="max-width:860px">
              <div style="margin-bottom:18px">
                <span style="display:inline-block;padding:6px 18px;background:#fff;color:#0f172a;font-size:.74rem;font-weight:800;letter-spacing:.18em;text-transform:uppercase;transform:rotate(-1deg);box-shadow:0 10px 24px rgba(0,0,0,.22)">${escapeHtml(block.eyebrow || 'WELCOME HOME!')}</span>
              </div>
              <h1 class="s-h1" style="font-weight:800;letter-spacing:-.025em">${escapeHtml(block.heading || snapshot.brand?.churchName)}</h1>
              ${block.subheading ? `<p class="s-hero-sub" style="max-width:640px;margin:0 auto 22px">${escapeHtml(block.subheading)}</p>` : ''}
              ${(() => {
                if (block.data?.showPills === false) return '';
                const customPills = Array.isArray(block.data?.pills)
                  ? block.data.pills.map((x: any) => String(x || '').trim()).filter(Boolean).slice(0, 4)
                  : null;
                if (customPills) {
                  return customPills.length
                    ? `<div style="display:flex;flex-wrap:wrap;justify-content:center;gap:8px;margin-bottom:28px">${customPills
                        .map(
                          p =>
                            `<span class="s-pill" style="margin:0;border:1px solid rgba(255,255,255,.28);backdrop-filter:blur(6px)">${escapeHtml(p)}</span>`
                        )
                        .join('')}</div>`
                    : '';
                }
                return times.length || cityState
                  ? `<div style="display:flex;flex-wrap:wrap;justify-content:center;gap:8px;margin-bottom:28px">
                      ${times.slice(0, 2).map(t => `<span class="s-pill" style="margin:0;border:1px solid rgba(255,255,255,.28);backdrop-filter:blur(6px)">${escapeHtml(t.day)} &middot; ${escapeHtml(t.time)}</span>`).join('')}
                      ${cityState ? `<span class="s-pill" style="margin:0;border:1px solid rgba(255,255,255,.28);backdrop-filter:blur(6px)">${escapeHtml(cityState)}</span>` : ''}
                    </div>`
                  : '';
              })()}
              <div class="s-cta-row">
                ${pCta}
                ${block.data?.secondaryCta?.label ? `<a class="s-btn" style="background:rgba(255,255,255,.16);border:1px solid rgba(255,255,255,.42);color:#fff;backdrop-filter:blur(6px)" href="${escapeHtml(safeUrl(block.data.secondaryCta.href, basePrefix))}">&#9654; ${escapeHtml(block.data.secondaryCta.label)}</a>` : ''}
                ${watchBtn}
              </div>
            </div>
          </div>`;
      }

      if (hv === 'framed_social_rail') {
        const heroSocials = resolveSsrChurchSocialLinks(snapshot.churchInfo).slice(0, 5);
        const merScrim = 'linear-gradient(to bottom,rgba(15,23,42,.28) 0%,rgba(15,23,42,.42) 55%,rgba(15,23,42,.52) 100%)';
        const merEyebrow =
          block.eyebrow ||
          (addr.city ? `WELCOME TO ${String(addr.city).toUpperCase()}` : 'WELCOME TO OUR CHURCH');
        const merPrimaryCta = block.data?.primaryCta?.label
          ? `<a class="s-btn" style="background:linear-gradient(220deg,#68BC5A 0%,var(--accent) 100%);color:#fff;border-radius:0;padding:13px 32px;letter-spacing:.12em;text-transform:uppercase;box-shadow:0 8px 22px rgba(0,0,0,.18)" href="${escapeHtml(safeUrl(block.data.primaryCta.href || '/visit', basePrefix))}">${escapeHtml(block.data.primaryCta.label)}</a>`
          : '';
        const merSecondaryCta = block.data?.secondaryCta?.label
          ? `<a class="s-btn" style="border:2px solid rgba(255,255,255,.85);color:#fff;background:transparent;border-radius:0;padding:12px 28px;letter-spacing:.1em;text-transform:uppercase" href="${escapeHtml(safeUrl(block.data.secondaryCta.href || '/sermons', basePrefix))}">${escapeHtml(block.data.secondaryCta.label)}</a>`
          : '';
        return `
          <div class="s-mer-hero">
            <div class="s-mer-grid">
              <div class="s-mer-rail" aria-label="Social media links">
                ${heroSocials
                  .map(
                    item =>
                      `<a class="s-mer-soc-link" href="${escapeHtml(safeUrl(item.url))}" target="_blank" rel="noopener noreferrer" title="${escapeHtml(item.label)}" aria-label="${escapeHtml(item.label)}">${renderSsrSocialIconSvg(item.platform, 20)}</a>`
                  )
                  .join('')}
              </div>

              <div class="s-mer-frame s-bg-host">
                ${
                  heroVideo
                    ? `${renderSsrAmbientVideo(heroVideo, true)}<div class="s-bg-scrim" aria-hidden="true" style="background:${merScrim}"></div>`
                    : renderSsrHeroImgBackdrop(heroImg, heroFocus, merScrim)
                }
                <div class="s-hero-inner s-bg-inner" style="max-width:860px;padding:72px 24px">
                  <p style="font-size:clamp(.88rem,1.4vw,1.1rem);font-weight:700;letter-spacing:.16em;text-transform:uppercase;color:rgba(255,255,255,.95);margin:0 0 10px">${escapeHtml(merEyebrow)}</p>
                  <h1 class="s-h1" style="font-size:clamp(2.9rem,6.5vw,5.4rem);font-weight:800;line-height:.95;letter-spacing:-.02em;text-transform:uppercase;margin:0 0 14px">${escapeHtml(block.heading || snapshot.brand?.churchName)}</h1>
                  ${block.subheading ? `<p class="s-hero-sub" style="max-width:600px;margin:0 auto 24px;color:rgba(255,255,255,.92)">${escapeHtml(block.subheading)}</p>` : ''}
                  <div class="s-cta-row" style="margin-top:16px">
                    ${merPrimaryCta}
                    ${merSecondaryCta}
                    ${watchBtn}
                  </div>
                </div>
              </div>

              <div class="s-mer-rail">
                <button type="button" class="s-mer-scroll" aria-label="Scroll to next section" onclick="var s=this.closest('section');if(s&&s.nextElementSibling){s.nextElementSibling.scrollIntoView({behavior:'smooth',block:'start'})}else{window.scrollBy({top:560,behavior:'smooth'})}">
                  <span class="s-mer-scroll-txt">SCROLL</span>
                  <svg width="14" height="44" viewBox="0 0 14 44" fill="none" aria-hidden="true">
                    <line x1="7" y1="0" x2="7" y2="41" stroke="currentColor" stroke-width="1.5"/>
                    <polyline points="2,35 7,41 12,35" stroke="currentColor" stroke-width="1.5" fill="none"/>
                  </svg>
                </button>
              </div>
            </div>
          </div>`;
      }

      if (hv === 'editorial_above') {
        const mediaHtml = heroVideo
          ? heroVideo.mode === 'playable'
            ? `<div style="margin-top:24px">${renderSsrPlayableVideo(heroVideo, block.heading || 'Hero Video', true)}</div>`
            : `<div class="s-bg-host" style="width:100%;aspect-ratio:21/9;min-height:240px;margin-top:24px;background:#192921">${renderSsrAmbientVideo(heroVideo, true)}</div>`
          : heroImg
          ? `<div style="margin-top:24px;overflow:hidden"><img class="s-hero-wide-img" style="margin-top:0;${getSsrImageFocusCss(heroFocus)}" src="${escapeHtml(safeUrl(heroImg))}" alt="${escapeHtml(block.heading || 'Sanctuary')}" /></div>`
          : '';
        return `
          <div class="s-hero-ed-grid">
            <div class="s-hero-ed-side">
              <p style="font-family:var(--font-h);font-style:italic;color:var(--primary);margin:0 0 12px">Service Times</p>
              ${times.slice(0, 3).map(t => `<div style="margin-bottom:10px"><strong>${escapeHtml(t.day)} &middot; ${escapeHtml(t.time)}</strong><div class="s-muted" style="font-size:.82rem">${escapeHtml(t.label)}</div></div>`).join('')}
              ${fullAddr ? `<p class="s-muted" style="font-size:.8rem;margin-top:14px">${escapeHtml(fullAddr)}</p>` : ''}
            </div>
            <div>
              ${block.eyebrow ? `<p style="font-family:var(--font-h);font-style:italic;color:var(--primary);margin:0 0 8px">${escapeHtml(block.eyebrow)}</p>` : ''}
              <h1 class="s-h1">${escapeHtml(block.heading || snapshot.brand?.churchName)}</h1>
              ${block.subheading ? `<p class="s-muted" style="font-size:1.1rem;max-width:640px;margin:0 0 24px">${escapeHtml(block.subheading)}</p>` : ''}
              <div class="s-cta-row" style="justify-content:flex-start">${pCta}</div>
            </div>
          </div>
          ${mediaHtml}`;
      }

      if (hv === 'split_polaroid') {
        const p2 = imgs[1] || heroImg;
        const p3 = imgs[2] || heroImg;
        const stageHtml = heroVideo
          ? heroVideo.mode === 'playable'
            ? `<div style="border-radius:var(--r-card);overflow:hidden">${renderSsrPlayableVideo(heroVideo, block.heading || 'Hero Video', true)}</div>`
            : `<div class="s-bg-host" style="border-radius:var(--r-card);min-height:340px;aspect-ratio:16/9;background:#0f172a">${renderSsrAmbientVideo(heroVideo, true)}</div>`
          : `<div class="s-polaroid-stage">
              ${heroImg ? `<div class="s-polaroid s-pol-1"><div style="overflow:hidden;aspect-ratio:4/3"><img src="${escapeHtml(safeUrl(heroImg))}" alt="Church" style="width:100%;height:100%;object-fit:cover;display:block;${getSsrImageFocusCss(heroFocus)}" /></div></div>` : ''}
              ${p2 ? `<div class="s-polaroid s-pol-2"><div style="overflow:hidden;aspect-ratio:4/3"><img src="${escapeHtml(safeUrl(p2))}" alt="Worship" style="width:100%;height:100%;object-fit:cover;display:block;${getSsrImageFocusCss(getSsrBlockImageFocus(block.data, p2, 1))}" /></div></div>` : ''}
              ${p3 ? `<div class="s-polaroid s-pol-3"><div style="overflow:hidden;aspect-ratio:4/3"><img src="${escapeHtml(safeUrl(p3))}" alt="Community" style="width:100%;height:100%;object-fit:cover;display:block;${getSsrImageFocusCss(getSsrBlockImageFocus(block.data, p3, 2))}" /></div></div>` : ''}
            </div>`;
        return `
          <div class="s-grid-2" style="padding:18px 0">
            <div>
              ${eyebrow}
              <h1 class="s-h1" style="font-style:italic">${escapeHtml(block.heading || snapshot.brand?.churchName)}</h1>
              ${block.subheading ? `<p class="s-muted" style="font-size:1.05rem;margin:0 0 24px">${escapeHtml(block.subheading)}</p>` : ''}
              <div class="s-cta-row" style="justify-content:flex-start">${pCta}</div>
              ${times.length ? `<p class="s-muted" style="font-size:.85rem;margin-top:20px;padding-top:14px;border-top:1px solid var(--border)"><strong>Join us:</strong> ${escapeHtml(times.slice(0, 2).map(t => `${t.day} ${t.time}`).join(' · '))}</p>` : ''}
            </div>
            ${stageHtml}
          </div>`;
      }

      if (hv === 'bento_hub') {
        const bentoScrim = 'linear-gradient(to top,rgba(0,0,0,.8),rgba(0,0,0,.22))';
        return `
          <div class="s-bento-hero">
            <div class="s-hero s-hero-pad-bento s-bg-host" style="text-align:left;align-items:flex-end;justify-content:flex-start;background:${heroVideo || heroImg ? '#0f172a' : 'linear-gradient(135deg,var(--primary),#0f172a)'}">
              ${
                heroVideo
                  ? `${renderSsrAmbientVideo(heroVideo, true)}<div class="s-bg-scrim" aria-hidden="true" style="background:${bentoScrim}"></div>`
                  : renderSsrHeroImgBackdrop(heroImg, heroFocus, bentoScrim)
              }
              <div class="s-bg-inner" style="max-width:540px">
                ${block.data?.showPills !== false && block.eyebrow ? `<span class="s-pill">${escapeHtml(block.eyebrow)}</span>` : ''}
                <h1 class="s-h1" style="font-size:clamp(1.75rem,1.1rem + 2.8vw,3.1rem)">${escapeHtml(block.heading || snapshot.brand?.churchName)}</h1>
                ${block.subheading ? `<p class="s-hero-sub" style="font-size:1rem">${escapeHtml(block.subheading)}</p>` : ''}
                <div class="s-cta-row" style="justify-content:flex-start">${pCta}${sCta}${watchBtn}</div>
              </div>
            </div>
            <div class="s-stack" style="gap:16px">
              <div class="s-card" style="padding:20px">
                <div class="s-eyebrow">This Sunday</div>
                ${times.slice(0, 2).map(t => `<div style="display:flex;justify-content:space-between;font-weight:700;font-size:.9rem;margin:4px 0"><span>${escapeHtml(t.day)}</span><span style="color:var(--primary)">${escapeHtml(t.time)}</span></div>`).join('')}
                ${fullAddr ? `<p class="s-muted" style="font-size:.78rem;margin:8px 0 0">${escapeHtml(fullAddr)}</p>` : ''}
              </div>
              <a class="s-card" href="${escapeHtml(safeUrl('/sermons', basePrefix))}" style="padding:16px;display:flex;gap:14px;align-items:center;text-decoration:none;color:inherit">
                ${latestSermon?.thumbnailUrl ? `<img src="${escapeHtml(safeUrl(latestSermon.thumbnailUrl))}" alt="" style="width:110px;aspect-ratio:16/9;object-fit:cover;border-radius:12px;flex-shrink:0" />` : ''}
                <div>
                  <div class="s-eyebrow" style="margin-bottom:4px">Latest Message</div>
                  <div style="font-weight:700;font-size:.9rem;line-height:1.3">${escapeHtml(latestSermon?.title || 'Watch Online')}</div>
                </div>
              </a>
              <div class="s-banner" style="padding:22px;text-align:left">
                <div style="font-size:.7rem;text-transform:uppercase;letter-spacing:.14em;opacity:.8;font-weight:700">New Here?</div>
                <div style="font-size:1.15rem;font-weight:700;margin:4px 0 10px">Events, Groups &amp; Plan a Visit</div>
                <div style="display:flex;gap:14px;font-size:.82rem;font-weight:700">
                  <a href="${escapeHtml(safeUrl('/events', basePrefix))}" style="color:inherit">Events</a>
                  <a href="${escapeHtml(safeUrl('/groups', basePrefix))}" style="color:inherit">Groups</a>
                  <a href="${escapeHtml(safeUrl('/visit', basePrefix))}" style="color:inherit">Visit &rarr;</a>
                </div>
              </div>
            </div>
          </div>`;
      }

      if (hv === 'swiss_poster') {
        const swissMedia = heroVideo
          ? heroVideo.mode === 'playable'
            ? renderSsrPlayableVideo(heroVideo, block.heading || 'Hero Video', true)
            : `<div class="s-bg-host" style="width:100%;height:100%;min-height:280px;background:#0f172a">${renderSsrAmbientVideo(heroVideo, true)}</div>`
          : heroImg
          ? `<img src="${escapeHtml(safeUrl(heroImg))}" alt="Church" style="width:100%;height:100%;object-fit:cover;display:block;${getSsrImageFocusCss(heroFocus)}" />`
          : '';
        return `
          <div style="padding:24px 0 16px">
            <div class="s-eyebrow">&#9670; ${escapeHtml(block.eyebrow || cityState || 'JOIN US')}</div>
            <h1 class="s-h1" style="font-size:clamp(2.1rem,1.15rem + 4vw,4.4rem);line-height:.98;max-width:860px">${escapeHtml(block.heading || snapshot.brand?.churchName)}</h1>
            ${block.subheading ? `<p class="s-muted" style="font-size:1.1rem;max-width:580px;margin:0 0 24px">${escapeHtml(block.subheading)}</p>` : ''}
            <div class="s-cta-row" style="justify-content:flex-start;margin-bottom:32px">
              ${block.data?.primaryCta?.label ? `<a class="s-btn" style="background:#111;color:#fff;text-transform:uppercase;letter-spacing:.1em" href="${escapeHtml(safeUrl(block.data.primaryCta.href, basePrefix))}">${escapeHtml(block.data.primaryCta.label)} &rarr;</a>` : ''}
            </div>
            <div class="s-swiss-split">
              <div style="padding:28px 28px 28px 0">
                <div class="s-eyebrow">Gathering Times</div>
                ${times.slice(0, 3).map(t => `<div style="padding:12px 0;border-bottom:1px solid rgba(0,0,0,.15)"><strong style="font-size:1.15rem">${escapeHtml(t.day)} &middot; ${escapeHtml(t.time)}</strong><div class="s-muted" style="font-size:.82rem">${escapeHtml(t.label)}</div></div>`).join('')}
                ${fullAddr ? `<p style="font-size:.78rem;font-weight:700;text-transform:uppercase;letter-spacing:.08em;margin-top:16px">${escapeHtml(fullAddr)}</p>` : ''}
              </div>
              <div style="min-height:280px;background:#f4f4f5;overflow:hidden">
                ${swissMedia}
              </div>
            </div>
          </div>`;
      }

      if (hv === 'panoramic_below_cta') {
        const panScrim = 'linear-gradient(to top,rgba(0,0,0,.65),rgba(0,0,0,.15))';
        return `
          <div class="s-hero s-hero-pad-pan s-bg-host" style="text-align:left;align-items:flex-end;justify-content:flex-start;background:${heroVideo || heroImg ? '#254457' : 'var(--primary)'}">
            ${
              heroVideo
                ? `${renderSsrAmbientVideo(heroVideo, true)}<div class="s-bg-scrim" aria-hidden="true" style="background:${panScrim}"></div>`
                : renderSsrHeroImgBackdrop(heroImg, heroFocus, panScrim)
            }
            <h1 class="s-h1 s-bg-inner" style="margin:0;font-weight:500;max-width:720px">${escapeHtml(block.heading || snapshot.brand?.churchName)}</h1>
          </div>
          <div class="s-grid-2" style="margin-top:28px;align-items:end">
            <div>
              ${eyebrow}
              ${block.subheading ? `<p class="s-muted" style="font-size:1.15rem;margin:0">${escapeHtml(block.subheading)}</p>` : ''}
            </div>
            <div style="display:flex;justify-content:flex-end;gap:12px;flex-wrap:wrap">${pCta}${watchBtn}</div>
          </div>`;
      }

      if (hv === 'floating_corner_rails') {
        const fcScrim = 'linear-gradient(to right,rgba(0,0,0,.78),rgba(0,0,0,.28))';
        return `
          <div class="s-hero s-hero-pad-lg s-bg-host" style="text-align:left;align-items:flex-end;justify-content:space-between;gap:24px;flex-wrap:wrap;background:#111">
            ${
              heroVideo
                ? `${renderSsrAmbientVideo(heroVideo, true, 0.8)}<div class="s-bg-scrim" aria-hidden="true" style="background:${fcScrim}"></div>`
                : renderSsrHeroImgBackdrop(heroImg, heroFocus, fcScrim, 0.8)
            }
            <div class="s-bg-inner" style="max-width:580px;min-width:0">
              ${block.eyebrow ? `<p style="font-size:.72rem;letter-spacing:.22em;text-transform:uppercase;opacity:.8">${escapeHtml(block.eyebrow)}</p>` : ''}
              <h1 class="s-h1">${escapeHtml(block.heading || snapshot.brand?.churchName)}</h1>
              ${block.subheading ? `<p class="s-hero-sub">${escapeHtml(block.subheading)}</p>` : ''}
              <div class="s-cta-row" style="justify-content:flex-start">
                ${block.data?.primaryCta?.label ? `<a class="s-btn s-btn-outline-light" href="${escapeHtml(safeUrl(block.data.primaryCta.href, basePrefix))}">${escapeHtml(block.data.primaryCta.label)} &rarr;</a>` : ''}
                ${watchBtn}
              </div>
            </div>
            <div class="s-bg-inner" style="background:var(--bg);color:var(--text);padding:20px;width:min(100%,280px);min-width:0;box-shadow:0 20px 50px rgba(0,0,0,.35)">
              <div style="font-size:.68rem;font-weight:700;text-transform:uppercase;letter-spacing:.2em;opacity:.6;margin-bottom:8px">Join Us</div>
              ${times.slice(0, 2).map(t => `<div style="font-weight:700;font-size:.9rem">${escapeHtml(t.day)} &middot; ${escapeHtml(t.time)}</div>`).join('')}
              ${cityState ? `<div style="font-size:.75rem;text-transform:uppercase;opacity:.7;margin-top:8px">${escapeHtml(cityState)}</div>` : ''}
              <a href="${escapeHtml(safeUrl('/visit', basePrefix))}" style="display:inline-block;margin-top:14px;color:inherit;font-size:.78rem;font-weight:800;text-transform:uppercase;letter-spacing:.1em">Plan a Visit &rarr;</a>
            </div>
          </div>`;
      }

      if (hv === 'dark_concert') {
        const dcScrim = 'linear-gradient(to right,rgba(17,18,22,.92),rgba(17,18,22,.45))';
        return `
          <div style="overflow:hidden;border-radius:var(--r-card)">
            <div class="s-hero s-hero-pad-lg s-bg-host" style="border-radius:0;text-align:left;justify-content:flex-start;background:#111216">
              ${
                heroVideo
                  ? `${renderSsrAmbientVideo(heroVideo, true, 0.55)}<div class="s-bg-scrim" aria-hidden="true" style="background:${dcScrim}"></div>`
                  : renderSsrHeroImgBackdrop(heroImg, heroFocus, dcScrim, 0.55)
              }
              <div class="s-bg-inner" style="max-width:640px">
                ${block.data?.showPills !== false && block.eyebrow ? `<span class="s-pill" style="background:var(--accent);color:#111;font-weight:800">${escapeHtml(block.eyebrow)}</span>` : ''}
                <h1 class="s-h1" style="font-size:clamp(2.1rem,1.15rem + 3.8vw,4.2rem);line-height:.98">${escapeHtml(block.heading || snapshot.brand?.churchName)}</h1>
                ${block.subheading ? `<p class="s-hero-sub">${escapeHtml(block.subheading)}</p>` : ''}
                <div class="s-cta-row" style="justify-content:flex-start">${pCta}${sCta}${watchBtn}</div>
              </div>
            </div>
            <div class="s-hero-bar" style="background:var(--ann-bg);color:var(--ann-fg);font-size:.78rem;font-weight:800;letter-spacing:.14em;text-transform:uppercase;display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px">
              <span>${escapeHtml(times.slice(0, 2).map(t => `${t.day} ${t.time}`).join(' · ') || 'JOIN US THIS SUNDAY')}</span>
              <span>${escapeHtml(fullAddr)}</span>
            </div>
          </div>`;
      }

      if (hv === 'lower_left_bar') {
        const llScrim = 'linear-gradient(to top,rgba(0,0,0,.8),rgba(0,0,0,.2))';
        return `
          <div style="overflow:hidden;border-radius:var(--r-card);background:#1F2A1E">
            <div class="s-hero s-hero-pad-lg s-bg-host" style="border-radius:0;text-align:left;align-items:flex-end;justify-content:flex-start;background:#1F2A1E">
              ${
                heroVideo
                  ? `${renderSsrAmbientVideo(heroVideo, true)}<div class="s-bg-scrim" aria-hidden="true" style="background:${llScrim}"></div>`
                  : renderSsrHeroImgBackdrop(heroImg, heroFocus, llScrim)
              }
              <div class="s-bg-inner" style="max-width:620px">
                ${block.eyebrow ? `<p style="font-size:.75rem;letter-spacing:.2em;text-transform:uppercase;opacity:.85;margin:0 0 8px">${escapeHtml(block.eyebrow)}</p>` : ''}
                <h1 class="s-h1" style="font-style:italic">${escapeHtml(block.heading || snapshot.brand?.churchName)}</h1>
                ${block.subheading ? `<p class="s-hero-sub">${escapeHtml(block.subheading)}</p>` : ''}
                <div class="s-cta-row" style="justify-content:flex-start">${pCta}${watchBtn}</div>
              </div>
            </div>
            <div class="s-hero-bar" style="background:rgba(0,0,0,.45);color:#fff;font-size:.82rem;display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px">
              <strong>${escapeHtml(times.slice(0, 2).map(t => `${t.day} ${t.time}`).join(' · ') || 'Sundays')}</strong>
              <span>${escapeHtml(fullAddr)}</span>
            </div>
          </div>`;
      }

      // Beacon (framed) & Cornerstone (centered_pills)
      const defScrim = 'linear-gradient(to top, rgba(0,0,0,0.75), rgba(0,0,0,0.35))';
      return `
        <div class="s-hero s-bg-host" style="background:${heroVideo || heroImg ? '#0f172a' : 'linear-gradient(135deg, var(--primary), #111827)'}">
          ${
            heroVideo
              ? `${renderSsrAmbientVideo(heroVideo, true)}<div class="s-bg-scrim" aria-hidden="true" style="background:${defScrim}"></div>`
              : renderSsrHeroImgBackdrop(heroImg, heroFocus, defScrim)
          }
          <div class="s-hero-inner s-bg-inner">
            ${(() => {
              if (block.data?.showPills === false) return '';
              if (hv === 'centered_pills') {
                const customPills = Array.isArray(block.data?.pills)
                  ? block.data.pills.map((x: any) => String(x || '').trim()).filter(Boolean).slice(0, 4)
                  : null;
                const displayPills =
                  customPills !== null
                    ? customPills
                    : (times.length > 0 ? times.slice(0, 2) : [{ day: 'Sundays', time: '9:00 & 11:00 AM' }])
                        .map(t => [t.day, t.time].filter(Boolean).join(' at '))
                        .filter(Boolean);
                return displayPills.length
                  ? `<div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;margin-bottom:18px">${displayPills
                      .map(p => `<span class="s-pill" style="margin:0">${escapeHtml(p)}</span>`)
                      .join('')}</div>`
                  : '';
              }
              return block.eyebrow ? `<span class="s-pill">${escapeHtml(block.eyebrow)}</span>` : '';
            })()}
            <h1 class="s-h1">${escapeHtml(block.heading || snapshot.brand?.churchName)}</h1>
            ${block.subheading ? `<p class="s-hero-sub">${escapeHtml(block.subheading)}</p>` : ''}
            <div class="s-cta-row">${pCta}${sCta}${watchBtn}</div>
          </div>
        </div>`;
    }

    case 'split_feature': {
      const imgs: string[] = Array.isArray(block.data?.images) ? block.data.images.filter(Boolean).slice(0, 4) : [];
      const storyVideo = getSsrBlockVideo(block);
      const isEditorialBook = cv === 'hairline_editorial' || cv === 'swiss_rules';
      const isMeadowBadge = cv === 'circular_rustic';
      const firstSvc = snapshot.churchInfo?.serviceTimes?.[0];

      if (isEditorialBook) {
        const edMedia = storyVideo
          ? storyVideo.mode === 'ambient'
            ? `<div class="s-bg-host" style="aspect-ratio:16/9;background:#0f172a;border:1px solid var(--border)">${renderSsrAmbientVideo(storyVideo, false)}</div>`
            : `<div style="overflow:hidden;border:1px solid var(--border)">${renderSsrPlayableVideo(storyVideo, block.heading || 'Welcome Story Video', false)}</div>`
          : imgs.length > 0
          ? `<div class="s-collage" style="gap:16px">
              ${imgs
                .slice(0, 2)
                .map(
                  (u, idx) =>
                    `<div style="overflow:hidden;aspect-ratio:16/10"><img class="s-img" loading="lazy" src="${escapeHtml(safeUrl(u))}" alt="${escapeHtml(block.heading || 'Church life')}" style="${getSsrImageFocusCss(getSsrBlockImageFocus(block.data, u, idx))}" /></div>`
                )
                .join('')}
            </div>`
          : '';
        return `
          <div class="s-split-ed">
            <div>${eyebrow}${heading}</div>
            <div class="s-stack" style="gap:20px">
              <p class="s-body" style="margin:0;font-size:1.05rem;line-height:1.7">${escapeHtml(block.data?.body || '').replace(/\n/g, '<br/>')}</p>
              ${edMedia}
              ${block.data?.cta?.label ? `<p style="margin:0"><a class="s-link-more" style="text-decoration:underline;text-underline-offset:4px" href="${escapeHtml(safeUrl(block.data.cta.href, basePrefix))}">${escapeHtml(block.data.cta.label)} &rarr;</a></p>` : ''}
            </div>
          </div>`;
      }

      const meadowBadgeHtml =
        isMeadowBadge && firstSvc
          ? `<div style="position:absolute;bottom:16px;left:16px;z-index:4;background:#fff;color:#0f172a;padding:10px 16px;border-radius:12px;box-shadow:0 12px 28px rgba(0,0,0,.2)"><div style="font-size:.66rem;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:var(--primary)">${escapeHtml(firstSvc.day)}</div><div style="font-size:.78rem;font-weight:700">${escapeHtml(firstSvc.time)} &middot; ${escapeHtml(firstSvc.label)}</div></div>`
          : '';

      const mediaSlot = storyVideo
        ? storyVideo.mode === 'ambient'
          ? `<div class="s-bg-host" style="border-radius:var(--r-card);aspect-ratio:16/9;background:#0f172a;border:1px solid var(--border)">${renderSsrAmbientVideo(storyVideo, false)}${meadowBadgeHtml}</div>`
          : `<div style="border-radius:var(--r-card);overflow:hidden;border:1px solid var(--border)">${renderSsrPlayableVideo(storyVideo, block.heading || 'Welcome Story Video', false)}</div>`
        : imgs.length >= 2 && !isMeadowBadge
        ? `<div class="s-collage">
            ${imgs
              .map(
                (u, idx) =>
                  `<div class="s-img-frame" style="${idx === 0 ? 'transform:translateY(8px)' : ''}"><img class="s-img" loading="lazy" src="${escapeHtml(safeUrl(u))}" alt="${escapeHtml(block.heading || 'Church life')}" style="${getSsrImageFocusCss(getSsrBlockImageFocus(block.data, u, idx))}" /></div>`
              )
              .join('')}
          </div>`
        : `<div class="s-img-frame" style="position:relative;border:1px solid var(--border);background:var(--surface-alt)">
            ${
              imgs[0]
                ? `<img class="s-img" loading="lazy" src="${escapeHtml(safeUrl(imgs[0]))}" alt="${escapeHtml(block.heading || 'Church life')}" style="${getSsrImageFocusCss(getSsrBlockImageFocus(block.data, imgs[0], 0))}" />`
                : ''
            }
            ${meadowBadgeHtml}
          </div>`;
      return `
        <div class="s-grid-2">
          <div>
            ${eyebrow}${heading}
            <p class="s-body" style="white-space:pre-line">${escapeHtml(block.data?.body || '')}</p>
            ${block.data?.cta?.label ? `<p style="margin-top:24px"><a class="s-btn s-btn-outline" href="${escapeHtml(safeUrl(block.data.cta.href, basePrefix))}">${escapeHtml(block.data.cta.label)} &rarr;</a></p>` : ''}
          </div>
          ${mediaSlot}
        </div>`;
    }

    case 'service_times_map': {
      const addr = snapshot.churchInfo?.address || {};
      const addrLine = [addr.street, [addr.city, addr.state].filter(Boolean).join(', '), addr.zip].filter(Boolean).join(' · ');
      const mapQuery = encodeURIComponent([addr.street, addr.city, addr.state, addr.zip].filter(Boolean).join(', '));
      const directionsUrl = mapQuery ? `https://www.google.com/maps/search/?api=1&query=${mapQuery}` : '';
      const times = Array.isArray(snapshot.churchInfo?.serviceTimes) ? snapshot.churchInfo.serviceTimes : [];
      const layout = String(block.data?.layout || 'split_cards');
      const showMap = block.data?.showMap !== false;
      const reverse = Boolean(block.data?.reverseColumns);
      const mapH = block.data?.mapHeight === 'compact' ? 280 : block.data?.mapHeight === 'tall' ? 460 : 360;
      const ctaLabel = String(block.data?.primaryCta?.label || 'Plan Your Visit').trim();
      const ctaHref = safeUrl(block.data?.primaryCta?.href || '/visit', basePrefix);
      const dirLabel = String(block.data?.directionsLabel || 'Get Directions').trim() || 'Get Directions';
      const showExpect = block.data?.showExpectNote !== false;
      const expectText = String(block.data?.expectNote || snapshot.churchInfo?.nurseryNote || '').trim();
      const phone = snapshot.churchInfo?.phone ? String(snapshot.churchInfo.phone) : '';
      const telHref = phone ? `tel:${phone.replace(/[^\d+]/g, '')}` : '';

      const mapFrame = (h: number) =>
        mapQuery
          ? `<iframe title="Church location map" loading="lazy" referrerpolicy="no-referrer-when-downgrade" style="width:100%;height:100%;min-height:${h}px;border:0;display:block" src="https://maps.google.com/maps?q=${mapQuery}&t=&z=14&ie=UTF8&iwloc=&output=embed"></iframe>`
          : `<div style="min-height:${h}px;display:flex;align-items:center;justify-content:center;padding:32px;text-align:center;background:var(--surface-alt);color:var(--muted);font-size:.9rem">Campus map will appear once a street address is added.</div>`;

      const ctaButtons = (darkSurface = false) => `
        <div class="s-cta-row" style="justify-content:flex-start">
          ${ctaLabel ? `<a class="s-btn s-btn-primary" href="${escapeHtml(ctaHref)}">${escapeHtml(ctaLabel)} &rarr;</a>` : ''}
          ${
            directionsUrl
              ? `<a class="s-btn" style="${
                  darkSurface
                    ? 'border:1px solid rgba(255,255,255,.32);color:var(--footer-fg);background:transparent'
                    : 'border:1px solid var(--border);color:var(--text);background:transparent'
                }" target="_blank" rel="noopener noreferrer" href="${escapeHtml(directionsUrl)}">${escapeHtml(dirLabel)} &#8599;</a>`
              : ''
          }
        </div>`;

      // 2. Map Overlay Card
      if (layout === 'map_backdrop') {
        const floatingCard = `
          <div class="s-card s-stm-float-card">
            ${eyebrow}${heading}${sub}
            <div class="s-stack" style="margin:18px 0">
              ${times.map((t: any) => `<div class="s-time-row"><strong>${escapeHtml(t.day)} &middot; ${escapeHtml(t.time)}</strong>${t.label ? `<div class="s-muted" style="font-size:.82rem">${escapeHtml(t.label)}</div>` : ''}</div>`).join('')}
            </div>
            ${addrLine ? `<p class="s-meta">&#128205; ${escapeHtml(addrLine)}</p>` : ''}
            ${phone ? `<p class="s-meta">&#128222; <a href="${escapeHtml(telHref)}" style="color:inherit;text-decoration:none">${escapeHtml(phone)}</a></p>` : ''}
            ${showExpect && expectText ? `<p class="s-muted" style="font-size:.82rem;margin:8px 0 0">${escapeHtml(expectText)}</p>` : ''}
            <div style="margin-top:20px">${ctaButtons()}</div>
          </div>`;
        if (!showMap) {
          return `<div style="max-width:680px;margin:0 auto">${floatingCard}</div>`;
        }
        const stageH = Math.max(mapH + 100, 440);
        return `
          <div class="s-stm-backdrop" style="min-height:${stageH}px">
            <div class="s-stm-backdrop-map">${mapFrame(stageH)}</div>
            <div class="s-stm-backdrop-inner${reverse ? ' is-right' : ''}" style="min-height:${stageH}px">
              ${floatingCard}
            </div>
          </div>`;
      }

      // 3. Horizontal Times Strip + Wide Map
      if (layout === 'stacked_banner') {
        return `
          <div style="display:grid;gap:24px">
            <div class="s-head-row" style="margin-bottom:0">
              <div style="max-width:640px">${eyebrow}${heading}${sub}</div>
              <div>${ctaButtons()}</div>
            </div>
            <div class="s-stm-strip">
              ${times
                .map(
                  (t: any) => `
                <div class="s-card" style="padding:22px;display:flex;flex-direction:column;justify-content:space-between;gap:12px">
                  <div class="s-eyebrow" style="margin:0">${escapeHtml(t.day)}</div>
                  <div>
                    <div style="font-family:var(--font-h);font-size:1.55rem;font-weight:800;line-height:1.15">${escapeHtml(t.time)}</div>
                    ${t.label ? `<div class="s-muted" style="font-size:.82rem;margin-top:5px">${escapeHtml(t.label)}</div>` : ''}
                  </div>
                </div>`
                )
                .join('')}
              <div class="s-card" style="padding:22px;display:flex;flex-direction:column;justify-content:space-between;gap:12px">
                <div class="s-eyebrow" style="margin:0">Location</div>
                <div>
                  <div style="font-weight:700;font-size:.92rem">${escapeHtml(addrLine || 'Visit us this Sunday')}</div>
                  ${phone ? `<div class="s-muted" style="font-size:.82rem;margin-top:4px"><a href="${escapeHtml(telHref)}" style="color:inherit;text-decoration:none">${escapeHtml(phone)}</a></div>` : ''}
                  ${showExpect && expectText ? `<div class="s-muted" style="font-size:.78rem;margin-top:6px">${escapeHtml(expectText)}</div>` : ''}
                </div>
              </div>
            </div>
            ${
              showMap
                ? `<div class="s-card" style="padding:0;overflow:hidden">
                    ${mapFrame(mapH)}
                    ${
                      addrLine || directionsUrl
                        ? `<div style="padding:14px 20px;border-top:1px solid var(--border);display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;font-size:.88rem">
                            <strong>&#128205; ${escapeHtml(addrLine || 'Church Campus')}</strong>
                            ${directionsUrl ? `<a class="s-link-more" target="_blank" rel="noopener noreferrer" href="${escapeHtml(directionsUrl)}">${escapeHtml(dirLabel)} &#8599;</a>` : ''}
                          </div>`
                        : ''
                    }
                  </div>`
                : ''
            }
          </div>`;
      }

      // 4. Dark Campus Spotlight
      if (layout === 'dark_spotlight') {
        const infoCol = `
          <div style="padding:36px;display:flex;flex-direction:column;justify-content:space-between;gap:24px">
            <div>
              ${block.eyebrow ? `<p class="s-eyebrow" style="color:var(--accent)">${escapeHtml(block.eyebrow)}</p>` : ''}
              ${block.heading ? `<h2 class="s-h2" style="color:var(--footer-fg)">${escapeHtml(block.heading)}</h2>` : ''}
              ${block.subheading ? `<p style="opacity:.82;margin:0 0 22px;font-size:.96rem">${escapeHtml(block.subheading)}</p>` : ''}
              ${
                times.length
                  ? `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px;margin-bottom:22px">
                      ${times
                        .map(
                          (t: any) => `
                        <div style="padding:14px 16px;border-radius:var(--r-card);background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.14)">
                          <div style="font-size:.66rem;font-weight:800;letter-spacing:.16em;text-transform:uppercase;color:var(--accent)">${escapeHtml(t.day)}</div>
                          <div style="font-size:1.1rem;font-weight:800;margin-top:3px">${escapeHtml(t.time)}</div>
                          ${t.label ? `<div style="font-size:.78rem;opacity:.78;margin-top:2px">${escapeHtml(t.label)}</div>` : ''}
                        </div>`
                        )
                        .join('')}
                    </div>`
                  : ''
              }
              ${addrLine ? `<p class="s-meta">&#128205; ${escapeHtml(addrLine)}</p>` : ''}
              ${phone ? `<p class="s-meta" style="opacity:.86">&#128222; <a href="${escapeHtml(telHref)}" style="color:inherit;text-decoration:none">${escapeHtml(phone)}</a></p>` : ''}
              ${showExpect && expectText ? `<p style="font-size:.82rem;opacity:.76;margin-top:10px">${escapeHtml(expectText)}</p>` : ''}
            </div>
            ${ctaButtons(true)}
          </div>`;
        const mapCol = showMap
          ? `<div style="padding:14px;display:flex"><div style="width:100%;overflow:hidden;border-radius:calc(var(--r-card) * 0.75);border:1px solid rgba(255,255,255,.14)">${mapFrame(mapH)}</div></div>`
          : '';
        return `
          <div class="s-stm-dark${showMap ? '' : ' is-single'}">
            ${reverse ? `${mapCol}${infoCol}` : `${infoCol}${mapCol}`}
          </div>`;
      }

      // 5. Editorial Ruled Schedule
      if (layout === 'editorial_rows') {
        const infoCol = `
          <div style="display:flex;flex-direction:column;justify-content:space-between;gap:26px">
            <div>
              ${eyebrow}${heading}${sub}
              ${
                times.length
                  ? `<div style="border-top:1px solid var(--border);margin:24px 0">
                      ${times
                        .map(
                          (t: any) => `
                        <div class="s-stm-ed-row">
                          <div class="s-eyebrow" style="margin:0">${escapeHtml(t.day)}</div>
                          <div style="font-family:var(--font-h);font-size:1.3rem;font-weight:700">${escapeHtml(t.time)}</div>
                          <div class="s-muted" style="font-size:.9rem">${escapeHtml(t.label || '')}</div>
                        </div>`
                        )
                        .join('')}
                    </div>`
                  : ''
              }
              <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:16px;font-size:.9rem">
                ${addrLine ? `<div><div style="font-size:.68rem;font-weight:800;letter-spacing:.16em;text-transform:uppercase;opacity:.65;margin-bottom:4px">Campus Address</div><strong>${escapeHtml(addrLine)}</strong></div>` : ''}
                ${
                  phone || (showExpect && expectText)
                    ? `<div><div style="font-size:.68rem;font-weight:800;letter-spacing:.16em;text-transform:uppercase;opacity:.65;margin-bottom:4px">${phone ? 'Phone & Family Info' : 'Kids & Guests'}</div>${phone ? `<div><strong><a href="${escapeHtml(telHref)}" style="color:inherit;text-decoration:none">${escapeHtml(phone)}</a></strong></div>` : ''}${showExpect && expectText ? `<div class="s-muted" style="font-size:.82rem;margin-top:3px">${escapeHtml(expectText)}</div>` : ''}</div>`
                    : ''
                }
              </div>
            </div>
            ${ctaButtons()}
          </div>`;
        const mapCol = showMap
          ? `<div class="s-card" style="padding:0;overflow:hidden">${mapFrame(Math.max(mapH, 360))}</div>`
          : '';
        return `
          <div class="s-stm-ed${showMap ? (reverse ? ' is-rev' : '') : ' is-single'}">
            ${reverse ? `${mapCol}${infoCol}` : `${infoCol}${mapCol}`}
          </div>`;
      }

      // 6. Bento Campus Grid
      if (layout === 'bento_campus') {
        return `
          <div style="display:grid;gap:20px">
            <div style="max-width:660px">${eyebrow}${heading}${sub}</div>
            <div class="s-stm-bento${showMap ? '' : ' is-nomap'}">
              <div style="background:var(--primary);color:var(--primary-fg);border-radius:var(--r-card);padding:30px;display:flex;flex-direction:column;justify-content:space-between;gap:24px">
                <div>
                  <div style="font-size:.7rem;font-weight:800;letter-spacing:.16em;text-transform:uppercase;opacity:.85;margin-bottom:14px">Weekly Gatherings</div>
                  <div class="s-stack">
                    ${times
                      .map(
                        (t: any) => `
                      <div style="padding:14px 16px;border-radius:12px;background:rgba(255,255,255,.14)">
                        <div style="font-size:.7rem;font-weight:700;text-transform:uppercase;letter-spacing:.12em;opacity:.85">${escapeHtml(t.day)}</div>
                        <div style="font-size:1.25rem;font-weight:800;margin-top:2px">${escapeHtml(t.time)}</div>
                        ${t.label ? `<div style="font-size:.8rem;opacity:.85;margin-top:2px">${escapeHtml(t.label)}</div>` : ''}
                      </div>`
                      )
                      .join('')}
                  </div>
                </div>
                ${ctaLabel ? `<a class="s-btn" style="background:#fff;color:#0f172a;justify-content:center" href="${escapeHtml(ctaHref)}">${escapeHtml(ctaLabel)} &rarr;</a>` : ''}
              </div>
              <div style="display:flex;flex-direction:column;gap:16px">
                <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:16px">
                  <div class="s-card" style="padding:22px;display:flex;flex-direction:column;justify-content:space-between;gap:10px">
                    <div>
                      <div class="s-eyebrow" style="margin-bottom:6px">Location &amp; Contact</div>
                      ${addrLine ? `<div style="font-weight:700;font-size:.92rem">${escapeHtml(addrLine)}</div>` : ''}
                      ${phone ? `<div class="s-muted" style="font-size:.84rem;margin-top:4px"><a href="${escapeHtml(telHref)}" style="color:inherit;text-decoration:none">${escapeHtml(phone)}</a></div>` : ''}
                    </div>
                    ${directionsUrl ? `<a class="s-link-more" style="font-size:.82rem" target="_blank" rel="noopener noreferrer" href="${escapeHtml(directionsUrl)}">${escapeHtml(dirLabel)} &#8599;</a>` : ''}
                  </div>
                  ${
                    showExpect && expectText
                      ? `<div class="s-card" style="padding:22px">
                          <div class="s-eyebrow" style="margin-bottom:6px">Kids &amp; First-Time Guests</div>
                          <p class="s-muted" style="font-size:.88rem;margin:0">${escapeHtml(expectText)}</p>
                        </div>`
                      : ''
                  }
                </div>
                ${showMap ? `<div class="s-card" style="padding:0;overflow:hidden;flex:1">${mapFrame(Math.max(mapH - 40, 260))}</div>` : ''}
              </div>
            </div>
          </div>`;
      }

      // 1. Default: Classic Split Cards
      const infoCard = `
        <div class="s-card" style="display:flex;flex-direction:column;justify-content:space-between">
          <div>
            ${eyebrow}${heading}${sub}
            <div class="s-stack" style="margin:20px 0">
              ${times.map((t: any) => `<div class="s-time-row"><strong>${escapeHtml(t.day)} &middot; ${escapeHtml(t.time)}</strong><div>${escapeHtml(t.label)}</div></div>`).join('')}
            </div>
            ${addrLine ? `<p class="s-meta">&#128205; ${escapeHtml(addrLine)}</p>` : ''}
            ${phone ? `<p class="s-meta">&#128222; <a href="${escapeHtml(telHref)}" style="color:inherit;text-decoration:none">${escapeHtml(phone)}</a></p>` : ''}
            ${showExpect && expectText ? `<p class="s-muted" style="font-size:.82rem;margin-top:14px;padding-top:12px;border-top:1px solid var(--border)">${escapeHtml(expectText)}</p>` : ''}
          </div>
          <div style="margin-top:24px">${ctaButtons()}</div>
        </div>`;
      const mapCard = showMap
        ? `<div class="s-card" style="padding:0;overflow:hidden;min-height:${mapH}px">${mapFrame(mapH)}</div>`
        : '';
      return showMap
        ? `<div class="s-grid-2" style="align-items:stretch">${reverse ? `${mapCard}${infoCard}` : `${infoCard}${mapCard}`}</div>`
        : `<div style="max-width:740px;margin:0 auto">${infoCard}</div>`;
    }

    case 'ministries_grid': {
      const items = Array.isArray(block.data?.items) ? block.data.items : [];
      const layout = String(block.data?.layout || 'theme_auto');
      const colsPref = String(block.data?.columns || 'auto');
      const showImages = block.data?.showImages !== false;
      const imageRatio = String(block.data?.imageRatio || '4:3');
      const rawMinPhotoSize = Number(block.data?.photoSize);
      const minPhotoSize =
        Number.isFinite(rawMinPhotoSize) && rawMinPhotoSize > 0
          ? Math.max(140, Math.min(440, Math.round(rawMinPhotoSize)))
          : 0;
      const alternateSides = block.data?.alternateSides !== false;
      const ratioCss = imageRatio === '16:9' ? '16/9' : imageRatio === '1:1' ? '1/1' : '4/3';
      const minRatioScale = imageRatio === '16:9' ? 0.75 : imageRatio === '1:1' ? 1.333 : 1;
      const scaledMinHeight = minPhotoSize
        ? Math.max(105, Math.min(560, Math.round(minPhotoSize * minRatioScale)))
        : 0;
      const scaledSpotHeight = minPhotoSize
        ? Math.max(120, Math.min(560, Math.round(minPhotoSize * minRatioScale * 1.15)))
        : 0;
      const minMediaFrameCss = scaledMinHeight
        ? `position:relative;width:100%;height:${scaledMinHeight}px;`
        : `position:relative;width:100%;aspect-ratio:${ratioCss};`;
      const minSpotMediaCss = scaledSpotHeight
        ? `position:relative;width:100%;height:${scaledSpotHeight}px;border-radius:calc(var(--r-card) * 0.65);overflow:hidden;`
        : `position:relative;width:100%;aspect-ratio:${ratioCss};border-radius:calc(var(--r-card) * 0.65);overflow:hidden;`;
      const minImgAbsCss = 'position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block;';
      const viewAllHref = typeof block.data?.viewAllHref === 'string' ? block.data.viewAllHref.trim() : '';

      const headerHtml = viewAllHref
        ? `<div class="s-head-row"><div>${eyebrow}${heading}${sub}</div><a class="s-link-more" href="${escapeHtml(safeUrl(viewAllHref, basePrefix))}">All ministries &rarr;</a></div>`
        : `${eyebrow}${heading}${sub}`;

      const getColsClass = (count: number) => {
        if (colsPref === '2') return 's-min-cols-2';
        if (colsPref === '3') return 's-min-cols-3';
        if (colsPref === '4') return 's-min-cols-4';
        if (count <= 1) return 's-min-cols-1';
        if (count === 2) return 's-min-cols-2';
        if (count === 4) return 's-min-cols-4';
        return 's-min-cols-3';
      };

      const renderCtaHtml = (m: any, styleMode: 'link' | 'button' = 'link') => {
        const rawHref = typeof m.ctaHref === 'string' ? m.ctaHref.trim() : '';
        const label = typeof m.ctaLabel === 'string' && m.ctaLabel.trim() ? m.ctaLabel.trim() : rawHref ? 'Learn More' : '';
        if (!rawHref || !label) return '';
        const href = safeUrl(rawHref, basePrefix);
        const isExt = /^https?:\/\//i.test(rawHref);
        const extAttrs = isExt ? ' target="_blank" rel="noopener noreferrer"' : '';
        if (styleMode === 'button') {
          return `<div style="margin-top:18px"><a class="s-btn s-btn-primary" href="${escapeHtml(href)}"${extAttrs}>${escapeHtml(label)} &rarr;</a></div>`;
        }
        return `<div style="margin-top:14px"><a class="s-link-more" href="${escapeHtml(href)}"${extAttrs}>${escapeHtml(label)} &rarr;</a></div>`;
      };

      const renderCardHtml = (m: any) => {
        const hasPhoto = showImages && Boolean(m.imageUrl);
        return `<article class="s-card" style="padding:0;overflow:hidden;display:flex;flex-direction:column">
          ${hasPhoto ? `<div style="${minMediaFrameCss}overflow:hidden;flex-shrink:0"><img loading="lazy" src="${escapeHtml(safeUrl(m.imageUrl))}" alt="${escapeHtml(m.name || '')}" style="${minImgAbsCss}${getSsrImageFocusCss(m.imageFocus)}" /></div>` : ''}
          <div style="padding:22px;display:flex;flex-direction:column;flex:1">
            ${m.ageGroup ? `<span class="s-badge" style="align-self:flex-start">${escapeHtml(m.ageGroup)}</span>` : ''}
            <h3 class="s-h3" style="font-family:var(--font-h)">${escapeHtml(m.name || '')}</h3>
            ${m.schedule ? `<div class="s-role" style="margin-top:0">${escapeHtml(m.schedule)}</div>` : ''}
            <p class="s-muted" style="margin:0;white-space:pre-line;flex:1">${escapeHtml(m.description || '')}</p>
            ${renderCtaHtml(m, 'link')}
          </div>
        </article>`;
      };

      // 0a. Accent Ministry Cards + Interactive Audience Filter Chips
      if (layout === 'accent_cards') {
        return `${headerHtml}<div style="margin-top:24px">${renderSsrAccentCards(items, {
          colsPref,
          showImages,
          ratioCss,
          scaledMinHeight,
          showFilterChips: Boolean(block.data?.showFilterChips),
          filterPrompt: block.data?.filterPrompt,
          basePrefix,
        })}</div>`;
      }

      // 0b. Portrait Photo Tiles (3:4) + Optional Wide Banner Tile
      if (layout === 'portrait_tiles') {
        return `${headerHtml}<div style="margin-top:24px">${renderSsrPortraitTiles(items, {
          colsPref: colsPref === 'auto' ? '3' : colsPref,
          showBannerTile: Boolean(block.data?.showBannerTile),
          bannerTitle: block.data?.bannerTitle,
          bannerSubtitle: block.data?.bannerSubtitle,
          bannerHref: block.data?.bannerHref || viewAllHref,
          bannerImageUrl: block.data?.bannerImageUrl,
          bannerImageFocus: block.data?.bannerImageFocus,
          basePrefix,
        })}</div>`;
      }

      // 0c. Horizontal Flip-Tile Carousel (2:3)
      if (layout === 'flip_carousel') {
        return `${headerHtml}<div style="margin-top:24px">${renderSsrFlipCarousel(items, {
          label: block.heading || 'Ministries',
          basePrefix,
        })}</div>`;
      }

      // 1. Alternating Feature Rows
      if (layout === 'alternating_rows') {
        return `
          ${headerHtml}
          <div class="s-min-alt-stack">
            ${items
              .map((m: any, idx: number) => {
                const hasPhoto = showImages && Boolean(m.imageUrl);
                if (!hasPhoto) {
                  return `<article class="s-card" style="padding:28px">
                    <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:8px">
                      <span class="s-role" style="margin:0">${String(idx + 1).padStart(2, '0')}</span>
                      ${m.ageGroup ? `<span class="s-badge">${escapeHtml(m.ageGroup)}</span>` : ''}
                    </div>
                    <h3 class="s-h3" style="font-family:var(--font-h);font-size:1.6rem;margin-top:0">${escapeHtml(m.name || '')}</h3>
                    ${m.schedule ? `<div class="s-role" style="margin-top:0">${escapeHtml(m.schedule)}</div>` : ''}
                    <p class="s-muted" style="margin:0;white-space:pre-line;max-width:760px;line-height:1.7">${escapeHtml(m.description || '')}</p>
                    ${renderCtaHtml(m, 'button')}
                  </article>`;
                }
                const flip = alternateSides && idx % 2 === 1;
                return `<article class="s-min-alt-row${flip ? ' is-flip' : ''}">
                  <div class="s-min-alt-media" style="${minMediaFrameCss}">
                    <img loading="lazy" src="${escapeHtml(safeUrl(m.imageUrl))}" alt="${escapeHtml(m.name || '')}" style="${minImgAbsCss}${getSsrImageFocusCss(m.imageFocus)}" />
                  </div>
                  <div class="s-min-alt-body">
                    <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:8px">
                      ${m.ageGroup ? `<span class="s-badge">${escapeHtml(m.ageGroup)}</span>` : ''}
                      ${m.schedule ? `<span class="s-role" style="margin:0">${escapeHtml(m.schedule)}</span>` : ''}
                    </div>
                    <h3 class="s-h2" style="font-size:clamp(1.45rem,2.4vw,2rem);margin:0 0 12px">${escapeHtml(m.name || '')}</h3>
                    <p style="margin:0;color:var(--sec-muted,var(--muted));line-height:1.72;white-space:pre-line">${escapeHtml(m.description || '')}</p>
                    ${renderCtaHtml(m, 'button')}
                  </div>
                </article>`;
              })
              .join('')}
          </div>`;
      }

      // 2. Lead Spotlight + Grid
      if (layout === 'spotlight_grid') {
        const [lead, ...rest] = items;
        const leadHasPhoto = Boolean(lead && showImages && lead.imageUrl);
        return `
          ${headerHtml}
          ${
            lead
              ? `<article class="s-card s-min-spot${leadHasPhoto ? '' : ' is-no-media'}" style="padding:0;overflow:hidden;margin-bottom:24px">
                  ${leadHasPhoto ? `<div style="background:var(--surface-alt);padding:20px;display:flex;align-items:center"><div style="${minSpotMediaCss}"><img loading="lazy" src="${escapeHtml(safeUrl(lead.imageUrl))}" alt="${escapeHtml(lead.name || '')}" style="${minImgAbsCss}${getSsrImageFocusCss(lead.imageFocus)}" /></div></div>` : ''}
                  <div style="padding:32px;display:flex;flex-direction:column;justify-content:center">
                    ${lead.ageGroup ? `<span class="s-badge" style="align-self:flex-start;margin-bottom:10px">${escapeHtml(lead.ageGroup)}</span>` : ''}
                    <h3 class="s-h2" style="font-size:clamp(1.45rem,2.4vw,2rem);margin:0 0 10px">${escapeHtml(lead.name || '')}</h3>
                    ${lead.schedule ? `<div class="s-role" style="margin-top:0">${escapeHtml(lead.schedule)}</div>` : ''}
                    <p class="s-muted" style="margin:0;line-height:1.7;white-space:pre-line">${escapeHtml(lead.description || '')}</p>
                    ${renderCtaHtml(lead, 'button')}
                  </div>
                </article>`
              : ''
          }
          ${rest.length > 0 ? `<div class="${getColsClass(rest.length)}">${rest.map(renderCardHtml).join('')}</div>` : ''}`;
      }

      // 3. Compact Side-by-Side Horizontal Cards
      if (layout === 'horizontal_cards') {
        return `
          ${headerHtml}
          <div class="s-min-cols-2">
            ${items
              .map((m: any) => {
                const initials = String(m.name || 'M')
                  .split(/\s+/)
                  .filter(Boolean)
                  .slice(0, 2)
                  .map(w => w[0]?.toUpperCase() || '')
                  .join('');
                return `<article class="s-card s-min-hcard">
                  ${
                    showImages
                      ? m.imageUrl
                        ? `<div class="s-min-hcard-thumb" style="position:relative;aspect-ratio:${ratioCss};height:auto${minPhotoSize ? `;--min-thumb-size:${Math.round(minPhotoSize * 0.72)}px` : ''}"><img loading="lazy" decoding="async" src="${escapeHtml(safeUrl(m.imageUrl))}" alt="${escapeHtml(m.name || '')}" style="${minImgAbsCss}${getSsrImageFocusCss(m.imageFocus)}" /></div>`
                        : `<div class="s-avatar s-avatar-init">${escapeHtml(initials || 'M')}</div>`
                      : ''
                  }
                  <div style="min-width:0;flex:1">
                    ${m.ageGroup ? `<div class="s-role" style="margin-top:0">${escapeHtml(m.ageGroup)}</div>` : ''}
                    <h3 class="s-h3" style="margin-top:0;font-family:var(--font-h)">${escapeHtml(m.name || '')}</h3>
                    ${m.schedule ? `<div class="s-role" style="margin-top:0">${escapeHtml(m.schedule)}</div>` : ''}
                    <p class="s-muted" style="margin:0;white-space:pre-line">${escapeHtml(m.description || '')}</p>
                    ${renderCtaHtml(m, 'link')}
                  </div>
                </article>`;
              })
              .join('')}
          </div>`;
      }

      // 4. Minimal Numbered Hairline Rows
      if (layout === 'editorial_list') {
        return `
          ${headerHtml}
          <div style="border-top:1px solid var(--border)">
            ${items
              .map(
                (m: any, i: number) => `<div class="s-min-ed-row">
                  <div style="display:flex;align-items:flex-start;gap:12px">
                    <span style="font-size:.78rem;font-weight:700;color:var(--sec-eyebrow,var(--primary));padding-top:4px">${String(i + 1).padStart(2, '0')}</span>
                    ${showImages && m.imageUrl ? `<div style="position:relative;width:${minPhotoSize ? Math.round(minPhotoSize * 0.45) : 72}px;aspect-ratio:${ratioCss};border-radius:8px;overflow:hidden;flex-shrink:0"><img loading="lazy" src="${escapeHtml(safeUrl(m.imageUrl))}" alt="${escapeHtml(m.name || '')}" style="${minImgAbsCss}${getSsrImageFocusCss(m.imageFocus)}" /></div>` : ''}
                    <div>
                      <h3 class="s-h3" style="margin:0;font-family:var(--font-h)">${escapeHtml(m.name || '')}</h3>
                      ${m.ageGroup ? `<div style="font-size:.72rem;font-weight:700;text-transform:uppercase;color:var(--sec-eyebrow,var(--primary));margin-top:2px">${escapeHtml(m.ageGroup)}</div>` : ''}
                    </div>
                  </div>
                  <p style="margin:0;color:var(--sec-muted,var(--muted));line-height:1.65;white-space:pre-line">${escapeHtml(m.description || '')}</p>
                  <div class="s-min-ed-meta">
                    ${m.schedule ? `<div style="font-size:.8rem;font-weight:700;color:var(--sec-eyebrow,var(--primary))">${escapeHtml(m.schedule)}</div>` : ''}
                    ${renderCtaHtml(m, 'link')}
                  </div>
                </div>`
              )
              .join('')}
          </div>`;
      }

      // 5. Interactive Accessible Tabbed Showcase
      if (layout === 'tabbed_showcase' && items.length > 0) {
        const tabsId = `mintabs_${String(block.id || 'min').replace(/[^a-zA-Z0-9_-]/g, '')}`;
        return `
          ${headerHtml}
          <div class="s-tabs" data-s-tabs="${escapeHtml(tabsId)}" style="margin-top:16px">
            <div class="s-tablist" role="tablist" aria-label="${escapeHtml(block.heading || 'Ministries')}">
              ${items
                .map(
                  (m: any, idx: number) => `
                  <button
                    type="button"
                    role="tab"
                    id="${escapeHtml(tabsId)}-tab-${idx}"
                    aria-selected="${idx === 0 ? 'true' : 'false'}"
                    tabindex="${idx === 0 ? '0' : '-1'}"
                    class="s-tab"
                    data-s-tab-idx="${idx}"
                  >${escapeHtml(m.name || `Item ${idx + 1}`)}</button>`
                )
                .join('')}
            </div>
            ${items
              .map((m: any, idx: number) => {
                const hasPhoto = showImages && Boolean(m.imageUrl);
                return `<div role="tabpanel" aria-labelledby="${escapeHtml(tabsId)}-tab-${idx}" data-s-panel-idx="${idx}" ${idx === 0 ? 'tabindex="0"' : 'hidden="until-found"'}>
                  <div style="padding-top:22px">
                    <article class="s-card s-min-spot${hasPhoto ? '' : ' is-no-media'}" style="padding:0;overflow:hidden">
                      ${hasPhoto ? `<div style="background:var(--surface-alt);padding:20px;display:flex;align-items:center"><div style="${minSpotMediaCss}"><img loading="lazy" src="${escapeHtml(safeUrl(m.imageUrl))}" alt="${escapeHtml(m.name || '')}" style="${minImgAbsCss}${getSsrImageFocusCss(m.imageFocus)}" /></div></div>` : ''}
                      <div style="padding:32px;display:flex;flex-direction:column;justify-content:center">
                        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px">
                          <span class="s-role" style="margin:0">${String(idx + 1).padStart(2, '0')} / ${String(items.length).padStart(2, '0')}</span>
                          ${m.ageGroup ? `<span class="s-badge">${escapeHtml(m.ageGroup)}</span>` : ''}
                        </div>
                        <h3 class="s-h2" style="font-size:clamp(1.45rem,2.4vw,2rem);margin:0 0 10px">${escapeHtml(m.name || '')}</h3>
                        ${m.schedule ? `<div class="s-role" style="margin-top:0">${escapeHtml(m.schedule)}</div>` : ''}
                        <p class="s-muted" style="margin:0;line-height:1.7;white-space:pre-line">${escapeHtml(m.description || '')}</p>
                        ${renderCtaHtml(m, 'button')}
                      </div>
                    </article>
                  </div>
                </div>`;
              })
              .join('')}
          </div>`;
      }

      // 6. Explicit Photo Cards Grid
      if (layout === 'cards_grid') {
        return `${headerHtml}<div class="${getColsClass(items.length)}">${items.map(renderCardHtml).join('')}</div>`;
      }

      // 7. Theme Default (`theme_auto`)
      if (cv === 'color_blocks') {
        const bgs = [
          'background:var(--primary);color:#fff',
          'background:var(--accent);color:#231915',
          'background:var(--surface);color:var(--text)',
          'background:var(--footer-bg);color:var(--footer-fg)',
        ];
        return `
          ${headerHtml}
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));border-radius:var(--r-card);overflow:hidden">
            ${items.map((m: any, i: number) => `<article style="padding:28px;display:flex;flex-direction:column;justify-content:space-between;${bgs[i % bgs.length]}"><div><div style="font-size:.7rem;font-weight:700;text-transform:uppercase;opacity:.75">${escapeHtml(m.ageGroup || String(i + 1).padStart(2, '0'))}</div><h3 class="s-h3" style="font-family:var(--font-h);font-size:1.4rem">${escapeHtml(m.name)}</h3><p style="font-size:.9rem;opacity:.88">${escapeHtml(m.description || '')}</p></div>${m.schedule ? `<div style="font-size:.78rem;font-weight:700;margin-top:14px;opacity:.85">${escapeHtml(m.schedule)}</div>` : ''}</article>`).join('')}
          </div>`;
      }
      if (cv === 'hairline_editorial' || cv === 'swiss_rules' || cv === 'airy_unboxed') {
        return `
          ${headerHtml}
          <div style="border-top:1px solid var(--border)">
            ${items.map((m: any, i: number) => `<div class="s-min-ed-row"><h3 class="s-h3" style="margin:0;font-family:var(--font-h)"><span style="color:var(--primary);margin-right:10px">${String(i + 1).padStart(2, '0')}</span>${escapeHtml(m.name)}</h3><p class="s-muted" style="margin:0">${escapeHtml(m.description || '')}</p><div class="s-min-ed-meta"><div style="font-size:.8rem;font-weight:700;color:var(--primary)">${escapeHtml([m.ageGroup, m.schedule].filter(Boolean).join(' · ') || 'Every Week')}</div>${renderCtaHtml(m, 'link')}</div></div>`).join('')}
          </div>`;
      }
      if (cv === 'circular_rustic') {
        return `
          ${headerHtml}
          <div class="s-min-cols-2">
            ${items
              .map(
                (m: any) =>
                  `<article class="s-card" style="display:flex;gap:18px;align-items:flex-start">${showImages ? (m.imageUrl ? `<div class="s-avatar" style="overflow:hidden${minPhotoSize ? `;width:${Math.min(160, Math.round(minPhotoSize * 0.45))}px;height:${Math.min(160, Math.round(minPhotoSize * 0.45))}px` : ''}"><img loading="lazy" src="${escapeHtml(safeUrl(m.imageUrl))}" alt="${escapeHtml(m.name)}" style="width:100%;height:100%;object-fit:cover;display:block;${getSsrImageFocusCss(m.imageFocus)}" /></div>` : `<div class="s-avatar s-avatar-init"${minPhotoSize ? ` style="width:${Math.min(160, Math.round(minPhotoSize * 0.45))}px;height:${Math.min(160, Math.round(minPhotoSize * 0.45))}px"` : ''}>${escapeHtml(String(m.name || 'M').slice(0, 2).toUpperCase())}</div>`) : ''}<div>${m.ageGroup ? `<div class="s-role" style="margin-top:0">${escapeHtml(m.ageGroup)}</div>` : ''}<h3 class="s-h3" style="margin-top:0">${escapeHtml(m.name)}</h3>${m.schedule ? `<div class="s-role" style="margin-top:0">${escapeHtml(m.schedule)}</div>` : ''}<p class="s-muted" style="margin:0">${escapeHtml(m.description || '')}</p>${renderCtaHtml(m, 'link')}</div></article>`
              )
              .join('')}
          </div>`;
      }
      return `${headerHtml}<div class="${getColsClass(items.length)}">${items.map(renderCardHtml).join('')}</div>`;
    }

    case 'staff_grid': {
      const items = Array.isArray(block.data?.items) ? block.data.items : [];
      const staffLayout =
        block.data?.layout === 'portrait_cards' ||
        block.data?.layout === 'pastor_spotlight' ||
        block.data?.layout === 'centered_circles' ||
        block.data?.layout === 'magazine_overlay' ||
        block.data?.layout === 'editorial_rows'
          ? String(block.data.layout)
          : 'avatar_cards';
      const colsPref =
        block.data?.columns === '2' || block.data?.columns === '3' || block.data?.columns === '4'
          ? String(block.data.columns)
          : 'auto';
      const imageRatio =
        block.data?.imageRatio === '1:1' || block.data?.imageRatio === '4:3'
          ? String(block.data.imageRatio)
          : '3:4';
      const showImages = block.data?.showImages !== false;
      const showBio = block.data?.showBio !== false;
      const showEmail = block.data?.showEmail !== false;
      const alternateSides = block.data?.alternateSides !== false;

      const rawStaffSize = Number(block.data?.photoSize);
      const staffAvatarSize =
        Number.isFinite(rawStaffSize) && rawStaffSize > 0
          ? Math.max(48, Math.min(staffLayout === 'centered_circles' ? 180 : 160, Math.round(rawStaffSize)))
          : 0;
      const staffPortraitSize =
        Number.isFinite(rawStaffSize) && rawStaffSize > 0
          ? Math.max(160, Math.min(420, Math.round(rawStaffSize)))
          : 0;
      const staffRatioScale = imageRatio === '1:1' ? 1.333 : imageRatio === '4:3' ? 1 : 1.6;
      const staffPortraitHeight = staffPortraitSize
        ? Math.max(140, Math.min(520, Math.round(staffPortraitSize * staffRatioScale)))
        : 0;
      const staffAspectCss = imageRatio === '1:1' ? '1/1' : imageRatio === '4:3' ? '4/3' : '3/4';

      const getStaffColsClass = (count: number) => {
        if (colsPref === '2') return 's-cols-2';
        if (colsPref === '3') return 's-cols-3';
        if (colsPref === '4') return 's-cols-4';
        if (count <= 1) return 's-min-cols-1';
        if (count === 2 || count === 4) return 's-cols-2';
        return 's-cols-3';
      };

      const getStaffInitials = (name: unknown) =>
        String(name || 'S')
          .split(/\s+/)
          .filter(Boolean)
          .slice(0, 2)
          .map(w => w[0]?.toUpperCase() || '')
          .join('') || 'S';

      const cleanStaffEmail = (raw: unknown): string => {
        const s = typeof raw === 'string' ? raw.trim().slice(0, 120) : '';
        return /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(s) ? s : '';
      };

      const mailSvg =
        '<svg aria-hidden="true" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="20" height="16" x="2" y="4" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/></svg>';

      const renderEmailHtml = (p: any, variant: 'link' | 'pill' | 'button' = 'link') => {
        if (!showEmail) return '';
        const email = cleanStaffEmail(p?.email);
        if (!email) return '';
        const firstName = String(p?.name || '').trim().split(/\s+/)[0] || 'Staff';
        const href = `mailto:${email}`;
        if (variant === 'button') {
          return `<div style="margin-top:16px"><a class="s-btn s-btn-primary" style="padding:9px 18px;font-size:.82rem" href="${escapeHtml(href)}">${mailSvg} Email ${escapeHtml(firstName)}</a></div>`;
        }
        if (variant === 'pill') {
          return `<div style="margin-top:12px"><a class="s-staff-email-pill" href="${escapeHtml(href)}">${mailSvg} ${escapeHtml(email)}</a></div>`;
        }
        return `<div style="margin-top:10px"><a class="s-staff-email-link" href="${escapeHtml(href)}">${mailSvg} Email ${escapeHtml(firstName)}</a></div>`;
      };

      const renderPortraitMediaHtml = (p: any, heightOverride?: number) => {
        const useH = heightOverride ?? staffPortraitHeight;
        const sizeCss = useH ? `height:${useH}px;` : `aspect-ratio:${staffAspectCss};`;
        const initials = getStaffInitials(p?.name);
        return `<div style="position:relative;width:100%;overflow:hidden;flex-shrink:0;background:linear-gradient(135deg,var(--primary),var(--footer-bg,#1e293b));${sizeCss}">${
          p?.imageUrl
            ? `<img loading="lazy" decoding="async" src="${escapeHtml(safeUrl(p.imageUrl))}" alt="${escapeHtml(p.name || 'Staff member')}" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block;${getSsrImageFocusCss(p.imageFocus)}" />`
            : `<div style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:var(--primary-fg,#fff);font-weight:700;font-size:1.875rem;letter-spacing:.05em">${escapeHtml(initials)}</div>`
        }</div>`;
      };

      const renderPortraitCardHtml = (p: any) => `
        <article class="s-card" style="padding:0;overflow:hidden;display:flex;flex-direction:column">
          ${showImages ? renderPortraitMediaHtml(p) : ''}
          <div style="padding:20px;display:flex;flex-direction:column;flex:1">
            ${p?.role ? `<div style="font-size:.68rem;font-weight:800;text-transform:uppercase;letter-spacing:.14em;color:var(--sec-eyebrow,var(--primary));margin-bottom:4px">${escapeHtml(p.role)}</div>` : ''}
            <h3 class="s-h3" style="margin:0;font-family:var(--font-h);font-size:1.15rem">${escapeHtml(p?.name || '')}</h3>
            ${showBio && p?.bio ? `<p class="s-muted" style="margin:8px 0 0;font-size:.88rem;line-height:1.6;white-space:pre-line;flex:1">${escapeHtml(p.bio)}</p>` : ''}
            ${renderEmailHtml(p, 'link')}
          </div>
        </article>`;

      // 1. Portrait Cards
      if (staffLayout === 'portrait_cards') {
        return `
          ${eyebrow}${heading}${sub}
          <div class="${getStaffColsClass(items.length)}">
            ${items.map(renderPortraitCardHtml).join('')}
          </div>`;
      }

      // 2. Lead Pastor Spotlight + Team Grid
      if (staffLayout === 'pastor_spotlight') {
        const [lead, ...rest] = items;
        const spotHeight = staffPortraitHeight ? Math.min(480, Math.round(staffPortraitHeight * 1.15)) : 0;
        return `
          ${eyebrow}${heading}${sub}
          ${
            lead
              ? `<article class="s-card s-staff-spot${showImages ? '' : ' is-no-media'}" style="padding:0;overflow:hidden;margin-bottom:28px">
                  ${showImages ? `<div>${renderPortraitMediaHtml(lead, spotHeight)}</div>` : ''}
                  <div style="padding:28px 32px;display:flex;flex-direction:column;justify-content:center">
                    ${lead.role ? `<span class="s-badge" style="align-self:flex-start;margin-bottom:10px;color:var(--sec-eyebrow,var(--primary))">${escapeHtml(lead.role)}</span>` : ''}
                    <h3 class="s-h2" style="margin:0;font-size:clamp(1.5rem,2.4vw,2rem)">${escapeHtml(lead.name || '')}</h3>
                    ${showBio && lead.bio ? `<p class="s-muted" style="margin:12px 0 0;line-height:1.68;max-width:680px;white-space:pre-line">${escapeHtml(lead.bio)}</p>` : ''}
                    ${renderEmailHtml(lead, 'button')}
                  </div>
                </article>`
              : ''
          }
          ${rest.length > 0 ? `<div class="${getStaffColsClass(rest.length)}">${rest.map(renderPortraitCardHtml).join('')}</div>` : ''}`;
      }

      // 3. Centered Headshots
      if (staffLayout === 'centered_circles') {
        const circlePx = staffAvatarSize || 112;
        return `
          ${eyebrow}${heading}${sub}
          <div class="${getStaffColsClass(items.length)}">
            ${items
              .map((p: any) => {
                const initials = getStaffInitials(p?.name);
                return `
                  <article class="s-card" style="padding:26px;display:flex;flex-direction:column;align-items:center;text-align:center">
                    ${
                      showImages
                        ? `<div class="s-staff-circle" style="width:${circlePx}px;height:${circlePx}px">${
                            p?.imageUrl
                              ? `<img loading="lazy" decoding="async" src="${escapeHtml(safeUrl(p.imageUrl))}" alt="${escapeHtml(p.name || 'Staff member')}" style="width:100%;height:100%;object-fit:cover;display:block;${getSsrImageFocusCss(p.imageFocus)}" />`
                              : `<div style="width:100%;height:100%;display:flex;align-items:center;justify-content:center;background:var(--primary);color:var(--primary-fg,#fff);font-weight:700;font-size:1.5rem">${escapeHtml(initials)}</div>`
                          }</div>`
                        : ''
                    }
                    <h3 class="s-h3" style="margin:0;font-family:var(--font-h);font-size:1.15rem">${escapeHtml(p?.name || '')}</h3>
                    ${p?.role ? `<div style="font-size:.74rem;font-weight:700;text-transform:uppercase;letter-spacing:.12em;color:var(--sec-eyebrow,var(--primary));margin-top:4px">${escapeHtml(p.role)}</div>` : ''}
                    ${showBio && p?.bio ? `<p class="s-muted" style="margin:12px 0 0;font-size:.88rem;line-height:1.6;white-space:pre-line;flex:1">${escapeHtml(p.bio)}</p>` : ''}
                    ${renderEmailHtml(p, 'pill')}
                  </article>`;
              })
              .join('')}
          </div>`;
      }

      // 4. Photo Overlay Cards
      if (staffLayout === 'magazine_overlay') {
        const mediaSizeCss = staffPortraitHeight
          ? `height:${staffPortraitHeight}px;`
          : `aspect-ratio:${staffAspectCss};min-height:280px;`;
        return `
          ${eyebrow}${heading}${sub}
          <div class="${getStaffColsClass(items.length)}">
            ${items
              .map((p: any) => {
                const initials = getStaffInitials(p?.name);
                const emailHtml = renderEmailHtml(p, 'link');
                const hasFooterBody = Boolean((showBio && p?.bio) || emailHtml);
                return `
                  <article class="s-card" style="padding:0;overflow:hidden;display:flex;flex-direction:column">
                    <div style="position:relative;width:100%;overflow:hidden;display:flex;align-items:flex-end;background:linear-gradient(145deg,var(--primary),var(--footer-bg,#0f172a));${mediaSizeCss}">
                      ${
                        showImages && p?.imageUrl
                          ? `<img loading="lazy" decoding="async" src="${escapeHtml(safeUrl(p.imageUrl))}" alt="${escapeHtml(p.name || 'Staff member')}" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block;${getSsrImageFocusCss(p.imageFocus)}" />`
                          : `<div style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:rgba(255,255,255,.25);font-weight:800;font-size:3.75rem;user-select:none">${escapeHtml(initials)}</div>`
                      }
                      <div style="position:absolute;inset:0;pointer-events:none;background:linear-gradient(to top,rgba(15,23,42,.88) 0%,rgba(15,23,42,.38) 42%,rgba(15,23,42,.04) 75%)"></div>
                      <div style="position:relative;z-index:2;padding:20px;color:#fff;width:100%">
                        ${p?.role ? `<div style="font-size:.66rem;font-weight:800;text-transform:uppercase;letter-spacing:.16em;color:color-mix(in srgb,var(--accent) 70%,#fff);margin-bottom:4px">${escapeHtml(p.role)}</div>` : ''}
                        <h3 class="s-h3" style="margin:0;font-family:var(--font-h);font-size:1.25rem;color:#fff;text-shadow:0 1px 2px rgba(0,0,0,.3)">${escapeHtml(p?.name || '')}</h3>
                      </div>
                    </div>
                    ${
                      hasFooterBody
                        ? `<div style="padding:16px 20px;display:flex;flex-direction:column;justify-content:space-between;flex:1">
                            ${showBio && p?.bio ? `<p class="s-muted" style="margin:0;font-size:.84rem;line-height:1.58;white-space:pre-line">${escapeHtml(p.bio)}</p>` : ''}
                            ${emailHtml}
                          </div>`
                        : ''
                    }
                  </article>`;
              })
              .join('')}
          </div>`;
      }

      // 5. Editorial Bios (Alternating wide rows)
      if (staffLayout === 'editorial_rows') {
        const rowPhotoHeight = staffPortraitHeight ? Math.min(440, staffPortraitHeight) : 0;
        return `
          ${eyebrow}${heading}${sub}
          <div class="s-staff-ed-list">
            ${items
              .map((p: any, idx: number) => {
                const flip = alternateSides && idx % 2 === 1;
                return `
                  <article class="s-staff-ed-row${showImages ? '' : ' is-no-media'}${flip ? ' is-flip' : ''}">
                    ${
                      showImages
                        ? `<div class="s-staff-ed-media" style="border-radius:var(--r-card);overflow:hidden;box-shadow:0 10px 28px rgba(0,0,0,.1)">${renderPortraitMediaHtml(p, rowPhotoHeight)}</div>`
                        : ''
                    }
                    <div class="s-staff-ed-body">
                      ${p?.role ? `<div style="font-size:.74rem;font-weight:800;text-transform:uppercase;letter-spacing:.16em;color:var(--sec-eyebrow,var(--primary));margin-bottom:6px">${escapeHtml(p.role)}</div>` : ''}
                      <h3 class="s-h2" style="margin:0;font-size:clamp(1.5rem,2.4vw,1.9rem)">${escapeHtml(p?.name || '')}</h3>
                      ${showBio && p?.bio ? `<p style="margin:12px 0 0;color:var(--sec-muted,var(--muted));line-height:1.7;white-space:pre-line">${escapeHtml(p.bio)}</p>` : ''}
                      ${renderEmailHtml(p, 'button')}
                    </div>
                  </article>`;
              })
              .join('')}
          </div>`;
      }

      // 6. Default: Classic Avatar Cards
      const staffSizeCss = staffAvatarSize ? `width:${staffAvatarSize}px;height:${staffAvatarSize}px;` : '';
      return `
        ${eyebrow}${heading}${sub}
        <div class="${getStaffColsClass(items.length)}">
          ${items
            .map((p: any) => {
              const initials = getStaffInitials(p?.name);
              return `
                <article class="s-card" style="display:flex;gap:16px;align-items:flex-start">
                  ${
                    showImages
                      ? p?.imageUrl
                        ? `<div class="s-avatar" style="overflow:hidden;${staffSizeCss}"><img loading="lazy" decoding="async" src="${escapeHtml(safeUrl(p.imageUrl))}" alt="${escapeHtml(p.name || 'Staff member')}" style="width:100%;height:100%;object-fit:cover;display:block;${getSsrImageFocusCss(p.imageFocus)}" /></div>`
                        : `<div class="s-avatar s-avatar-init"${staffSizeCss ? ` style="${staffSizeCss}"` : ''}>${escapeHtml(initials)}</div>`
                      : ''
                  }
                  <div style="min-width:0;flex:1">
                    <h3 class="s-h3" style="margin:0">${escapeHtml(p?.name || '')}</h3>
                    ${p?.role ? `<div class="s-role" style="color:var(--sec-eyebrow,var(--primary))">${escapeHtml(p.role)}</div>` : ''}
                    ${showBio && p?.bio ? `<p class="s-muted" style="margin:0;white-space:pre-line">${escapeHtml(p.bio)}</p>` : ''}
                    ${renderEmailHtml(p, 'link')}
                  </div>
                </article>`;
            })
            .join('')}
        </div>`;
    }

    case 'history_timeline': {
      const items = Array.isArray(block.data?.items) ? block.data.items : [];
      const tlLayout =
        block.data?.layout === 'alternating_editorial' || block.data?.layout === 'left_rail'
          ? String(block.data.layout)
          : 'center_spine';
      const sortOrder =
        block.data?.sortOrder === 'chronological' || block.data?.sortOrder === 'reverse'
          ? String(block.data.sortOrder)
          : 'manual';
      const showMedia = block.data?.showMedia !== false;
      const showYearNav = block.data?.showYearNav === true;
      const alternateSingleYears = block.data?.alternateSingleYears !== false;
      const rawTlPhoto = Number(block.data?.photoSize);
      const tlPhotoHeight =
        Number.isFinite(rawTlPhoto) && rawTlPhoto > 0
          ? Math.max(140, Math.min(420, Math.round(rawTlPhoto)))
          : 0;
      const safeBlockId = String(block.id || 'tl').replace(/[^a-zA-Z0-9_-]/g, '');

      const monthIdxMap: Record<string, number> = {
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
      const parseMon = (m: unknown) => {
        const k = String(m || '').trim().toLowerCase().replace(/\.$/, '');
        return k in monthIdxMap ? monthIdxMap[k] : 99;
      };
      const parseYr = (y: unknown) => {
        const m = String(y || '').match(/\d{3,4}/);
        return m ? Number(m[0]) : 99999;
      };
      const parseDy = (d: unknown) => {
        const n = Number(String(d || '').replace(/[^\d]/g, ''));
        return Number.isFinite(n) && n > 0 ? n : 99;
      };

      const indexed = items.map((item: any, idx: number) => ({ item, originalIndex: idx }));
      const ordered =
        sortOrder === 'chronological' || sortOrder === 'reverse'
          ? [...indexed].sort((a, b) => {
              const dir = sortOrder === 'reverse' ? -1 : 1;
              const ya = parseYr(a.item?.year);
              const yb = parseYr(b.item?.year);
              if (ya !== yb) return (ya - yb) * dir;
              const ma = parseMon(a.item?.month);
              const mb = parseMon(b.item?.month);
              if (ma !== mb) return (ma - mb) * dir;
              const da = parseDy(a.item?.day);
              const db = parseDy(b.item?.day);
              if (da !== db) return (da - db) * dir;
              return a.originalIndex - b.originalIndex;
            })
          : indexed;

      const yearGroups: Array<{ year: string; anchorSlug: string; entries: typeof indexed }> = [];
      const usedSlugs = new Set<string>();
      for (const entry of ordered) {
        const label = String(entry.item?.year || '').trim() || 'Milestone';
        const prev = yearGroups[yearGroups.length - 1];
        if (prev && prev.year.toLowerCase() === label.toLowerCase()) {
          prev.entries.push(entry);
        } else {
          const base =
            label
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, '-')
              .replace(/^-+|-+$/g, '') || `group-${yearGroups.length + 1}`;
          let slug = base;
          let sfx = 2;
          while (usedSlugs.has(slug)) slug = `${base}-${sfx++}`;
          usedSlugs.add(slug);
          yearGroups.push({ year: label, anchorSlug: slug, entries: [entry] });
        }
      }

      const extractTlYtId = (raw: unknown): string => {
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
      };

      const isCenteredHeader = tlLayout !== 'left_rail';
      const headerHtml = `<div style="${isCenteredHeader ? 'max-width:720px;margin:0 auto 38px;text-align:center' : 'max-width:720px;margin-bottom:38px'}">${eyebrow}${heading}${sub}</div>`;
      const yearNavHtml =
        showYearNav && yearGroups.length > 1
          ? `<nav class="s-tl-nav${isCenteredHeader ? ' is-center' : ''}" aria-label="Timeline years">${yearGroups
              .map(
                g =>
                  `<a class="s-tl-pill" href="#tl-${escapeHtml(safeBlockId)}-${escapeHtml(g.anchorSlug)}">${escapeHtml(g.year)}</a>`
              )
              .join('')}</nav>`
          : '';

      const renderMediaHtml = (item: any, flushTop = false) => {
        if (!showMedia) return '';
        const ytId = extractTlYtId(item?.videoUrl);
        if (ytId) {
          return `<div class="s-vid-box" style="${flushTop ? '' : 'margin-bottom:14px;border-radius:4px'}"><iframe loading="lazy" src="https://www.youtube-nocookie.com/embed/${escapeHtml(ytId)}?rel=0" title="${escapeHtml(item?.title || 'Timeline video')}" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe></div>`;
        }
        if (!item?.imageUrl) return '';
        const frameCss = tlPhotoHeight ? `height:${tlPhotoHeight}px;` : 'aspect-ratio:3/2;';
        return `<div style="position:relative;width:100%;overflow:hidden;background:var(--surface-alt);${frameCss}${flushTop ? '' : 'margin-bottom:14px;border-radius:calc(var(--r-card) * .35)'}"><img loading="lazy" decoding="async" src="${escapeHtml(safeUrl(item.imageUrl))}" alt="${escapeHtml(item?.title || 'Timeline milestone')}" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block;${getSsrImageFocusCss(item.imageFocus)}" /></div>`;
      };

      const renderLinkHtml = (item: any) => {
        const rawHref = typeof item?.ctaHref === 'string' ? item.ctaHref.trim() : '';
        const label =
          typeof item?.ctaLabel === 'string' && item.ctaLabel.trim()
            ? item.ctaLabel.trim()
            : rawHref
            ? 'Learn More'
            : '';
        if (!rawHref || !label) return '';
        const href = safeUrl(rawHref, basePrefix);
        if (!href) return '';
        const isExt = /^https?:\/\//i.test(rawHref);
        return `<div style="margin-top:12px"><a class="s-link-more" style="font-size:.82rem" href="${escapeHtml(href)}"${isExt ? ' target="_blank" rel="noopener noreferrer"' : ''}>${escapeHtml(label)} ${isExt ? '&#8599;' : '&rarr;'}</a></div>`;
      };

      const renderYearBadgeHtml = (yearText: string, size: 'lg' | 'md' = 'lg') => {
        const isShort = yearText.length <= 5;
        const txtCls = isShort ? (size === 'lg' ? 's-tl-badge-lg' : 's-tl-badge-md') : 's-tl-badge-sm';
        return `<div class="s-tl-badge${size === 'md' ? ' is-md' : ''}"><span class="${txtCls}">${escapeHtml(yearText)}</span></div>`;
      };

      const renderLancasterCardHtml = (item: any, pointerSide: 'left' | 'right' | 'none') => {
        const hasDate = Boolean(item?.day || item?.month);
        const ptrHtml =
          pointerSide === 'right'
            ? '<span class="s-tl-ptr is-right" aria-hidden="true"></span>'
            : pointerSide === 'left'
            ? '<span class="s-tl-ptr is-left" aria-hidden="true"></span>'
            : '';
        const bodyHtml = `
          <div style="min-width:0;flex:1;width:100%">
            ${renderMediaHtml(item, false)}
            <h3 class="s-h3" style="margin:0;font-family:var(--font-h);font-size:1.22rem;color:var(--sec-eyebrow,var(--primary))">${escapeHtml(item?.title || 'Milestone')}</h3>
            ${item?.subtitle ? `<h4 style="margin:4px 0 0;font-size:.92rem;font-weight:700;color:var(--sec-fg,var(--text))">${escapeHtml(item.subtitle)}</h4>` : ''}
            ${item?.description ? `<p class="s-muted" style="margin:8px 0 0;font-size:.92rem;line-height:1.68;white-space:pre-line">${escapeHtml(item.description)}</p>` : ''}
            ${renderLinkHtml(item)}
          </div>`;
        return `
          <article class="s-card s-tl-card">
            ${ptrHtml}
            ${
              hasDate
                ? `<div class="s-tl-inner">
                    <div class="s-tl-date">
                      ${item?.day ? `<span class="s-tl-day">${escapeHtml(item.day)}</span>` : ''}
                      ${item?.month ? `<span class="s-tl-mon">${escapeHtml(item.month)}</span>` : ''}
                    </div>
                    ${bodyHtml}
                  </div>`
                : bodyHtml
            }
          </article>`;
      };

      if (items.length === 0) return '';

      // 2. Alternating Editorial Milestones
      if (tlLayout === 'alternating_editorial') {
        const seenAnchors = new Set<string>();
        return `
          ${headerHtml}
          ${yearNavHtml}
          <div class="s-tl-wrap">
            <div class="s-tl-spine is-soft" aria-hidden="true"></div>
            <div style="display:flex;flex-direction:column;gap:36px">
              ${ordered
                .map(({ item }, idx) => {
                  const isRight = idx % 2 === 1;
                  const yLabel = String(item?.year || '').trim() || 'Milestone';
                  const yGroup = yearGroups.find(g => g.year.toLowerCase() === yLabel.toLowerCase());
                  const anchorAttr =
                    yGroup && !seenAnchors.has(yGroup.anchorSlug)
                      ? (seenAnchors.add(yGroup.anchorSlug),
                        ` id="tl-${escapeHtml(safeBlockId)}-${escapeHtml(yGroup.anchorSlug)}"`)
                      : '';
                  const dateLabel = [item?.month, item?.day].filter(Boolean).join(' ');
                  const cardHtml = `
                    <article class="s-card" style="padding:0;overflow:hidden;display:flex;flex-direction:column">
                      ${renderMediaHtml(item, true)}
                      <div style="padding:24px">
                        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px">
                          <span style="display:inline-block;padding:3px 10px;border-radius:999px;background:var(--primary);color:var(--primary-fg,#fff);font-size:.76rem;font-weight:800;font-variant-numeric:tabular-nums">${escapeHtml(yLabel)}</span>
                          ${dateLabel ? `<span style="font-size:.76rem;font-weight:700;text-transform:uppercase;letter-spacing:.08em;color:var(--sec-eyebrow,var(--primary))">${escapeHtml(dateLabel)}</span>` : ''}
                        </div>
                        <h3 class="s-h3" style="margin:0;font-family:var(--font-h);font-size:1.25rem">${escapeHtml(item?.title || 'Milestone')}</h3>
                        ${item?.subtitle ? `<h4 style="margin:4px 0 0;font-size:.9rem;font-weight:700;color:var(--sec-eyebrow,var(--primary))">${escapeHtml(item.subtitle)}</h4>` : ''}
                        ${item?.description ? `<p class="s-muted" style="margin:10px 0 0;font-size:.92rem;line-height:1.68;white-space:pre-line">${escapeHtml(item.description)}</p>` : ''}
                        ${renderLinkHtml(item)}
                      </div>
                    </article>`;
                  return `
                    <div class="s-tl-ed-row"${anchorAttr}>
                      <span class="s-tl-ed-dot" aria-hidden="true"></span>
                      ${isRight ? `<div class="s-tl-spacer"></div><div>${cardHtml}</div>` : `<div>${cardHtml}</div><div class="s-tl-spacer"></div>`}
                    </div>`;
                })
                .join('')}
            </div>
          </div>`;
      }

      // 3. Compact Left Rail
      if (tlLayout === 'left_rail') {
        return `
          ${headerHtml}
          ${yearNavHtml}
          <div class="s-tl-rail">
            <div class="s-tl-rail-spine" aria-hidden="true"></div>
            <div style="display:flex;flex-direction:column;gap:40px">
              ${yearGroups
                .map(
                  g => `
                  <div class="s-tl-rail-row" id="tl-${escapeHtml(safeBlockId)}-${escapeHtml(g.anchorSlug)}">
                    <div style="position:relative;z-index:10;padding-top:4px">${renderYearBadgeHtml(g.year, 'md')}</div>
                    <div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:20px">
                      ${g.entries.map(({ item }) => renderLancasterCardHtml(item, 'left')).join('')}
                    </div>
                  </div>`
                )
                .join('')}
            </div>
          </div>`;
      }

      // 1. Default: Classic Year Spine (Lancaster Baptist style)
      let singleYearCursor = 0;
      return `
        ${headerHtml}
        ${yearNavHtml}
        <div class="s-tl-wrap">
          <div class="s-tl-spine" aria-hidden="true"></div>
          <div class="s-tl-groups">
            ${yearGroups
              .map(g => {
                const isSingle = g.entries.length === 1;
                const singleOnRight = isSingle && alternateSingleYears && singleYearCursor % 2 === 1;
                if (isSingle) singleYearCursor += 1;
                const cardsHtml = isSingle
                  ? singleOnRight
                    ? `<div class="s-tl-spacer"></div><div>${renderLancasterCardHtml(g.entries[0].item, 'left')}</div>`
                    : `<div>${renderLancasterCardHtml(g.entries[0].item, 'right')}</div><div class="s-tl-spacer"></div>`
                  : g.entries
                      .map(({ item }, idxInYear) => `<div>${renderLancasterCardHtml(item, idxInYear % 2 === 0 ? 'right' : 'left')}</div>`)
                      .join('');
                return `
                  <div class="s-tl-group" id="tl-${escapeHtml(safeBlockId)}-${escapeHtml(g.anchorSlug)}">
                    <div class="s-tl-year-pos">${renderYearBadgeHtml(g.year, 'lg')}</div>
                    <div class="s-tl-grid">${cardsHtml}</div>
                  </div>`;
              })
              .join('')}
          </div>
        </div>`;
    }

    case 'social_links': {
      const socialLayout =
        block.data?.layout === 'pill_bar' ||
        block.data?.layout === 'icon_circles' ||
        block.data?.layout === 'split_spotlight' ||
        block.data?.layout === 'brand_tiles' ||
        block.data?.layout === 'compact_banner'
          ? String(block.data.layout)
          : 'icon_cards';
      const colsPref =
        block.data?.columns === '2' || block.data?.columns === '3' || block.data?.columns === '4'
          ? String(block.data.columns)
          : 'auto';
      const align =
        block.data?.align === 'left' || block.data?.align === 'right'
          ? String(block.data.align)
          : 'center';
      const size =
        block.data?.size === 'sm' || block.data?.size === 'lg' ? String(block.data.size) : 'md';
      const useChurchInfo = block.data?.useChurchInfo !== false;
      const useBrandColors = block.data?.useBrandColors !== false;
      const showLabels = block.data?.showLabels !== false;
      const showHandles = block.data?.showHandles !== false;
      const hiddenSet = new Set<string>(
        Array.isArray(block.data?.hiddenPlatforms)
          ? block.data.hiddenPlatforms.map((x: any) => String(x))
          : []
      );

      const links: SsrSocialItem[] = [];
      const seenUrls = new Set<string>();
      if (useChurchInfo) {
        for (const item of resolveSsrChurchSocialLinks(snapshot.churchInfo)) {
          if (hiddenSet.has(item.platform)) continue;
          seenUrls.add(item.url.toLowerCase());
          links.push(item);
        }
      }
      if (Array.isArray(block.data?.customItems)) {
        for (let i = 0; i < block.data.customItems.length; i++) {
          const it = block.data.customItems[i];
          if (!it || typeof it !== 'object') continue;
          const rawUrl = typeof it.url === 'string' ? it.url.trim() : '';
          if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) continue;
          if (seenUrls.has(rawUrl.toLowerCase())) continue;
          seenUrls.add(rawUrl.toLowerCase());
          const meta = SSR_SOCIAL_CATALOG.find(m => m.key === String(it.platform || '')) || {
            key: 'website',
            label: 'Website',
            shortLabel: 'Link',
            defaultSubtitle: 'Connect with us online',
            brandGradient: 'linear-gradient(135deg,#4F46E5 0%,#3730A3 100%)',
          };
          const label = typeof it.label === 'string' && it.label.trim() ? it.label.trim() : meta.label;
          const handle =
            typeof it.handle === 'string' && it.handle.trim()
              ? it.handle.trim()
              : extractSsrSocialHandle(meta.key, rawUrl);
          links.push({
            id: String(it.id || `custom_${i + 1}`),
            platform: meta.key,
            label,
            shortLabel: label,
            url: rawUrl,
            handle,
            subtitle: handle || meta.defaultSubtitle,
            brandGradient: meta.brandGradient,
          });
        }
      }

      if (links.length === 0) return '';

      const justify = align === 'left' ? 'flex-start' : align === 'right' ? 'flex-end' : 'center';
      const headerStyle =
        align === 'left'
          ? 'max-width:720px;margin-bottom:32px;text-align:left'
          : align === 'right'
          ? 'max-width:720px;margin:0 0 32px auto;text-align:right'
          : 'max-width:720px;margin:0 auto 32px;text-align:center';
      const headerHtml = `<div style="${headerStyle}">${eyebrow}${heading}${sub}</div>`;

      const getColsClass = (count: number) => {
        if (colsPref === '2') return 's-cols-2';
        if (colsPref === '3') return 's-cols-3';
        if (colsPref === '4') return 's-cols-4';
        if (count <= 1) return 's-min-cols-1';
        if (count === 2) return 's-cols-2';
        if (count === 4) return 's-cols-4';
        return 's-cols-3';
      };

      // 2. Follow Pills Bar
      if (socialLayout === 'pill_bar') {
        const padCss = size === 'sm' ? '7px 14px;font-size:.82rem' : size === 'lg' ? '12px 22px;font-size:1rem' : '9px 18px;font-size:.9rem';
        const iconPx = size === 'sm' ? 14 : size === 'lg' ? 18 : 16;
        return `
          ${headerHtml}
          <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:${justify};gap:12px">
            ${links
              .map(
                item => `
                <a class="s-soc-pill-btn" style="padding:${padCss}" href="${escapeHtml(safeUrl(item.url))}" target="_blank" rel="noopener noreferrer">
                  <span style="width:28px;height:28px;border-radius:999px;display:inline-flex;align-items:center;justify-content:center;color:#fff;flex-shrink:0;background:${useBrandColors ? item.brandGradient : 'var(--primary)'}">${renderSsrSocialIconSvg(item.platform, iconPx)}</span>
                  ${showLabels ? `<span>${escapeHtml(item.label)}</span>` : ''}
                  ${showHandles && item.handle ? `<span style="font-size:.78rem;font-weight:500;opacity:.65">${escapeHtml(item.handle)}</span>` : ''}
                </a>`
              )
              .join('')}
          </div>`;
      }

      // 3. Minimal Icon Strip
      if (socialLayout === 'icon_circles') {
        const circlePx = size === 'sm' ? 46 : size === 'lg' ? 64 : 54;
        const iconPx = size === 'sm' ? 18 : size === 'lg' ? 26 : 22;
        return `
          ${headerHtml}
          <div style="display:flex;flex-wrap:wrap;align-items:flex-start;justify-content:${justify};gap:22px">
            ${links
              .map(
                item => `
                <a class="s-soc-circle-wrap" href="${escapeHtml(safeUrl(item.url))}" target="_blank" rel="noopener noreferrer" aria-label="${escapeHtml(item.label)}">
                  <span class="s-soc-circle" style="width:${circlePx}px;height:${circlePx}px;${useBrandColors ? `background:${item.brandGradient};color:#fff;border:0` : 'background:var(--surface);border:1px solid var(--border);color:var(--sec-eyebrow,var(--primary))'}">${renderSsrSocialIconSvg(item.platform, iconPx)}</span>
                  ${showLabels ? `<span style="font-size:.78rem;font-weight:700;color:var(--sec-fg,var(--text))">${escapeHtml(item.shortLabel)}</span>` : ''}
                </a>`
              )
              .join('')}
          </div>`;
      }

      // 4. Connect Spotlight (2-column split)
      if (socialLayout === 'split_spotlight') {
        return `
          <div class="s-soc-split">
            <div>${eyebrow}${heading}${sub}</div>
            <div class="s-cols-2" style="gap:14px">
              ${links
                .map(
                  item => `
                  <a class="s-card s-soc-card" style="padding:16px" href="${escapeHtml(safeUrl(item.url))}" target="_blank" rel="noopener noreferrer">
                    <span style="width:44px;height:44px;border-radius:12px;display:inline-flex;align-items:center;justify-content:center;color:#fff;flex-shrink:0;background:${useBrandColors ? item.brandGradient : 'var(--primary)'}">${renderSsrSocialIconSvg(item.platform, 20)}</span>
                    <div style="min-width:0;flex:1">
                      <div style="font-weight:700;font-size:.94rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(item.label)}</div>
                      ${showHandles ? `<div class="s-muted" style="font-size:.78rem;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(item.handle || item.subtitle)}</div>` : ''}
                    </div>
                    <span style="opacity:.5;font-size:.9rem;flex-shrink:0">&#8599;</span>
                  </a>`
                )
                .join('')}
            </div>
          </div>`;
      }

      // 5. Bold Brand Tiles
      if (socialLayout === 'brand_tiles') {
        const iconPx = size === 'sm' ? 22 : size === 'lg' ? 30 : 26;
        return `
          ${headerHtml}
          <div class="${getColsClass(links.length)}" style="gap:16px">
            ${links
              .map(
                item => `
                <a class="s-soc-tile" style="background:${useBrandColors ? item.brandGradient : 'var(--primary)'}" href="${escapeHtml(safeUrl(item.url))}" target="_blank" rel="noopener noreferrer">
                  <div style="display:flex;align-items:center;justify-content:space-between;gap:12px">
                    <span style="width:48px;height:48px;border-radius:14px;background:rgba(255,255,255,.18);display:inline-flex;align-items:center;justify-content:center">${renderSsrSocialIconSvg(item.platform, iconPx)}</span>
                    <span style="width:32px;height:32px;border-radius:999px;background:rgba(255,255,255,.15);display:inline-flex;align-items:center;justify-content:center;font-size:.85rem">&#8599;</span>
                  </div>
                  <div>
                    ${showLabels ? `<div style="font-family:var(--font-h);font-weight:700;font-size:1.15rem">${escapeHtml(item.label)}</div>` : ''}
                    ${showHandles ? `<div style="font-size:.8rem;opacity:.84;margin-top:3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(item.handle || item.subtitle)}</div>` : ''}
                  </div>
                </a>`
              )
              .join('')}
          </div>`;
      }

      // 6. Compact Follow Banner
      if (socialLayout === 'compact_banner') {
        const isAcc = block.variant === 'accent';
        const bBg = isAcc ? 'var(--footer-bg,#0f172a)' : 'var(--primary)';
        const bFg = isAcc ? 'var(--footer-fg,#fff)' : 'var(--primary-fg,#fff)';
        return `
          <div class="s-soc-banner" style="background:${bBg};color:${bFg}">
            <div style="max-width:560px">
              ${block.eyebrow ? `<div style="font-size:.7rem;font-weight:700;text-transform:uppercase;letter-spacing:.16em;opacity:.8;margin-bottom:6px">${escapeHtml(block.eyebrow)}</div>` : ''}
              ${block.heading ? `<h2 class="s-h2" style="margin:0;color:inherit;font-size:clamp(1.45rem,2.4vw,1.9rem)">${escapeHtml(block.heading)}</h2>` : ''}
              ${block.subheading ? `<p style="margin:6px 0 0;font-size:.92rem;opacity:.86">${escapeHtml(block.subheading)}</p>` : ''}
            </div>
            <div style="display:flex;flex-wrap:wrap;align-items:center;gap:10px;justify-content:center">
              ${links
                .map(
                  item => `
                  <a class="s-soc-banner-btn${showLabels ? ' is-labeled' : ''}" style="${useBrandColors ? `background:${item.brandGradient};color:#fff` : `background:rgba(255,255,255,.16);color:${bFg}`}" href="${escapeHtml(safeUrl(item.url))}" target="_blank" rel="noopener noreferrer" aria-label="${escapeHtml(item.label)}">
                    ${renderSsrSocialIconSvg(item.platform, 17)}
                    ${showLabels ? `<span>${escapeHtml(item.shortLabel)}</span>` : ''}
                  </a>`
                )
                .join('')}
            </div>
          </div>`;
      }

      // 1. Default: Social Cards Grid (`icon_cards`)
      const iconBoxPx = size === 'sm' ? 40 : size === 'lg' ? 52 : 46;
      const iconPx = size === 'sm' ? 18 : size === 'lg' ? 24 : 21;
      return `
        ${headerHtml}
        <div class="${getColsClass(links.length)}" style="gap:16px">
          ${links
            .map(
              item => `
              <a class="s-card s-soc-card" href="${escapeHtml(safeUrl(item.url))}" target="_blank" rel="noopener noreferrer">
                <span style="width:${iconBoxPx}px;height:${iconBoxPx}px;border-radius:12px;display:inline-flex;align-items:center;justify-content:center;color:#fff;flex-shrink:0;background:${useBrandColors ? item.brandGradient : 'var(--primary)'}">${renderSsrSocialIconSvg(item.platform, iconPx)}</span>
                <div style="min-width:0;flex:1">
                  ${showLabels ? `<div style="font-family:var(--font-h);font-weight:700;font-size:1.02rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(item.label)}</div>` : ''}
                  ${showHandles ? `<div class="s-muted" style="font-size:.8rem;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(item.handle || item.subtitle)}</div>` : ''}
                </div>
                <span style="opacity:.45;font-size:1rem;flex-shrink:0">&rarr;</span>
              </a>`
            )
            .join('')}
        </div>`;
    }

    case 'beliefs_accordion': {
      const items = Array.isArray(block.data?.items) ? block.data.items : [];
      return `
        <div style="max-width:820px;margin:0 auto">
          ${eyebrow}${heading}${sub}
          <div class="s-stack" style="margin-top:24px">
            ${items
              .map(
                (b: any, i: number) => `
              <details class="s-card" style="padding:18px 22px" ${i < 2 ? 'open' : ''}>
                <summary style="font-weight:700;cursor:pointer">${escapeHtml(b.title)}</summary>
                <p class="s-muted" style="margin-top:12px">${escapeHtml(b.body || '').replace(/\n/g, '<br/>')}</p>
              </details>`
              )
              .join('')}
          </div>
        </div>`;
    }

    case 'tool_sermons': {
      const allSermons: any[] = Array.isArray(snapshot.sermons) ? snapshot.sermons : [];
      const allPlaylists: any[] = Array.isArray(snapshot.youtubePlaylists) ? snapshot.youtubePlaylists : [];
      const excludeShorts = block.data?.excludeShorts !== false;
      const layout = String(block.data?.layout || 'featured_grid');
      const sourcePlaylistId = String(block.data?.playlistId || '').trim();
      const maxItems =
        layout === 'latest_single' ? 1 : Number(block.data?.maxItems || (layout === 'recent_strip' ? 3 : 4));

      let pool = allSermons.filter((s: any) => !excludeShorts || !s.isShort);
      if (sourcePlaylistId) {
        const plObj = allPlaylists.find((p: any) => p.playlistId === sourcePlaylistId);
        const idSet = new Set<string>(Array.isArray(plObj?.videoIds) ? plObj.videoIds : []);
        pool = pool.filter(
          (s: any) => idSet.has(s.videoId) || (Array.isArray(s.playlistIds) && s.playlistIds.includes(sourcePlaylistId))
        );
      }

      const sermons = pool.slice(0, maxItems);
      const viewAllHref = String(block.data?.viewAllHref || '').trim();
      const viewAllLabel = String(block.data?.viewAllLabel || 'More messages');
      const headingBar = `
        <div class="s-head-row">
          <div>${eyebrow}${heading}${sub}</div>
          ${viewAllHref ? `<a class="s-link-more" href="${escapeHtml(safeUrl(viewAllHref, basePrefix))}">${escapeHtml(viewAllLabel)} &rarr;</a>` : ''}
        </div>`;

      if (sermons.length === 0) {
        return `<div${layout === 'latest_single' ? ' id="latest-sermon"' : ''}>${headingBar}<div class="s-card s-muted" style="text-align:center">Sermons will appear here once synced from YouTube.</div></div>`;
      }

      if (layout === 'latest_single') {
        const f = sermons[0];
        const vid = safeYoutubeId(f.videoId);
        const dur = formatDuration(f.durationSec);
        const meta = [f.speaker, formatDate(f.publishedAt, 'long'), f.scripture].filter(Boolean).join(' · ');
        return `
          <div id="latest-sermon">
            ${headingBar}
            <div class="s-card s-yt-split" style="padding:0;overflow:hidden">
              <div class="s-yt-inline-box" data-yt-inline-container="${escapeHtml(vid)}">
                <button type="button" class="s-yt-thumb-btn" data-yt-inline="${escapeHtml(vid)}" data-yt-title="${escapeHtml(f.title)}" aria-label="Play ${escapeHtml(f.title)}">
                  <img class="s-yt-thumb-img" src="${escapeHtml(safeUrl(f.thumbnailUrl))}" alt="${escapeHtml(f.title)}" />
                  <span class="s-yt-play-overlay"><span class="s-yt-play-circle s-yt-play-lg">&#9654;</span></span>
                  ${dur ? `<span class="s-yt-dur">${escapeHtml(dur)}</span>` : ''}
                </button>
              </div>
              <div style="padding:28px;display:flex;flex-direction:column;justify-content:center">
                <div class="s-eyebrow">${escapeHtml(f.series || 'Most Recent Sermon')}</div>
                <h3 class="s-h2" style="font-size:clamp(1.4rem,2.4vw,1.9rem)">${escapeHtml(f.title)}</h3>
                ${meta ? `<p class="s-muted" style="font-size:.85rem;margin:0 0 12px">${escapeHtml(meta)}</p>` : ''}
                ${f.description ? `<p class="s-muted" style="font-size:.9rem;margin:0 0 20px">${escapeHtml(String(f.description).slice(0, 220))}</p>` : ''}
                <div class="s-cta-row" style="justify-content:flex-start">
                  <button type="button" class="s-btn s-btn-primary" data-yt-inline-trigger="${escapeHtml(vid)}">&#9654; Watch Sermon</button>
                  ${viewAllHref ? `<a class="s-btn s-btn-outline" href="${escapeHtml(safeUrl(viewAllHref, basePrefix))}">${escapeHtml(viewAllLabel)} &rarr;</a>` : ''}
                </div>
              </div>
            </div>
          </div>`;
      }

      const filterPlaylists =
        layout === 'archive' && block.data?.showSeriesFilter !== false
          ? allPlaylists.filter((p: any) => !p.hidden && Array.isArray(p.videoIds) && p.videoIds.length > 0).slice(0, 10)
          : [];

      const archiveControls =
        layout === 'archive'
          ? `
            <div class="s-yt-archive-controls" data-yt-archive-controls="${escapeHtml(block.id)}">
              ${pool.length > 3 ? `<input type="search" class="s-yt-search" data-yt-search="${escapeHtml(block.id)}" placeholder="Search messages by title, speaker, or scripture..." aria-label="Search sermons" />` : ''}
              ${
                filterPlaylists.length > 0
                  ? `<div class="s-yt-pills">
                      <button type="button" class="s-yt-pill is-active" data-yt-filter-block="${escapeHtml(block.id)}" data-yt-filter-pl="">All Messages</button>
                      ${filterPlaylists
                        .map(
                          (p: any) =>
                            `<button type="button" class="s-yt-pill" data-yt-filter-block="${escapeHtml(block.id)}" data-yt-filter-pl="${escapeHtml(p.playlistId)}">${escapeHtml(p.title)}</button>`
                        )
                        .join('')}
                    </div>`
                  : ''
              }
            </div>`
          : '';

      const featuredCard =
        layout === 'featured_grid' && sermons[0]
          ? (() => {
              const f = sermons[0];
              const vid = safeYoutubeId(f.videoId);
              const dur = formatDuration(f.durationSec);
              const meta = [f.speaker, formatDate(f.publishedAt, 'long'), f.scripture].filter(Boolean).join(' · ');
              return `
                <div class="s-card s-yt-split" style="padding:0;overflow:hidden;margin-bottom:24px">
                  <button type="button" class="s-yt-thumb-btn" data-yt-play="${escapeHtml(vid)}" data-yt-title="${escapeHtml(f.title)}" data-yt-meta="${escapeHtml(meta)}" data-yt-url="${escapeHtml(safeUrl(f.youtubeUrl))}" aria-label="Play ${escapeHtml(f.title)}">
                    <img class="s-yt-thumb-img" src="${escapeHtml(safeUrl(f.thumbnailUrl))}" alt="${escapeHtml(f.title)}" />
                    <span class="s-yt-play-overlay"><span class="s-yt-play-circle s-yt-play-lg">&#9654;</span></span>
                    ${dur ? `<span class="s-yt-dur">${escapeHtml(dur)}</span>` : ''}
                  </button>
                  <div style="padding:28px;display:flex;flex-direction:column;justify-content:center">
                    <div class="s-eyebrow">${escapeHtml(f.series || 'Latest Message')}</div>
                    <h3 class="s-h2" style="font-size:clamp(1.35rem,2.2vw,1.8rem)">${escapeHtml(f.title)}</h3>
                    ${meta ? `<p class="s-muted" style="font-size:.85rem;margin:0 0 12px">${escapeHtml(meta)}</p>` : ''}
                    ${f.description ? `<p class="s-muted" style="font-size:.9rem;margin:0 0 20px">${escapeHtml(String(f.description).slice(0, 200))}</p>` : ''}
                    <div>
                      <button type="button" class="s-btn s-btn-primary" data-yt-play="${escapeHtml(vid)}" data-yt-title="${escapeHtml(f.title)}" data-yt-meta="${escapeHtml(meta)}" data-yt-url="${escapeHtml(safeUrl(f.youtubeUrl))}">&#9654; Watch Sermon</button>
                    </div>
                  </div>
                </div>`;
            })()
          : '';

      const gridList = layout === 'featured_grid' ? sermons.slice(1) : sermons;
      return `
        ${headingBar}
        ${archiveControls}
        ${featuredCard}
        ${
          gridList.length > 0
            ? `<div class="s-grid-3" data-yt-archive-grid="${escapeHtml(block.id)}">
                ${gridList
                  .map((s: any) => {
                    const searchHay = `${s.title || ''} ${s.speaker || ''} ${s.scripture || ''} ${s.series || ''}`.toLowerCase();
                    const plList = (Array.isArray(s.playlistIds) ? s.playlistIds : []).join(',');
                    return renderVideoCardHtml(
                      s,
                      `data-yt-hay="${escapeHtml(searchHay)}" data-yt-pls="${escapeHtml(plList)}"`
                    );
                  })
                  .join('')}
              </div>`
            : ''
        }`;
    }

    case 'tool_youtube_featured': {
      const allSermons: any[] = Array.isArray(snapshot.sermons) ? snapshot.sermons : [];
      const reqId = safeYoutubeId(block.data?.videoId || snapshot.youtubeSettings?.highlightedVideoId);
      const found =
        (reqId ? allSermons.find((s: any) => s.videoId === reqId) : null) ||
        (reqId
          ? {
              videoId: reqId,
              title: block.heading || 'Highlighted Message',
              thumbnailUrl: `https://i.ytimg.com/vi/${reqId}/hqdefault.jpg`,
              youtubeUrl: `https://www.youtube.com/watch?v=${reqId}`,
            }
          : allSermons.find((s: any) => !s.isShort) || allSermons[0]);

      if (!found) {
        return `${eyebrow}${heading}${sub}<div class="s-card s-muted" style="text-align:center">No highlighted video selected yet.</div>`;
      }

      const vid = safeYoutubeId(found.videoId);
      const dur = formatDuration(found.durationSec);
      const layout = String(block.data?.layout || 'split_spotlight');
      const badgeLabel = String(block.data?.badgeLabel || 'Highlighted Sermon');
      const note = String(block.data?.note || found.description || '').slice(0, 320);
      const ctaLabel = String(block.data?.ctaLabel || '').trim();
      const ctaHref = String(block.data?.ctaHref || '').trim();
      const meta = [found.speaker, formatDate(found.publishedAt, 'long'), found.scripture].filter(Boolean).join(' · ');

      const videoBox = `
        <div class="s-yt-inline-box" data-yt-inline-container="${escapeHtml(vid)}">
          <button type="button" class="s-yt-thumb-btn" data-yt-inline="${escapeHtml(vid)}" data-yt-title="${escapeHtml(found.title)}" aria-label="Play ${escapeHtml(found.title)}">
            <img class="s-yt-thumb-img" src="${escapeHtml(safeUrl(found.thumbnailUrl))}" alt="${escapeHtml(found.title)}" />
            <span class="s-yt-play-overlay"><span class="s-yt-play-circle s-yt-play-lg">&#9654;</span></span>
            ${dur ? `<span class="s-yt-dur">${escapeHtml(dur)}</span>` : ''}
          </button>
        </div>`;

      const ctaRow = `
        <div class="s-cta-row" style="justify-content:${layout === 'centered_card' ? 'center' : 'flex-start'};margin-top:20px">
          <button type="button" class="s-btn s-btn-primary" data-yt-inline-trigger="${escapeHtml(vid)}">&#9654; Watch Now</button>
          ${ctaLabel && ctaHref ? `<a class="s-btn s-btn-outline" href="${escapeHtml(safeUrl(ctaHref, basePrefix))}">${escapeHtml(ctaLabel)} &rarr;</a>` : ''}
        </div>`;

      if (layout === 'cinema_banner') {
        return `
          ${eyebrow}${heading}${sub}
          <div class="s-card" style="padding:0;overflow:hidden;margin-top:20px">
            ${videoBox}
            <div style="padding:28px">
              <span class="s-badge" style="margin-bottom:10px">&#10024; ${escapeHtml(badgeLabel)}</span>
              <h3 class="s-h2" style="font-size:clamp(1.4rem,2.4vw,1.9rem)">${escapeHtml(found.title)}</h3>
              ${meta ? `<p class="s-muted" style="font-size:.85rem;margin:0 0 10px">${escapeHtml(meta)}</p>` : ''}
              ${note ? `<p class="s-muted" style="margin:0">${escapeHtml(note)}</p>` : ''}
              ${ctaRow}
            </div>
          </div>`;
      }

      if (layout === 'centered_card') {
        return `
          <div style="max-width:780px;margin:0 auto">
            ${eyebrow}${heading}${sub}
            <div class="s-card" style="padding:0;overflow:hidden;margin-top:20px;text-align:center">
              ${videoBox}
              <div style="padding:28px">
                <span class="s-badge" style="margin-bottom:10px">&#10024; ${escapeHtml(badgeLabel)}</span>
                <h3 class="s-h2" style="font-size:clamp(1.4rem,2.4vw,1.9rem)">${escapeHtml(found.title)}</h3>
                ${note ? `<p class="s-muted" style="margin:0 auto;max-width:560px">${escapeHtml(note)}</p>` : ''}
                ${ctaRow}
              </div>
            </div>
          </div>`;
      }

      return `
        ${eyebrow}${heading}${sub}
        <div class="s-card s-yt-split" style="padding:0;overflow:hidden;margin-top:20px">
          ${videoBox}
          <div style="padding:28px;display:flex;flex-direction:column;justify-content:center">
            <span class="s-badge" style="align-self:flex-start;margin-bottom:12px">&#10024; ${escapeHtml(badgeLabel)}</span>
            <h3 class="s-h2" style="font-size:clamp(1.4rem,2.4vw,1.9rem)">${escapeHtml(found.title)}</h3>
            ${meta ? `<p class="s-muted" style="font-size:.85rem;margin:0 0 12px">${escapeHtml(meta)}</p>` : ''}
            ${note ? `<p class="s-muted" style="margin:0">${escapeHtml(note)}</p>` : ''}
            ${ctaRow}
          </div>
        </div>`;
    }

    case 'tool_youtube_shorts': {
      const allSermons: any[] = Array.isArray(snapshot.sermons) ? snapshot.sermons : [];
      const allPlaylists: any[] = Array.isArray(snapshot.youtubePlaylists) ? snapshot.youtubePlaylists : [];
      const layout = String(block.data?.layout || 'horizontal_rail');
      const maxItems = Number(block.data?.maxItems || (layout === 'portrait_grid' ? 12 : 8));
      const plFilter = String(block.data?.playlistId || '').trim();
      let shorts = allSermons.filter((s: any) => s.isShort);
      if (plFilter) {
        const plObj = allPlaylists.find((p: any) => p.playlistId === plFilter);
        const idSet = new Set<string>(Array.isArray(plObj?.videoIds) ? plObj.videoIds : []);
        shorts = shorts.filter(
          (s: any) => idSet.has(s.videoId) || (Array.isArray(s.playlistIds) && s.playlistIds.includes(plFilter))
        );
      }
      shorts = shorts.slice(0, maxItems);
      const viewAllHref = String(block.data?.viewAllHref || '').trim();
      const railId = `rail_${String(block.id || 'shorts').replace(/[^a-zA-Z0-9_-]/g, '')}`;
      const groupId = `shorts_${String(block.id || 'g').replace(/[^a-zA-Z0-9_-]/g, '')}`;

      const headerBar = `
        <div class="s-head-row">
          <div>${eyebrow}${heading}${sub}</div>
          <div style="display:flex;align-items:center;gap:8px">
            ${
              layout === 'horizontal_rail' && shorts.length > 2
                ? `<button type="button" class="s-rail-btn" data-rail-target="${escapeHtml(railId)}" data-rail-dir="-1" aria-label="Scroll Shorts left">&#8249;</button>
                   <button type="button" class="s-rail-btn" data-rail-target="${escapeHtml(railId)}" data-rail-dir="1" aria-label="Scroll Shorts right">&#8250;</button>`
                : ''
            }
            ${viewAllHref ? `<a class="s-link-more" href="${escapeHtml(safeUrl(viewAllHref, basePrefix))}">All Shorts &rarr;</a>` : ''}
          </div>
        </div>`;

      if (shorts.length === 0) {
        return `${headerBar}<div class="s-card s-muted" style="text-align:center">No YouTube Shorts synced yet.</div>`;
      }

      const cardsHtml = shorts
        .map((s: any, idx: number) => {
          const vid = safeYoutubeId(s.videoId);
          const dur = formatDuration(s.durationSec);
          const dateStr = formatDate(s.publishedAt);
          return `
            <button
              type="button"
              class="s-short-card ${layout === 'horizontal_rail' ? 's-short-rail-item' : ''}"
              data-yt-play="${escapeHtml(vid)}"
              data-yt-vertical="1"
              data-yt-group="${escapeHtml(groupId)}"
              data-yt-index="${idx}"
              data-yt-title="${escapeHtml(s.title)}"
              data-yt-meta="${escapeHtml(dateStr)}"
              data-yt-url="${escapeHtml(safeUrl(s.youtubeUrl))}"
              aria-label="Play Short: ${escapeHtml(s.title)}"
            >
              <img loading="lazy" src="${escapeHtml(safeUrl(s.thumbnailUrl))}" alt="${escapeHtml(s.title)}" />
              <span class="s-short-grad"></span>
              <span class="s-short-tag">Short</span>
              ${dur ? `<span class="s-short-dur">${escapeHtml(dur)}</span>` : ''}
              <span class="s-yt-play-overlay"><span class="s-yt-play-circle">&#9654;</span></span>
              <span class="s-short-caption">
                <strong>${escapeHtml(s.title)}</strong>
                ${dateStr ? `<small>${escapeHtml(dateStr)}</small>` : ''}
              </span>
            </button>`;
        })
        .join('');

      return `
        ${headerBar}
        <div ${layout === 'horizontal_rail' ? `id="${escapeHtml(railId)}" class="s-rail"` : 'class="s-shorts-grid"'}>
          ${cardsHtml}
        </div>`;
    }

    case 'tool_youtube_playlists': {
      const allPlaylists: any[] = (Array.isArray(snapshot.youtubePlaylists) ? snapshot.youtubePlaylists : []).filter(
        (p: any) => !p.hidden
      );
      const displayMode = String(block.data?.displayMode || 'series_grid');
      const maxVideos = Number(block.data?.maxVideosPerPlaylist || 8);
      const showCount = block.data?.showVideoCount !== false;
      const showDesc = block.data?.showDescription !== false;

      let playlists = allPlaylists;
      if (displayMode === 'single_playlist') {
        const targetId = String(block.data?.playlistId || '').trim();
        const found = targetId ? allPlaylists.find((p: any) => p.playlistId === targetId) : allPlaylists[0];
        playlists = found ? [found] : [];
      } else if (Array.isArray(block.data?.playlistIds) && block.data.playlistIds.length > 0) {
        const set = new Set<string>(block.data.playlistIds);
        playlists = allPlaylists.filter((p: any) => set.has(p.playlistId));
      }

      if (playlists.length === 0) {
        return `${eyebrow}${heading}${sub}<div class="s-card s-muted" style="text-align:center">No YouTube playlists synced yet.</div>`;
      }

      // Mode 4: Single Playlist Theater + Clickable Episode Queue
      if (displayMode === 'single_playlist') {
        const pl = playlists[0];
        const videos = getPlaylistVideosFromSnapshot(pl, snapshot, maxVideos);
        const first = videos[0];
        if (!first) {
          return `${eyebrow}${heading}${sub}<div class="s-card s-muted" style="text-align:center">No videos cached in this playlist yet.</div>`;
        }
        const firstVid = safeYoutubeId(first.videoId);
        const boxId = `plbox_${String(block.id || 'single').replace(/[^a-zA-Z0-9_-]/g, '')}`;
        return `
          ${eyebrow}${heading}${sub}
          <div class="s-pl-theater" data-pl-theater="${escapeHtml(boxId)}" style="margin-top:24px">
            <div class="s-card" style="padding:0;overflow:hidden">
              <div class="s-yt-inline-box" data-pl-stage="${escapeHtml(boxId)}" data-yt-inline-container="${escapeHtml(firstVid)}">
                <button type="button" class="s-yt-thumb-btn" data-yt-inline="${escapeHtml(firstVid)}" data-yt-title="${escapeHtml(first.title)}" aria-label="Play ${escapeHtml(first.title)}">
                  <img class="s-yt-thumb-img" src="${escapeHtml(safeUrl(first.thumbnailUrl))}" alt="${escapeHtml(first.title)}" />
                  <span class="s-yt-play-overlay"><span class="s-yt-play-circle s-yt-play-lg">&#9654;</span></span>
                </button>
              </div>
              <div style="padding:22px">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap">
                  <span class="s-eyebrow" style="margin:0">${escapeHtml(pl.title)}</span>
                  <a href="${escapeHtml(safeUrl(pl.youtubeUrl))}" target="_blank" rel="noopener noreferrer" class="s-muted" style="font-size:.8rem;text-decoration:none">Open on YouTube &#8599;</a>
                </div>
                <h3 class="s-h2" data-pl-active-title="${escapeHtml(boxId)}" style="font-size:clamp(1.3rem,2.2vw,1.7rem);margin-top:6px">${escapeHtml(first.title)}</h3>
                <p class="s-muted" data-pl-active-meta="${escapeHtml(boxId)}" style="font-size:.85rem;margin:0">${escapeHtml([first.speaker, formatDate(first.publishedAt, 'long'), first.scripture].filter(Boolean).join(' · '))}</p>
              </div>
            </div>
            <div class="s-card s-pl-queue" style="padding:0;overflow:hidden">
              <div class="s-pl-queue-head">
                <strong>Playlist Episodes</strong>
                ${showCount ? `<span class="s-muted" style="font-size:.8rem">${videos.length} videos</span>` : ''}
              </div>
              <div class="s-pl-queue-list">
                ${videos
                  .map((v: any, idx: number) => {
                    const vid = safeYoutubeId(v.videoId);
                    const dur = formatDuration(v.durationSec);
                    const meta = [v.speaker, formatDate(v.publishedAt, 'long'), v.scripture].filter(Boolean).join(' · ');
                    return `
                      <button
                        type="button"
                        class="s-pl-ep ${idx === 0 ? 'is-active' : ''}"
                        data-pl-select-box="${escapeHtml(boxId)}"
                        data-pl-video-id="${escapeHtml(vid)}"
                        data-pl-video-title="${escapeHtml(v.title)}"
                        data-pl-video-meta="${escapeHtml(meta)}"
                      >
                        <span class="s-pl-ep-thumb">
                          <img loading="lazy" src="${escapeHtml(safeUrl(v.thumbnailUrl))}" alt="" />
                          ${dur ? `<span class="s-yt-dur" style="font-size:.65rem;padding:1px 4px">${escapeHtml(dur)}</span>` : ''}
                        </span>
                        <span style="min-width:0;text-align:left">
                          <span class="s-role" style="margin:0;display:block">Part ${idx + 1}</span>
                          <strong style="font-size:.85rem;display:block;line-height:1.3">${escapeHtml(v.title)}</strong>
                        </span>
                      </button>`;
                  })
                  .join('')}
              </div>
            </div>
          </div>`;
      }

      // Mode 2: Interactive Accessible Tabbed Browser
      if (displayMode === 'tabbed_browser') {
        const tabsId = `tabs_${String(block.id || 'pl').replace(/[^a-zA-Z0-9_-]/g, '')}`;
        return `
          ${eyebrow}${heading}${sub}
          <div class="s-tabs" data-s-tabs="${escapeHtml(tabsId)}" style="margin-top:20px">
            <div class="s-tablist" role="tablist" aria-label="${escapeHtml(block.heading || 'YouTube Playlists')}">
              ${playlists
                .map(
                  (pl: any, idx: number) => `
                  <button
                    type="button"
                    role="tab"
                    id="${escapeHtml(tabsId)}-tab-${idx}"
                    aria-selected="${idx === 0 ? 'true' : 'false'}"
                    tabindex="${idx === 0 ? '0' : '-1'}"
                    class="s-tab"
                    data-s-tab-idx="${idx}"
                  >
                    ${escapeHtml(pl.title)}${showCount ? ` <span style="opacity:.65">(${Number(pl.itemCount || (pl.videoIds || []).length)})</span>` : ''}
                  </button>`
                )
                .join('')}
            </div>
            ${playlists
              .map((pl: any, idx: number) => {
                const videos = getPlaylistVideosFromSnapshot(pl, snapshot, maxVideos);
                const plHref = pl.pageEnabled ? safeUrl(`/playlists/${pl.slug}`, basePrefix) : '';
                return `
                  <div role="tabpanel" aria-labelledby="${escapeHtml(tabsId)}-tab-${idx}" data-s-panel-idx="${idx}" ${idx === 0 ? '' : 'hidden'}>
                    <div style="padding-top:20px">
                      ${
                        (showDesc && pl.description) || plHref
                          ? `<div class="s-head-row" style="margin-bottom:16px">
                              <p class="s-muted" style="margin:0;font-size:.9rem">${showDesc && pl.description ? escapeHtml(pl.description) : ''}</p>
                              ${plHref ? `<a class="s-link-more" href="${escapeHtml(plHref)}">Full series page &rarr;</a>` : ''}
                            </div>`
                          : ''
                      }
                      <div class="s-grid-3">${videos.map((v: any) => renderVideoCardHtml(v)).join('')}</div>
                    </div>
                  </div>`;
              })
              .join('')}
          </div>`;
      }

      // Mode 3: Stacked Playlist Shelves (Rows)
      if (displayMode === 'stacked_rows') {
        return `
          ${eyebrow}${heading}${sub}
          <div style="display:flex;flex-direction:column;gap:40px;margin-top:24px">
            ${playlists
              .map((pl: any) => {
                const videos = getPlaylistVideosFromSnapshot(pl, snapshot, maxVideos);
                if (videos.length === 0) return '';
                const plHref = pl.pageEnabled ? safeUrl(`/playlists/${pl.slug}`, basePrefix) : safeUrl(pl.youtubeUrl);
                return `
                  <div>
                    <div class="s-head-row" style="margin-bottom:14px">
                      <div>
                        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
                          <h3 class="s-h2" style="font-size:1.4rem;margin:0">${escapeHtml(pl.title)}</h3>
                          ${showCount ? `<span class="s-badge">${Number(pl.itemCount || videos.length)} videos</span>` : ''}
                        </div>
                        ${showDesc && pl.description ? `<p class="s-muted" style="margin:4px 0 0;font-size:.88rem">${escapeHtml(String(pl.description).slice(0, 140))}</p>` : ''}
                      </div>
                      <a class="s-link-more" href="${escapeHtml(plHref)}"${!pl.pageEnabled ? ' target="_blank" rel="noopener noreferrer"' : ''}>See all &rarr;</a>
                    </div>
                    <div class="s-rail">
                      ${videos
                        .map((v: any) => `<div class="s-rail-video-item">${renderVideoCardHtml(v)}</div>`)
                        .join('')}
                    </div>
                  </div>`;
              })
              .join('')}
          </div>`;
      }

      // Mode 1 (Default): Series / Playlist Cover Cards Grid
      return `
        ${eyebrow}${heading}${sub}
        <div class="s-grid-3" style="margin-top:24px">
          ${playlists
            .map((pl: any) => {
              const videos = getPlaylistVideosFromSnapshot(pl, snapshot, maxVideos);
              const cover = pl.thumbnailUrl || videos[0]?.thumbnailUrl;
              const plHref = pl.pageEnabled ? safeUrl(`/playlists/${pl.slug}`, basePrefix) : '';
              const payloadJson = !plHref
                ? JSON.stringify({
                    title: pl.title,
                    count: pl.itemCount || videos.length,
                    videos: videos.map((v: any) => ({
                      videoId: safeYoutubeId(v.videoId),
                      title: v.title,
                      thumbnailUrl: safeUrl(v.thumbnailUrl),
                      date: formatDate(v.publishedAt),
                      duration: formatDuration(v.durationSec),
                      url: safeUrl(v.youtubeUrl),
                    })),
                  })
                : '';

              const coverHtml = `
                <div class="s-yt-thumb-btn" style="cursor:pointer">
                  ${cover ? `<img class="s-yt-thumb-img" loading="lazy" src="${escapeHtml(safeUrl(cover))}" alt="${escapeHtml(pl.title)}" />` : `<div class="s-card-grad">${escapeHtml(pl.title)}</div>`}
                  ${showCount ? `<span class="s-yt-dur">${Number(pl.itemCount || videos.length)} videos</span>` : ''}
                </div>`;

              return `
                <article class="s-card" style="padding:0;overflow:hidden;display:flex;flex-direction:column">
                  ${
                    plHref
                      ? `<a href="${escapeHtml(plHref)}" style="display:block;text-decoration:none;color:inherit">${coverHtml}</a>`
                      : `<button type="button" style="border:0;padding:0;background:none;width:100%;text-align:left" data-pl-modal="${escapeHtml(payloadJson)}" aria-label="Open playlist ${escapeHtml(pl.title)}">${coverHtml}</button>`
                  }
                  <div style="padding:20px;flex:1;display:flex;flex-direction:column">
                    <h3 class="s-h3" style="margin-top:0">${escapeHtml(pl.title)}</h3>
                    ${showDesc && pl.description ? `<p class="s-muted" style="font-size:.88rem;margin:4px 0 14px">${escapeHtml(String(pl.description).slice(0, 140))}</p>` : ''}
                    <div style="margin-top:auto;display:flex;justify-content:space-between;align-items:center;gap:12px">
                      ${
                        plHref
                          ? `<a class="s-link-more" href="${escapeHtml(plHref)}">View Series &rarr;</a>`
                          : `<button type="button" class="s-link-more" style="border:0;background:none;padding:0;cursor:pointer" data-pl-modal="${escapeHtml(payloadJson)}">Watch Playlist &rarr;</button>`
                      }
                      <a href="${escapeHtml(safeUrl(pl.youtubeUrl))}" target="_blank" rel="noopener noreferrer" class="s-muted" style="font-size:.75rem;text-decoration:none">YouTube &#8599;</a>
                    </div>
                  </div>
                </article>`;
            })
            .join('')}
        </div>`;
    }

    case 'tool_giving': {
      const d = block.data || {};
      const layout = String(d.layout || 'accent_banner');
      const rawGivingUrl = String(d.givingUrl || snapshot.churchInfo?.givingUrl || '').trim();
      const url = safeUrl(rawGivingUrl, basePrefix);
      const isExternalGiving = /^https?:\/\//i.test(rawGivingUrl);
      const useModal = Boolean(d.openInModal && /churchcenter\.com/i.test(rawGivingUrl));
      const ctaLabel = String(d.ctaLabel || 'Give Online').trim() || 'Give Online';
      const secondaryNote = String(d.secondaryNote || '').trim();
      const secCtaLabel = String(d.secondaryCtaLabel || '').trim();
      const rawSecHref = String(d.secondaryCtaHref || '').trim();
      const secCtaHref = rawSecHref ? safeUrl(rawSecHref, basePrefix) : '';
      const isExternalSec = /^https?:\/\//i.test(rawSecHref);
      const showTrust = d.showTrustBadges !== false;
      const reverse = Boolean(d.reverseColumns);

      const bg = getSsrBlockBg(block);
      const hasCardBg = Boolean(bg && bg.placement === 'card');
      const hasSectionBg = Boolean(bg && bg.placement === 'section');
      const useLightCardText = bg ? !bg.isLight : true;
      const isDarkSection = Boolean(
        (hasSectionBg && bg && !bg.isLight) || (!hasSectionBg && block.variant === 'dark')
      );

      const addr = snapshot.churchInfo?.address || {};
      const formattedAddr = [
        addr.street,
        [[addr.city, addr.state].filter(Boolean).join(', '), addr.zip].filter(Boolean).join(' '),
      ]
        .filter(Boolean)
        .join(', ');
      const effectiveMailAddr = String(d.mailAddress || '').trim() || formattedAddr;
      const mailPayableTo = String(d.mailPayableTo || '').trim();
      const svcTimes: any[] = Array.isArray(snapshot.churchInfo?.serviceTimes)
        ? snapshot.churchInfo.serviceTimes
        : [];
      const serviceSummary = svcTimes
        .slice(0, 2)
        .map((t: any) => `${t.day} · ${t.time}`)
        .join(' | ');
      const inPersonTitle = String(d.inPersonTitle || '').trim() || 'In Person';
      const inPersonNote =
        String(d.inPersonNote || '').trim() ||
        (serviceSummary
          ? `Give during any weekly worship service (${serviceSummary}) using offering baskets or lobby kiosks.`
          : 'Drop your gift in the offering baskets or giving boxes during any weekend worship gathering.');
      const textToGive = String(d.textToGive || '').trim();
      const textToGiveNote =
        String(d.textToGiveNote || '').trim() ||
        'Fast, secure mobile giving right from your phone in seconds.';
      const showInPerson = d.showInPerson !== false;
      const showMail = d.showMail !== false && Boolean(effectiveMailAddr);

      const defaultScriptureQuote =
        'Each of you should give what you have decided in your heart to give, not reluctantly or under compulsion, for God loves a cheerful giver.';
      const defaultScriptureRef = '2 Corinthians 9:7';
      const customQuote = String(d.scriptureQuote || '').trim();
      const customRef = String(d.scriptureRef || '').trim();
      const showScripture =
        typeof d.showScripture === 'boolean'
          ? d.showScripture
          : layout === 'editorial_scripture' || Boolean(customQuote);
      const activeQuote = customQuote || (showScripture ? defaultScriptureQuote : '');
      const activeRef = customQuote ? customRef : showScripture ? defaultScriptureRef : '';

      const defaultHighlights = [
        {
          title: 'Local Community Care',
          description: 'Supporting families in need, benevolence care, and local outreach partners.',
        },
        {
          title: 'Next Generation',
          description: 'Investing in kids, students, and young adults growing in faith each week.',
        },
        {
          title: 'Global Mission',
          description: 'Partnering with missionaries, church planters, and relief efforts worldwide.',
        },
      ];
      const rawHighlights = Array.isArray(d.highlights)
        ? d.highlights.filter(
            (h: any) => h && (String(h.title || '').trim() || String(h.description || '').trim())
          )
        : [];
      const highlights = rawHighlights.length > 0 ? rawHighlights.slice(0, 4) : defaultHighlights;
      const impactHeading = String(d.impactHeading || '').trim() || 'Where Your Generosity Goes';

      const giveBtnHtml = (opts?: { inverted?: boolean; full?: boolean }) => {
        const inv = Boolean(opts?.inverted);
        const full = Boolean(opts?.full);
        const st = `${inv ? 'background:#fff;color:#0f172a' : 'background:var(--primary);color:var(--primary-fg)'}${full ? ';width:100%;justify-content:center' : ''}`;
        const attrs = useModal
          ? 'data-open-in-church-center-modal="true"'
          : isExternalGiving
          ? 'target="_blank" rel="noopener noreferrer"'
          : '';
        const arrow = !useModal && isExternalGiving ? ' &#8599;' : ' &rarr;';
        return `<a class="s-btn" style="${st}" href="${escapeHtml(url)}" ${attrs}>&#9829; ${escapeHtml(ctaLabel)}${arrow}</a>`;
      };

      const secBtnHtml = (opts?: { onDark?: boolean; full?: boolean; asLink?: boolean }) => {
        if (!secCtaLabel || !secCtaHref) return '';
        const extAttr = isExternalSec ? 'target="_blank" rel="noopener noreferrer"' : '';
        const arrow = isExternalSec ? ' &#8599;' : ' &rarr;';
        if (opts?.asLink) {
          const col = opts.onDark ? '#fff' : 'var(--primary)';
          return `<a href="${escapeHtml(secCtaHref)}" ${extAttr} style="display:inline-flex;align-items:center;gap:6px;font-size:.86rem;font-weight:700;color:${col};text-decoration:underline;text-underline-offset:4px">${escapeHtml(secCtaLabel)}${arrow}</a>`;
        }
        const st = opts?.onDark
          ? `border:1px solid rgba(255,255,255,.45);color:#fff;background:rgba(255,255,255,.08)${opts?.full ? ';width:100%;justify-content:center' : ''}`
          : `border:1px solid var(--border);color:var(--text);background:transparent${opts?.full ? ';width:100%;justify-content:center' : ''}`;
        return `<a class="s-btn" style="${st}" href="${escapeHtml(secCtaHref)}" ${extAttr}>${escapeHtml(secCtaLabel)}${arrow}</a>`;
      };

      // 2. Split Story & Elevated Give Card
      if (layout === 'split_story') {
        const storyCol = `
          <div>
            ${
              block.eyebrow
                ? `<div style="display:inline-flex;align-items:center;gap:10px;margin-bottom:10px"><span style="display:inline-block;width:28px;height:2px;border-radius:99px;background:var(--sec-eyebrow,var(--primary))"></span><span class="s-eyebrow" style="margin:0">${escapeHtml(block.eyebrow)}</span></div>`
                : ''
            }
            <h2 class="s-h2" style="margin-top:0">${escapeHtml(block.heading || 'Generosity Changes Things')}</h2>
            ${block.subheading ? `<p class="s-sub" style="margin:12px 0 0">${escapeHtml(block.subheading)}</p>` : ''}
            ${
              activeQuote
                ? `<blockquote style="margin:22px 0 0;padding:4px 0 4px 16px;border-left:2px solid ${isDarkSection ? 'var(--accent)' : 'var(--primary)'};max-width:560px">
                    <p style="margin:0;font-style:italic;font-size:.96rem;color:var(--sec-fg,var(--text));opacity:.92">&ldquo;${escapeHtml(activeQuote)}&rdquo;</p>
                    ${activeRef ? `<cite style="display:block;font-style:normal;margin-top:6px;font-size:.7rem;font-weight:800;letter-spacing:.16em;text-transform:uppercase;color:var(--sec-eyebrow,var(--primary))">&mdash; ${escapeHtml(activeRef)}</cite>` : ''}
                  </blockquote>`
                : ''
            }
            ${
              showTrust
                ? `<div class="s-give-trust" style="margin-top:22px;color:var(--sec-muted,var(--muted))">
                    <span>&#128274; 256-bit Encrypted</span>
                    <span>&#8635; One-Time or Recurring</span>
                    <span>&#10003; Tax-Deductible Receipts</span>
                  </div>`
                : ''
            }
          </div>`;

        const cardLight = Boolean(hasCardBg && useLightCardText);
        const cardStyle = hasCardBg
          ? `padding:0;overflow:hidden;border-color:transparent;background:transparent;color:${cardLight ? '#fff' : '#0f172a'}`
          : 'padding:0;overflow:hidden;box-shadow:0 14px 36px rgba(0,0,0,.08)';
        const giveCard = `
          <div class="s-card${hasCardBg ? ' s-bg-host' : ''}" style="${cardStyle}">
            ${hasCardBg && bg ? renderSsrBgLayers(bg) : '<div style="height:5px;background:var(--primary)"></div>'}
            <div class="s-bg-inner" style="padding:32px;display:flex;flex-direction:column;gap:18px">
              <div style="display:flex;align-items:center;gap:12px">
                <span class="s-give-icon" style="${cardLight ? 'background:rgba(255,255,255,.16);color:#fff' : 'background:color-mix(in srgb,var(--primary) 13%,transparent);color:var(--primary)'};font-size:1.15rem">&#9829;</span>
                <div>
                  <div style="font-size:.68rem;font-weight:800;letter-spacing:.16em;text-transform:uppercase;opacity:.75">Online Giving Portal</div>
                  <div style="font-family:var(--font-h);font-size:1.15rem;font-weight:700">Give Quickly &amp; Securely</div>
                </div>
              </div>
              <p style="margin:0;font-size:.9rem;opacity:.86">${escapeHtml(secondaryNote || 'Make a one-time gift or set up automatic recurring generosity in under a minute.')}</p>
              <div style="display:flex;flex-direction:column;gap:10px">
                ${giveBtnHtml({ inverted: cardLight, full: true })}
                ${secBtnHtml({ onDark: cardLight, full: true })}
              </div>
              ${
                textToGive || showMail
                  ? `<div style="padding-top:14px;border-top:1px solid ${cardLight ? 'rgba(255,255,255,.2)' : 'var(--border)'};display:flex;flex-direction:column;gap:6px;font-size:.78rem">
                      ${textToGive ? `<div style="font-weight:700">&#128241; ${escapeHtml(textToGive)}</div>` : ''}
                      ${showMail && effectiveMailAddr ? `<div style="opacity:.82">&#9993; Mail: ${escapeHtml(effectiveMailAddr)}</div>` : ''}
                    </div>`
                  : ''
              }
              <div style="font-size:.72rem;opacity:.72">&#128274; Encrypted checkout &middot; Instant email receipt</div>
            </div>
          </div>`;

        return `
          <div class="s-give-split${reverse ? ' is-rev' : ''}">
            ${reverse ? `${giveCard}${storyCol}` : `${storyCol}${giveCard}`}
          </div>`;
      }

      // 3. Ways to Give Multi-Card Grid
      if (layout === 'ways_to_give') {
        const wayCount =
          1 + (showInPerson ? 1 : 0) + (textToGive ? 1 : 0) + (showMail ? 1 : 0);
        const onlineLight = hasCardBg ? useLightCardText : true;
        const onlineCardStyle = hasCardBg
          ? `background:transparent;color:${onlineLight ? '#fff' : '#0f172a'};border-radius:var(--r-card);padding:28px;display:flex;flex-direction:column;justify-content:space-between;gap:22px;box-shadow:0 14px 36px rgba(0,0,0,.12)`
          : `background:var(--primary);color:var(--primary-fg);border-radius:var(--r-card);padding:28px;display:flex;flex-direction:column;justify-content:space-between;gap:22px;box-shadow:0 14px 36px rgba(0,0,0,.12)`;

        const onlineCard = `
          <div class="${hasCardBg ? 's-bg-host' : ''}" style="${onlineCardStyle}">
            ${hasCardBg && bg ? renderSsrBgLayers(bg) : ''}
            <div class="s-bg-inner" style="display:flex;flex-direction:column;gap:14px">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
                <span class="s-give-icon" style="${onlineLight ? 'background:rgba(255,255,255,.18);color:#fff' : 'background:rgba(15,23,42,.08);color:var(--primary)'};font-size:1.1rem">&#9829;</span>
                <span style="padding:4px 10px;border-radius:999px;font-size:.66rem;font-weight:800;letter-spacing:.14em;text-transform:uppercase;${onlineLight ? 'background:rgba(255,255,255,.18);color:#fff' : 'background:rgba(15,23,42,.08);color:#0f172a'}">Fastest</span>
              </div>
              <h3 class="s-h3" style="margin:0;color:inherit">Online Giving</h3>
              <p style="margin:0;font-size:.9rem;opacity:.92">${escapeHtml(secondaryNote || 'Give a single gift or schedule recurring generosity quickly and securely online.')}</p>
            </div>
            <div class="s-bg-inner" style="display:flex;flex-direction:column;gap:10px;align-items:center">
              ${giveBtnHtml({ inverted: onlineLight, full: true })}
              ${secBtnHtml({ onDark: onlineLight, asLink: true })}
            </div>
          </div>`;

        const inPersonCard = showInPerson
          ? `<div class="s-card" style="display:flex;flex-direction:column;justify-content:space-between;gap:18px">
              <div style="display:flex;flex-direction:column;gap:12px">
                <span class="s-give-icon" style="background:color-mix(in srgb,var(--primary) 12%,transparent);color:var(--primary);font-size:1.1rem">&#9962;</span>
                <h3 class="s-h3" style="margin:0">${escapeHtml(inPersonTitle)}</h3>
                <p class="s-muted" style="margin:0;font-size:.9rem">${escapeHtml(inPersonNote)}</p>
              </div>
              ${serviceSummary ? `<div style="padding-top:12px;border-top:1px solid var(--border);font-size:.78rem;font-weight:700">&#128339; ${escapeHtml(serviceSummary)}</div>` : ''}
            </div>`
          : '';

        const textCard = textToGive
          ? `<div class="s-card" style="display:flex;flex-direction:column;justify-content:space-between;gap:18px">
              <div style="display:flex;flex-direction:column;gap:12px">
                <span class="s-give-icon" style="background:color-mix(in srgb,var(--primary) 12%,transparent);color:var(--primary);font-size:1.1rem">&#128241;</span>
                <h3 class="s-h3" style="margin:0">Text to Give</h3>
                <p class="s-muted" style="margin:0;font-size:.9rem">${escapeHtml(textToGiveNote)}</p>
              </div>
              <div style="padding:10px 14px;border-radius:10px;background:var(--surface-alt);border:1px solid var(--border);font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:.8rem;font-weight:700;text-align:center">${escapeHtml(textToGive)}</div>
            </div>`
          : '';

        const mailCard = showMail
          ? `<div class="s-card" style="display:flex;flex-direction:column;justify-content:space-between;gap:18px">
              <div style="display:flex;flex-direction:column;gap:12px">
                <span class="s-give-icon" style="background:color-mix(in srgb,var(--primary) 12%,transparent);color:var(--primary);font-size:1.1rem">&#9993;</span>
                <h3 class="s-h3" style="margin:0">By Mail</h3>
                <p class="s-muted" style="margin:0;font-size:.9rem">${escapeHtml(mailPayableTo ? `Make checks payable to ${mailPayableTo} and send to our church office:` : 'Checks may be mailed directly to our church office at the address below:')}</p>
              </div>
              <div style="padding-top:12px;border-top:1px solid var(--border);font-size:.78rem;font-weight:700;line-height:1.45">&#128205; ${escapeHtml(effectiveMailAddr)}</div>
            </div>`
          : '';

        return `
          <div style="display:flex;flex-direction:column;gap:32px">
            <div style="max-width:680px;margin:0 auto;text-align:center">
              ${block.eyebrow ? `<p class="s-eyebrow">${escapeHtml(block.eyebrow)}</p>` : ''}
              <h2 class="s-h2">${escapeHtml(block.heading || 'Ways to Give')}</h2>
              ${block.subheading ? `<p class="s-sub" style="margin:12px auto 0">${escapeHtml(block.subheading)}</p>` : ''}
              ${activeQuote ? `<p class="s-muted" style="font-style:italic;font-size:.9rem;margin:12px auto 0">&ldquo;${escapeHtml(activeQuote)}&rdquo;${activeRef ? ` &mdash; ${escapeHtml(activeRef)}` : ''}</p>` : ''}
            </div>
            <div class="s-give-ways is-${wayCount}">
              ${onlineCard}${inPersonCard}${textCard}${mailCard}
            </div>
            ${
              showTrust
                ? `<div class="s-give-trust" style="justify-content:center;color:var(--sec-muted,var(--muted))">
                    <span>&#128274; Bank-level SSL encryption</span>
                    <span>&#8635; Flexible recurring schedules</span>
                    <span>&#10003; Annual tax-deductible statements</span>
                  </div>`
                : ''
            }
          </div>`;
      }

      // 4. Dark Spotlight Showcase
      if (layout === 'dark_spotlight') {
        const spotLight = bg ? !bg.isLight : true;
        const spotFg = spotLight ? 'var(--footer-fg,#fff)' : '#0f172a';
        const copyCol = `
          <div>
            ${
              block.eyebrow
                ? `<span style="display:inline-flex;align-items:center;gap:8px;padding:6px 14px;border-radius:999px;font-size:.7rem;font-weight:800;letter-spacing:.18em;text-transform:uppercase;margin-bottom:16px;${spotLight ? 'background:rgba(255,255,255,.09);border:1px solid rgba(255,255,255,.2);color:#fff' : 'background:rgba(15,23,42,.06);border:1px solid rgba(15,23,42,.15);color:var(--primary)'}">&#9829; ${escapeHtml(block.eyebrow)}</span>`
                : ''
            }
            <h2 class="s-h2" style="color:${spotFg};margin-top:0">${escapeHtml(block.heading || 'Generosity Changes Things')}</h2>
            ${block.subheading ? `<p style="margin:14px 0 0;font-size:1.05rem;opacity:.86;max-width:560px;color:${spotFg}">${escapeHtml(block.subheading)}</p>` : ''}
            ${
              activeQuote
                ? `<blockquote style="margin:22px 0 0;padding:2px 0 2px 16px;border-left:2px solid ${spotLight ? 'var(--accent,rgba(255,255,255,.6))' : 'var(--primary)'};max-width:540px">
                    <p style="margin:0;font-style:italic;font-size:.92rem;opacity:.92;color:${spotFg}">&ldquo;${escapeHtml(activeQuote)}&rdquo;</p>
                    ${activeRef ? `<cite style="display:block;font-style:normal;margin-top:5px;font-size:.68rem;font-weight:800;letter-spacing:.16em;text-transform:uppercase;opacity:.76;color:${spotFg}">&mdash; ${escapeHtml(activeRef)}</cite>` : ''}
                  </blockquote>`
                : ''
            }
            ${
              textToGive || showMail
                ? `<div style="display:flex;flex-wrap:wrap;gap:8px 20px;margin-top:20px;font-size:.78rem;opacity:.82;color:${spotFg}">
                    ${textToGive ? `<span style="font-weight:700">&#128241; ${escapeHtml(textToGive)}</span>` : ''}
                    ${showMail && effectiveMailAddr ? `<span>&#9993; ${escapeHtml(effectiveMailAddr)}</span>` : ''}
                  </div>`
                : ''
            }
          </div>`;

        const glassStyle = spotLight
          ? ''
          : 'background:rgba(255,255,255,.88);border-color:rgba(15,23,42,.12)';
        const actionCol = `
          <div class="s-give-glass" style="${glassStyle}">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:20px">
              <div>
                <div style="font-size:.68rem;font-weight:800;letter-spacing:.16em;text-transform:uppercase;opacity:.75">Partner With Us</div>
                <div style="font-family:var(--font-h);font-size:1.2rem;font-weight:700;margin-top:2px">Online Giving</div>
              </div>
              <span style="width:40px;height:40px;border-radius:999px;display:inline-flex;align-items:center;justify-content:center;${spotLight ? 'background:rgba(255,255,255,.14);color:#fff' : 'background:color-mix(in srgb,var(--primary) 14%,transparent);color:var(--primary)'}">&#128274;</span>
            </div>
            <div style="display:flex;flex-direction:column;gap:10px">
              ${giveBtnHtml({ inverted: spotLight, full: true })}
              ${secBtnHtml({ onDark: spotLight, full: true })}
            </div>
            ${
              showTrust
                ? `<ul style="list-style:none;padding:16px 0 0;margin:18px 0 0;border-top:1px solid ${spotLight ? 'rgba(255,255,255,.14)' : 'rgba(15,23,42,.12)'};display:flex;flex-direction:column;gap:8px;font-size:.8rem;opacity:.86">
                    <li>&#10003; Safe, 256-bit encrypted online portal</li>
                    <li>&#8635; Give once or set up recurring gifts</li>
                    <li>&#128196; Instant tax-deductible giving receipt</li>
                  </ul>`
                : ''
            }
            ${secondaryNote ? `<p style="margin:14px 0 0;font-size:.74rem;opacity:.76">${escapeHtml(secondaryNote)}</p>` : ''}
          </div>`;

        const boxCls = hasSectionBg ? '' : `s-give-dark${hasCardBg ? ' s-bg-host' : ''}`;
        const boxStyle = hasSectionBg
          ? `color:${spotFg};padding:12px 0`
          : hasCardBg
          ? `background:transparent;color:${spotFg}`
          : '';
        return `
          <div class="${boxCls}" style="${boxStyle}">
            ${hasCardBg && bg ? renderSsrBgLayers(bg) : !hasSectionBg ? '<div aria-hidden="true" style="position:absolute;inset:0;pointer-events:none;background:radial-gradient(circle at 12% 16%,color-mix(in srgb,var(--primary) 34%,transparent),transparent 56%)"></div>' : ''}
            <div class="s-bg-inner s-give-dark-grid${reverse ? ' is-rev' : ''}">
              ${reverse ? `${actionCol}${copyCol}` : `${copyCol}${actionCol}`}
            </div>
          </div>`;
      }

      // 5. Editorial & Scripture
      if (layout === 'editorial_scripture') {
        const edLight = hasCardBg ? useLightCardText : isDarkSection;
        const ruleCol = edLight ? 'rgba(255,255,255,.22)' : 'var(--border)';
        const edFg = hasCardBg ? (edLight ? '#fff' : '#0f172a') : 'var(--sec-fg,var(--text))';
        const edMuted = hasCardBg ? (edLight ? 'rgba(255,255,255,.84)' : '#334155') : 'var(--sec-muted,var(--muted))';
        const edEye = hasCardBg ? (edLight ? 'rgba(255,255,255,.9)' : 'var(--primary)') : 'var(--sec-eyebrow,var(--primary))';

        const mainCol = `
          <div>
            ${block.eyebrow ? `<p style="font-size:.74rem;font-weight:800;letter-spacing:.22em;text-transform:uppercase;color:${edEye};margin:0 0 10px">${escapeHtml(block.eyebrow)}</p>` : ''}
            <h2 class="s-h2" style="color:${edFg};margin-top:0">${escapeHtml(block.heading || 'Generosity Changes Things')}</h2>
            ${block.subheading ? `<p style="margin:14px 0 0;font-size:1.05rem;color:${edMuted};max-width:600px">${escapeHtml(block.subheading)}</p>` : ''}
            ${
              activeQuote
                ? `<figure style="margin:26px 0 0;max-width:600px">
                    <div style="width:40px;height:1px;background:${edEye};margin-bottom:14px"></div>
                    <blockquote style="margin:0;font-family:var(--font-accent,var(--font-h));font-style:italic;font-size:1.2rem;line-height:1.6;color:${edFg}">&ldquo;${escapeHtml(activeQuote)}&rdquo;</blockquote>
                    ${activeRef ? `<figcaption style="margin-top:10px;font-size:.7rem;font-weight:800;letter-spacing:.18em;text-transform:uppercase;color:${edEye}">&mdash; ${escapeHtml(activeRef)}</figcaption>` : ''}
                  </figure>`
                : ''
            }
          </div>`;

        const rows = [
          showTrust
            ? `<div class="s-give-ed-row"><span style="font-size:.7rem;font-weight:800;letter-spacing:.16em;text-transform:uppercase;color:${edEye}">Online</span><span style="font-size:.86rem;color:${edMuted};text-align:right">Encrypted &middot; One-time or recurring</span></div>`
            : '',
          textToGive
            ? `<div class="s-give-ed-row"><span style="font-size:.7rem;font-weight:800;letter-spacing:.16em;text-transform:uppercase;color:${edEye}">Text</span><span style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:.8rem;font-weight:700;color:${edFg};text-align:right">${escapeHtml(textToGive)}</span></div>`
            : '',
          showInPerson && serviceSummary
            ? `<div class="s-give-ed-row"><span style="font-size:.7rem;font-weight:800;letter-spacing:.16em;text-transform:uppercase;color:${edEye}">In Person</span><span style="font-size:.86rem;color:${edMuted};text-align:right">${escapeHtml(serviceSummary)}</span></div>`
            : '',
          showMail && effectiveMailAddr
            ? `<div class="s-give-ed-row"><span style="font-size:.7rem;font-weight:800;letter-spacing:.16em;text-transform:uppercase;color:${edEye}">By Mail</span><span style="font-size:.86rem;color:${edMuted};text-align:right">${escapeHtml(effectiveMailAddr)}</span></div>`
            : '',
        ].join('');

        const sideCol = `
          <div class="s-give-ed-side${reverse ? ' is-rev' : ''}">
            <div style="display:flex;flex-direction:column;gap:14px">
              <div style="display:flex;flex-wrap:wrap;gap:10px">
                ${giveBtnHtml({ inverted: edLight })}
                ${secBtnHtml({ onDark: edLight })}
              </div>
              ${secondaryNote ? `<p style="margin:0;font-size:.8rem;color:${edMuted}">${escapeHtml(secondaryNote)}</p>` : ''}
            </div>
            ${rows ? `<div style="border-bottom:1px solid ${ruleCol}">${rows}</div>` : ''}
          </div>`;

        if (hasCardBg && bg) {
          return `
            <div class="s-bg-host" style="border-radius:var(--r-card);padding:44px 36px;color:${edFg};--give-rule:${ruleCol}">
              ${renderSsrBgLayers(bg)}
              <div class="s-bg-inner s-give-ed${reverse ? ' is-rev' : ''}">
                ${reverse ? `${sideCol}${mainCol}` : `${mainCol}${sideCol}`}
              </div>
            </div>`;
        }
        return `
          <div style="padding:42px 0;border-top:1px solid ${ruleCol};border-bottom:1px solid ${ruleCol};--give-rule:${ruleCol}">
            <div class="s-give-ed${reverse ? ' is-rev' : ''}">
              ${reverse ? `${sideCol}${mainCol}` : `${mainCol}${sideCol}`}
            </div>
          </div>`;
      }

      // 6. Bento Generosity Hub
      if (layout === 'bento_impact') {
        const heroLight = hasCardBg ? useLightCardText : true;
        const heroStyle = hasCardBg
          ? `border-radius:var(--r-card);padding:38px;color:${heroLight ? '#fff' : '#0f172a'};display:flex;flex-direction:column;justify-content:space-between;gap:28px`
          : `border-radius:var(--r-card);padding:38px;background:var(--primary);color:var(--primary-fg);display:flex;flex-direction:column;justify-content:space-between;gap:28px;position:relative;overflow:hidden`;

        const heroTile = `
          <div class="${hasCardBg ? 's-bg-host' : ''}" style="${heroStyle}">
            ${hasCardBg && bg ? renderSsrBgLayers(bg) : '<div aria-hidden="true" style="position:absolute;inset:0;pointer-events:none;background:radial-gradient(circle at 88% 12%,rgba(255,255,255,.18),transparent 52%)"></div>'}
            <div class="s-bg-inner" style="display:flex;flex-direction:column;gap:14px">
              <div style="display:flex;align-items:center;gap:12px">
                <span style="width:40px;height:40px;border-radius:999px;display:inline-flex;align-items:center;justify-content:center;${heroLight ? 'background:rgba(255,255,255,.18);color:#fff' : 'background:rgba(15,23,42,.08);color:var(--primary)'}">&#9829;</span>
                ${block.eyebrow ? `<span style="font-size:.74rem;font-weight:800;letter-spacing:.18em;text-transform:uppercase;opacity:.92">${escapeHtml(block.eyebrow)}</span>` : ''}
              </div>
              <h2 class="s-h2" style="color:inherit;margin:0">${escapeHtml(block.heading || 'Generosity Changes Things')}</h2>
              ${block.subheading ? `<p style="margin:0;font-size:1.02rem;opacity:.9;max-width:560px">${escapeHtml(block.subheading)}</p>` : ''}
              ${activeQuote ? `<p style="margin:4px 0 0;font-style:italic;font-size:.88rem;opacity:.86;max-width:540px">&ldquo;${escapeHtml(activeQuote)}&rdquo;${activeRef ? ` &mdash; ${escapeHtml(activeRef)}` : ''}</p>` : ''}
            </div>
            <div class="s-bg-inner" style="display:flex;flex-direction:column;gap:12px">
              <div style="display:flex;flex-wrap:wrap;gap:10px">
                ${giveBtnHtml({ inverted: heroLight })}
                ${secBtnHtml({ onDark: heroLight })}
              </div>
              ${secondaryNote ? `<p style="margin:0;font-size:.78rem;opacity:.82">${escapeHtml(secondaryNote)}</p>` : ''}
            </div>
          </div>`;

        const companion = `
          <div style="display:flex;flex-direction:column;gap:20px">
            <div class="s-card" style="flex:1;display:flex;flex-direction:column;gap:16px">
              <div style="font-size:.7rem;font-weight:800;letter-spacing:.16em;text-transform:uppercase;color:var(--primary)">${escapeHtml(impactHeading)}</div>
              <div style="display:flex;flex-direction:column;gap:14px">
                ${highlights
                  .map(
                    (h: any, idx: number) => `
                  <div style="display:flex;align-items:flex-start;gap:12px">
                    <span style="width:26px;height:26px;border-radius:999px;background:color-mix(in srgb,var(--primary) 13%,transparent);color:var(--primary);font-size:.7rem;font-weight:800;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;margin-top:2px">${String(idx + 1).padStart(2, '0')}</span>
                    <div>
                      <div style="font-weight:700;font-size:.92rem">${escapeHtml(h.title || '')}</div>
                      ${h.description ? `<div class="s-muted" style="font-size:.82rem;margin-top:2px">${escapeHtml(h.description)}</div>` : ''}
                    </div>
                  </div>`
                  )
                  .join('')}
              </div>
            </div>
            <div class="s-card" style="display:flex;flex-direction:column;gap:12px">
              ${
                showTrust
                  ? `<div style="display:flex;flex-wrap:wrap;gap:8px">
                      <span style="padding:4px 10px;border-radius:999px;font-size:.72rem;font-weight:700;background:var(--surface-alt);border:1px solid var(--border)">&#128274; Encrypted</span>
                      <span style="padding:4px 10px;border-radius:999px;font-size:.72rem;font-weight:700;background:var(--surface-alt);border:1px solid var(--border)">&#8635; Recurring</span>
                      <span style="padding:4px 10px;border-radius:999px;font-size:.72rem;font-weight:700;background:var(--surface-alt);border:1px solid var(--border)">&#10003; Tax-Deductible</span>
                    </div>`
                  : ''
              }
              <div class="s-muted" style="display:flex;flex-direction:column;gap:6px;font-size:.8rem">
                ${textToGive ? `<div style="font-weight:700;color:var(--text)">&#128241; ${escapeHtml(textToGive)}</div>` : ''}
                ${showInPerson && serviceSummary ? `<div>&#128339; In Person: ${escapeHtml(serviceSummary)}</div>` : ''}
                ${showMail && effectiveMailAddr ? `<div>&#9993; Mail: ${escapeHtml(effectiveMailAddr)}</div>` : ''}
              </div>
            </div>
          </div>`;

        return `
          <div class="s-give-bento${reverse ? ' is-rev' : ''}">
            ${reverse ? `${companion}${heroTile}` : `${heroTile}${companion}`}
          </div>`;
      }

      // 1. Default: Classic Centered Accent Banner
      const useLightText = bg ? !bg.isLight : true;
      const fg = useLightText ? '#fff' : '#0f172a';
      const boxCls = hasSectionBg ? '' : `s-banner${hasCardBg ? ' s-bg-host' : ''}`;
      const boxStyle = hasSectionBg
        ? `text-align:center;padding:36px 20px;color:${fg}`
        : hasCardBg
        ? `background:transparent;color:${fg}`
        : 'position:relative;overflow:hidden';
      return `
        <div class="${boxCls}" style="${boxStyle}">
          ${hasCardBg && bg ? renderSsrBgLayers(bg) : !hasSectionBg ? '<div aria-hidden="true" style="position:absolute;inset:0;pointer-events:none;background:radial-gradient(circle at 82% 16%,rgba(255,255,255,.16),transparent 54%)"></div>' : ''}
          <div class="s-bg-inner">
            <div style="width:54px;height:54px;border-radius:999px;margin:0 auto 18px;display:flex;align-items:center;justify-content:center;font-size:1.35rem;${useLightText ? 'background:rgba(255,255,255,.16);color:#fff' : 'background:color-mix(in srgb,var(--primary) 12%,transparent);color:var(--primary)'}">&#9829;</div>
            ${block.eyebrow ? `<p class="s-eyebrow" style="color:${fg};opacity:.85">${escapeHtml(block.eyebrow)}</p>` : ''}
            <h2 class="s-h2" style="color:${fg}">${escapeHtml(block.heading || 'Generosity Changes Things')}</h2>
            ${block.subheading ? `<p style="opacity:.92;max-width:600px;margin:12px auto 26px;color:${fg}">${escapeHtml(block.subheading)}</p>` : ''}
            ${activeQuote ? `<p style="opacity:.86;max-width:560px;margin:0 auto 24px;font-style:italic;font-size:.92rem;color:${fg}">&ldquo;${escapeHtml(activeQuote)}&rdquo;${activeRef ? ` &mdash; ${escapeHtml(activeRef)}` : ''}</p>` : ''}
            <div style="display:flex;flex-wrap:wrap;justify-content:center;gap:12px">
              ${giveBtnHtml({ inverted: useLightText })}
              ${secBtnHtml({ onDark: useLightText })}
            </div>
            ${secondaryNote ? `<p style="margin:14px auto 0;font-size:.78rem;opacity:.82;color:${fg}">${escapeHtml(secondaryNote)}</p>` : ''}
            ${textToGive ? `<div style="margin-top:16px"><span style="display:inline-flex;align-items:center;gap:6px;padding:6px 14px;border-radius:999px;font-size:.78rem;font-weight:700;${useLightText ? 'background:rgba(255,255,255,.14);color:#fff' : 'background:rgba(15,23,42,.08);color:#0f172a'}">&#128241; ${escapeHtml(textToGive)}</span></div>` : ''}
          </div>
        </div>`;
    }

    case 'tool_custom_html': {
      const rawHtml = typeof block.data?.html === 'string' ? block.data.html.slice(0, 50000) : '';
      if (!rawHtml.trim()) return '';
      const renderMode = block.data?.renderMode === 'inline' ? 'inline' : 'sandboxed';
      const containerWidth =
        block.data?.containerWidth === 'narrow' || block.data?.containerWidth === 'full'
          ? block.data.containerWidth
          : 'contained';
      const autoHeight = block.data?.autoHeight !== false;
      const minH = Math.max(100, Math.min(2400, Number(block.data?.height || 360) || 360));
      const framed = Boolean(block.data?.framed);
      const label = String(block.data?.label || block.heading || 'Custom embedded content').slice(0, 80);
      const widthStyle = containerWidth === 'narrow' ? 'max-width:760px;margin:0 auto' : 'width:100%';
      const headerHtml = eyebrow || heading || sub ? `<div style="margin-bottom:24px">${eyebrow}${heading}${sub}</div>` : '';

      if (renderMode === 'inline') {
        return `
          <div style="${widthStyle}">
            ${headerHtml}
            <div class="s-custom-html${framed ? ' s-card' : ''}">${rawHtml}</div>
          </div>`;
      }

      const directIframe = extractSsrDirectExternalIframe(rawHtml, host);
      if (directIframe) {
        const alignMargin =
          directIframe.align === 'center'
            ? 'margin:0 auto;'
            : directIframe.align === 'right'
            ? 'margin:0 0 0 auto;'
            : '';
        const radiusCss = directIframe.borderRadius ? `border-radius:${directIframe.borderRadius};` : '';
        const resolvedTitle = directIframe.title || label;

        let directInnerHtml: string;
        if (autoHeight && (directIframe.aspectPaddingBottom || directIframe.aspectRatio)) {
          const ratioCss = directIframe.aspectPaddingBottom
            ? `padding-bottom:${directIframe.aspectPaddingBottom};height:0;`
            : `aspect-ratio:${directIframe.aspectRatio};`;
          directInnerHtml = `
            <div style="position:relative;width:${directIframe.width};max-width:${directIframe.maxWidth || '100%'};${ratioCss}overflow:hidden;${alignMargin}${radiusCss}">
              <iframe
                class="s-custom-html-direct-frame"
                title="${escapeHtml(resolvedTitle)}"
                src="${escapeHtml(directIframe.src)}"
                sandbox="${SSR_DIRECT_IFRAME_SANDBOX}"
                referrerpolicy="${escapeHtml(directIframe.referrerPolicy)}"
                loading="lazy"
                allow="${SSR_DIRECT_IFRAME_ALLOW}"
                allowfullscreen
                style="position:absolute;inset:0;width:100%;height:100%;border:0;display:block;background:transparent"
              ></iframe>
            </div>`;
        } else {
          const effectiveH = autoHeight ? directIframe.heightPx ?? minH : minH;
          directInnerHtml = `
            <iframe
              class="s-custom-html-direct-frame"
              title="${escapeHtml(resolvedTitle)}"
              src="${escapeHtml(directIframe.src)}"
              sandbox="${SSR_DIRECT_IFRAME_SANDBOX}"
              referrerpolicy="${escapeHtml(directIframe.referrerPolicy)}"
              loading="lazy"
              allow="${SSR_DIRECT_IFRAME_ALLOW}"
              allowfullscreen
              style="width:${directIframe.width};max-width:${directIframe.maxWidth || '100%'};min-height:${Math.min(effectiveH, 120)}px;height:${effectiveH}px;border:0;display:block;background:transparent;${alignMargin}${radiusCss}"
            ></iframe>`;
        }

        return `
          <div style="${widthStyle}">
            ${headerHtml}
            <div class="${framed ? 's-card' : ''}" style="${framed ? 'padding:20px;overflow:hidden' : 'overflow:hidden'}">
              ${directInnerHtml}
            </div>
          </div>`;
      }

      const colors = resolveSsrThemeColors(snapshot.themeId, snapshot.brand);
      const primary = colors.primary;
      const textColor = block.variant === 'dark' ? colors.footerFg : colors.text;
      const safeBlockId = String(block.id || 'html').replace(/[^a-zA-Z0-9_-]/g, '');
      const embedId = `embed_${safeBlockId}`;
      const autoHeightScript = autoHeight
        ? `<script>(function(){var id=${JSON.stringify(embedId)};var last=0;function m(){var r=document.getElementById('barnabas-embed-root');var h=Math.max(r?Math.ceil(r.getBoundingClientRect().height):0,document.body?document.body.scrollHeight:0);if(h>0&&Math.abs(h-last)>2){last=h;try{window.parent.postMessage({type:'barnabas-custom-html-height',embedId:id,height:h},'*');}catch(e){}}}if(typeof ResizeObserver!=='undefined'){var ro=new ResizeObserver(m);if(document.body)ro.observe(document.body);var r=document.getElementById('barnabas-embed-root');if(r)ro.observe(r);}window.addEventListener('load',m);setTimeout(m,120);setTimeout(m,500);setTimeout(m,1500);})();</script>`
        : '';
      const srcDoc = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /><style>:root{--site-text:${textColor};--site-muted:${colors.muted};--site-primary:${primary};--site-border:${colors.border};--site-surface:${colors.surface};--site-font-body:${theme.bodyFont};--site-font-heading:${theme.headingFont}}*,*::before,*::after{box-sizing:border-box}html,body{margin:0;padding:0;background:transparent;color:var(--site-text);font-family:var(--site-font-body),system-ui,-apple-system,sans-serif;line-height:1.5}img,video,svg{max-width:100%;height:auto}iframe{max-width:100%}</style></head><body><div id="barnabas-embed-root">${rawHtml}</div>${autoHeightScript}</body></html>`;

      return `
        <div style="${widthStyle}">
          ${headerHtml}
          <div class="${framed ? 's-card' : ''}" style="${framed ? 'padding:20px;overflow:hidden' : 'overflow:hidden'}">
            <iframe
              class="s-custom-html-frame"
              data-embed-id="${escapeHtml(embedId)}"
              title="${escapeHtml(label)}"
              srcdoc="${escapeHtml(srcDoc)}"
              sandbox="allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox"
              referrerpolicy="strict-origin-when-cross-origin"
              loading="lazy"
              allow="autoplay; fullscreen; picture-in-picture; clipboard-write; payment"
              style="width:100%;border:0;display:block;background:transparent;min-height:${Math.min(minH, 120)}px;height:${minH}px"
            ></iframe>
          </div>
        </div>`;
    }

    case 'photo_cards': {
      const items: any[] = Array.isArray(block.data?.items) ? block.data.items : [];
      const layout = String(block.data?.layout || 'bento_mosaic');
      const colsPref = String(block.data?.columns || '3');
      const viewAllHref = typeof block.data?.viewAllHref === 'string' ? block.data.viewAllHref.trim() : '';
      const viewAllLabel = typeof block.data?.viewAllLabel === 'string' && block.data.viewAllLabel.trim() ? block.data.viewAllLabel.trim() : 'View all';
      const headerHtml =
        viewAllHref && layout !== 'numbered_split'
          ? `<div class="s-head-row"><div>${eyebrow}${heading}${sub}</div><a class="s-link-more" href="${escapeHtml(safeUrl(viewAllHref, basePrefix))}">${escapeHtml(viewAllLabel)} &rarr;</a></div>`
          : `${eyebrow}${heading}${sub}`;

      if (!items.length) return headerHtml;

      if (layout === 'numbered_split') {
        return renderSsrNumberedStepsSplit(headerHtml, items, {
          featureImageUrl: block.data?.featureImageUrl,
          featureImageFocus: block.data?.featureImageFocus,
          reverseColumns: Boolean(block.data?.reverseColumns),
          primaryCta: block.data?.primaryCta,
          basePrefix,
        });
      }
      if (layout === 'portrait_overlay') {
        return `${headerHtml}<div style="margin-top:24px">${renderSsrPortraitTiles(items, {
          colsPref,
          showBannerTile: Boolean(block.data?.showBannerTile),
          bannerTitle: block.data?.bannerTitle,
          bannerSubtitle: block.data?.bannerSubtitle,
          bannerHref: block.data?.bannerHref || viewAllHref,
          bannerImageUrl: block.data?.bannerImageUrl,
          bannerImageFocus: block.data?.bannerImageFocus,
          basePrefix,
        })}</div>`;
      }
      if (layout === 'flip_rail') {
        return `${headerHtml}<div style="margin-top:24px">${renderSsrFlipCarousel(items, {
          label: block.heading || 'Featured cards',
          basePrefix,
        })}</div>`;
      }
      if (layout === 'photo_strip') {
        return `${headerHtml}<div style="margin-top:24px">${renderSsrCommunityPhotoStrip(items, {
          label: block.heading || 'Community photos',
          basePrefix,
        })}</div>`;
      }
      return `${headerHtml}<div style="margin-top:24px">${renderSsrBentoMosaic(items, basePrefix)}</div>`;
    }

    case 'next_steps': {
      const steps: any[] = Array.isArray(block.data?.steps) ? block.data.steps : [];
      const stepsLayout = String(block.data?.layout || 'cards');
      if (steps.length && stepsLayout === 'numbered_split') {
        return renderSsrNumberedStepsSplit(`${eyebrow}${heading}${sub}`, steps, {
          featureImageUrl: block.data?.featureImageUrl,
          featureImageFocus: block.data?.featureImageFocus,
          reverseColumns: Boolean(block.data?.reverseColumns),
          primaryCta: block.data?.primaryCta,
          basePrefix,
        });
      }
      if (steps.length && stepsLayout === 'bento_mosaic') {
        return `${eyebrow}${heading}${sub}<div style="margin-top:24px">${renderSsrBentoMosaic(steps, basePrefix)}</div>`;
      }
      const isRowStyle = cv === 'hairline_editorial' || cv === 'swiss_rules';
      const isDarkCard = cv === 'contrast_dark';
      const renderStepCta = (st: any): string => {
        const label = typeof st.ctaLabel === 'string' ? st.ctaLabel.trim() : '';
        if (!label) return '';
        const href = safeUrl(st.ctaHref || '/visit', basePrefix);
        const targetAttrs = st.openInNewTab ? ' target="_blank" rel="noopener noreferrer"' : '';
        return `<a class="s-link-more" href="${escapeHtml(href)}"${targetAttrs}>${escapeHtml(label)} &rarr;</a>`;
      };
      if (isRowStyle) {
        return `
          ${eyebrow}${heading}${sub}
          <div style="margin-top:24px;border-top:1px solid var(--border)">
            ${steps
              .map(
                (st: any, idx: number) => `
              <div class="s-min-ed-row" style="align-items:center">
                <div style="display:flex;align-items:baseline;gap:12px">
                  <span style="font-size:.78rem;font-weight:700;color:var(--sec-eyebrow,var(--primary))">${escapeHtml(st.stepNumber || `0${idx + 1}`)}</span>
                  <h3 class="s-h3" style="margin:0;font-size:1.35rem;font-family:var(--font-h)">${escapeHtml(st.title || '')}</h3>
                </div>
                <p class="s-muted" style="margin:0">${escapeHtml(st.description || '')}</p>
                <div class="s-min-ed-meta">
                  ${renderStepCta(st)}
                </div>
              </div>`
              )
              .join('')}
          </div>`;
      }
      const gridCls =
        steps.length === 1
          ? ''
          : steps.length === 2
          ? 's-cols-2'
          : steps.length === 4
          ? 's-cols-4'
          : 's-grid-3';
      const gridStyle = steps.length === 1 ? 'margin-top:24px;max-width:440px' : 'margin-top:24px';
      return `
        ${eyebrow}${heading}${sub}
        <div${gridCls ? ` class="${gridCls}"` : ''} style="${gridStyle}">
          ${steps
            .map(
              (st: any, idx: number) => `
            <article class="s-card" style="display:flex;flex-direction:column">
              ${
                isDarkCard
                  ? `<span style="font-family:var(--font-h);font-size:2.2rem;font-weight:800;line-height:1;color:var(--accent);margin-bottom:10px">${escapeHtml(st.stepNumber || `0${idx + 1}`)}</span>`
                  : `<span class="s-eyebrow" style="margin-bottom:8px">Step ${escapeHtml(st.stepNumber || `0${idx + 1}`)}</span>`
              }
              <h3 class="s-h3" style="margin-top:0;font-size:1.2rem">${escapeHtml(st.title || '')}</h3>
              <p class="s-muted" style="flex:1;margin:6px 0 18px">${escapeHtml(st.description || '')}</p>
              ${renderStepCta(st)}
            </article>`
            )
            .join('')}
        </div>`;
    }

    case 'cta_banner': {
      const bg = getSsrBlockBg(block);
      const hasCardBg = Boolean(bg && bg.placement === 'card');
      const hasSectionBg = Boolean(bg && bg.placement === 'section');
      const isAccent = block.variant === 'accent';
      const isWarmAmber = !hasCardBg && !hasSectionBg && isAccent && cv === 'warm_editorial';
      const useLightText = isWarmAmber ? false : bg ? !bg.isLight : isAccent;
      const fg = isWarmAmber ? 'var(--accent-fg)' : useLightText ? '#fff' : hasCardBg || hasSectionBg ? '#0f172a' : 'var(--text)';
      const subStyle = isWarmAmber
        ? 'color:var(--accent-fg);opacity:.88;'
        : useLightText
        ? 'opacity:.92;color:#fff;'
        : hasCardBg || hasSectionBg
        ? 'color:#334155;'
        : 'color:var(--muted);';
      const cta = block.data?.primaryCta;
      const boxCls = hasSectionBg ? '' : hasCardBg ? 's-banner s-bg-host' : isAccent ? 's-banner' : 's-card';
      const boxStyle = hasSectionBg
        ? `text-align:center;padding:36px 20px;color:${fg}`
        : hasCardBg
        ? `background:transparent;color:${fg}`
        : isWarmAmber
        ? 'background:var(--accent);color:var(--accent-fg)'
        : isAccent
        ? ''
        : 'text-align:center;padding:48px 28px';
      return `
        <div class="${boxCls}" style="${boxStyle}">
          ${hasCardBg && bg ? renderSsrBgLayers(bg) : ''}
          <div class="s-bg-inner">
            ${block.eyebrow ? `<p class="s-eyebrow" style="${isWarmAmber ? 'color:var(--accent-fg);opacity:.75' : useLightText ? 'color:#fff;opacity:.85' : ''}">${escapeHtml(block.eyebrow)}</p>` : ''}
            ${block.heading ? `<h2 class="s-h2" style="color:${fg}">${escapeHtml(block.heading)}</h2>` : ''}
            ${block.subheading ? `<p style="${subStyle}max-width:600px;margin:12px auto 26px">${escapeHtml(block.subheading)}</p>` : ''}
            ${cta?.label ? `<a class="s-btn ${useLightText ? '' : 's-btn-primary'}" style="${useLightText ? 'background:#fff;color:#0f172a' : ''}" href="${escapeHtml(safeUrl(cta.href || '/contact', basePrefix))}">${escapeHtml(cta.label)} &rarr;</a>` : ''}
          </div>
        </div>`;
    }

    case 'button_links': {
      const d = block.data && typeof block.data === 'object' ? block.data : {};
      const bg = getSsrBlockBg(block);
      const hasSectionBg = Boolean(bg && bg.placement === 'section');
      const isDarkSurface = Boolean(
        (hasSectionBg && bg && !bg.isLight) ||
          block.variant === 'dark' ||
          (!hasSectionBg && block.variant === 'accent')
      );
      const layout = d.layout === 'grid_2' || d.layout === 'inline' ? d.layout : 'stack';
      const buttonSize =
        d.buttonSize === 'compact' || d.buttonSize === 'large' ? d.buttonSize : 'comfortable';
      const align = d.align === 'left' || d.align === 'right' ? d.align : 'center';
      const containerWidth =
        d.containerWidth === 'medium' || d.containerWidth === 'wide' ? d.containerWidth : 'mobile';
      const textPosition = d.textPosition === 'below' ? 'below' : 'above';
      const showArrows = d.showArrows !== false;
      const bodyRaw = typeof d.body === 'string' ? d.body.slice(0, 4000).trim() : '';

      const rawButtons: any[] = Array.isArray(d.buttons) ? d.buttons : [];
      const buttons = rawButtons
        .filter(it => it && typeof it === 'object')
        .slice(0, 24)
        .map(it => {
          const label = typeof it.label === 'string' ? it.label.trim().slice(0, 80) : '';
          const subtitle = typeof it.subtitle === 'string' ? it.subtitle.trim().slice(0, 140) : '';
          const icon = typeof it.icon === 'string' ? it.icon.trim().slice(0, 16) : '';
          let href = typeof it.href === 'string' ? it.href.trim().slice(0, 500) : '';
          if (href && /^(javascript|data|vbscript):/i.test(href)) href = '';
          if (href && !/^(https?:\/\/|\/|#|mailto:|tel:)/i.test(href)) {
            if (/^[a-z0-9.-]+\.[a-z]{2,}(\/|$)/i.test(href)) href = `https://${href}`;
            else if (/^[a-z0-9/_-]+$/i.test(href)) href = `/${href.replace(/^\/+/, '')}`;
            else href = '';
          }
          const styleKey =
            it.style === 'secondary' ||
            it.style === 'outline' ||
            it.style === 'card' ||
            it.style === 'link'
              ? it.style
              : 'primary';
          const openInNewTab =
            typeof it.openInNewTab === 'boolean' ? it.openInNewTab : /^https?:\/\//i.test(href);
          return { label, subtitle, icon, href, styleKey, openInNewTab };
        })
        .filter(b => b.label && b.href);

      const hasHeaderText = Boolean(
        String(block.eyebrow || '').trim() ||
          String(block.heading || '').trim() ||
          String(block.subheading || '').trim()
      );
      const hasAnyText = hasHeaderText || Boolean(bodyRaw);
      if (!hasAnyText && buttons.length === 0) return '';

      const maxWidthCss =
        containerWidth === 'wide' ? '1024px' : containerWidth === 'medium' ? '672px' : '448px';
      const justifyCss =
        align === 'left' ? 'flex-start' : align === 'right' ? 'flex-end' : 'center';
      const sizeCls =
        buttonSize === 'compact'
          ? 'is-sm'
          : buttonSize === 'large'
          ? 'is-lg'
          : 'is-md';

      const bodyParagraphsHtml = bodyRaw
        ? `<div class="s-blinks-body">${bodyRaw
            .split(/\n{2,}/)
            .map(p => p.trim())
            .filter(Boolean)
            .map(p => `<p>${escapeHtml(p)}</p>`)
            .join('')}</div>`
        : '';

      const textHtml = hasAnyText
        ? `<div class="s-blinks-text" style="text-align:${align}">
            ${String(block.eyebrow || '').trim() ? `<p class="s-eyebrow" style="margin-bottom:6px">${escapeHtml(block.eyebrow)}</p>` : ''}
            ${String(block.heading || '').trim() ? `<h2 class="s-h2" style="font-size:clamp(1.5rem,3vw,2rem);text-wrap:balance;margin-bottom:6px">${escapeHtml(block.heading)}</h2>` : ''}
            ${String(block.subheading || '').trim() ? `<p class="s-sub" style="margin:0;text-wrap:pretty">${escapeHtml(block.subheading)}</p>` : ''}
            ${bodyParagraphsHtml}
          </div>`
        : '';

      const getSsrButtonStyle = (styleKey: string): string => {
        if (styleKey === 'link') {
          return `background:transparent;border:1px solid transparent;color:${isDarkSurface ? '#ffffff' : 'var(--sec-eyebrow,var(--primary))'}`;
        }
        if (styleKey === 'outline') {
          return isDarkSurface
            ? 'background:transparent;border:2px solid rgba(255,255,255,.82);color:#ffffff'
            : 'background:transparent;border:2px solid var(--primary);color:var(--primary)';
        }
        if (styleKey === 'secondary') {
          return isDarkSurface
            ? 'background:rgba(255,255,255,.16);border:1px solid rgba(255,255,255,.24);color:#ffffff'
            : 'background:var(--accent);border:1px solid transparent;color:var(--accent-fg)';
        }
        if (styleKey === 'card') {
          return isDarkSurface
            ? 'background:rgba(255,255,255,.11);border:1px solid rgba(255,255,255,.24);color:#ffffff'
            : 'background:var(--surface);border:1px solid var(--border);color:var(--text);box-shadow:0 1px 3px rgba(15,23,42,.06)';
        }
        return isDarkSurface
          ? 'background:#ffffff;border:1px solid transparent;color:#0f172a;box-shadow:0 1px 3px rgba(15,23,42,.12)'
          : 'background:var(--primary);border:1px solid transparent;color:var(--primary-fg);box-shadow:0 1px 3px rgba(15,23,42,.08)';
      };

      const isInline = layout === 'inline';
      const isGrid = layout === 'grid_2';
      const listCls = isInline
        ? 's-blinks-inline'
        : isGrid
        ? 's-blinks-grid2'
        : 's-blinks-stack';
      const listStyle = isInline ? ` style="justify-content:${justifyCss}"` : '';

      const buttonsHtml =
        buttons.length > 0
          ? `<div class="${listCls}"${listStyle}>${buttons
              .map(btn => {
                const resolvedHref = safeUrl(btn.href, basePrefix);
                const isExternalHref = /^https?:\/\//i.test(btn.href);
                const targetAttr = btn.openInNewTab
                  ? ' target="_blank" rel="noopener noreferrer"'
                  : '';
                const isSplitRow =
                  !isInline && !isGrid && (Boolean(btn.subtitle) || Boolean(btn.icon) || align === 'left');
                const btnJustify = isSplitRow
                  ? 'justify-content:space-between;text-align:left;'
                  : `justify-content:${justifyCss};text-align:${align};`;
                const innerCls =
                  isGrid && align === 'center'
                    ? 's-blinks-btn-in is-grid-center'
                    : isSplitRow
                    ? 's-blinks-btn-in is-split'
                    : 's-blinks-btn-in';
                const arrowHtml =
                  showArrows && !isGrid
                    ? `<span class="s-blinks-arrow" aria-hidden="true">${btn.openInNewTab || isExternalHref ? '&#8599;' : '&rarr;'}</span>`
                    : '';
                return `<a class="s-blinks-btn ${sizeCls}${isInline ? ' is-inline' : ''}" style="${btnJustify}${getSsrButtonStyle(btn.styleKey)}" href="${escapeHtml(resolvedHref)}"${targetAttr}><span class="${innerCls}">${btn.icon ? `<span class="s-blinks-ico" aria-hidden="true">${escapeHtml(btn.icon)}</span>` : ''}<span class="s-blinks-lbl-wrap"><span class="s-blinks-lbl">${escapeHtml(btn.label)}</span>${btn.subtitle ? `<span class="s-blinks-sub">${escapeHtml(btn.subtitle)}</span>` : ''}</span></span>${arrowHtml}</a>`;
              })
              .join('')}</div>`
          : '';

      return `<div class="s-blinks-wrap" style="max-width:${maxWidthCss}">${
        textPosition === 'below' ? `${buttonsHtml}${textHtml}` : `${textHtml}${buttonsHtml}`
      }</div>`;
    }

    case 'rich_text': {
      const safeRich = sanitizeRichTextHtml(block.data?.html || '');
      return `
        <div style="max-width:780px;margin:0 auto">
          ${eyebrow}${heading}
          <div class="s-rich-text">${safeRich}</div>
        </div>`;
    }

    case 'tool_assessment': {
      const key = String(block.data?.assessmentType || 'gifts');
      const catalog: Record<string, { title: string; badge: string; duration: string; summary: string; path: string }> = {
        gifts: {
          title: 'Spiritual Gifts Assessment',
          badge: 'Ministry Discovery',
          duration: '5–8 minutes',
          summary: 'Identify your God-given spiritual gifts and find where you thrive serving our church and community.',
          path: `/gifts-test/${encodeURIComponent(snapshot.churchId)}?embedded=true`,
        },
        disc: {
          title: 'Faith-Based DISC Assessment',
          badge: 'Leadership & Teamwork',
          duration: '6–8 minutes',
          summary: 'Understand your wiring, communication style, and strengths in ministry teams and small groups.',
          path: `/disc-test/${encodeURIComponent(snapshot.churchId)}?embedded=true`,
        },
        mbti: {
          title: 'Myers-Briggs Personality Assessment',
          badge: 'Personal Growth',
          duration: '8–10 minutes',
          summary: 'Explore your personality temperament and receive tailored encouragement for spiritual growth.',
          path: `/mbti-test/${encodeURIComponent(snapshot.churchId)}?embedded=true`,
        },
        life_check: {
          title: 'Life Season & Care Check-In',
          badge: 'Pastoral Care',
          duration: '3–5 minutes',
          summary: 'A confidential life-change check-in to help our pastoral team pray for you and offer practical care.',
          path: `/life-check/${encodeURIComponent(snapshot.churchId)}?embedded=true`,
        },
      };
      const meta = catalog[key] || catalog.gifts;
      const embedUrl = `${BARNABAS_API_ORIGIN}${meta.path}`;
      const fullUrl = embedUrl.replace('?embedded=true', '');
      const displayMode = block.data?.displayMode === 'inline_embed' ? 'inline_embed' : 'card';
      const height = Math.max(480, Math.min(1800, Number(block.data?.height || 760) || 760));

      if (displayMode === 'inline_embed') {
        return `
          ${eyebrow}${heading}${sub}
          <div class="s-card" style="padding:0;overflow:hidden;margin-top:20px">
            <div style="padding:12px 18px;background:var(--surface-alt);border-bottom:1px solid var(--border);display:flex;justify-content:space-between;align-items:center;gap:12px">
              <strong>${escapeHtml(meta.title)}</strong>
              <a class="s-link-more" href="${escapeHtml(fullUrl)}" target="_blank" rel="noopener noreferrer">Open Full Screen &#8599;</a>
            </div>
            <iframe class="s-embed-iframe" title="${escapeHtml(meta.title)}" src="${escapeHtml(embedUrl)}" loading="lazy" style="width:100%;height:${height}px;border:0;display:block;background:#fff"></iframe>
          </div>`;
      }

      const aBg = getSsrBlockBg(block);
      const aCardBg = Boolean(aBg && aBg.placement === 'card');
      const aLight = Boolean(aCardBg && !aBg!.isLight);
      return `
        ${eyebrow}${heading}${sub}
        <div class="s-card${aCardBg ? ' s-bg-host' : ''}" style="${aCardBg ? `background:transparent;border-color:transparent;color:${aLight ? '#fff' : '#0f172a'};` : ''}margin-top:20px">
          ${aCardBg && aBg ? renderSsrBgLayers(aBg) : ''}
          <div class="s-bg-inner" style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:24px">
            <div style="max-width:600px">
              <div style="display:flex;align-items:center;gap:10px;margin-bottom:8px">
                <span class="s-badge" style="${aLight ? 'background:rgba(255,255,255,.2);color:#fff' : ''}">${escapeHtml(meta.badge)}</span>
                <span style="font-size:.82rem;color:${aLight ? 'rgba(255,255,255,.85)' : aCardBg ? '#334155' : 'var(--muted)'}">&middot; ${escapeHtml(meta.duration)}</span>
              </div>
              <h3 class="s-h2" style="font-size:1.6rem;margin:0 0 8px;color:${aLight ? '#fff' : aCardBg ? '#0f172a' : 'var(--text)'}">${escapeHtml(meta.title)}</h3>
              <p style="margin:0;color:${aLight ? 'rgba(255,255,255,.88)' : aCardBg ? '#334155' : 'var(--muted)'}">${escapeHtml(meta.summary)}</p>
            </div>
            <div style="display:flex;gap:10px;flex-wrap:wrap">
              <button type="button" class="s-btn ${aLight ? '' : 's-btn-primary'}" style="${aLight ? 'background:#fff;color:#0f172a' : ''}" data-embed-modal-url="${escapeHtml(embedUrl)}" data-embed-modal-title="${escapeHtml(meta.title)}">${escapeHtml(block.data?.ctaLabel || 'Start Assessment')} &rarr;</button>
              <a class="s-btn ${aLight ? 's-btn-outline-light' : 's-btn-outline'}" href="${escapeHtml(fullUrl)}" target="_blank" rel="noopener noreferrer">New Tab &#8599;</a>
            </div>
          </div>
        </div>`;
    }

    case 'tool_events':
    case 'tool_featured_event':
    case 'tool_registrations':
    case 'tool_groups':
    case 'tool_form':
    case 'tool_forms_directory':
    case 'tool_pledge_campaign':
    case 'tool_newsletter':
    case 'tool_photo_gallery':
    case 'tool_photo_upload':
    case 'tool_bulletin':
    case 'tool_poll':
    case 'tool_sermon_notes':
    case 'tool_youtube_live':
    case 'tool_livestream_banner':
    case 'tool_prayer_request':
    case 'tool_podcast': {
      // Progressive live hydration container powered by edge-cached BARNABAS_API_ORIGIN endpoints
      const latestSermonForLive =
        block.type === 'tool_youtube_live'
          ? (() => {
              const list = Array.isArray(snapshot.sermons) ? snapshot.sermons : [];
              const picked = list.find((s: any) => s && !s.isShort && safeYoutubeId(s.videoId)) || list.find((s: any) => s && safeYoutubeId(s.videoId));
              if (!picked) return null;
              return {
                videoId: safeYoutubeId(picked.videoId),
                title: String(picked.title || ''),
                speaker: String(picked.speaker || ''),
                scripture: String(picked.scripture || ''),
                publishedAt: String(picked.publishedAt || ''),
                description: String(picked.description || '').slice(0, 260),
                thumbnailUrl: safeUrl(picked.thumbnailUrl),
              };
            })()
          : null;
      const liveBlockData =
        block.type === 'tool_youtube_live'
          ? (() => {
              const copy: Record<string, any> = { ...(block.data || {}) };
              delete copy.previewForceLive; // Studio-only preview flag must never force live on published sites
              return copy;
            })()
          : block.data || {};
      const extraCfg =
        block.type === 'tool_youtube_live'
          ? {
              ...liveBlockData,
              _heading: block.heading || '',
              _subheading: block.subheading || '',
              _eyebrow: block.eyebrow || '',
              _serviceTimes: snapshot.churchInfo?.serviceTimes || [],
              _youtubeUrl: snapshot.churchInfo?.youtubeChannelUrl || '',
              _basePrefix: basePrefix,
              _latestSermon: latestSermonForLive,
            }
          : block.type === 'tool_livestream_banner'
          ? {
              ...(block.data || {}),
              _heading: block.heading || '',
              _subheading: block.subheading || '',
              _eyebrow: block.eyebrow || '',
              _variant: block.variant || 'accent',
              _serviceTimes: snapshot.churchInfo?.serviceTimes || [],
              _youtubeUrl: snapshot.churchInfo?.youtubeChannelUrl || '',
              _basePrefix: basePrefix,
            }
          : block.type === 'tool_newsletter'
          ? {
              ...(block.data || {}),
              _heading: block.heading || '',
              _subheading: block.subheading || '',
              _eyebrow: block.eyebrow || '',
            }
          : block.type === 'tool_podcast'
          ? { ...(block.data || {}), _fallbackRss: snapshot.churchInfo?.socialLinks?.podcast || '' }
          : block.type === 'tool_pledge_campaign'
          ? { ...(block.data || {}), _basePrefix: basePrefix }
          : block.data || {};
      const showOuterHeading =
        block.type !== 'tool_livestream_banner' &&
        block.type !== 'tool_youtube_live' &&
        block.type !== 'tool_newsletter';
      const outerViewAllHref =
        (block.type === 'tool_events' || block.type === 'tool_registrations') &&
        typeof block.data?.viewAllHref === 'string' &&
        block.data.viewAllHref.trim()
          ? block.data.viewAllHref.trim()
          : '';
      const outerHeadingHtml = !showOuterHeading
        ? ''
        : outerViewAllHref
        ? `<div class="s-head-row"><div>${eyebrow}${heading}${sub}</div><a class="s-link-more" href="${escapeHtml(safeUrl(outerViewAllHref, basePrefix))}">View all &rarr;</a></div>`
        : `${eyebrow}${heading}${sub}`;
      const isAutoHideLive =
        block.type === 'tool_youtube_live' && (block.data?.offlineBehavior ?? 'hide') === 'hide';
      return `
        ${outerHeadingHtml}
        <div
          class="barnabas-live-tool"
          data-tool-type="${escapeHtml(block.type)}"
          data-church-id="${escapeHtml(snapshot.churchId)}"
          data-config="${escapeHtml(JSON.stringify(extraCfg))}"
        >
          ${isAutoHideLive ? '' : '<div class="s-card" style="text-align:center;color:var(--muted)">Loading live church data...</div>'}
        </div>`;
    }

    default:
      return `${eyebrow}${heading}${sub}`;
  }
}

function getMonogram(name: string): string {
  const words = String(name || 'C').trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) return `${words[0][0]}${words[1][0]}`.toUpperCase();
  return (words[0]?.slice(0, 2) || 'CH').toUpperCase();
}

function hasSsrDropdownOwnLandingHref(n: any): boolean {
  if (!n || !Array.isArray(n.children) || n.children.length === 0) return false;
  const href = String(n.href || '').trim();
  if (!href || href === '#') return false;
  return !n.children.some((c: any) => String(c?.href || '').trim() === href);
}

function renderSsrNavLinks(navItems: any[], pageSlug: string, basePrefix: string): string {
  const visibleItems = navItems.filter(
    n => Boolean(n?.href) || (Array.isArray(n?.children) && n.children.length > 0)
  );
  return visibleItems
    .map((n, idx) => {
      const hasChildren = Array.isArray(n.children) && n.children.length > 0;
      if (hasChildren) {
        const dropId = `drop_${String(n.id || 'nav').replace(/[^a-zA-Z0-9_-]/g, '')}`;
        const hasOwnLanding = hasSsrDropdownOwnLandingHref(n);
        const alignLeft = idx < Math.ceil(visibleItems.length / 2);
        const triggerHtml = hasOwnLanding
          ? `<span class="s-nav-drop-split"><a href="${escapeHtml(safeUrl(n.href, basePrefix))}"${!n.isExternal && pageSlug === n.href ? ' aria-current="page"' : ''}${n.isExternal ? ' target="_blank" rel="noopener noreferrer"' : ''}>${escapeHtml(n.label)}</a><button type="button" class="s-nav-drop-btn" aria-expanded="false" aria-controls="${escapeHtml(dropId)}" aria-label="Toggle ${escapeHtml(n.label)} menu" data-nav-drop-btn="${escapeHtml(dropId)}">&#9662;</button></span>`
          : `<button type="button" class="s-nav-drop-btn" aria-expanded="false" aria-controls="${escapeHtml(dropId)}" data-nav-drop-btn="${escapeHtml(dropId)}">${escapeHtml(n.label)} &#9662;</button>`;
        return `
          <div class="s-nav-drop" data-nav-drop>
            ${triggerHtml}
            <ul id="${escapeHtml(dropId)}" class="s-nav-drop-list${alignLeft ? ' is-left' : ''}" hidden>
              ${n.children
                .map(
                  (c: any) =>
                    `<li><a href="${escapeHtml(safeUrl(c.href, basePrefix))}"${!c.isExternal && pageSlug === c.href ? ' aria-current="page"' : ''}${c.isExternal ? ' target="_blank" rel="noopener noreferrer"' : ''}><span class="s-nav-drop-lbl">${escapeHtml(c.label)}</span>${c.description ? `<span class="s-nav-drop-desc">${escapeHtml(c.description)}</span>` : ''}</a></li>`
                )
                .join('')}
            </ul>
          </div>`;
      }
      return `<a href="${escapeHtml(safeUrl(n.href, basePrefix))}"${!n.isExternal && pageSlug === n.href ? ' aria-current="page"' : ''}${n.isExternal ? ' target="_blank" rel="noopener noreferrer"' : ''}>${escapeHtml(n.label)}</a>`;
    })
    .join('');
}

function renderSsrHeaderHtml(
  snapshot: any,
  page: any,
  t: Record<string, string>,
  navItems: any[],
  hasHomeNavItem: boolean,
  hasHeroFirst: boolean,
  basePrefix: string
): string {
  const hv = t.headerVariant;
  const addr = snapshot.churchInfo?.address || {};
  const cityState = [addr.city, addr.state].filter(Boolean).join(', ');
  const firstSvc = snapshot.churchInfo?.serviceTimes?.[0];
  const autoAnnText =
    [
      firstSvc ? [firstSvc.day, firstSvc.time].filter(Boolean).join(' · ') : '',
      cityState,
    ]
      .filter(Boolean)
      .join(' · ') ||
    snapshot.brand?.churchName ||
    '';
  const topBarEnabled = snapshot.headerTopBar?.enabled !== false;
  const customTopBarText =
    typeof snapshot.headerTopBar?.customText === 'string'
      ? snapshot.headerTopBar.customText.trim()
      : '';
  const annText = customTopBarText || autoAnnText;
  const showAnnBar = topBarEnabled && Boolean(annText);
  const churchName = snapshot.brand?.churchName || 'Our Church';
  const monogram = getMonogram(churchName);

  const regularLinks = navItems.filter(
    n => !n.isCta && (Boolean(n.href) || (Array.isArray(n.children) && n.children.length > 0))
  );
  const giveLink = snapshot.hideHeaderCta
    ? null
    : navItems.find(n => n.isCta) ||
      (snapshot.churchInfo?.givingUrl
        ? { id: 'give', label: 'Give', href: snapshot.churchInfo.givingUrl, isExternal: true, isCta: true }
        : null);
  const showCtaHeart = Boolean(
    giveLink && /\b(give|giving|donat|generos|tithe)/i.test(String(giveLink.label || ''))
  );

  const drawerHtml = `
    <nav id="s-mobile-drawer" aria-label="Mobile navigation" class="s-mobile-drawer${hv === 'transparent_overlay' ? ' is-forest' : hv === 'floating_pill' || hv === 'frosted_overlay_pill' ? ' is-light' : ''}" hidden>
      ${!hasHomeNavItem ? `<a href="${escapeHtml(safeUrl('/', basePrefix))}"${page.slug === '/' ? ' aria-current="page"' : ''}>Home</a>` : ''}
      ${regularLinks
        .map((n, nIdx) => {
          const hasChildren = Array.isArray(n.children) && n.children.length > 0;
          if (hasChildren) {
            const subId = `mobsub_${String(n.id || nIdx).replace(/[^a-zA-Z0-9_-]/g, '')}`;
            const hasOwnLanding = hasSsrDropdownOwnLandingHref(n);
            const isChildActive = n.children.some((c: any) => !c.isExternal && page.slug === c.href);
            const isSelfActive = hasOwnLanding && !n.isExternal && page.slug === n.href;
            const expanded = isChildActive || isSelfActive;
            const triggerRow = hasOwnLanding
              ? `<div class="s-mobile-group-row">
                  <a href="${escapeHtml(safeUrl(n.href, basePrefix))}"${isSelfActive ? ' aria-current="page"' : ''}${n.isExternal ? ' target="_blank" rel="noopener noreferrer"' : ''} style="flex:1">${escapeHtml(n.label)}</a>
                  <button type="button" class="s-mobile-sub-toggle" aria-expanded="${expanded ? 'true' : 'false'}" aria-controls="${escapeHtml(subId)}" aria-label="Toggle ${escapeHtml(n.label)} submenu" data-mobile-sub-btn="${escapeHtml(subId)}"><span class="s-mobile-chev" aria-hidden="true">&#9662;</span></button>
                </div>`
              : `<button type="button" class="s-mobile-sub-toggle is-full" aria-expanded="${expanded ? 'true' : 'false'}" aria-controls="${escapeHtml(subId)}" data-mobile-sub-btn="${escapeHtml(subId)}"><span>${escapeHtml(n.label)}</span><span class="s-mobile-chev" aria-hidden="true">&#9662;</span></button>`;
            return `
              <div class="s-mobile-group">
                ${triggerRow}
                <div id="${escapeHtml(subId)}" class="s-mobile-sub"${expanded ? '' : ' hidden'}>
                  ${n.children
                    .map(
                      (c: any) =>
                        `<a href="${escapeHtml(safeUrl(c.href, basePrefix))}"${!c.isExternal && page.slug === c.href ? ' aria-current="page"' : ''}${c.isExternal ? ' target="_blank" rel="noopener noreferrer"' : ''}><span style="display:block">${escapeHtml(c.label)}</span>${c.description ? `<span class="s-mobile-desc">${escapeHtml(c.description)}</span>` : ''}</a>`
                    )
                    .join('')}
                </div>
              </div>`;
          }
          return `<a href="${escapeHtml(safeUrl(n.href, basePrefix))}"${!n.isExternal && page.slug === n.href ? ' aria-current="page"' : ''}${n.isExternal ? ' target="_blank" rel="noopener noreferrer"' : ''}>${escapeHtml(n.label)}</a>`;
        })
        .join('')}
      ${giveLink ? `<a href="${escapeHtml(safeUrl(giveLink.href, basePrefix))}"${giveLink.isExternal ? ' target="_blank" rel="noopener noreferrer"' : ''} class="s-mobile-cta">${showCtaHeart ? '&#9829; ' : ''}${escapeHtml(giveLink.label)}</a>` : ''}
    </nav>`;

  const brandMark = snapshot.brand?.logoUrl
    ? `<img src="${escapeHtml(safeUrl(snapshot.brand.logoUrl))}" alt="${escapeHtml(churchName)}" />`
    : `<span class="s-mono" style="${hv === 'solid_brand' ? 'background:rgba(255,255,255,.2);color:var(--header-fg)' : hv === 'cream_editorial' ? 'background:var(--accent);color:var(--accent-fg)' : ''}">${escapeHtml(monogram)}</span><span class="s-logo-name">${escapeHtml(churchName)}</span>`;

  const giveBtnAttr = giveLink
    ? `href="${escapeHtml(safeUrl(giveLink.href, basePrefix))}"${giveLink.isExternal ? ' target="_blank" rel="noopener noreferrer"' : ''}`
    : '';

  // 1. Foothills: Transparent Overlay Header Over Full-Bleed Hero (Solid Forest Fallback on Subpages)
  if (hv === 'transparent_overlay') {
    const overCls = hasHeroFirst ? ' is-overlay-transparent' : ' is-solid-forest';
    const logoHtml = snapshot.brand?.logoUrl
      ? `<img src="${escapeHtml(safeUrl(snapshot.brand.logoUrl))}" alt="${escapeHtml(churchName)}" />`
      : `<span class="s-logo-name" style="font-family:var(--font-h);font-size:1.35rem;font-weight:600;letter-spacing:.03em;color:#fff">${escapeHtml(churchName)}</span>`;
    return `
      <header class="s-header${overCls}">
        <div class="s-wrap s-header-in" style="min-height:74px">
          <a class="s-logo" href="${escapeHtml(safeUrl('/', basePrefix))}">${logoHtml}</a>
          <nav class="s-nav s-nav-upper" aria-label="Primary">${renderSsrNavLinks(regularLinks, page.slug, basePrefix)}</nav>
          <div class="s-hdr-actions">
            ${giveLink ? `<a class="s-hdr-give-outline" ${giveBtnAttr}>${escapeHtml(giveLink.label)}</a>` : ''}
            <button type="button" class="s-menu-btn" aria-expanded="false" aria-controls="s-mobile-drawer" id="s-menu-btn"><span aria-hidden="true">&#9776;</span> Menu</button>
          </div>
        </div>
        ${drawerHtml}
      </header>`;
  }

  // 2. Commons: Frosted Glass Pill Navbar Floating Over Hero (Solid Frosted White Pill on Subpages)
  if (hv === 'frosted_overlay_pill') {
    const pillCls = hasHeroFirst ? ' is-frosted-overlay' : ' is-floating';
    return `
      <header class="s-header${pillCls}">
        <div class="s-wrap s-header-in">
          <a class="s-logo" href="${escapeHtml(safeUrl('/', basePrefix))}">${brandMark}</a>
          <nav class="s-nav s-nav-upper" aria-label="Primary">${renderSsrNavLinks(regularLinks, page.slug, basePrefix)}</nav>
          <div class="s-hdr-actions">
            ${giveLink ? `<a class="s-hdr-give" ${giveBtnAttr}>${showCtaHeart ? '&#9829; ' : ''}${escapeHtml(giveLink.label)}</a>` : ''}
            <button type="button" class="s-menu-btn" aria-expanded="false" aria-controls="s-mobile-drawer" id="s-menu-btn"><span aria-hidden="true">&#9776;</span> Menu</button>
          </div>
        </div>
        ${drawerHtml}
      </header>`;
  }

  // 3. Parish: Warm Cream Header with Refined Serif 2-Line Church Mark & Terracotta Pill Give
  if (hv === 'parish_cream') {
    const parishLogo = snapshot.brand?.logoUrl
      ? `<img src="${escapeHtml(safeUrl(snapshot.brand.logoUrl))}" alt="${escapeHtml(churchName)}" />`
      : `<span class="s-mono-ring">${escapeHtml(monogram)}</span><span class="s-logo-stack"><strong style="font-family:var(--font-accent);font-weight:600;font-size:1.1rem">${escapeHtml(churchName)}</strong>${cityState ? `<small>${escapeHtml(cityState)}</small>` : ''}</span>`;
    return `
      <header class="s-header" style="border-bottom:1px solid var(--border)">
        <div class="s-wrap s-header-in" style="min-height:72px">
          <a class="s-logo" href="${escapeHtml(safeUrl('/', basePrefix))}">${parishLogo}</a>
          <nav class="s-nav" aria-label="Primary">${renderSsrNavLinks(regularLinks, page.slug, basePrefix)}</nav>
          <div class="s-hdr-actions">
            ${giveLink ? `<a class="s-hdr-give" ${giveBtnAttr}>${showCtaHeart ? '&#9829; ' : ''}${escapeHtml(giveLink.label)}</a>` : ''}
            <button type="button" class="s-menu-btn" aria-expanded="false" aria-controls="s-mobile-drawer" id="s-menu-btn"><span aria-hidden="true">&#9776;</span> Menu</button>
          </div>
        </div>
        ${drawerHtml}
      </header>`;
  }

  // 3b. Meridian: Crisp White Lavon-Style Header with Sharp Warm-Gradient CTA
  if (hv === 'meridian_sharp') {
    const merLogo = snapshot.brand?.logoUrl
      ? `<img src="${escapeHtml(safeUrl(snapshot.brand.logoUrl))}" alt="${escapeHtml(churchName)}" style="height:40px;max-width:190px;object-fit:contain" />`
      : `<span style="width:36px;height:36px;display:inline-flex;align-items:center;justify-content:center;font-family:var(--font-h);font-size:.9rem;font-weight:800;text-transform:uppercase;color:var(--primary-fg);background:linear-gradient(250deg,var(--primary) 0%,color-mix(in srgb,var(--primary) 55%,#C6426C) 100%);flex-shrink:0">${escapeHtml(monogram)}</span><span class="s-logo-name" style="font-family:var(--font-h);font-weight:800;font-size:1.45rem;letter-spacing:.04em;text-transform:uppercase;line-height:1">${escapeHtml(churchName)}</span>`;
    return `
      <header class="s-header" style="background:var(--surface);color:var(--header-fg);border-bottom:1px solid color-mix(in srgb,var(--border) 65%,transparent)">
        <div class="s-header-in" style="width:100%;padding:12px clamp(16px,3vw,40px);min-height:80px">
          <a class="s-logo" href="${escapeHtml(safeUrl('/', basePrefix))}">${merLogo}</a>
          <nav class="s-nav" aria-label="Primary">${renderSsrNavLinks(regularLinks, page.slug, basePrefix)}</nav>
          <div class="s-hdr-actions">
            ${
              giveLink
                ? `<a class="s-hdr-give" style="background:linear-gradient(250deg,var(--primary) 0%,color-mix(in srgb,var(--primary) 55%,#C6426C) 100%);color:#fff;border-radius:0;padding:10px 20px;letter-spacing:.1em;text-transform:uppercase" ${giveBtnAttr}>${escapeHtml(giveLink.label)}</a>`
                : ''
            }
            <button type="button" class="s-menu-btn" aria-expanded="false" aria-controls="s-mobile-drawer" id="s-menu-btn"><span aria-hidden="true">&#9776;</span> Menu</button>
          </div>
        </div>
        ${drawerHtml}
      </header>`;
  }

  // 4. Cathedral: 3-Tier Split Nav Flanking Center Monogram
  if (hv === 'three_tier_split') {
    const mid = Math.ceil(regularLinks.length / 2);
    const leftLinks = regularLinks.slice(0, mid);
    const rightLinks = regularLinks.slice(mid);
    const centerMark = snapshot.brand?.logoUrl
      ? `<img src="${escapeHtml(safeUrl(snapshot.brand.logoUrl))}" alt="${escapeHtml(churchName)}" style="height:36px" />`
      : `<span class="s-mono-ring" style="width:40px;height:40px;font-family:var(--font-h)">${escapeHtml(monogram)}</span><span class="s-cathedral-mob-name">${escapeHtml(churchName)}</span>`;
    return `
      ${showAnnBar ? `<div class="s-ann-bar">${escapeHtml(annText)}</div>` : ''}
      <header class="s-header" style="border-bottom:1px solid var(--border)">
        <div class="s-wrap s-cathedral-in">
          <nav class="s-nav" aria-label="Primary left">${renderSsrNavLinks(leftLinks, page.slug, basePrefix)}</nav>
          <a class="s-logo s-cathedral-logo" href="${escapeHtml(safeUrl('/', basePrefix))}">${centerMark}</a>
          <div class="s-hdr-actions" style="justify-content:flex-end">
            <nav class="s-nav" aria-label="Primary right">${renderSsrNavLinks(rightLinks, page.slug, basePrefix)}</nav>
            ${giveLink ? `<a class="s-hdr-give" style="border-radius:2px" ${giveBtnAttr}>${escapeHtml(giveLink.label)}</a>` : ''}
            <button type="button" class="s-menu-btn" aria-expanded="false" aria-controls="s-mobile-drawer" id="s-menu-btn"><span aria-hidden="true">&#9776;</span> Menu</button>
          </div>
        </div>
        ${drawerHtml}
      </header>`;
  }

  // 5. Monolith: Pure White Swiss Nav + Flush-Right 0px Give Block
  if (hv === 'swiss_flush') {
    return `
      ${showAnnBar ? `<div class="s-ann-bar">${escapeHtml(annText)}</div>` : ''}
      <header class="s-header" style="border-bottom:1px solid var(--border)">
        <div style="display:flex;align-items:stretch;justify-content:space-between">
          <div class="s-wrap s-header-in" style="flex:1;min-height:66px">
            <a class="s-logo" href="${escapeHtml(safeUrl('/', basePrefix))}">${brandMark}</a>
            <nav class="s-nav s-nav-upper" aria-label="Primary">${renderSsrNavLinks(regularLinks, page.slug, basePrefix)}</nav>
            <button type="button" class="s-menu-btn" aria-expanded="false" aria-controls="s-mobile-drawer" id="s-menu-btn"><span aria-hidden="true">&#9776;</span> Menu</button>
          </div>
          ${giveLink ? `<a class="s-hdr-give-flush" ${giveBtnAttr}>${escapeHtml(giveLink.label)} &rarr;</a>` : ''}
        </div>
        ${drawerHtml}
      </header>`;
  }

  // 6. All Remaining Variants (Bento floating pill, Northshore, Citylight, Beacon, Cornerstone, Revival, Table, Editorial, Meadow, Stillwater)
  const isFloating = hv === 'floating_pill';
  const isStacked = hv === 'stacked_parchment';
  const isDarkNav = hv === 'dark_full';
  const isSolidBrand = hv === 'solid_brand';
  const isCitylight = hv === 'cream_editorial';
  const logoInner =
    isStacked && !snapshot.brand?.logoUrl
      ? `<span class="s-mono">${escapeHtml(monogram)}</span><span class="s-logo-stack"><strong>${escapeHtml(churchName)}</strong>${cityState ? `<small>${escapeHtml(cityState)}</small>` : ''}</span>`
      : brandMark;

  return `
    ${t.annPos === 'top' && showAnnBar ? `<div class="s-ann-bar">${escapeHtml(annText)}</div>` : ''}
    <header class="s-header${isFloating ? ' is-floating' : ''}"${!isFloating && !isDarkNav && !isSolidBrand ? ' style="border-bottom:1px solid var(--border)"' : ''}>
      <div class="s-wrap s-header-in">
        <a class="s-logo" href="${escapeHtml(safeUrl('/', basePrefix))}">${logoInner}</a>
        <nav class="s-nav${isDarkNav ? ' s-nav-upper' : ''}" aria-label="Primary">${renderSsrNavLinks(regularLinks, page.slug, basePrefix)}</nav>
        <div class="s-hdr-actions">
          ${
            giveLink
              ? `<a class="s-hdr-give" style="${isSolidBrand ? 'background:rgba(255,255,255,.16);color:#fff;border:1px solid rgba(255,255,255,.32)' : ''}" ${giveBtnAttr}>${!isCitylight && showCtaHeart ? '&#9829; ' : ''}${escapeHtml(giveLink.label)}</a>`
              : ''
          }
          <button type="button" class="s-menu-btn" aria-expanded="false" aria-controls="s-mobile-drawer" id="s-menu-btn"><span aria-hidden="true">&#9776;</span> Menu</button>
        </div>
      </div>
      ${drawerHtml}
    </header>
    ${t.annPos === 'below_nav' && showAnnBar ? `<div class="s-ann-bar">${escapeHtml(annText)}</div>` : ''}`;
}

function renderSiteHtml(snapshot: any, page: any, hostname: string, basePrefix = ''): string {
  const t = resolveSsrTheme(snapshot.themeId);
  const c = resolveSsrThemeColors(snapshot.themeId, snapshot.brand);

  const title = page.title || snapshot.seo?.defaultTitle || snapshot.brand?.churchName || 'Church Website';
  const description = page.metaDescription || snapshot.seo?.defaultDescription || '';
  const canonical = `https://${hostname}${page.slug === '/' ? '' : page.slug}`;
  const ogImage = snapshot.seo?.ogImageUrl || '';
  const addr = snapshot.churchInfo?.address || {};

  // JSON-LD Church Structured Data for Google Local & AI Search
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Church',
    name: snapshot.brand?.churchName,
    url: `https://${hostname}`,
    telephone: snapshot.churchInfo?.phone || undefined,
    image: ogImage || snapshot.brand?.logoUrl || undefined,
    address: addr.street
      ? {
          '@type': 'PostalAddress',
          streetAddress: addr.street,
          addressLocality: addr.city,
          addressRegion: addr.state,
          postalCode: addr.zip,
          addressCountry: addr.country || 'US',
        }
      : undefined,
    sameAs: Object.values(snapshot.churchInfo?.socialLinks || {}).filter(Boolean),
  };

  const navItems: any[] = Array.isArray(snapshot.navigation) ? snapshot.navigation : [];
  const hasHomeNavItem = navItems.some(n => !n.isExternal && !n.isCta && n.href === '/');
  const blocks: any[] = Array.isArray(page.blocks) ? page.blocks.filter((b: any) => b.visible !== false) : [];
  const hasHeroFirst = blocks[0]?.type === 'hero';
  const hasChurchCenterGivingModal = blocks.some(
    (b: any) =>
      b.type === 'tool_giving' &&
      Boolean(b.data?.openInModal) &&
      /churchcenter\.com/i.test(String(b.data?.givingUrl || snapshot.churchInfo?.givingUrl || ''))
  );
  const isFullBleedHeroTheme = t.fullBleedHero === '1';
  const isDarkSermonBandTheme = t.darkSermonBand === '1';
  const hasVerticalSectionRails = t.verticalSectionRails === '1';

  const faviconUrl = snapshot.brand?.faviconUrl ? safeUrl(snapshot.brand.faviconUrl) : '';
  const safeCssFont = (raw?: string, fallback?: string) => {
    const clean = typeof raw === 'string' ? raw.replace(/[;{}<>]/g, '').trim() : '';
    return clean || fallback || 'system-ui, sans-serif';
  };
  const resolvedHeadingFont = safeCssFont(snapshot.brand?.headingFont, t.headingFont);
  const resolvedBodyFont = safeCssFont(snapshot.brand?.bodyFont, t.bodyFont);
  const resolvedAccentFont = safeCssFont(t.accentFont, resolvedHeadingFont);

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
  <title>${escapeHtml(title)}</title>
  <meta name="description" content="${escapeHtml(description)}" />
  <link rel="canonical" href="${escapeHtml(canonical)}" />
  ${faviconUrl && faviconUrl !== '#' ? `<link rel="icon" href="${escapeHtml(faviconUrl)}" />` : ''}
  <meta property="og:type" content="website" />
  <meta property="og:title" content="${escapeHtml(title)}" />
  <meta property="og:description" content="${escapeHtml(description)}" />
  <meta property="og:url" content="${escapeHtml(canonical)}" />
  ${ogImage ? `<meta property="og:image" content="${escapeHtml(ogImage)}" />` : ''}
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?${t.fontsQuery}&display=swap" />
  <script type="application/ld+json">${JSON.stringify(jsonLd)}</script>
  <style>
    :root {
      --bg:${c.bg}; --surface:${c.surface}; --surface-alt:${c.surfaceAlt}; --border:${c.border};
      --text:${c.text}; --muted:${c.muted}; --primary:${c.primary}; --primary-fg:${c.primaryFg};
      --accent:${c.accent}; --accent-fg:${c.accentFg};
      --ann-bg:${c.annBg}; --ann-fg:${c.annFg};
      --header-bg:${c.headerBg}; --header-fg:${c.headerFg};
      --footer-bg:${c.footerBg}; --footer-fg:${c.footerFg};
      --font-h:${resolvedHeadingFont}; --font-b:${resolvedBodyFont}; --font-accent:${resolvedAccentFont};
      --h-transform:${t.headingTransform}; --r-card:${c.rCard}; --r-btn:${c.rBtn};
      --target-size:24px;
    }
    @media (pointer:coarse){:root{--target-size:44px}}
    html{scroll-padding-top:84px;scroll-padding-bottom:calc(5rem + env(safe-area-inset-bottom,0px))}
    .s-shell{position:relative}
    .s-ann-bar{background:var(--ann-bg);color:var(--ann-fg);padding:7px 20px;font-size:.72rem;font-weight:700;letter-spacing:.12em;text-transform:uppercase;text-align:center}
    .s-header.is-floating{background:transparent;border-bottom:0;padding:12px 20px 4px}
    .s-header.is-floating .s-header-in{background:var(--surface);backdrop-filter:blur(10px);border:1px solid var(--border);border-radius:999px;padding:6px 24px;min-height:60px;box-shadow:0 8px 28px rgba(15,23,42,.08);color:var(--text)}
    .s-header.is-frosted-overlay{position:absolute;top:0;left:0;right:0;z-index:30;background:transparent;border-bottom:0;padding:16px 20px 4px}
    .s-header.is-frosted-overlay .s-header-in{background:rgba(15,23,30,.38);backdrop-filter:blur(12px);border:1px solid rgba(255,255,255,.28);border-radius:999px;padding:6px 24px;min-height:60px;box-shadow:0 12px 32px rgba(0,0,0,.22);color:#fff}
    .s-header.is-overlay-transparent{position:absolute;top:0;left:0;right:0;z-index:30;background:linear-gradient(to bottom,rgba(20,27,22,.72),rgba(20,27,22,0));border-bottom:0;color:#fff}
    .s-header.is-solid-forest{background:var(--footer-bg);color:var(--footer-fg);border-bottom:1px solid rgba(255,255,255,.12)}
    .s-mono{width:34px;height:34px;border-radius:999px;background:var(--primary);color:var(--primary-fg);display:inline-flex;align-items:center;justify-content:center;font-size:.76rem;font-weight:800;flex-shrink:0}
    .s-mono-ring{width:36px;height:36px;border-radius:999px;border:1.5px solid var(--primary);color:var(--primary);display:inline-flex;align-items:center;justify-content:center;font-size:.76rem;font-weight:700;flex-shrink:0}
    .s-logo-stack{display:flex;flex-direction:column;line-height:1.15;min-width:0}
    .s-logo-stack strong,.s-logo-stack small,.s-logo-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .s-logo-stack small{font-size:.64rem;font-weight:700;letter-spacing:.16em;text-transform:uppercase;opacity:.62;font-family:var(--font-b)}
    .s-cathedral-logo{justify-content:center}
    .s-cathedral-mob-name{display:none;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-family:var(--font-h);font-weight:700;font-size:1.05rem}
    .s-hdr-actions{display:flex;align-items:center;gap:12px;flex-shrink:0}
    .s-hdr-give{display:inline-flex;align-items:center;gap:6px;padding:8px 18px;border-radius:var(--r-btn);background:var(--primary);color:var(--primary-fg);font-size:.78rem;font-weight:700;text-decoration:none;white-space:nowrap}
    .s-hdr-give:hover{opacity:.9}
    .s-hdr-give-outline{display:inline-flex;align-items:center;gap:6px;padding:8px 18px;border-radius:var(--r-btn);border:1px solid rgba(255,255,255,.8);color:#fff;font-size:.72rem;font-weight:700;letter-spacing:.14em;text-transform:uppercase;text-decoration:none;white-space:nowrap}
    .s-hdr-give-outline:hover{background:#fff;color:var(--footer-bg)}
    .s-hdr-give-flush{display:inline-flex;align-items:center;gap:8px;padding:0 26px;background:var(--primary);color:var(--primary-fg);font-size:.76rem;font-weight:800;letter-spacing:.12em;text-transform:uppercase;text-decoration:none;white-space:nowrap}
    .s-nav-upper a,.s-nav-upper .s-nav-drop-btn{font-size:.78rem;letter-spacing:.1em;text-transform:uppercase}
    .s-cathedral-in{display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:16px;min-height:72px;padding-block:8px}
    .s-mobile-drawer.is-forest{background:var(--footer-bg);color:var(--footer-fg);border-top-color:rgba(255,255,255,.14)}
    .s-mobile-drawer.is-light{background:var(--surface);color:var(--text);border-top-color:var(--border);border-radius:16px;margin-top:8px;box-shadow:0 16px 40px rgba(0,0,0,.18)}
    .s-sec-fullbleed{padding:0}
    .s-ns-stamp{width:92px;height:92px;border-radius:999px;background:var(--primary);color:var(--primary-fg);text-decoration:none;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;font-size:.64rem;font-weight:800;letter-spacing:.14em;text-transform:uppercase;line-height:1.25;box-shadow:0 14px 32px rgba(0,0,0,.3);flex-shrink:0}
    .s-ns-qcard{min-height:168px;padding:24px;border-radius:var(--r-card);background:var(--footer-bg);color:#fff;text-decoration:none;display:flex;flex-direction:column;justify-content:flex-end;box-shadow:0 6px 20px rgba(0,0,0,.08)}
    .s-cl-grid{display:grid;grid-template-columns:1.05fr .95fr;gap:44px;align-items:center;padding-top:44px;padding-bottom:56px}
    .s-cl-stage{position:relative;max-width:420px;margin:0 auto;padding:0 0 32px 24px}
    .s-cl-arch{width:100%;aspect-ratio:4/5;max-height:460px;border-radius:999px 999px 28px 28px;overflow:hidden;border:4px solid #fff;box-shadow:0 24px 52px rgba(0,0,0,.18);background:linear-gradient(160deg,var(--footer-bg),color-mix(in srgb,var(--footer-bg) 72%,#ffffff))}
    .s-cl-arch img{width:100%;height:100%;object-fit:cover;display:block}
    .s-cl-sun{position:absolute;top:-6px;right:12px;width:54px;height:54px;border-radius:999px;background:var(--accent);color:var(--accent-fg);display:flex;align-items:center;justify-content:center;font-size:1.3rem;font-weight:900;box-shadow:0 10px 24px rgba(0,0,0,.16)}
    .s-cl-pol{position:absolute;left:0;bottom:0;width:168px;background:#fff;padding:8px 8px 14px;box-shadow:0 20px 44px rgba(0,0,0,.24);transform:rotate(-3deg);border:1px solid rgba(0,0,0,.06)}
    .s-cl-pol img{width:100%;aspect-ratio:4/3;object-fit:cover;display:block}
    .s-cl-pol div{text-align:center;font-family:var(--font-accent);font-style:italic;font-size:.92rem;color:#0f172a;margin-top:6px}
    .s-cl-bar{display:grid;grid-template-columns:repeat(3,1fr);gap:24px;padding-top:28px;padding-bottom:28px}
    .s-cl-bar-div{border-left:1px solid rgba(255,255,255,.15);padding-left:24px}
    .s-stm-backdrop{position:relative;overflow:hidden;border-radius:var(--r-card);border:1px solid var(--border);box-shadow:0 12px 32px rgba(0,0,0,.08)}
    .s-stm-backdrop-map{position:absolute;inset:0;z-index:0}
    .s-stm-backdrop-inner{position:relative;z-index:2;padding:32px;display:flex;align-items:center;justify-content:flex-start;pointer-events:none}
    .s-stm-backdrop-inner.is-right{justify-content:flex-end}
    .s-stm-float-card{width:100%;max-width:440px;pointer-events:auto;box-shadow:0 24px 52px rgba(0,0,0,.22)}
    .s-stm-strip{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:16px}
    .s-stm-dark{display:grid;grid-template-columns:1fr 1fr;background:var(--footer-bg);color:var(--footer-fg);border-radius:var(--r-card);overflow:hidden;box-shadow:0 20px 48px rgba(0,0,0,.18)}
    .s-stm-dark.is-single{grid-template-columns:1fr}
    .s-stm-ed{display:grid;grid-template-columns:1.35fr 1fr;gap:40px;align-items:stretch}
    .s-stm-ed.is-rev{grid-template-columns:1fr 1.35fr}
    .s-stm-ed.is-single{grid-template-columns:1fr}
    .s-stm-ed-row{padding:16px 0;border-bottom:1px solid var(--border);display:grid;grid-template-columns:1fr 1.2fr 1.6fr;gap:12px;align-items:baseline}
    .s-stm-bento{display:grid;grid-template-columns:1fr 1.4fr;gap:18px;align-items:stretch}
    .s-stm-bento.is-nomap{grid-template-columns:1fr 1fr}
    .s-give-split{display:grid;grid-template-columns:minmax(0,7fr) minmax(0,5fr);gap:44px;align-items:center}
    .s-give-split.is-rev{grid-template-columns:minmax(0,5fr) minmax(0,7fr)}
    .s-give-ways{display:grid;gap:22px}
    .s-give-ways.is-1{max-width:580px;margin:0 auto;grid-template-columns:1fr}
    .s-give-ways.is-2{grid-template-columns:repeat(2,minmax(0,1fr))}
    .s-give-ways.is-3{grid-template-columns:repeat(3,minmax(0,1fr))}
    .s-give-ways.is-4{grid-template-columns:repeat(4,minmax(0,1fr))}
    .s-give-dark{position:relative;overflow:hidden;border-radius:var(--r-card);background:var(--footer-bg);color:var(--footer-fg);padding:52px;box-shadow:0 20px 48px rgba(0,0,0,.18)}
    .s-give-dark-grid{display:grid;grid-template-columns:minmax(0,7fr) minmax(0,5fr);gap:40px;align-items:center}
    .s-give-dark-grid.is-rev{grid-template-columns:minmax(0,5fr) minmax(0,7fr)}
    .s-give-glass{padding:30px;border-radius:calc(var(--r-card) * 0.85);border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.07);backdrop-filter:blur(10px)}
    .s-give-ed{display:grid;grid-template-columns:minmax(0,7fr) minmax(0,5fr);gap:44px;align-items:start}
    .s-give-ed.is-rev{grid-template-columns:minmax(0,5fr) minmax(0,7fr)}
    .s-give-ed-side{border-left:1px solid var(--give-rule,var(--border));padding-left:38px;display:flex;flex-direction:column;justify-content:space-between;gap:24px}
    .s-give-ed-side.is-rev{border-left:0;padding-left:0;border-right:1px solid var(--give-rule,var(--border));padding-right:38px}
    .s-give-ed-row{padding:12px 0;border-top:1px solid var(--give-rule,var(--border));display:flex;align-items:baseline;justify-content:space-between;gap:16px}
    .s-give-bento{display:grid;grid-template-columns:minmax(0,7fr) minmax(0,5fr);gap:20px;align-items:stretch}
    .s-give-bento.is-rev{grid-template-columns:minmax(0,5fr) minmax(0,7fr)}
    .s-give-icon{width:44px;height:44px;border-radius:12px;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0}
    .s-give-trust{display:flex;flex-wrap:wrap;gap:10px 20px;font-size:.78rem;font-weight:600}
    @media (max-width:860px){.s-cl-grid,.s-cl-bar,.s-stm-dark,.s-stm-ed,.s-stm-ed.is-rev,.s-stm-bento,.s-stm-bento.is-nomap,.s-stm-ed-row,.s-give-split,.s-give-split.is-rev,.s-give-dark-grid,.s-give-dark-grid.is-rev,.s-give-ed,.s-give-ed.is-rev,.s-give-bento,.s-give-bento.is-rev,.s-give-ways.is-2,.s-give-ways.is-3{grid-template-columns:1fr}.s-give-ed-side,.s-give-ed-side.is-rev{border-left:0;border-right:0;padding-left:0;padding-right:0;border-top:1px solid var(--give-rule,var(--border));padding-top:24px}.s-stm-backdrop-map{position:relative;height:280px}.s-stm-backdrop-inner{padding:0;min-height:auto !important;display:block}.s-stm-float-card{max-width:none;border:0;border-radius:0;box-shadow:none}.s-cl-bar-div{border-left:0;padding-left:0;border-top:1px solid rgba(255,255,255,.15);padding-top:18px}.s-cathedral-in{grid-template-columns:minmax(0,1fr) auto}.s-cathedral-logo{justify-content:flex-start}.s-cathedral-mob-name{display:inline}.s-nav{display:none}.s-menu-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px}.s-hdr-give-flush,.s-hdr-give-outline{display:none}}
    .s-hero-ed-grid{display:grid;grid-template-columns:1fr 2fr;gap:32px;padding:24px 0 32px;border-bottom:1px solid var(--border)}
    .s-hero-ed-side{border-right:1px solid var(--border);padding-right:24px}
    .s-hero-wide-img{width:100%;aspect-ratio:21/9;min-height:240px;object-fit:cover;display:block;margin-top:24px}
    .s-polaroid-stage{background:var(--primary);border-radius:var(--r-card);min-height:360px;position:relative;padding:28px;display:flex;align-items:center;justify-content:center}
    .s-polaroid{position:absolute;background:#fff;padding:8px 8px 26px;box-shadow:0 18px 40px rgba(0,0,0,.28);width:54%}
    .s-polaroid img{width:100%;aspect-ratio:4/3;object-fit:cover;display:block}
    .s-pol-1{left:8%;top:12%;transform:rotate(-6deg)}
    .s-pol-2{right:8%;top:6%;transform:rotate(6deg)}
    .s-pol-3{left:22%;bottom:8%;transform:rotate(-2deg);z-index:2}
    .s-bento-hero{display:grid;grid-template-columns:1.4fr 1fr;gap:18px;align-items:stretch}
    .s-swiss-split{display:grid;grid-template-columns:1fr 1.4fr;border-top:1px solid var(--border);border-bottom:1px solid var(--border)}
    @media (max-width:860px){.s-hero-ed-grid,.s-bento-hero,.s-swiss-split{grid-template-columns:1fr}.s-hero-ed-side{border-right:0;padding-right:0;border-bottom:1px solid var(--border);padding-bottom:18px}}
    *{box-sizing:border-box}
    body{margin:0;background:var(--bg);color:var(--text);font-family:var(--font-b);line-height:1.6;overflow-wrap:break-word}
    :where(a,code){overflow-wrap:anywhere}
    h1,h2,h3,.s-h1,.s-h2,.s-h3{text-wrap:balance}
    p,li{text-wrap:pretty}
    img,video{max-inline-size:100%}
    .s-wrap{max-width:1160px;margin:0 auto;padding:0 20px}
    .s-wrap-full{width:100%;padding:0 20px}
    .s-custom-html img,.s-custom-html iframe,.s-custom-html video{max-width:100%}
    .s-header{position:sticky;top:0;z-index:30;background:var(--header-bg);color:var(--header-fg);border-bottom:1px solid rgba(255,255,255,.12)}
    .s-header-in{display:flex;align-items:center;justify-content:space-between;min-height:68px;padding-block:8px;gap:12px}
    .s-logo{color:inherit;text-decoration:none;font-family:var(--font-h);font-weight:700;font-size:1.25rem;display:flex;align-items:center;gap:10px;min-width:0;overflow:hidden;overflow-wrap:normal}
    .s-logo img{height:40px;max-width:160px;object-fit:contain;flex-shrink:0}
    .s-nav{display:flex;align-items:center;gap:22px;flex-wrap:wrap}
    .s-nav a{color:inherit;text-decoration:none;font-size:.9rem;font-weight:600;opacity:.92;white-space:nowrap;overflow-wrap:normal}
    .s-nav a:hover{opacity:1}
    .s-sec{padding:64px 0}
    .s-sec-compact{padding:24px 0}
    .s-sec-alt{background:var(--surface-alt)}
    .s-sec-hero{padding:24px 0}
    .s-blinks-wrap{container:blinks / inline-size;margin:0 auto;width:100%;display:flex;flex-direction:column;gap:16px}
    .s-blinks-body{margin-top:8px;display:flex;flex-direction:column;gap:10px;color:var(--sec-muted,var(--muted));font-size:.96rem;line-height:1.6;overflow-wrap:break-word;text-wrap:pretty}
    .s-blinks-body p{margin:0;white-space:pre-line}
    .s-blinks-stack{display:grid;grid-template-columns:1fr;gap:10px}
    .s-blinks-grid2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
    .s-blinks-inline{display:flex;flex-wrap:wrap;gap:10px}
    .s-blinks-btn{display:flex;width:100%;align-items:center;gap:12px;border-radius:var(--r-btn);font-weight:700;text-decoration:none;transition:opacity .15s,transform .12s;min-width:0;overflow-wrap:break-word;box-sizing:border-box}
    .s-blinks-btn.is-inline{display:inline-flex;width:auto}
    .s-blinks-btn.is-sm{min-block-size:44px;padding:10px 16px;font-size:.88rem}
    .s-blinks-btn.is-md{min-block-size:52px;padding:12px 20px;font-size:.92rem}
    .s-blinks-btn.is-lg{min-block-size:60px;padding:16px 22px;font-size:1rem}
    .s-blinks-btn:hover{opacity:.9}
    .s-blinks-btn:active{transform:scale(.99)}
    .s-blinks-btn:focus-visible{outline:2px solid var(--primary);outline-offset:2px}
    .s-blinks-btn-in{display:flex;align-items:center;gap:10px;min-width:0}
    .s-blinks-btn-in.is-split{flex:1}
    .s-blinks-btn-in.is-grid-center{flex-direction:column;gap:4px;text-align:center;width:100%}
    .s-blinks-ico{flex-shrink:0;font-size:1.15rem;line-height:1}
    .s-blinks-lbl-wrap{min-width:0}
    .s-blinks-lbl{display:block;line-height:1.3}
    .s-blinks-sub{display:block;font-size:.76rem;font-weight:400;opacity:.8;line-height:1.35;margin-top:2px}
    .s-blinks-arrow{flex-shrink:0;opacity:.75;font-size:.95rem}
    @container blinks (inline-size < 280px){.s-blinks-grid2{grid-template-columns:1fr}}
    .s-hero{min-height:460px;border-radius:var(--r-card);background-size:cover;background-position:center;display:flex;align-items:center;justify-content:center;color:#fff;text-align:center;padding:48px 24px}
    .s-hero-pad-stage{min-height:420px;padding:28px 32px}
    .s-hero-pad-fullbleed{min-height:600px;padding:128px 24px 80px}
    .s-hero-pad-steeple{min-height:560px;padding:84px 0}
    .s-hero-pad-bento{min-height:430px;padding:36px}
    .s-hero-pad-pan{min-height:420px;padding:42px}
    .s-hero-pad-lg{min-height:480px;padding:48px 44px}
    .s-hero-bar{padding:14px 32px}
    .s-hero-inner{max-width:780px}
    .s-pill{display:inline-block;padding:6px 14px;border-radius:999px;background:rgba(255,255,255,.18);font-size:.75rem;font-weight:700;letter-spacing:.16em;text-transform:uppercase;margin-bottom:16px}
    .s-h1{font-family:var(--font-h);text-transform:var(--h-transform);font-size:clamp(1.9rem,1.15rem + 3.4vw,3.8rem);line-height:1.06;margin:0 0 18px}
    .s-h2{font-family:var(--font-h);text-transform:var(--h-transform);font-size:clamp(1.45rem,1.05rem + 1.8vw,2.5rem);line-height:1.12;margin:0 0 12px;color:var(--sec-fg,inherit)}
    .s-h3{font-size:1.1rem;font-weight:700;margin:10px 0 6px}
    .s-eyebrow{font-size:.75rem;font-weight:800;letter-spacing:.16em;text-transform:uppercase;color:var(--sec-eyebrow,var(--primary));margin:0 0 8px}
    .s-sub,.s-muted,.s-body{color:var(--sec-muted,var(--muted))}
    .s-bg-host{position:relative;overflow:hidden;isolation:isolate}
    .s-bg-img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;pointer-events:none;user-select:none;z-index:0}
    .s-bg-scrim{position:absolute;inset:0;pointer-events:none;z-index:1}
    .s-bg-inner{position:relative;z-index:2}
    .s-vid-bg{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;pointer-events:none;z-index:0}
    .s-vid-frame-cover{position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);width:max(100%,177.78vh);height:max(100%,56.25vw);min-width:100%;min-height:100%;border:0;pointer-events:none;z-index:0}
    .s-vid-pause{position:absolute;right:14px;bottom:14px;z-index:4;min-width:max(36px,var(--target-size));min-height:max(36px,var(--target-size));border-radius:999px;border:0;background:rgba(0,0,0,.58);color:#fff;font-size:12px;font-weight:800;cursor:pointer;display:flex;align-items:center;justify-content:center;backdrop-filter:blur(4px)}
    .s-vid-pause:hover{background:rgba(0,0,0,.8)}
    .s-vid-box{position:relative;width:100%;aspect-ratio:16/9;background:#000;overflow:hidden}
    .s-vid-box video,.s-vid-box iframe{width:100%;height:100%;border:0;display:block;object-fit:cover}
    .s-hero-sub{font-size:1.15rem;opacity:.94;margin:0 0 28px}
    .s-cta-row{display:flex;gap:12px;justify-content:center;flex-wrap:wrap}
    .s-btn{display:inline-flex;align-items:center;gap:8px;padding:12px 26px;border-radius:var(--r-btn);font-weight:700;font-size:.9rem;text-decoration:none;border:0;cursor:pointer}
    .s-btn-primary{background:var(--primary);color:var(--primary-fg)}
    .s-btn-outline-light{border:2px solid rgba(255,255,255,.85);color:#fff}
    .s-btn-outline{border:2px solid var(--sec-eyebrow,var(--primary));color:var(--sec-eyebrow,var(--primary))}
    .s-card{background:var(--surface);border:1px solid var(--border);border-radius:var(--r-card);padding:28px;color:var(--text);--sec-fg:var(--text);--sec-muted:var(--muted);--sec-eyebrow:${t.cardVariant === 'contrast_dark' ? 'var(--accent)' : 'var(--primary)'}}
    .s-grid-2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:32px;align-items:center}
    .s-grid-3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:24px}
    .s-grid-4{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:20px}
    .s-cols-2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:24px}
    .s-cols-3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:24px}
    .s-cols-4{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:20px}
    .s-footer-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:36px}
    .s-split-ed{display:grid;grid-template-columns:minmax(0,4fr) minmax(0,8fr);gap:32px;padding-top:24px;border-top:1px solid var(--border)}
    .s-social-pill{display:inline-flex;align-items:center;min-block-size:var(--target-size);padding:6px 12px;border-radius:6px;background:rgba(255,255,255,.12);color:inherit;font-size:.78rem;font-weight:600;text-decoration:none}
    .s-social-pill:hover{background:rgba(255,255,255,.22)}
    .s-clamp-2{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
    .s-collage{display:grid;grid-template-columns:1fr 1fr;gap:12px}
    .s-img-frame{overflow:hidden;border-radius:var(--r-card);aspect-ratio:4/3}
    .s-img{width:100%;height:100%;object-fit:cover;display:block}
    .s-card-img{width:100%;height:180px;object-fit:cover;display:block}
    .s-card-grad{height:160px;background:linear-gradient(135deg,var(--primary),#1e293b);color:#fff;font-family:var(--font-h);font-size:1.2rem;padding:16px;display:flex;align-items:flex-end}
    .s-badge{display:inline-block;font-size:.7rem;font-weight:700;text-transform:uppercase;padding:3px 10px;border-radius:999px;background:var(--surface-alt);color:var(--primary)}
    .s-avatar{width:64px;height:64px;border-radius:999px;object-fit:cover;flex-shrink:0}
    .s-avatar-init{background:var(--primary);color:#fff;display:flex;align-items:center;justify-content:center;font-weight:700}
    .s-role{font-size:.8rem;font-weight:700;color:var(--primary);margin:2px 0 8px}
    .s-stack{display:flex;flex-direction:column;gap:12px}
    .s-time-row{background:var(--surface-alt);padding:12px 16px;border-radius:12px;font-size:.9rem}
    .s-meta{font-size:.9rem;margin:6px 0}
    .s-banner{background:var(--primary);color:var(--primary-fg);border-radius:var(--r-card);padding:56px 28px;text-align:center}
    .s-footer{background:var(--footer-bg);color:var(--footer-fg);padding:56px 0 calc(36px + env(safe-area-inset-bottom,0px));margin-top:48px}
    .s-footer.has-float{padding-bottom:calc(88px + env(safe-area-inset-bottom,0px))}
    .s-footer a{color:inherit;text-decoration:none;opacity:.85;display:inline-flex;align-items:center;min-block-size:var(--target-size)}
    .s-float{position:fixed;bottom:max(18px,calc(14px + env(safe-area-inset-bottom,0px)));right:max(18px,calc(14px + env(safe-area-inset-right,0px)));z-index:40;background:var(--primary);color:var(--primary-fg);min-block-size:44px;padding:11px 20px;border-radius:999px;font-weight:700;text-decoration:none;box-shadow:0 10px 30px rgba(0,0,0,.25)}
    .s-nav a[aria-current="page"]{text-decoration:underline;text-underline-offset:5px;opacity:1}
    .s-nav-drop{position:relative}
    .s-nav-drop-split{display:inline-flex;align-items:center;gap:4px;white-space:nowrap}
    .s-nav-drop-btn{color:inherit;font-size:.9rem;font-weight:600;opacity:.92;background:none;border:0;cursor:pointer;font-family:inherit;padding:4px 0;white-space:nowrap}
    .s-nav-drop-btn:hover{opacity:1}
    .s-nav-drop-list{position:absolute;right:0;top:calc(100% + 10px);min-width:220px;max-width:300px;background:var(--surface);color:var(--text);border:1px solid var(--border);border-radius:14px;box-shadow:0 16px 40px rgba(0,0,0,.18);padding:6px 0;list-style:none;margin:0;z-index:60}
    .s-nav-drop-list.is-left{right:auto;left:0}
    .s-nav-drop-list[hidden]{display:none}
    .s-nav-drop-list a{display:block;padding:9px 16px;font-size:.88rem;font-weight:600;color:var(--text);text-decoration:none;white-space:normal}
    .s-nav-drop-lbl{display:block;line-height:1.3}
    .s-nav-drop-desc{display:block;font-size:.74rem;font-weight:400;opacity:.68;margin-top:2px;line-height:1.35}
    .s-mobile-desc{display:block;font-size:.76rem;font-weight:400;opacity:.7;margin-top:2px;line-height:1.35}
    .s-nav-drop-list a:hover,.s-nav-drop-list a[aria-current="page"]{background:var(--surface-alt);color:var(--primary)}
    .s-menu-btn{display:none;background:transparent;color:inherit;border:1px solid color-mix(in srgb,currentColor 28%,transparent);border-radius:10px;min-block-size:max(38px,var(--target-size));min-inline-size:var(--target-size);padding:7px 13px;font-weight:700;font-size:.86rem;cursor:pointer;white-space:nowrap;flex-shrink:0}
    .s-mobile-drawer{border-top:1px solid rgba(255,255,255,.14);padding:12px 16px calc(18px + env(safe-area-inset-bottom,0px));background:var(--header-bg);color:var(--header-fg);max-height:calc(100dvh - 76px);overflow-y:auto;overscroll-behavior:contain}
    .s-mobile-drawer[hidden]{display:none}
    .s-mobile-drawer a{display:flex;flex-direction:column;justify-content:center;min-block-size:var(--target-size);color:inherit;text-decoration:none;padding:10px 10px;font-weight:600;font-size:.95rem;border-radius:8px;overflow-wrap:break-word}
    .s-mobile-drawer a:hover{background:rgba(255,255,255,.1)}
    .s-mobile-group-row{display:flex;align-items:center;gap:4px}
    .s-mobile-sub-toggle{background:transparent;border:0;color:inherit;font-family:inherit;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;min-block-size:var(--target-size);min-inline-size:var(--target-size);padding:8px 10px;border-radius:8px;font-weight:600;font-size:.95rem}
    .s-mobile-sub-toggle.is-full{width:100%;justify-content:space-between;text-align:left}
    .s-mobile-sub-toggle:hover{background:rgba(255,255,255,.1)}
    .s-mobile-chev{display:inline-block;transition:transform .18s ease}
    .s-mobile-sub-toggle[aria-expanded="true"] .s-mobile-chev{transform:rotate(180deg)}
    .s-mobile-sub{padding-left:12px;margin:2px 0 8px 10px;border-left:2px solid color-mix(in srgb,currentColor 22%,transparent)}
    .s-mobile-sub[hidden]{display:none}
    .s-mobile-cta{display:inline-flex !important;flex-direction:row !important;align-items:center;justify-content:center;gap:6px;margin-top:10px;padding:11px 18px !important;background:var(--primary);color:var(--primary-fg) !important;border-radius:var(--r-btn);font-weight:700 !important}
    .s-head-row{display:flex;align-items:flex-end;justify-content:space-between;gap:16px;flex-wrap:wrap;margin-bottom:20px}
    .s-link-more{color:var(--sec-eyebrow,var(--primary));text-decoration:none;font-weight:700;font-size:.9rem;white-space:nowrap}
    .s-link-more:hover{opacity:.8}
    .s-yt-split{display:grid;grid-template-columns:1.35fr 1fr}
    .s-yt-thumb-btn{position:relative;display:block;width:100%;aspect-ratio:16/9;background:#000;border:0;padding:0;cursor:pointer;overflow:hidden}
    .s-yt-thumb-img{width:100%;height:100%;object-fit:cover;display:block;transition:transform .35s ease}
    .s-yt-thumb-btn:hover .s-yt-thumb-img{transform:scale(1.04)}
    .s-yt-play-overlay{position:absolute;inset:0;background:rgba(0,0,0,.28);display:flex;align-items:center;justify-content:center;transition:background .2s}
    .s-yt-thumb-btn:hover .s-yt-play-overlay,.s-short-card:hover .s-yt-play-overlay{background:rgba(0,0,0,.4)}
    .s-yt-play-circle{width:48px;height:48px;border-radius:999px;background:var(--primary);color:#fff;display:flex;align-items:center;justify-content:center;font-size:18px;box-shadow:0 8px 24px rgba(0,0,0,.35)}
    .s-yt-play-lg{width:64px;height:64px;font-size:24px}
    .s-yt-dur{position:absolute;right:10px;bottom:10px;background:rgba(0,0,0,.82);color:#fff;font-size:.72rem;font-weight:700;padding:2px 7px;border-radius:6px}
    .s-yt-inline-box{position:relative;width:100%;aspect-ratio:16/9;background:#000}
    .s-yt-inline-box iframe{width:100%;height:100%;border:0;display:block}
    .s-yt-archive-controls{display:flex;flex-direction:column;gap:12px;margin-bottom:22px}
    .s-yt-search{max-width:440px;width:100%;min-block-size:44px;padding:11px 14px;border-radius:12px;border:1px solid var(--border);background:var(--surface);color:var(--text);font-size:1rem}
    .s-yt-pills{display:flex;gap:8px;overflow-x:auto;padding-bottom:4px;overscroll-behavior-x:contain}
    .s-yt-pill{min-block-size:max(34px,var(--target-size));padding:7px 14px;border-radius:999px;border:1px solid var(--border);background:var(--surface);color:var(--text);font-size:.8rem;font-weight:700;cursor:pointer;white-space:nowrap;flex:none}
    .s-yt-pill.is-active{background:var(--primary);border-color:var(--primary);color:#fff}
    .s-rail{display:flex;gap:16px;overflow-x:auto;padding-bottom:8px;scroll-snap-type:x proximity;overscroll-behavior-x:contain;touch-action:manipulation}
    @media (prefers-reduced-motion:no-preference){.s-rail{scroll-behavior:smooth}}
    .s-rail-btn{width:max(38px,var(--target-size));height:max(38px,var(--target-size));border-radius:999px;border:1px solid var(--border);background:var(--surface);color:var(--text);font-size:20px;line-height:1;cursor:pointer;touch-action:manipulation;display:inline-flex;align-items:center;justify-content:center}
    .s-rail-video-item{flex:0 0 290px;scroll-snap-align:start}
    .s-shorts-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:16px}
    .s-short-card{position:relative;aspect-ratio:9/16;border-radius:var(--r-card);overflow:hidden;border:1px solid var(--border);background:#0f172a;padding:0;cursor:pointer;text-align:left;width:100%;display:block}
    .s-short-rail-item{flex:0 0 205px;scroll-snap-align:start}
    .s-short-card img{width:100%;height:100%;object-fit:cover;display:block;transition:transform .4s ease}
    .s-short-card:hover img{transform:scale(1.04)}
    .s-short-grad{position:absolute;inset:0;background:linear-gradient(to top,rgba(0,0,0,.85) 0%,rgba(0,0,0,.1) 45%,rgba(0,0,0,.15) 100%)}
    .s-short-tag{position:absolute;top:10px;left:10px;background:rgba(0,0,0,.68);color:#fff;font-size:.65rem;font-weight:800;text-transform:uppercase;letter-spacing:.08em;padding:3px 8px;border-radius:999px}
    .s-short-dur{position:absolute;top:10px;right:10px;background:rgba(0,0,0,.68);color:#fff;font-size:.65rem;font-weight:700;padding:2px 6px;border-radius:6px}
    .s-short-caption{position:absolute;left:0;right:0;bottom:0;padding:14px;color:#fff;display:flex;flex-direction:column;gap:3px}
    .s-short-caption strong{font-size:.86rem;line-height:1.28;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
    .s-short-caption small{font-size:.72rem;opacity:.78}
    .s-tablist{display:flex;flex-wrap:nowrap;gap:4px;overflow-x:auto;border-bottom:1px solid var(--border);scroll-snap-type:inline proximity}
    .s-tab{position:relative;flex:none;padding:12px 16px;background:none;border:0;color:var(--muted);font-family:inherit;font-size:.9rem;font-weight:600;cursor:pointer;white-space:nowrap;scroll-snap-align:start}
    .s-tab[aria-selected="true"]{color:var(--primary)}
    .s-tab[aria-selected="true"]::after{content:"";position:absolute;inset:auto 0 0;border-block-end:3px solid var(--primary)}
    .s-min-cols-1{display:grid;grid-template-columns:1fr;max-width:720px;gap:24px}
    .s-min-cols-2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:24px}
    .s-min-cols-3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:24px}
    .s-min-cols-4{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:20px}
    .s-min-alt-stack{display:flex;flex-direction:column;gap:42px}
    .s-min-alt-row{display:grid;grid-template-columns:1fr 1fr;gap:36px;align-items:center}
    .s-min-alt-row.is-flip .s-min-alt-media{order:2}
    .s-min-alt-row.is-flip .s-min-alt-body{order:1}
    .s-min-alt-media{border-radius:var(--r-card);overflow:hidden;box-shadow:0 12px 32px rgba(0,0,0,.1)}
    .s-min-spot{display:grid;grid-template-columns:1fr 1fr;align-items:stretch}
    .s-min-spot.is-no-media{grid-template-columns:1fr}
    .s-min-hcard{display:flex;gap:18px;align-items:flex-start;padding:22px}
    .s-min-hcard-thumb{width:var(--min-thumb-size,116px);height:var(--min-thumb-size,auto);flex:0 0 var(--min-thumb-size,116px);aspect-ratio:1/1;border-radius:calc(var(--r-card) * .65);overflow:hidden}
    .s-min-ed-row{padding:24px 0;border-bottom:1px solid var(--border);display:grid;grid-template-columns:minmax(0,1.2fr) minmax(0,1.8fr) minmax(0,.9fr);gap:20px;align-items:start}
    .s-min-ed-meta{text-align:right}
    .s-staff-spot{display:grid;grid-template-columns:minmax(0,4fr) minmax(0,8fr);align-items:stretch}
    .s-staff-spot.is-no-media{grid-template-columns:1fr}
    .s-staff-circle{border-radius:999px;overflow:hidden;flex-shrink:0;margin-bottom:16px;box-shadow:0 0 0 4px var(--surface-alt),0 8px 20px rgba(0,0,0,.12)}
    .s-staff-ed-list{border-top:1px solid var(--border)}
    .s-staff-ed-row{padding:32px 0;border-bottom:1px solid var(--border);display:grid;grid-template-columns:minmax(0,4fr) minmax(0,8fr);gap:30px;align-items:center}
    .s-staff-ed-row.is-no-media{grid-template-columns:1fr;max-width:780px}
    .s-staff-ed-row.is-flip .s-staff-ed-media{order:2}
    .s-staff-ed-row.is-flip .s-staff-ed-body{order:1}
    .s-staff-email-link{display:inline-flex;align-items:center;gap:6px;font-size:.8rem;font-weight:700;color:var(--sec-eyebrow,var(--primary));text-decoration:none}
    .s-staff-email-link:hover{text-decoration:underline}
    .s-staff-email-pill{display:inline-flex;align-items:center;gap:6px;padding:5px 12px;border-radius:999px;border:1px solid var(--border);font-size:.74rem;font-weight:700;color:var(--sec-eyebrow,var(--primary));text-decoration:none;max-width:100%;overflow-wrap:anywhere}
    .s-staff-email-pill:hover{opacity:.8}
    .s-tl-nav{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 36px}
    .s-tl-nav.is-center{justify-content:center}
    .s-tl-pill{display:inline-flex;align-items:center;padding:6px 14px;border-radius:999px;border:1px solid var(--border);background:var(--surface);color:var(--sec-eyebrow,var(--primary));font-size:.8rem;font-weight:700;text-decoration:none;font-variant-numeric:tabular-nums}
    .s-tl-pill:hover{opacity:.8}
    .s-tl-wrap{position:relative;padding:24px 0}
    .s-tl-spine{position:absolute;top:0;bottom:0;left:50%;transform:translateX(-50%);width:3px;border-radius:999px;background:var(--primary)}
    .s-tl-spine.is-soft{background:color-mix(in srgb,var(--primary) 40%,transparent)}
    .s-tl-groups{display:flex;flex-direction:column;gap:56px}
    .s-tl-group{position:relative;scroll-margin-top:96px}
    .s-tl-year-pos{position:absolute;top:4px;left:50%;transform:translateX(-50%);z-index:20}
    .s-tl-badge{width:72px;height:72px;border-radius:999px;background:var(--primary);color:var(--primary-fg,#fff);display:flex;align-items:center;justify-content:center;text-align:center;font-weight:800;padding:0 6px;box-shadow:0 0 0 5px color-mix(in srgb,var(--primary) 18%,transparent),0 6px 16px rgba(0,0,0,.14);flex-shrink:0}
    .s-tl-badge.is-md{width:58px;height:58px}
    .s-tl-badge-lg{font-size:22px;line-height:1;letter-spacing:-.02em;font-variant-numeric:tabular-nums}
    .s-tl-badge-md{font-size:17px;line-height:1;letter-spacing:-.02em;font-variant-numeric:tabular-nums}
    .s-tl-badge-sm{font-size:11px;line-height:1.15;text-transform:uppercase;letter-spacing:.06em}
    .s-tl-grid{position:relative;z-index:10;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));column-gap:112px;row-gap:26px;align-items:start}
    .s-tl-ed-row{position:relative;z-index:10;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));column-gap:64px;align-items:start;scroll-margin-top:96px}
    .s-tl-ed-dot{position:absolute;left:50%;top:28px;transform:translateX(-50%);width:16px;height:16px;border-radius:999px;background:var(--primary);box-shadow:0 0 0 5px color-mix(in srgb,var(--primary) 20%,transparent);z-index:15}
    .s-tl-card{position:relative;padding:24px}
    .s-tl-ptr{position:absolute;top:24px;width:14px;height:14px;background:var(--surface);transform:rotate(45deg)}
    .s-tl-ptr.is-right{right:-8px;border-top:1px solid var(--border);border-right:1px solid var(--border)}
    .s-tl-ptr.is-left{left:-8px;border-bottom:1px solid var(--border);border-left:1px solid var(--border)}
    .s-tl-inner{display:flex;align-items:flex-start;gap:18px}
    .s-tl-date{width:56px;flex-shrink:0;display:flex;flex-direction:column;align-items:flex-start;gap:2px;user-select:none}
    .s-tl-day{font-size:40px;font-weight:300;line-height:1;letter-spacing:-.02em;color:var(--sec-eyebrow,var(--primary));font-variant-numeric:tabular-nums}
    .s-tl-mon{font-size:18px;font-weight:800;text-transform:uppercase;letter-spacing:.04em;line-height:1.1;color:var(--sec-fg,var(--text))}
    .s-tl-rail{position:relative;max-width:860px;padding:8px 0}
    .s-tl-rail-spine{position:absolute;top:0;bottom:0;left:28px;width:3px;border-radius:999px;background:var(--primary)}
    .s-tl-rail-row{position:relative;display:flex;align-items:flex-start;gap:26px;scroll-margin-top:96px}
    .s-soc-card{display:flex;align-items:center;gap:14px;padding:20px;text-decoration:none;transition:transform .18s ease,box-shadow .18s ease}
    .s-soc-card:hover{transform:translateY(-2px);box-shadow:0 10px 26px rgba(0,0,0,.09)}
    .s-soc-pill-btn{display:inline-flex;align-items:center;gap:10px;border-radius:999px;border:1px solid var(--border);background:var(--surface);color:var(--text);font-weight:700;text-decoration:none;transition:transform .18s ease,box-shadow .18s ease}
    .s-soc-pill-btn:hover{transform:translateY(-2px);box-shadow:0 8px 20px rgba(0,0,0,.08)}
    .s-soc-circle-wrap{display:inline-flex;flex-direction:column;align-items:center;gap:8px;text-decoration:none;text-align:center}
    .s-soc-circle{border-radius:999px;display:inline-flex;align-items:center;justify-content:center;box-shadow:0 6px 16px rgba(0,0,0,.1);transition:transform .18s ease,box-shadow .18s ease}
    .s-soc-circle-wrap:hover .s-soc-circle{transform:translateY(-3px);box-shadow:0 12px 24px rgba(0,0,0,.16)}
    .s-soc-split{display:grid;grid-template-columns:minmax(0,5fr) minmax(0,7fr);gap:32px;align-items:center}
    .s-soc-tile{display:flex;flex-direction:column;justify-content:space-between;gap:20px;padding:24px;border-radius:var(--r-card);color:#fff;text-decoration:none;box-shadow:0 6px 18px rgba(0,0,0,.12);transition:transform .2s ease,box-shadow .2s ease}
    .s-soc-tile:hover{transform:translateY(-3px);box-shadow:0 14px 30px rgba(0,0,0,.2)}
    .s-soc-banner{display:flex;align-items:center;justify-content:space-between;gap:24px;flex-wrap:wrap;padding:30px 34px;border-radius:var(--r-card);box-shadow:0 10px 28px rgba(0,0,0,.12)}
    .s-soc-banner-btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;width:44px;height:44px;border-radius:999px;text-decoration:none;font-size:.82rem;font-weight:700;transition:transform .18s ease}
    .s-soc-banner-btn.is-labeled{width:auto;height:auto;padding:10px 16px}
    .s-soc-banner-btn:hover{transform:scale(1.05)}
    .s-footer-soc-bar{padding-bottom:28px;margin-bottom:32px;border-bottom:1px solid rgba(255,255,255,.12);display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:16px}
    .s-footer-soc-btn{display:inline-flex !important;align-items:center;justify-content:center;width:38px;height:38px;min-block-size:38px !important;border-radius:999px;background:rgba(255,255,255,.12);color:inherit;text-decoration:none;opacity:1 !important;transition:transform .18s ease,background .18s ease}
    .s-footer-soc-btn:hover{background:rgba(255,255,255,.22);transform:scale(1.06)}
    .s-footer-soc-btn.is-rounded{border-radius:10px}
    .s-footer-soc-btn.is-brand{color:#fff}
    .s-footer-soc-pill{display:inline-flex !important;align-items:center;gap:7px;padding:6px 12px;min-block-size:36px !important;border-radius:999px;background:rgba(255,255,255,.12);color:inherit;font-size:.78rem;font-weight:600;text-decoration:none;opacity:1 !important;transition:background .18s ease}
    .s-footer-soc-pill:hover{background:rgba(255,255,255,.22)}
    .s-mer-hero{width:100%;padding:0 0 28px;background:var(--bg)}
    .s-mer-grid{width:100%;display:grid;grid-template-columns:minmax(52px,6%) minmax(0,1fr) minmax(52px,6%);align-items:stretch}
    .s-mer-rail{display:flex;flex-direction:column;align-items:center;justify-content:flex-end;padding-bottom:16px;gap:4px}
    .s-mer-soc-link{width:44px;height:44px;display:inline-flex;align-items:center;justify-content:center;color:var(--text);text-decoration:none;transition:color .18s ease,transform .18s ease}
    .s-mer-soc-link:hover{color:var(--primary);transform:translateY(-1px)}
    .s-mer-frame{position:relative;width:100%;min-height:560px;display:flex;align-items:center;justify-content:center;overflow:hidden;color:#fff;background:var(--footer-bg);border-radius:0}
    .s-mer-scroll{display:inline-flex;flex-direction:column;align-items:center;gap:10px;padding:4px;border:0;background:none;color:var(--text);opacity:.85;cursor:pointer;transition:opacity .18s ease}
    .s-mer-scroll:hover{opacity:1;color:var(--primary)}
    .s-mer-scroll-txt{writing-mode:vertical-rl;transform:rotate(180deg);font-family:var(--font-h);font-size:11px;font-weight:700;letter-spacing:.22em;text-transform:uppercase;line-height:1;user-select:none}
    .s-vrail-shell{width:100%;display:grid;grid-template-columns:minmax(52px,6%) minmax(0,1fr) minmax(52px,6%);align-items:stretch}
    .s-vrail-gutter{display:flex;align-items:center;justify-content:center;padding:8px 0;user-select:none;pointer-events:none}
    .s-vrail-txt{writing-mode:vertical-rl;transform:rotate(180deg);font-family:var(--font-h);font-size:13px;font-weight:700;letter-spacing:.22em;text-transform:uppercase;line-height:1;white-space:nowrap;color:var(--sec-fg,var(--text));opacity:.75}
    .s-vrail-main{min-width:0;padding:0 16px}
    .s-vrail-content{max-width:1160px;margin:0 auto;width:100%}
    .s-vrail-spacer{display:block}
    .s-pl-theater{display:grid;grid-template-columns:1.8fr 1fr;gap:22px;align-items:start}
    .s-pl-queue{max-height:540px;display:flex;flex-direction:column}
    .s-pl-queue-head{padding:14px 16px;background:var(--surface-alt);border-bottom:1px solid var(--border);display:flex;justify-content:space-between;align-items:center}
    .s-pl-queue-list{overflow-y:auto;display:flex;flex-direction:column}
    .s-pl-ep{display:flex;gap:12px;align-items:flex-start;padding:12px;border:0;border-bottom:1px solid var(--border);background:transparent;color:var(--text);cursor:pointer;font-family:inherit}
    .s-pl-ep.is-active{background:var(--surface-alt)}
    .s-pl-ep-thumb{position:relative;width:104px;aspect-ratio:16/9;border-radius:8px;overflow:hidden;background:#000;flex-shrink:0;display:block}
    .s-pl-ep-thumb img{width:100%;height:100%;object-fit:cover;display:block}
    dialog.s-dialog{padding:0;border:0;background:transparent;max-width:none;max-height:none;margin:auto;overflow:visible}
    dialog.s-dialog::backdrop{background:rgba(0,0,0,.8);backdrop-filter:blur(3px)}
    .s-dialog-box{width:min(94vw,920px);background:var(--surface);color:var(--text);border:1px solid var(--border);border-radius:var(--r-card);overflow:hidden;box-shadow:0 24px 64px rgba(0,0,0,.45)}
    .s-dialog-box.is-vertical{width:min(92vw,390px)}
    .s-dialog-head{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 16px;border-bottom:1px solid var(--border)}
    .s-dialog-btn{background:none;border:1px solid var(--border);color:var(--text);border-radius:8px;min-block-size:max(34px,var(--target-size));min-inline-size:max(34px,var(--target-size));padding:6px 11px;cursor:pointer;font-weight:700;display:inline-flex;align-items:center;justify-content:center}
    .s-dialog-stage{aspect-ratio:16/9;background:#000;width:100%}
    .s-dialog-box.is-vertical .s-dialog-stage{aspect-ratio:9/16;max-height:76dvh}
    .s-dialog-stage iframe{width:100%;height:100%;border:0;display:block}
    .s-site-alert{position:relative;padding:10px 42px;text-align:center;font-size:.86rem;font-weight:600;color:#fff;background:var(--primary);display:flex;align-items:center;justify-content:center;gap:12px;flex-wrap:wrap}
    .s-site-alert.is-info{background:#1e293b}
    .s-site-alert.is-warm{background:#b45309}
    .s-site-alert.is-urgent{background:#b91c1c}
    .s-site-alert a{color:#fff;font-weight:800;text-decoration:underline}
    .s-site-alert-close{position:absolute;right:8px;top:50%;transform:translateY(-50%);background:none;border:0;color:#fff;font-size:20px;cursor:pointer;min-block-size:var(--target-size);min-inline-size:var(--target-size);padding:4px 8px;opacity:.85;display:inline-flex;align-items:center;justify-content:center}
    .s-rich-text{line-height:1.75;color:var(--sec-muted,var(--muted))}
    .s-rich-text h1,.s-rich-text h2,.s-rich-text h3,.s-rich-text strong{color:var(--sec-fg,var(--text))}
    .s-rich-text a{color:var(--sec-eyebrow,var(--primary))}
    .s-progress-track{width:100%;height:14px;border-radius:999px;background:var(--surface-alt);overflow:hidden}
    .s-progress-fill{height:100%;border-radius:999px;background:var(--primary);transition:width .6s ease}
    .s-photo-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:12px}
    .s-photo-tile{aspect-ratio:1/1;border-radius:var(--r-card);overflow:hidden;border:0;padding:0;cursor:pointer;background:var(--surface-alt);display:block;width:100%}
    .s-photo-tile.is-landscape{aspect-ratio:4/3}
    .s-photo-tile.is-portrait{aspect-ratio:4/5}
    .s-photo-tile.is-natural{aspect-ratio:auto}
    .s-photo-tile.is-natural img{height:auto}
    .s-photo-tile img{width:100%;height:100%;object-fit:cover;display:block;transition:transform .3s ease}
    .s-photo-tile:hover img:not([data-zoomed="1"]){transform:scale(1.05)}
    .s-cal-grid{display:grid;grid-template-columns:repeat(7,1fr);border-top:1px solid var(--border);border-left:1px solid var(--border)}
    .s-ev-list-media{flex:0 0 var(--ev-media-size,320px);min-height:var(--ev-media-h,180px);background:var(--surface-alt);display:flex;align-items:center;justify-content:center;overflow:hidden}
    @media (max-width:640px){.s-ev-list-media{flex:1 1 100%;min-height:0;height:var(--ev-media-mob-h,auto)}}
    .s-cal-cell{min-height:84px;padding:6px;border-right:1px solid var(--border);border-bottom:1px solid var(--border);background:var(--surface);text-align:left;vertical-align:top;cursor:pointer;display:flex;flex-direction:column;gap:3px;font-family:inherit;color:var(--text);min-width:0}
    .s-cal-cell.is-sel{background:var(--surface-alt);box-shadow:inset 0 0 0 2px var(--primary)}
    .s-cal-pill{display:block;width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:.66rem;font-weight:700;padding:2px 5px;border-radius:4px;background:var(--primary);color:#fff}
    .s-cal-dots{display:none;align-items:center;justify-content:center;gap:3px;flex-wrap:wrap;margin-top:2px}
    .s-cal-dot{width:6px;height:6px;border-radius:999px;background:var(--primary);display:inline-block}
    .s-cal-more{color:var(--primary);font-weight:700;font-size:.68rem}
    .s-countdown{display:grid;grid-template-columns:repeat(4,minmax(56px,1fr));gap:8px;max-width:300px}
    .s-cd-box{padding:8px 6px;border-radius:10px;background:rgba(0,0,0,.18);text-align:center}
    .s-cd-val{font-size:1.25rem;font-weight:800;line-height:1;font-variant-numeric:tabular-nums}
    .s-cd-lbl{font-size:.64rem;font-weight:700;text-transform:uppercase;letter-spacing:.08em;opacity:.8;margin-top:3px}
    .s-live-pill{display:inline-flex;align-items:center;gap:7px;padding:4px 12px;border-radius:999px;background:#ef4444;color:#fff;font-size:.72rem;font-weight:800;letter-spacing:.12em;text-transform:uppercase;flex-shrink:0}
    .s-live-dot{width:8px;height:8px;border-radius:999px;background:#fff;animation:s-pulse 1.2s infinite}
    @keyframes s-pulse{0%,100%{opacity:1;transform:scale(1)}50%{opacity:.4;transform:scale(.75)}}
    @media (prefers-reduced-motion:reduce){.s-live-dot{animation:none}}
    .s-sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
    .s-ytlive-card{padding:0;overflow:hidden}
    .s-ytlive-head{padding:16px 22px;border-bottom:1px solid var(--border);display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px}
    .s-ytlive-foot{padding:14px 22px;border-top:1px solid var(--border);background:var(--surface-alt);display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px}
    .s-ytlive-stage{position:relative;aspect-ratio:16/9;background:#020617;overflow:hidden;width:100%}
    .s-ytlive-stage iframe{position:absolute;inset:0;width:100%;height:100%;border:0}
    .s-ytlive-chat-grid{display:grid;grid-template-columns:minmax(0,2fr) minmax(300px,1fr)}
    .s-ytlive-chat-col{border-left:1px solid var(--border);display:flex;flex-direction:column;min-height:380px}
    .s-ytlive-chat-bar{padding:10px 14px;border-bottom:1px solid var(--border);display:flex;align-items:center;justify-content:space-between;font-size:.74rem;font-weight:800;text-transform:uppercase;letter-spacing:.08em;color:var(--muted)}
    .s-ytlive-chat-body{flex:1;min-height:360px}
    .s-ytlive-chat-body iframe{width:100%;height:100%;min-height:360px;border:0;display:block}
    .s-ytlive-chat-toggle{display:none;background:none;border:0;color:var(--primary);font-weight:700;font-size:.76rem;cursor:pointer;text-decoration:underline;font-family:inherit}
    .s-ytlive-split{display:grid;grid-template-columns:minmax(0,7fr) minmax(0,5fr);align-items:stretch}
    .s-ytlive-viewers{display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:999px;background:var(--surface-alt);font-size:.76rem;font-weight:700;color:var(--text)}
    .s-input{width:100%;min-block-size:44px;padding:11px 13px;border-radius:10px;border:1px solid var(--border);background:var(--surface);color:var(--text);font-family:inherit;font-size:1rem}
    .s-form-row-2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
    .s-news-form{display:flex;gap:10px;flex-wrap:wrap;max-width:560px;margin:0 auto}
    .s-news-name{flex:1 1 160px;min-width:0}
    .s-news-email{flex:2 1 220px;min-width:0}
    /* Victory-Inspired Card Widgets, Ministries Layouts & Featured Events Strip */
    .s-vbc-filter-box{padding:22px 24px;border-radius:var(--r-card,16px);background:var(--surface-alt);border:1px solid var(--border);text-align:center;margin-bottom:28px;display:grid;gap:14px}
    .s-vbc-filter-prompt{margin:0;font-family:var(--font-h);font-size:1.12rem;font-weight:700}
    .s-vbc-filter-pills{display:flex;flex-wrap:wrap;justify-content:center;gap:8px}
    .s-vbc-pill{display:inline-flex;align-items:center;gap:6px;padding:8px 18px;border-radius:999px;border:1px solid var(--border);background:var(--surface);color:var(--text);font-family:inherit;font-size:.84rem;font-weight:700;cursor:pointer;box-shadow:0 2px 6px rgba(0,0,0,.04);transition:transform 140ms ease,background 140ms ease,color 140ms ease}
    .s-vbc-pill.is-active{background:var(--primary);color:var(--primary-fg);border-color:var(--primary)}
    .s-vbc-pill:focus-visible,.s-vbc-car-btn:focus-visible,.s-vbc-flip-trigger:focus-visible,.s-vbc-flip-close:focus-visible{outline:2px solid var(--primary);outline-offset:2px}
    .s-vbc-filter-status{margin:0;font-size:.78rem;font-weight:600;color:var(--muted)}
    .s-vbc-age-pill{display:inline-flex;align-items:center;gap:6px;padding:4px 12px;border-radius:999px;font-size:.72rem;font-weight:800;letter-spacing:.03em}
    .s-vbc-acard[hidden]{display:none !important}
    .s-vbc-ptile{position:relative;display:flex;flex-direction:column;justify-content:flex-end;aspect-ratio:3/4;border-radius:var(--r-card,16px);overflow:hidden;text-decoration:none;color:#fff;box-shadow:0 10px 28px rgba(0,0,0,.12)}
    .s-vbc-scrim{position:absolute;inset:0;background:linear-gradient(180deg,rgba(15,23,42,.06) 18%,rgba(15,23,42,.42) 58%,rgba(15,23,42,.88) 100%)}
    .s-vbc-ptile-body{position:relative;z-index:2;padding:24px;display:grid;gap:6px;color:#fff}
    .s-vbc-icon-dot{width:40px;height:40px;border-radius:999px;display:inline-flex;align-items:center;justify-content:center;box-shadow:0 4px 12px rgba(0,0,0,.22);margin-bottom:4px}
    .s-vbc-ptile-eyebrow{font-size:.68rem;font-weight:800;text-transform:uppercase;letter-spacing:.16em;color:rgba(255,255,255,.8)}
    .s-vbc-ptile-title{margin:0;font-family:var(--font-h);font-size:1.4rem;font-weight:700;line-height:1.18;color:#fff}
    .s-vbc-ptile-sub{margin:0;font-size:.88rem;line-height:1.45;color:rgba(255,255,255,.86)}
    .s-vbc-ptile-arrow{display:inline-flex;align-items:center;gap:6px;font-size:.88rem;font-weight:700;color:#fff;margin-top:4px}
    .s-vbc-wide-banner{position:relative;display:flex;flex-direction:column;justify-content:flex-end;min-height:220px;aspect-ratio:3/1;border-radius:var(--r-card,16px);overflow:hidden;text-decoration:none;color:#fff;box-shadow:0 10px 28px rgba(0,0,0,.12)}
    .s-vbc-wide-scrim{position:absolute;inset:0;background:linear-gradient(90deg,rgba(15,23,42,.84) 0%,rgba(15,23,42,.46) 55%,rgba(15,23,42,.18) 100%)}
    .s-vbc-wide-body{position:relative;z-index:2;padding:32px 36px;max-width:560px;display:grid;gap:6px}
    .s-vbc-carousel{display:grid;gap:16px}
    .s-vbc-track{display:flex;gap:20px;overflow-x:auto;scroll-snap-type:x mandatory;overscroll-behavior-x:contain;touch-action:manipulation;padding-bottom:6px;scrollbar-width:none}
    .s-vbc-track::-webkit-scrollbar{display:none}
    .s-vbc-car-nav{display:flex;justify-content:flex-end;gap:8px}
    .s-vbc-car-btn{width:44px;height:44px;border-radius:999px;border:1px solid var(--border);background:var(--surface);color:var(--text);font-size:1.05rem;font-weight:700;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;transition:opacity 150ms ease,transform 150ms ease}
    .s-vbc-car-btn:hover{opacity:.82}
    .s-vbc-car-btn:active{transform:scale(.95)}
    .s-vbc-fliptile{flex:0 0 296px;aspect-ratio:2/3;scroll-snap-align:start;perspective:1200px}
    .s-vbc-fliptile-in{position:relative;width:100%;height:100%;transform-style:preserve-3d;transition:transform 520ms cubic-bezier(.22,1,.36,1)}
    .s-vbc-fliptile.is-flipped .s-vbc-fliptile-in{transform:rotateY(180deg)}
    .s-vbc-fliptile-face{position:absolute;inset:0;backface-visibility:hidden;-webkit-backface-visibility:hidden;border-radius:var(--r-card,18px);overflow:hidden;padding:24px;display:flex;flex-direction:column;justify-content:space-between;color:#fff;box-shadow:0 12px 30px rgba(0,0,0,.14)}
    .s-vbc-fliptile-back{transform:rotateY(180deg)}
    .s-vbc-chip-dark{padding:4px 10px;border-radius:999px;background:rgba(0,0,0,.42);color:#fff;font-size:.66rem;font-weight:800;text-transform:uppercase;letter-spacing:.1em}
    .s-vbc-flip-trigger{align-self:flex-start;padding:6px 12px;border-radius:999px;border:0;background:rgba(255,255,255,.22);color:#fff;font-family:inherit;font-size:.74rem;font-weight:700;cursor:pointer}
    .s-vbc-flip-close{width:32px;height:32px;border-radius:999px;border:0;background:rgba(255,255,255,.18);color:#fff;font-size:.9rem;cursor:pointer;display:inline-flex;align-items:center;justify-content:center}
    .s-vbc-back-cta{display:inline-flex;align-items:center;justify-content:center;gap:6px;width:100%;padding:11px 16px;border-radius:999px;background:#fff;color:#0f172a;font-size:.82rem;font-weight:800;text-decoration:none}
    .s-vbc-bento{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));grid-auto-rows:215px;grid-auto-flow:dense;gap:20px}
    .s-vbc-bento-photo{position:relative;display:flex;flex-direction:column;justify-content:flex-end;border-radius:var(--r-card,16px);overflow:hidden;text-decoration:none;color:#fff;box-shadow:0 10px 26px rgba(0,0,0,.12)}
    .s-vbc-bento-photo.is-tall{grid-row:span 2}
    .s-vbc-bento-pbody{position:relative;z-index:2;padding:24px 26px;display:flex;align-items:flex-end;justify-content:space-between;gap:14px}
    .s-vbc-bento-circle{width:40px;height:40px;border-radius:999px;background:#fff;display:inline-flex;align-items:center;justify-content:center;font-weight:800;flex-shrink:0;box-shadow:0 4px 12px rgba(0,0,0,.18)}
    .s-vbc-bento-text{display:flex;flex-direction:column;transition:box-shadow 180ms ease}
    .s-vbc-bento-tbody{padding:24px 26px;height:100%;display:flex;flex-direction:column;justify-content:space-between;gap:14px}
    .s-vbc-dash{width:32px;height:3px;border-radius:999px;margin-bottom:12px}
    .s-vbc-nsplit{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:44px;align-items:center}
    .s-vbc-nsplit.is-rev .s-vbc-nsplit-media{order:-1}
    .s-vbc-nlist{list-style:none;margin:24px 0 0;padding:0;display:grid;gap:22px}
    .s-vbc-nstep{display:flex;align-items:flex-start;gap:18px}
    .s-vbc-nchip-wrap{position:relative;padding:12px 0 0 16px;flex-shrink:0}
    .s-vbc-nchip-num{position:absolute;top:0;left:0;font-family:var(--font-h);font-size:3.6rem;font-weight:900;line-height:1;color:color-mix(in srgb,var(--primary) 18%,transparent);user-select:none;pointer-events:none}
    .s-vbc-nchip-img{position:relative;z-index:2;width:80px;height:80px;border-radius:12px;overflow:hidden;border:1px solid var(--border);background:color-mix(in srgb,var(--primary) 12%,var(--surface));box-shadow:0 6px 18px rgba(0,0,0,.1)}
    .s-vbc-nchip-fallback{width:100%;height:100%;display:flex;align-items:center;justify-content:center;font-family:var(--font-h);font-weight:800;font-size:1.25rem;color:var(--primary)}
    .s-vbc-nsplit-media{position:relative;width:100%;aspect-ratio:4/5;min-height:460px;border-radius:var(--r-card,20px);overflow:hidden;box-shadow:0 16px 40px rgba(0,0,0,.14)}
    .s-vbc-strip-card{position:relative;flex:0 0 245px;height:290px;margin:0;border-radius:var(--r-card,16px);overflow:hidden;scroll-snap-align:start;text-decoration:none;color:#fff;box-shadow:0 8px 22px rgba(0,0,0,.1)}
    .s-vbc-strip-card.is-wide{flex:0 0 380px}
    .s-vbc-strip-cap{position:absolute;left:0;right:0;bottom:0;padding:16px;background:linear-gradient(180deg,rgba(15,23,42,0) 0%,rgba(15,23,42,.8) 100%);color:#fff}
    .s-ev-feat-split{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));padding:0;overflow:hidden;align-items:stretch}
    .s-ev-feat-media{position:relative;min-height:300px;background:var(--surface-alt);display:flex;align-items:center;justify-content:center;overflow:hidden}
    .s-ev-feat-body{padding:32px 36px;display:flex;flex-direction:column;justify-content:center;gap:10px}
    .s-ev-strip-3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));padding:0;overflow:hidden;margin-top:16px}
    .s-ev-strip-item{padding:20px 22px;text-decoration:none;color:inherit;display:grid;gap:6px;border-right:1px solid var(--border);transition:background 150ms ease}
    .s-ev-strip-item:last-child{border-right:0}
    .s-ev-strip-item:hover{background:color-mix(in srgb,var(--primary) 4%,transparent)}
    @media (hover:hover){.s-vbc-fliptile:hover .s-vbc-fliptile-in,.s-vbc-fliptile:focus-within .s-vbc-fliptile-in{transform:rotateY(180deg)}}
    @media (prefers-reduced-motion:no-preference){.s-vbc-track{scroll-behavior:smooth}.s-vbc-zoom{transition:transform 500ms cubic-bezier(.22,1,.36,1)}.s-vbc-acard:hover .s-vbc-zoom,.s-vbc-ptile:hover .s-vbc-zoom,.s-vbc-wide-banner:hover .s-vbc-zoom,.s-vbc-bento-photo:hover .s-vbc-zoom,.s-vbc-strip-card:hover .s-vbc-zoom{transform:scale(1.045)}}
    @media (prefers-reduced-motion:reduce){.s-vbc-fliptile-in{transition:none;transform-style:flat}.s-vbc-fliptile.is-flipped .s-vbc-fliptile-in,.s-vbc-fliptile:hover .s-vbc-fliptile-in,.s-vbc-fliptile:focus-within .s-vbc-fliptile-in{transform:none}.s-vbc-fliptile-back{transform:none;opacity:0;pointer-events:none;transition:opacity 180ms ease}.s-vbc-fliptile.is-flipped .s-vbc-fliptile-back,.s-vbc-fliptile:hover .s-vbc-fliptile-back,.s-vbc-fliptile:focus-within .s-vbc-fliptile-back{opacity:1;pointer-events:auto}}
    @media (max-width:860px){.s-vbc-bento{grid-template-columns:1fr;grid-auto-rows:auto}.s-vbc-bento-photo{min-height:230px}.s-vbc-bento-photo.is-tall{grid-row:auto;min-height:320px}.s-vbc-nsplit{grid-template-columns:1fr;gap:28px}.s-vbc-nsplit.is-rev .s-vbc-nsplit-media{order:initial}.s-vbc-nsplit-media{min-height:320px}.s-vbc-wide-banner{aspect-ratio:auto;min-height:220px}.s-ev-feat-split,.s-ev-strip-3{grid-template-columns:1fr}.s-ev-strip-item{border-right:0;border-bottom:1px solid var(--border)}.s-ev-strip-item:last-child{border-bottom:0}.s-ev-feat-body{padding:24px}}
    @media (max-width:640px){.s-vbc-fliptile{flex:0 0 264px}.s-vbc-strip-card{flex:0 0 215px;height:245px}.s-vbc-strip-card.is-wide{flex:0 0 305px}}
    @media (max-width:960px){.s-min-cols-4,.s-cols-4,.s-grid-4,.s-footer-grid,.s-give-ways.is-4{grid-template-columns:repeat(2,minmax(0,1fr))}.s-cols-3,.s-grid-3{grid-template-columns:repeat(2,minmax(0,1fr))}.s-split-ed{grid-template-columns:1fr}.s-ytlive-chat-grid,.s-ytlive-split{grid-template-columns:1fr}.s-ytlive-chat-col{border-left:0;border-top:1px solid var(--border);min-height:0}.s-ytlive-chat-toggle{display:inline}.s-ytlive-chat-body.is-collapsed{display:none}}
    @media (max-width:860px){.s-mer-grid{grid-template-columns:1fr}.s-mer-rail{display:none}.s-mer-frame{min-height:400px}.s-mer-hero{padding-bottom:16px}.s-vrail-shell{grid-template-columns:30px minmax(0,1fr)}.s-vrail-spacer{display:none}.s-vrail-main{padding:0 16px 0 0}.s-vrail-txt{font-size:10px}.s-yt-split,.s-pl-theater,.s-min-alt-row,.s-min-spot,.s-min-ed-row,.s-staff-spot,.s-staff-ed-row,.s-tl-grid,.s-tl-ed-row,.s-soc-split,.s-grid-2{grid-template-columns:1fr}.s-soc-banner{justify-content:center;text-align:center}.s-footer-soc-bar{justify-content:center;text-align:center}.s-tl-grid,.s-tl-ed-row{column-gap:0}.s-tl-spacer,.s-tl-ed-dot,.s-tl-spine.is-soft,.s-tl-grid .s-tl-ptr{display:none}.s-tl-year-pos{position:relative;top:auto;left:auto;transform:none;display:flex;justify-content:center;margin-bottom:18px}.s-tl-groups{gap:42px}.s-min-alt-row.is-flip .s-min-alt-media,.s-min-alt-row.is-flip .s-min-alt-body,.s-staff-ed-row.is-flip .s-staff-ed-media,.s-staff-ed-row.is-flip .s-staff-ed-body{order:initial}.s-min-ed-meta{text-align:left}.s-min-cols-3,.s-min-cols-2,.s-cols-2{grid-template-columns:1fr}}
    @media (max-width:640px){.s-sec-compact{padding:18px 0}.s-wrap,.s-wrap-full{padding:0 16px}.s-sec{padding:44px 0}.s-card{padding:20px}.s-tl-card{padding:20px}.s-tl-inner{flex-direction:column;gap:10px}.s-tl-date{width:auto;flex-direction:row;align-items:baseline;gap:8px}.s-tl-day{font-size:30px}.s-tl-mon{font-size:15px}.s-tl-rail-row{gap:16px}.s-banner{padding:36px 20px}.s-give-dark{padding:28px 20px}.s-give-glass{padding:22px}.s-give-ways.is-4{grid-template-columns:1fr}.s-hero{min-height:360px;padding:32px 18px}.s-hero-pad-stage{min-height:300px;padding:20px 16px}.s-hero-pad-fullbleed{min-height:460px;padding:104px 18px 56px}.s-hero-pad-steeple{min-height:420px;padding:56px 0}.s-hero-pad-bento{min-height:340px;padding:24px 18px}.s-hero-pad-pan{min-height:300px;padding:24px 18px}.s-hero-pad-lg{min-height:360px;padding:28px 18px}.s-hero-bar{padding:12px 16px}.s-header.is-floating,.s-header.is-frosted-overlay{padding:10px 12px 4px}.s-header.is-floating .s-header-in,.s-header.is-frosted-overlay .s-header-in{padding:6px 14px;border-radius:28px;min-height:54px}.s-logo img{height:34px;max-width:136px}.s-ns-stamp,.s-cl-sun{display:none}.s-polaroid-stage{min-height:280px}.s-cl-stage{padding:0 0 24px 12px}.s-cl-pol{width:132px}.s-min-hcard{flex-direction:column}.s-min-hcard-thumb{width:100%;height:auto;flex:none;aspect-ratio:4/3}.s-cols-3,.s-cols-4,.s-grid-3,.s-grid-4,.s-footer-grid{grid-template-columns:1fr}.s-cal-day-rest,.s-cal-pill,.s-cal-more{display:none}.s-cal-dots{display:flex}.s-cal-cell{min-height:48px;align-items:center;justify-content:flex-start;text-align:center;padding:6px 2px}.s-embed-iframe{max-height:70dvh !important}}
    @media (max-width:540px){.s-hdr-give{display:none}.s-form-row-2{grid-template-columns:1fr}.s-news-name,.s-news-email,.s-news-form button{flex:1 1 100%;width:100%;justify-content:center}}
  </style>
  ${hasChurchCenterGivingModal ? '<script src="https://js.churchcenter.com/modal/v1" async></script>' : ''}
  ${snapshot.customCode?.headHtml ? String(snapshot.customCode.headHtml).slice(0, 50000) : ''}
</head>
<body>
  ${
    isAlertBarActive(snapshot.announcementBar)
      ? `<div id="s-site-alert" class="s-site-alert is-${escapeHtml(snapshot.announcementBar.style || 'brand')}" data-alert-key="${escapeHtml(`barnabas_alert_${snapshot.churchId}_${String(snapshot.announcementBar.message || '').slice(0, 40)}`)}" role="region" aria-label="Church announcement">
          <span>${escapeHtml(snapshot.announcementBar.message)}</span>
          ${snapshot.announcementBar.ctaLabel && snapshot.announcementBar.ctaHref ? `<a href="${escapeHtml(safeUrl(snapshot.announcementBar.ctaHref, basePrefix))}"${String(snapshot.announcementBar.ctaHref).startsWith('http') ? ' target="_blank" rel="noopener noreferrer"' : ''}>${escapeHtml(snapshot.announcementBar.ctaLabel)} &rarr;</a>` : ''}
          ${snapshot.announcementBar.dismissible !== false ? '<button type="button" id="s-site-alert-close" class="s-site-alert-close" aria-label="Dismiss announcement">&times;</button>' : ''}
        </div>`
      : ''
  }
  <div class="s-shell">
    ${renderSsrHeaderHtml(snapshot, page, t, navItems, hasHomeNavItem, hasHeroFirst, basePrefix)}

    <main>
      ${blocks
        .map(b => {
          const inner = renderBlockHtml(b, snapshot, basePrefix, hostname);
          if (!inner.trim()) return '';
          const isHero = b.type === 'hero';
          if (isHero && isFullBleedHeroTheme) {
            return `<section class="s-sec-fullbleed">${inner}</section>`;
          }
          const wrapCls = b.type === 'tool_custom_html' && b.data?.containerWidth === 'full' ? 's-wrap-full' : 's-wrap';
          const bg = getSsrBlockBg(b);
          const hasSectionBg = Boolean(bg && bg.placement === 'section');
          const isDarkSermonBand =
            isDarkSermonBandTheme &&
            !hasSectionBg &&
            (b.type === 'tool_sermons' || b.type === 'tool_youtube_featured') &&
            (!b.variant || b.variant === 'default');
          const effectiveVariant = isDarkSermonBand ? 'dark' : b.variant;
          const isCompactButtonSection =
            b.type === 'button_links' && b.data?.padding !== 'standard';
          const isAccentButtonSection =
            b.type === 'button_links' && !hasSectionBg && effectiveVariant === 'accent';
          const secCls = `s-sec ${
            isHero
              ? 's-sec-hero'
              : isCompactButtonSection
              ? 's-sec-compact '
              : ''
          }${!isHero && !hasSectionBg && effectiveVariant === 'alt' ? 's-sec-alt' : ''}${
            hasSectionBg ? ' s-bg-host' : ''
          }`;
          const secStyle = hasSectionBg && bg
            ? bg.isLight
              ? 'color:#0f172a;--sec-fg:#0f172a;--sec-muted:#334155;--sec-eyebrow:var(--primary)'
              : 'color:#ffffff;--sec-fg:#ffffff;--sec-muted:rgba(255,255,255,.88);--sec-eyebrow:rgba(255,255,255,.92)'
            : isAccentButtonSection
            ? 'background:var(--primary);color:var(--primary-fg);--sec-fg:var(--primary-fg);--sec-muted:color-mix(in srgb,var(--primary-fg) 84%,transparent);--sec-eyebrow:var(--primary-fg)'
            : effectiveVariant === 'dark'
            ? 'background:var(--footer-bg);color:var(--footer-fg);--sec-fg:var(--footer-fg);--sec-muted:rgba(248,250,252,.78);--sec-eyebrow:var(--footer-fg)'
            : '';
          const autoHideLive =
            b.type === 'tool_youtube_live' && (b.data?.offlineBehavior ?? 'hide') === 'hide';
          const sectionCtaHtml = renderSsrSectionCta(
            b,
            basePrefix,
            effectiveVariant,
            hasSectionBg ? bg : null
          );
          const isFullWidthEmbed =
            b.type === 'tool_custom_html' && b.data?.containerWidth === 'full';
          const showVerticalRail = hasVerticalSectionRails && !isHero && !isFullWidthEmbed;
          const railLabel = showVerticalRail ? getSsrVerticalRailLabel(b) : '';
          const sectionInnerHtml =
            showVerticalRail && railLabel
              ? `<div class="s-vrail-shell s-bg-inner"><div class="s-vrail-gutter" aria-hidden="true"><span class="s-vrail-txt">${escapeHtml(railLabel)}</span></div><div class="s-vrail-main"><div class="s-vrail-content">${inner}${sectionCtaHtml}</div></div><div class="s-vrail-spacer" aria-hidden="true"></div></div>`
              : `<div class="${wrapCls} s-bg-inner">${inner}${sectionCtaHtml}</div>`;
          return `<section class="${secCls}"${autoHideLive ? ' data-live-autohide="1" hidden' : ''}${secStyle ? ` style="${secStyle}"` : ''}>${hasSectionBg && bg ? renderSsrBgLayers(bg) : ''}${sectionInnerHtml}</section>`;
        })
        .join('')}
    </main>
  </div>

  ${(() => {
    const fSocLinks = resolveSsrChurchSocialLinks(snapshot.churchInfo);
    const fSocRaw = snapshot.footerSocial && typeof snapshot.footerSocial === 'object' ? snapshot.footerSocial : {};
    const fSocEnabled = fSocRaw.enabled !== false && fSocLinks.length > 0;
    const fSocPlace =
      fSocRaw.placement === 'brand_column' ||
      fSocRaw.placement === 'dedicated_bar' ||
      fSocRaw.placement === 'bottom_bar'
        ? String(fSocRaw.placement)
        : 'join_column';
    const fSocStyle =
      fSocRaw.style === 'brand_circles' ||
      fSocRaw.style === 'icons_rounded' ||
      fSocRaw.style === 'pills'
        ? String(fSocRaw.style)
        : 'icons_circle';
    const fSocHeading =
      typeof fSocRaw.heading === 'string' && fSocRaw.heading.trim()
        ? fSocRaw.heading.trim().slice(0, 60)
        : 'Follow Us';
    return `<footer class="s-footer${snapshot.floatingWidget?.enabled ? ' has-float' : ''}">
    ${
      fSocEnabled && fSocPlace === 'dedicated_bar'
        ? `<div class="s-wrap"><div class="s-footer-soc-bar"><div><div style="font-size:.72rem;font-weight:700;text-transform:uppercase;letter-spacing:.14em;opacity:.65">${escapeHtml(fSocHeading)}</div><div style="font-family:var(--font-h);font-weight:700;font-size:1.1rem;margin-top:2px">Stay connected with ${escapeHtml(snapshot.brand?.churchName)}</div></div>${renderSsrFooterSocialHtml(fSocLinks, fSocStyle)}</div></div>`
        : ''
    }
    <div class="s-wrap s-footer-grid">
      <div>
        ${
          snapshot.brand?.logoUrl
            ? `<img src="${escapeHtml(safeUrl(snapshot.brand.logoUrl))}" alt="${escapeHtml(snapshot.brand?.churchName)}" style="height:40px;max-width:160px;object-fit:contain;display:block;margin-bottom:12px" />`
            : `<h3 class="s-h3" style="margin-top:0;font-family:var(--font-h);font-size:1.25rem">${escapeHtml(snapshot.brand?.churchName)}</h3>`
        }
        ${[addr.street, [addr.city, addr.state].filter(Boolean).join(', '), addr.zip].filter(Boolean).length ? `<p style="opacity:.8;font-size:.84rem;margin:6px 0">${escapeHtml([addr.street, [addr.city, addr.state].filter(Boolean).join(', '), addr.zip].filter(Boolean).join(' · '))}</p>` : ''}
        ${snapshot.churchInfo?.phone ? `<p style="opacity:.8;font-size:.84rem;margin:6px 0">${escapeHtml(snapshot.churchInfo.phone)}</p>` : ''}
        ${fSocEnabled && fSocPlace === 'brand_column' ? renderSsrFooterSocialHtml(fSocLinks, fSocStyle, 'margin-top:14px') : ''}
      </div>
      ${(snapshot.footerColumns || [])
        .map(
          (col: any) => `
        <div>
          <h4 style="font-size:.75rem;text-transform:uppercase;letter-spacing:.14em;opacity:.6;margin:0 0 12px">${escapeHtml(col.title)}</h4>
          <div class="s-stack" style="gap:8px;font-size:.9rem">
            ${(col.links || [])
              .map(
                (l: any) =>
                  `<a href="${escapeHtml(safeUrl(l.href, basePrefix))}"${l.isExternal ? ' target="_blank" rel="noopener noreferrer"' : ''}>${escapeHtml(l.label)}</a>`
              )
              .join('')}
          </div>
        </div>`
        )
        .join('')}
      <div>
        <h4 style="font-size:.75rem;text-transform:uppercase;letter-spacing:.14em;opacity:.6;margin:0 0 12px">Join Us</h4>
        <div class="s-stack" style="gap:6px;font-size:.82rem;opacity:.85">
          ${(Array.isArray(snapshot.churchInfo?.serviceTimes) ? snapshot.churchInfo.serviceTimes : [])
            .map(
              (svc: any) =>
                `<div><strong>${escapeHtml(svc.day)}:</strong> ${escapeHtml(svc.time)}${svc.label ? ` &mdash; ${escapeHtml(svc.label)}` : ''}</div>`
            )
            .join('')}
        </div>
        ${fSocEnabled && fSocPlace === 'join_column' ? renderSsrFooterSocialHtml(fSocLinks, fSocStyle, 'margin-top:16px') : ''}
      </div>
    </div>
    <div class="s-wrap" style="margin-top:36px;padding-top:20px;border-top:1px solid rgba(255,255,255,.12);font-size:.8rem;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px">
      <span style="opacity:.68">&copy; ${new Date().getFullYear()} ${escapeHtml(snapshot.brand?.churchName)}. All rights reserved.</span>
      ${
        fSocEnabled && fSocPlace === 'bottom_bar'
          ? renderSsrFooterSocialHtml(fSocLinks, fSocStyle)
          : '<span style="opacity:.68">Powered by Barnabas Church Studio</span>'
      }
    </div>
  </footer>`;
  })()}

  ${
    snapshot.floatingWidget?.enabled
      ? (() => {
          const fw = snapshot.floatingWidget;
          const posStyle = fw.position === 'left' ? 'left:max(18px,calc(14px + env(safe-area-inset-left,0px)));right:auto;' : '';
          const iconOnly = fw.mode === 'icon';
          const sizeStyle = iconOnly ? 'width:56px;height:56px;padding:0;display:inline-flex;align-items:center;justify-content:center;font-size:24px;' : '';
          const inner = iconOnly ? escapeHtml(fw.icon || '👋') : `${escapeHtml(fw.icon || '👋')} ${escapeHtml(fw.label || 'Plan a Visit')}`;
          const titleAttr = escapeHtml(fw.hoverLabel || fw.label || 'Plan a Visit');
          if (fw.formId) {
            const formEmbedUrl = `${BARNABAS_API_ORIGIN}/form/${encodeURIComponent(snapshot.churchId)}/${encodeURIComponent(fw.formId)}?embedded=true`;
            return `<button type="button" class="s-float" style="border:0;cursor:pointer;${posStyle}${sizeStyle}" title="${titleAttr}" aria-label="${titleAttr}" data-embed-modal-url="${escapeHtml(formEmbedUrl)}" data-embed-modal-title="${titleAttr}">${inner}</button>`;
          }
          const quickLinks = Array.isArray(fw.quickLinks)
            ? fw.quickLinks
                .filter((q: any) => q && q.label && q.href)
                .map((q: any) => ({
                  label: String(q.label),
                  href: safeUrl(q.href, basePrefix),
                  description: q.description ? String(q.description) : '',
                  isExternal: /^https?:\/\//i.test(String(q.href || '')),
                }))
            : [];
          if (quickLinks.length > 0) {
            return `<button type="button" class="s-float" style="border:0;cursor:pointer;${posStyle}${sizeStyle}" title="${titleAttr}" aria-label="${titleAttr}" data-quick-links="${escapeHtml(JSON.stringify(quickLinks))}" data-quick-links-title="${titleAttr}">${inner}</button>`;
          }
          return `<a class="s-float" style="${posStyle}${sizeStyle}" title="${titleAttr}" aria-label="${titleAttr}" href="${escapeHtml(safeUrl(fw.fallbackHref || '/visit', basePrefix))}">${inner}</a>`;
        })()
      : ''
  }

  <!-- Native light-dismiss YouTube Video / Shorts Player Dialog -->
  <dialog id="s-yt-dialog" class="s-dialog" closedby="any" aria-labelledby="s-yt-dialog-title">
    <div id="s-yt-dialog-box" class="s-dialog-box">
      <div class="s-dialog-head">
        <div style="min-width:0;flex:1">
          <strong id="s-yt-dialog-title" style="display:block;font-size:.95rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis"></strong>
          <small id="s-yt-dialog-meta" class="s-muted"></small>
        </div>
        <div style="display:flex;align-items:center;gap:6px;flex-shrink:0">
          <button type="button" id="s-yt-prev" class="s-dialog-btn" aria-label="Previous video" hidden>&#8249;</button>
          <button type="button" id="s-yt-next" class="s-dialog-btn" aria-label="Next video" hidden>&#8250;</button>
          <a id="s-yt-ext" class="s-dialog-btn" style="text-decoration:none;font-size:.8rem" target="_blank" rel="noopener noreferrer">YouTube &#8599;</a>
          <button type="button" id="s-yt-close" class="s-dialog-btn" aria-label="Close video player">&times;</button>
        </div>
      </div>
      <div id="s-yt-dialog-stage" class="s-dialog-stage"></div>
    </div>
  </dialog>

  <!-- Native light-dismiss Playlist Viewer Dialog -->
  <dialog id="s-pl-dialog" class="s-dialog" closedby="any" aria-labelledby="s-pl-dialog-title">
    <div class="s-dialog-box" style="width:min(94vw,760px);max-height:82dvh;display:flex;flex-direction:column">
      <div class="s-dialog-head">
        <div style="min-width:0">
          <small id="s-pl-dialog-sub" class="s-eyebrow" style="margin:0"></small>
          <strong id="s-pl-dialog-title" style="display:block;font-size:1.05rem"></strong>
        </div>
        <button type="button" id="s-pl-close" class="s-dialog-btn" aria-label="Close playlist">&times;</button>
      </div>
      <div id="s-pl-dialog-body" style="overflow-y:auto;padding:16px;display:flex;flex-direction:column;gap:10px"></div>
    </div>
  </dialog>

  <!-- Native light-dismiss Modal Dialog for Assessments, Forms & Photo Lightbox -->
  <dialog id="s-embed-dialog" class="s-dialog" closedby="any" aria-labelledby="s-embed-dialog-title">
    <div class="s-dialog-box" style="width:min(95vw,880px);max-height:88dvh;display:flex;flex-direction:column">
      <div class="s-dialog-head">
        <strong id="s-embed-dialog-title" style="font-size:.98rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis"></strong>
        <button type="button" id="s-embed-close" class="s-dialog-btn" aria-label="Close modal">&times;</button>
      </div>
      <div id="s-embed-dialog-body" style="flex:1;overflow:auto;background:#fff"></div>
    </div>
  </dialog>

  <script>
    // Interactive YouTube Lite Player, Shorts Modal, Playlist Tabs/Queue, Archive Filter & Nav Dropdowns
    (function(){
      function ytEmbedSrc(vid){
        return 'https://www.youtube-nocookie.com/embed/' + encodeURIComponent(vid) + '?autoplay=1&rel=0&modestbranding=1';
      }
      function attachBackdropFallback(dlg){
        if (!dlg || ('closedBy' in HTMLDialogElement.prototype)) return;
        dlg.addEventListener('click', function(ev){
          if (ev.target !== dlg) return;
          var r = dlg.getBoundingClientRect();
          if (ev.clientY < r.top || ev.clientY > r.bottom || ev.clientX < r.left || ev.clientX > r.right) dlg.close();
        });
      }

      // 1. Mobile drawer (collapsible submenus, Escape/outside/link/resize dismiss) & header dropdowns
      var menuBtn = document.getElementById('s-menu-btn');
      var drawer = document.getElementById('s-mobile-drawer');
      function closeMobileDrawer(restoreFocus){
        if (!drawer || drawer.hidden) return;
        drawer.hidden = true;
        if (menuBtn) {
          menuBtn.setAttribute('aria-expanded', 'false');
          if (restoreFocus) menuBtn.focus();
        }
      }
      if (menuBtn && drawer) {
        menuBtn.addEventListener('click', function(e){
          e.stopPropagation();
          var open = !drawer.hidden;
          drawer.hidden = open;
          menuBtn.setAttribute('aria-expanded', String(!open));
        });
        drawer.addEventListener('click', function(e){
          var subBtn = e.target.closest('[data-mobile-sub-btn]');
          if (subBtn) {
            var panel = document.getElementById(subBtn.getAttribute('data-mobile-sub-btn'));
            if (panel) {
              var nextOpen = panel.hidden;
              panel.hidden = !nextOpen;
              subBtn.setAttribute('aria-expanded', String(nextOpen));
            }
            return;
          }
          if (e.target.closest('a')) {
            closeMobileDrawer(false);
          }
        });
        window.addEventListener('resize', function(){
          if (window.innerWidth > 860) closeMobileDrawer(false);
        });
      }
      var dropBtns = document.querySelectorAll('[data-nav-drop-btn]');
      function closeAllDrops(){
        dropBtns.forEach(function(b){
          b.setAttribute('aria-expanded', 'false');
          var list = document.getElementById(b.getAttribute('data-nav-drop-btn'));
          if (list) list.hidden = true;
        });
      }
      dropBtns.forEach(function(btn){
        btn.addEventListener('click', function(e){
          e.stopPropagation();
          var list = document.getElementById(btn.getAttribute('data-nav-drop-btn'));
          if (!list) return;
          var willOpen = list.hidden;
          closeAllDrops();
          list.hidden = !willOpen;
          btn.setAttribute('aria-expanded', String(willOpen));
        });
      });
      document.addEventListener('click', function(e){
        closeAllDrops();
        if (drawer && !drawer.hidden && !e.target.closest('.s-header')) {
          closeMobileDrawer(false);
        }
      });
      document.addEventListener('keydown', function(e){
        if (e.key === 'Escape') {
          closeAllDrops();
          closeMobileDrawer(true);
        }
      });

      // 2. Shared Video & Shorts Dialog Player
      var ytDlg = document.getElementById('s-yt-dialog');
      var ytBox = document.getElementById('s-yt-dialog-box');
      var ytTitle = document.getElementById('s-yt-dialog-title');
      var ytMeta = document.getElementById('s-yt-dialog-meta');
      var ytStage = document.getElementById('s-yt-dialog-stage');
      var ytExt = document.getElementById('s-yt-ext');
      var ytPrev = document.getElementById('s-yt-prev');
      var ytNext = document.getElementById('s-yt-next');
      var ytClose = document.getElementById('s-yt-close');
      var activeGroupItems = [];
      var activeGroupIdx = -1;

      attachBackdropFallback(ytDlg);
      if (ytDlg) {
        ytDlg.addEventListener('close', function(){ if (ytStage) ytStage.innerHTML = ''; });
      }
      if (ytClose && ytDlg) ytClose.addEventListener('click', function(){ ytDlg.close(); });

      function openYtVideo(info){
        if (!ytDlg || !info.vid) return;
        ytBox.classList.toggle('is-vertical', Boolean(info.vertical));
        ytTitle.textContent = info.title || 'Video';
        ytMeta.textContent = info.meta || '';
        ytExt.href = info.url || ('https://www.youtube.com/watch?v=' + info.vid);
        ytStage.innerHTML = '<iframe src="' + ytEmbedSrc(info.vid) + '" title="' + (info.title || 'YouTube video').replace(/"/g,'&quot;') + '" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe>';
        var hasNav = activeGroupItems.length > 1 && activeGroupIdx >= 0;
        ytPrev.hidden = !hasNav;
        ytNext.hidden = !hasNav;
        if (!ytDlg.open && ytDlg.showModal) ytDlg.showModal();
      }
      function openFromGroup(idx){
        if (!activeGroupItems.length) return;
        activeGroupIdx = (idx + activeGroupItems.length) % activeGroupItems.length;
        var item = activeGroupItems[activeGroupIdx];
        openYtVideo({
          vid: item.vid, title: item.title, vertical: item.vertical, url: item.url,
          meta: (item.vertical ? ('Short ' + (activeGroupIdx + 1) + ' of ' + activeGroupItems.length + (item.meta ? ' · ' + item.meta : '')) : item.meta)
        });
      }
      if (ytPrev) ytPrev.addEventListener('click', function(){ openFromGroup(activeGroupIdx - 1); });
      if (ytNext) ytNext.addEventListener('click', function(){ openFromGroup(activeGroupIdx + 1); });

      document.addEventListener('click', function(e){
        var playEl = e.target.closest('[data-yt-play]');
        if (playEl) {
          var vid = playEl.getAttribute('data-yt-play');
          var group = playEl.getAttribute('data-yt-group');
          if (group) {
            var nodes = Array.from(document.querySelectorAll('[data-yt-group="' + group + '"]'));
            activeGroupItems = nodes.map(function(n){
              return {
                vid: n.getAttribute('data-yt-play'),
                title: n.getAttribute('data-yt-title'),
                meta: n.getAttribute('data-yt-meta'),
                url: n.getAttribute('data-yt-url'),
                vertical: n.getAttribute('data-yt-vertical') === '1'
              };
            });
            openFromGroup(Number(playEl.getAttribute('data-yt-index') || 0));
          } else {
            activeGroupItems = [];
            activeGroupIdx = -1;
            openYtVideo({
              vid: vid,
              title: playEl.getAttribute('data-yt-title'),
              meta: playEl.getAttribute('data-yt-meta'),
              url: playEl.getAttribute('data-yt-url'),
              vertical: playEl.getAttribute('data-yt-vertical') === '1'
            });
          }
          return;
        }

        // Inline lite YouTube embed trigger
        var inlineBtn = e.target.closest('[data-yt-inline]');
        if (inlineBtn) {
          var ivid = inlineBtn.getAttribute('data-yt-inline');
          var container = inlineBtn.closest('[data-yt-inline-container]');
          if (container && ivid) {
            container.innerHTML = '<iframe src="' + ytEmbedSrc(ivid) + '" title="' + (inlineBtn.getAttribute('data-yt-title') || 'Video').replace(/"/g,'&quot;') + '" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe>';
          }
          return;
        }
        var extInlineTrigger = e.target.closest('[data-yt-inline-trigger]');
        if (extInlineTrigger) {
          var tvid = extInlineTrigger.getAttribute('data-yt-inline-trigger');
          var targetBox = document.querySelector('[data-yt-inline-container="' + tvid + '"]');
          if (targetBox && tvid) {
            targetBox.innerHTML = '<iframe src="' + ytEmbedSrc(tvid) + '" title="YouTube video" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe>';
          }
          return;
        }

        // Single-playlist episode selector
        var epBtn = e.target.closest('[data-pl-select-box]');
        if (epBtn) {
          var boxId = epBtn.getAttribute('data-pl-select-box');
          var evid = epBtn.getAttribute('data-pl-video-id');
          var stage = document.querySelector('[data-pl-stage="' + boxId + '"]');
          var titleEl = document.querySelector('[data-pl-active-title="' + boxId + '"]');
          var metaEl = document.querySelector('[data-pl-active-meta="' + boxId + '"]');
          if (stage && evid) {
            stage.innerHTML = '<iframe src="' + ytEmbedSrc(evid) + '" title="' + (epBtn.getAttribute('data-pl-video-title') || 'Video').replace(/"/g,'&quot;') + '" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe>';
          }
          if (titleEl) titleEl.textContent = epBtn.getAttribute('data-pl-video-title') || '';
          if (metaEl) metaEl.textContent = epBtn.getAttribute('data-pl-video-meta') || '';
          document.querySelectorAll('[data-pl-select-box="' + boxId + '"]').forEach(function(b){ b.classList.remove('is-active'); });
          epBtn.classList.add('is-active');
          return;
        }

        // Horizontal rail prev/next controls
        var railBtn = e.target.closest('[data-rail-target]');
        if (railBtn) {
          var rail = document.getElementById(railBtn.getAttribute('data-rail-target'));
          if (rail) {
            var dir = Number(railBtn.getAttribute('data-rail-dir') || 1);
            rail.scrollBy({ left: dir * Math.max(240, Math.floor(rail.clientWidth * 0.72)), behavior: 'smooth' });
          }
          return;
        }

        // Playlist Viewer Modal (for playlists without dedicated pages)
        var plModalBtn = e.target.closest('[data-pl-modal]');
        if (plModalBtn) {
          var plDlg = document.getElementById('s-pl-dialog');
          if (!plDlg) return;
          attachBackdropFallback(plDlg);
          var closePl = document.getElementById('s-pl-close');
          if (closePl) closePl.onclick = function(){ plDlg.close(); };
          try {
            var data = JSON.parse(plModalBtn.getAttribute('data-pl-modal') || '{}');
            document.getElementById('s-pl-dialog-sub').textContent = 'YouTube Playlist · ' + (data.count || 0) + ' videos';
            document.getElementById('s-pl-dialog-title').textContent = data.title || 'Playlist';
            var body = document.getElementById('s-pl-dialog-body');
            body.innerHTML = (data.videos || []).map(function(v, idx){
              return '<button type="button" class="s-pl-ep" style="border:1px solid var(--border);border-radius:12px;width:100%" data-yt-play="' + v.videoId + '" data-yt-title="' + String(v.title || '').replace(/"/g,'&quot;') + '" data-yt-meta="' + String(v.date || '').replace(/"/g,'&quot;') + '" data-yt-url="' + String(v.url || '').replace(/"/g,'&quot;') + '">' +
                '<span class="s-pl-ep-thumb"><img src="' + String(v.thumbnailUrl || '').replace(/"/g,'&quot;') + '" alt="" /></span>' +
                '<span style="text-align:left"><span class="s-role" style="margin:0;display:block">#' + (idx + 1) + (v.duration ? ' · ' + v.duration : '') + '</span><strong style="font-size:.9rem">' + String(v.title || '').replace(/</g,'&lt;') + '</strong></span></button>';
            }).join('') || '<p class="s-muted">No videos cached in this playlist yet.</p>';
            body.querySelectorAll('[data-yt-play]').forEach(function(b){ b.addEventListener('click', function(){ plDlg.close(); }); });
            if (!plDlg.open && plDlg.showModal) plDlg.showModal();
          } catch(err){}
        }
      });

      // 3. Accessible Tabs (Playlists & Ministries Showcase: click + ArrowLeft/ArrowRight/Home/End + beforematch)
      document.querySelectorAll('[data-s-tabs]').forEach(function(root){
        var tabs = Array.from(root.querySelectorAll('[role="tab"]'));
        var panels = Array.from(root.querySelectorAll('[role="tabpanel"]'));
        function selectTab(idx, shouldFocus){
          tabs.forEach(function(t, i){
            var on = i === idx;
            t.setAttribute('aria-selected', on ? 'true' : 'false');
            t.tabIndex = on ? 0 : -1;
            if (on && shouldFocus) {
              t.focus();
              t.scrollIntoView({ block: 'nearest', inline: 'nearest' });
            }
          });
          panels.forEach(function(p, i){
            if (i === idx) {
              p.removeAttribute('hidden');
              p.tabIndex = 0;
            } else {
              p.setAttribute('hidden', 'until-found');
              p.removeAttribute('tabindex');
            }
          });
        }
        tabs.forEach(function(tab, idx){
          tab.addEventListener('click', function(){ selectTab(idx, false); });
          tab.addEventListener('keydown', function(e){
            if (e.key === 'ArrowRight') { e.preventDefault(); selectTab((idx + 1) % tabs.length, true); }
            else if (e.key === 'ArrowLeft') { e.preventDefault(); selectTab((idx - 1 + tabs.length) % tabs.length, true); }
            else if (e.key === 'Home') { e.preventDefault(); selectTab(0, true); }
            else if (e.key === 'End') { e.preventDefault(); selectTab(tabs.length - 1, true); }
          });
        });
        panels.forEach(function(panel, idx){
          panel.addEventListener('beforematch', function(){ selectTab(idx, false); });
        });
      });

      // 4. Sermon Archive Search & Series Filter Pills
      document.querySelectorAll('[data-yt-archive-controls]').forEach(function(ctrl){
        var blockId = ctrl.getAttribute('data-yt-archive-controls');
        var grid = document.querySelector('[data-yt-archive-grid="' + blockId + '"]');
        if (!grid) return;
        var searchEl = ctrl.querySelector('[data-yt-search]');
        var pillEls = Array.from(ctrl.querySelectorAll('[data-yt-filter-pl]'));
        var activePl = '';
        function applyFilter(){
          var q = (searchEl ? searchEl.value : '').trim().toLowerCase();
          grid.querySelectorAll('.s-yt-card').forEach(function(card){
            var hay = card.getAttribute('data-yt-hay') || '';
            var pls = (card.getAttribute('data-yt-pls') || '').split(',').filter(Boolean);
            var okQ = !q || hay.indexOf(q) !== -1;
            var okPl = !activePl || pls.indexOf(activePl) !== -1;
            card.style.display = (okQ && okPl) ? '' : 'none';
          });
        }
        if (searchEl) searchEl.addEventListener('input', applyFilter);
        pillEls.forEach(function(p){
          p.addEventListener('click', function(){
            activePl = p.getAttribute('data-yt-filter-pl') || '';
            pillEls.forEach(function(x){ x.classList.toggle('is-active', x === p); });
            applyFilter();
          });
        });
      });
      // 5. Site-Wide Alert Bar dismiss + shared Embed/Lightbox Dialog + Custom HTML iframe auto-resize
      var alertEl = document.getElementById('s-site-alert');
      var alertClose = document.getElementById('s-site-alert-close');
      if (alertEl) {
        var alertKey = alertEl.getAttribute('data-alert-key');
        try { if (alertKey && localStorage.getItem(alertKey) === '1') alertEl.remove(); } catch(e){}
        if (alertClose) {
          alertClose.addEventListener('click', function(){
            try { if (alertKey) localStorage.setItem(alertKey, '1'); } catch(e){}
            alertEl.remove();
          });
        }
      }

      var embedDlg = document.getElementById('s-embed-dialog');
      var embedTitle = document.getElementById('s-embed-dialog-title');
      var embedBody = document.getElementById('s-embed-dialog-body');
      var embedClose = document.getElementById('s-embed-close');
      attachBackdropFallback(embedDlg);
      if (embedDlg) embedDlg.addEventListener('close', function(){ if (embedBody) embedBody.innerHTML = ''; });
      if (embedClose && embedDlg) embedClose.addEventListener('click', function(){ embedDlg.close(); });

      window.__barnabasOpenModal = function(title, url, isImage) {
        if (!embedDlg || !embedBody) return;
        embedTitle.textContent = title || '';
        embedBody.innerHTML = '';
        if (isImage) {
          embedBody.style.background = '#0b0f19';
          var img = document.createElement('img');
          img.src = url;
          img.alt = title || 'Photo';
          img.style.cssText = 'display:block;max-width:100%;max-height:78dvh;margin:0 auto;object-fit:contain';
          embedBody.appendChild(img);
        } else {
          embedBody.style.background = '#fff';
          var ifr = document.createElement('iframe');
          ifr.src = url;
          ifr.title = title || 'Embedded content';
          ifr.style.cssText = 'width:100%;height:78dvh;border:0;display:block';
          embedBody.appendChild(ifr);
        }
        if (!embedDlg.open && embedDlg.showModal) embedDlg.showModal();
      };

      document.addEventListener('click', function(e){
        var mBtn = e.target.closest('[data-embed-modal-url]');
        if (mBtn && window.__barnabasOpenModal) {
          window.__barnabasOpenModal(mBtn.getAttribute('data-embed-modal-title') || '', mBtn.getAttribute('data-embed-modal-url') || '', false);
          return;
        }
        var qlBtn = e.target.closest('[data-quick-links]');
        if (qlBtn && embedDlg && embedBody) {
          try {
            var qLinks = JSON.parse(qlBtn.getAttribute('data-quick-links') || '[]');
            embedTitle.textContent = qlBtn.getAttribute('data-quick-links-title') || 'Take a Next Step';
            embedBody.innerHTML = '';
            embedBody.style.background = 'var(--surface)';
            var wrap = document.createElement('div');
            wrap.style.cssText = 'padding:20px;display:grid;gap:10px';
            qLinks.forEach(function(q){
              var a = document.createElement('a');
              a.href = q.href || '/';
              if (q.isExternal) { a.target = '_blank'; a.rel = 'noopener noreferrer'; }
              a.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:12px;padding:14px 16px;border-radius:12px;border:1px solid var(--border);background:var(--surface-alt);color:var(--text);text-decoration:none';
              var left = document.createElement('span');
              var lbl = document.createElement('strong');
              lbl.textContent = q.label || '';
              lbl.style.cssText = 'display:block;font-size:.92rem';
              left.appendChild(lbl);
              if (q.description) {
                var desc = document.createElement('small');
                desc.textContent = q.description;
                desc.style.cssText = 'display:block;font-size:.78rem;color:var(--muted);margin-top:2px';
                left.appendChild(desc);
              }
              var arrow = document.createElement('span');
              arrow.textContent = '→';
              arrow.style.cssText = 'color:var(--primary);font-weight:800';
              a.appendChild(left);
              a.appendChild(arrow);
              wrap.appendChild(a);
            });
            embedBody.appendChild(wrap);
            if (!embedDlg.open && embedDlg.showModal) embedDlg.showModal();
          } catch(err){}
          return;
        }
        var inlineVidBtn = e.target.closest('[data-embed-inline-src]');
        if (inlineVidBtn) {
          var vBox = inlineVidBtn.closest('[data-embed-inline-box]');
          var vSrc = inlineVidBtn.getAttribute('data-embed-inline-src');
          var vTitle = inlineVidBtn.getAttribute('data-embed-inline-title') || 'Video';
          if (vBox && vSrc) {
            vBox.innerHTML = '<iframe src="' + vSrc.replace(/"/g,'&quot;') + '" title="' + vTitle.replace(/"/g,'&quot;') + '" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe>';
          }
          return;
        }
        var vidModalBtn = e.target.closest('[data-video-modal-src]');
        if (vidModalBtn && embedDlg && embedBody) {
          var vmSrc = vidModalBtn.getAttribute('data-video-modal-src') || '';
          var vmKind = vidModalBtn.getAttribute('data-video-modal-kind') || 'iframe';
          var vmTitle = vidModalBtn.getAttribute('data-video-modal-title') || 'Video';
          embedTitle.textContent = vmTitle;
          embedBody.innerHTML = '';
          embedBody.style.background = '#000';
          if (vmKind === 'direct') {
            var vEl = document.createElement('video');
            vEl.src = vmSrc;
            vEl.controls = true;
            vEl.autoplay = true;
            vEl.playsInline = true;
            vEl.style.cssText = 'width:100%;max-height:78dvh;display:block;background:#000';
            embedBody.appendChild(vEl);
          } else {
            var vIfr = document.createElement('iframe');
            vIfr.src = vmSrc;
            vIfr.title = vmTitle;
            vIfr.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture';
            vIfr.allowFullscreen = true;
            vIfr.style.cssText = 'width:100%;aspect-ratio:16/9;max-height:78dvh;border:0;display:block';
            embedBody.appendChild(vIfr);
          }
          if (!embedDlg.open && embedDlg.showModal) embedDlg.showModal();
          return;
        }
        var pauseBtn = e.target.closest('[data-vid-toggle]');
        if (pauseBtn) {
          var host = pauseBtn.closest('.s-bg-host');
          var bgVid = host ? host.querySelector('video.s-vid-bg') : null;
          if (bgVid) {
            if (bgVid.paused) {
              bgVid.play().catch(function(){});
              pauseBtn.innerHTML = '&#10074;&#10074;';
              pauseBtn.setAttribute('aria-label', 'Pause background video');
            } else {
              bgVid.pause();
              pauseBtn.innerHTML = '&#9654;';
              pauseBtn.setAttribute('aria-label', 'Play background video');
            }
          }
        }
      });

      // Respect prefers-reduced-motion, Data Saver, slow cellular, & narrow touch screens for ambient background videos
      (function(){
        var conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
        var saveData = Boolean(conn && (conn.saveData || /^(slow-2g|2g|3g)$/.test(String(conn.effectiveType || ''))));
        var isNarrowTouch = Boolean(window.matchMedia && window.matchMedia('(max-width: 640px) and (pointer: coarse)').matches);
        function pauseAmbientMedia(pauseDirect, removeFrames){
          if (pauseDirect) {
            document.querySelectorAll('video[data-ambient-video], video[autoplay]').forEach(function(v){
              v.removeAttribute('autoplay');
              v.pause();
            });
          }
          if (removeFrames) {
            document.querySelectorAll('iframe.s-vid-frame-cover').forEach(function(f){ f.remove(); });
          }
        }
        if (saveData) {
          pauseAmbientMedia(true, true);
        } else if (isNarrowTouch) {
          // Mobile browsers generally block/drain battery on YouTube/Vimeo background iframes; keep crisp poster image
          pauseAmbientMedia(false, true);
        }
        if (window.matchMedia) {
          var rmq = window.matchMedia('(prefers-reduced-motion: reduce)');
          function syncReducedMotion(reduced){
            if (!reduced) return;
            pauseAmbientMedia(true, true);
          }
          syncReducedMotion(rmq.matches);
          if (rmq.addEventListener) rmq.addEventListener('change', function(ev){ syncReducedMotion(ev.matches); });
        }
      })();

      var customFrames = Array.from(document.querySelectorAll('iframe.s-custom-html-frame[data-embed-id]'));
      if (customFrames.length) {
        window.addEventListener('message', function(ev){
          var d = ev.data;
          if (!d || typeof d !== 'object' || d.type !== 'barnabas-custom-html-height') return;
          var h = Number(d.height);
          if (!isFinite(h) || h < 40) return;
          var clamped = Math.max(60, Math.min(4000, Math.ceil(h) + 8));
          for (var i = 0; i < customFrames.length; i++) {
            var f = customFrames[i];
            if (f.contentWindow === ev.source && f.getAttribute('data-embed-id') === d.embedId) {
              f.style.height = clamped + 'px';
              break;
            }
          }
        });
      }

      // Audience Filter Chips (Ministries Accent Cards)
      document.querySelectorAll('[data-vbc-filter-wrap]').forEach(function(wrap){
        var pills = Array.from(wrap.querySelectorAll('[data-vbc-filter]'));
        var cards = Array.from(wrap.querySelectorAll('[data-vbc-cat]'));
        var status = wrap.querySelector('[data-vbc-filter-status]');
        var total = Number(wrap.getAttribute('data-total')) || cards.length;
        pills.forEach(function(btn){
          btn.addEventListener('click', function(){
            var val = btn.getAttribute('data-vbc-filter') || 'all';
            pills.forEach(function(p){
              var on = p === btn;
              p.classList.toggle('is-active', on);
              p.setAttribute('aria-pressed', on ? 'true' : 'false');
            });
            var shown = 0;
            cards.forEach(function(card){
              var match = val === 'all' || (card.getAttribute('data-vbc-cat') || '') === val;
              card.hidden = !match;
              if (match) shown++;
            });
            if (status) {
              status.textContent = 'Showing ' + shown + ' of ' + total + (total === 1 ? ' ministry' : ' ministries') + (val !== 'all' ? ' for ' + btn.textContent.trim() : '');
            }
          });
        });
      });

      // Horizontal Snap Carousels & Flip-Tile Toggle Buttons
      document.querySelectorAll('[data-vbc-carousel]').forEach(function(sec){
        var track = sec.querySelector('.s-vbc-track');
        var status = sec.querySelector('[data-vbc-carousel-status]');
        if (!track) return;
        var slides = Array.from(track.children);
        sec.querySelectorAll('[data-vbc-dir]').forEach(function(btn){
          btn.addEventListener('click', function(){
            var dir = Number(btn.getAttribute('data-vbc-dir')) || 1;
            var first = slides[0];
            var step = (first ? first.offsetWidth : 300) + 20;
            var maxScroll = Math.max(0, track.scrollWidth - track.clientWidth);
            if (slides.length >= 3) {
              if (dir > 0 && track.scrollLeft >= maxScroll - 8) {
                track.scrollTo({ left: 0 });
                if (status) status.textContent = 'Slide 1 of ' + slides.length;
                return;
              }
              if (dir < 0 && track.scrollLeft <= 8) {
                track.scrollTo({ left: maxScroll });
                if (status) status.textContent = 'Slide ' + slides.length + ' of ' + slides.length;
                return;
              }
            }
            var target = Math.max(0, Math.min(maxScroll, track.scrollLeft + dir * step));
            track.scrollTo({ left: target });
            var idx = Math.min(slides.length, Math.max(1, Math.round(target / step) + 1));
            if (status) status.textContent = 'Slide ' + idx + ' of ' + slides.length;
          });
        });
        sec.querySelectorAll('[data-vbc-flip-btn]').forEach(function(btn){
          btn.addEventListener('click', function(ev){
            ev.stopPropagation();
            var tile = btn.closest('.s-vbc-fliptile');
            if (!tile) return;
            var flipped = tile.classList.toggle('is-flipped');
            tile.querySelectorAll('[data-vbc-flip-btn]').forEach(function(b){
              if (b.hasAttribute('aria-expanded')) b.setAttribute('aria-expanded', flipped ? 'true' : 'false');
            });
          });
        });
      });
    })();
  </script>

  <script>
    // Progressive hydration for ALL live Barnabas Website Tools
    (function(){
      var API = ${JSON.stringify(BARNABAS_API_ORIGIN)};
      function esc(s){ return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;'); }
      function safeHref(u){ var s=String(u||'').trim(); return /^(https?:\\/\\/|\\/|#|mailto:|tel:)/i.test(s)?s:'#'; }
      function fmtDt(raw){
        if(!raw) return {m:'SOON',d:'•',full:'Upcoming',t:''};
        var dt=new Date(raw); if(isNaN(dt.getTime())) return {m:'EVENT',d:'•',full:String(raw),t:''};
        return {
          m: dt.toLocaleDateString('en-US',{month:'short'}).toUpperCase(),
          d: String(dt.getDate()),
          full: dt.toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric'}),
          t: dt.toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'})
        };
      }
      function fmtCountdown(ms){
        if(ms<=0) return null;
        var s=Math.floor(ms/1000);
        return {d:Math.floor(s/86400),h:Math.floor((s%86400)/3600),m:Math.floor((s%3600)/60),s:s%60};
      }
      function countdownHtml(cd){
        if(!cd) return '';
        return '<div class="s-countdown">' +
          [['Days',cd.d],['Hrs',cd.h],['Min',cd.m],['Sec',cd.s]].map(function(u){
            return '<div class="s-cd-box"><div class="s-cd-val">'+String(u[1]).padStart(2,'0')+'</div><div class="s-cd-lbl">'+u[0]+'</div></div>';
          }).join('') + '</div>';
      }
      function nextServiceFromTimes(times){
        if(!Array.isArray(times)||!times.length) return null;
        var days=[[/\\bsun/i,0],[/\\bmon/i,1],[/\\btue/i,2],[/\\bwed/i,3],[/\\bthu/i,4],[/\\bfri/i,5],[/\\bsat/i,6]];
        var now=new Date(), cands=[];
        times.forEach(function(svc){
          var dm=days.find(function(x){return x[0].test(String(svc.day||''));});
          if(!dm) return;
          var re=/(\\d{1,2})(?::(\\d{2}))?\\s*(am|pm)?/gi, m, matches=[];
          while((m=re.exec(String(svc.time||'')))!==null) matches.push(m);
          var fb='';
          for(var i=matches.length-1;i>=0;i--){
            var mer=(matches[i][3]||'').toLowerCase(); if(mer) fb=mer;
            var hr=Number(matches[i][1]), min=Number(matches[i][2]||0);
            var eff=mer||fb||(hr>=7&&hr<=11?'am':'pm');
            if(eff==='pm'&&hr<12) hr+=12; if(eff==='am'&&hr===12) hr=0;
            var tgt=new Date(now.getTime());
            tgt.setDate(now.getDate()+((dm[1]-now.getDay()+7)%7));
            tgt.setHours(hr,min,0,0);
            if(tgt.getTime()<=now.getTime()) tgt.setDate(tgt.getDate()+7);
            cands.push({label:svc.label||'Worship Service',day:svc.day,timeText:matches[i][0].trim(),target:tgt});
          }
        });
        cands.sort(function(a,b){return a.target.getTime()-b.target.getTime();});
        return cands[0]||null;
      }

      function gridClass(cols){
        var c = String(cols || '3');
        if (c === '2') return 's-cols-2';
        if (c === '4') return 's-cols-4';
        return 's-cols-3';
      }
      function focusCss(raw, legacyPos){
        var defY = legacyPos === 'top' ? 15 : legacyPos === 'bottom' ? 85 : 50;
        var x = 50, y = defY, z = 1;
        if (raw && typeof raw === 'object') {
          var rx = Number(raw.x), ry = Number(raw.y), rz = Number(raw.zoom);
          if (isFinite(rx)) x = Math.max(0, Math.min(100, Math.round(rx * 10) / 10));
          if (isFinite(ry)) y = Math.max(0, Math.min(100, Math.round(ry * 10) / 10));
          if (isFinite(rz)) z = Math.max(1, Math.min(2.2, Math.round(rz * 100) / 100));
        }
        var pos = x + '% ' + y + '%';
        if (z > 1.005) return { css: 'object-position:'+pos+';transform:scale('+z+');transform-origin:'+pos+';', zoomed: true };
        return { css: 'object-position:'+pos+';', zoomed: false };
      }
      function bgInfo(cfg){
        var u = typeof cfg.backgroundImageUrl === 'string' ? cfg.backgroundImageUrl.trim() : '';
        if (!u || !/^https?:\\/\\//i.test(u)) return null;
        var ov = (cfg.backgroundOverlay === 'brand' || cfg.backgroundOverlay === 'light') ? cfg.backgroundOverlay : 'dark';
        var rawPct = Number(cfg.backgroundOverlayOpacity);
        var pct = isFinite(rawPct) ? Math.max(15, Math.min(90, Math.round(rawPct))) : 60;
        var f = focusCss(cfg.backgroundFocus, cfg.backgroundPosition);
        var plc = cfg.backgroundPlacement === 'section' ? 'section' : 'card';
        return { url: u, overlay: ov, opacity: pct / 100, styleCss: f.css, placement: plc, isLight: ov === 'light' };
      }
      function bgLayers(bg, extraDarken){
        if (!bg || bg.placement !== 'card') return '';
        var img = '<img class="s-bg-img" alt="" aria-hidden="true" loading="lazy" decoding="async" src="'+esc(bg.url)+'" style="'+bg.styleCss+'" />';
        if (bg.overlay === 'brand') {
          var vig = extraDarken ? 'linear-gradient(180deg,rgba(127,29,29,.55) 0%,rgba(15,23,42,.55) 100%)' : 'linear-gradient(180deg,rgba(15,23,42,.14) 0%,rgba(15,23,42,.34) 100%)';
          return img + '<div class="s-bg-scrim" aria-hidden="true" style="background:var(--primary);opacity:'+bg.opacity+'"></div><div class="s-bg-scrim" aria-hidden="true" style="background:'+vig+'"></div>';
        }
        if (bg.overlay === 'light') {
          return img + '<div class="s-bg-scrim" aria-hidden="true" style="background:#ffffff;opacity:'+bg.opacity+'"></div>';
        }
        var dg = extraDarken ? 'linear-gradient(180deg,rgba(127,29,29,.88) 0%,rgba(15,23,42,.94) 100%)' : 'linear-gradient(180deg,rgba(15,23,42,.82) 0%,rgba(15,23,42,.96) 100%)';
        return img + '<div class="s-bg-scrim" aria-hidden="true" style="background:'+dg+';opacity:'+bg.opacity+'"></div>';
      }

      document.querySelectorAll('.barnabas-live-tool').forEach(function(el){
        var type = el.getAttribute('data-tool-type');
        var churchId = el.getAttribute('data-church-id');
        var cfg = {};
        try { cfg = JSON.parse(el.getAttribute('data-config') || '{}'); } catch(e){}

        // 1. Live Events & Registrations (Tiles, Poster, List, Simplified List, Customizable Table, OR Month Calendar)
        if (type === 'tool_events' || type === 'tool_registrations') {
          var isRegs = (type === 'tool_registrations' || cfg.source === 'registrations');
          var ep = isRegs ? 'registrations' : 'events';
          var qs = (isRegs && cfg.includeArchived) ? '?includeArchived=true' : '';
          fetch(API + '/api/public/' + ep + '/' + encodeURIComponent(churchId) + qs)
            .then(function(r){ return r.ok ? r.json() : []; })
            .then(function(rawList){
              var base = Array.isArray(rawList) ? rawList : [];
              var nowD = new Date();
              if (isRegs) {
                var df = cfg.dateFilter || 'future';
                if (df === 'future') base = base.filter(function(ev){ var r=ev.startsAt||ev.starts_at||ev.date; return !r || new Date(r)>=nowD; });
                else if (df === 'month') {
                  var ms=new Date(nowD.getFullYear(),nowD.getMonth(),1), me=new Date(nowD.getFullYear(),nowD.getMonth()+1,0,23,59,59);
                  base = base.filter(function(ev){ var r=ev.startsAt||ev.starts_at||ev.date; if(!r)return false; var d=new Date(r); return d>=ms&&d<=me; });
                }
              }
              if (cfg.tagFilter && String(cfg.tagFilter).trim()) {
                var tf = String(cfg.tagFilter).trim().toLowerCase();
                base = base.filter(function(ev){
                  var ts = Array.isArray(ev.tags) ? ev.tags.join(' ') : '';
                  return (ts+' '+(ev.name||ev.title||'')+' '+(ev.description||'')).toLowerCase().indexOf(tf) !== -1;
                });
              }

              var activeLayout = cfg.layout || 'cards';
              var selMonth = 'all', selTag = '', selLoc = '', searchQ = '';
              var calCur = new Date(); calCur = new Date(calCur.getFullYear(), calCur.getMonth(), 1);
              var selCalDay = '';
              var isAutoRatio = cfg.imageRatio === 'auto';
              var rawEvPs = Number(cfg.photoSize);
              var evPhotoSize = isFinite(rawEvPs) && rawEvPs > 0 ? Math.max(120, Math.min(420, Math.round(rawEvPs))) : 0;
              var evScaledH = evPhotoSize ? Math.max(110, Math.min(560, Math.round(evPhotoSize * (cfg.imageRatio === '1:1' ? 1.45 : 1)))) : 0;
              var useAutoEvImg = isAutoRatio && !evScaledH;
              var ratioStyle = evScaledH ? ('height:'+evScaledH+'px;') : (isAutoRatio ? '' : (cfg.imageRatio === '1:1' ? 'aspect-ratio:1/1;' : 'aspect-ratio:16/9;'));
              var evImgFit = cfg.imageFit === 'cover' ? 'cover' : 'contain';
              var evImgStyle = useAutoEvImg ? 'width:100%;height:auto;display:block' : ('width:100%;height:100%;object-fit:'+evImgFit+';display:block');
              var evListMediaStyle = evPhotoSize ? ('--ev-media-size:'+evPhotoSize+'px;--ev-media-h:'+Math.round(evPhotoSize*0.68)+'px;--ev-media-mob-h:'+Math.round(evPhotoSize*0.68)+'px') : '';
              var rawMax = Number(cfg.maxItems == null ? 6 : cfg.maxItems);
              var maxN = isFinite(rawMax) && rawMax > 0 ? rawMax : 0;
              var showFilters = Boolean(cfg.showSearch || cfg.showFilters);

              var monthsMap = {}, tagsMap = {}, locsMap = {};
              base.forEach(function(ev){
                var dt = new Date(ev.startsAt||ev.starts_at||ev.date||'');
                if (!isNaN(dt.getTime())) monthsMap[dt.getFullYear()+'-'+String(dt.getMonth()+1).padStart(2,'0')] = dt.toLocaleDateString('en-US',{month:'short',year:'numeric'});
                if (Array.isArray(ev.tags)) ev.tags.forEach(function(t){ if(t) tagsMap[t]=1; });
                if (ev.location && String(ev.location).trim()) locsMap[String(ev.location).trim()]=1;
              });
              var monthKeys = Object.keys(monthsMap).sort();
              var tagKeys = Object.keys(tagsMap).sort();
              var locKeys = Object.keys(locsMap).sort();

              function getLink(ev){ return safeHref(ev.registrationUrl||ev.registration_url||ev.publicUrl||ev.public_url||ev.url); }
              function getImg(ev){ return ev.imageUrl||ev.image_url||ev.logoUrl||ev.logo_url||''; }

              function renderEvents(){
                var filtered = base.filter(function(ev){
                  if (showFilters && activeLayout !== 'month') {
                    if (selMonth !== 'all') {
                      var dt = new Date(ev.startsAt||ev.starts_at||ev.date||'');
                      var mk = isNaN(dt.getTime()) ? '' : (dt.getFullYear()+'-'+String(dt.getMonth()+1).padStart(2,'0'));
                      if (mk !== selMonth) return false;
                    }
                    if (searchQ) {
                      var hay = ((ev.name||ev.title||'')+' '+(ev.location||'')+' '+(ev.description||'')).toLowerCase();
                      if (hay.indexOf(searchQ) === -1) return false;
                    }
                    if (cfg.showTagFilters && selTag && (!Array.isArray(ev.tags) || ev.tags.indexOf(selTag) === -1)) return false;
                    if (cfg.showLocationFilters && selLoc && String(ev.location||'').trim() !== selLoc) return false;
                  }
                  return true;
                });
                var items = (maxN > 0 && activeLayout !== 'month') ? filtered.slice(0, maxN) : filtered;
                var html = '';

                if (!isRegs && cfg.showFeaturedHero && base.length) {
                  var fev = base.find(function(x){return x.featured;}) || base[0];
                  var fdt = fmtDt(fev.startsAt||fev.starts_at||fev.date), fimg = getImg(fev), flnk = getLink(fev);
                  html += '<article class="s-card s-grid-2" style="padding:0;overflow:hidden;gap:0;margin-bottom:24px;align-items:stretch">' +
                    (fimg ? '<div style="'+(evPhotoSize ? ('height:'+evPhotoSize+'px;') : 'min-height:200px;')+'background:var(--surface-alt);display:flex;align-items:center;justify-content:center;overflow:hidden"><img src="'+esc(safeHref(fimg))+'" alt="'+esc(fev.name||'')+'" style="'+evImgStyle+'" /></div>' : '') +
                    '<div style="padding:24px"><span class="s-badge">Featured Event</span><h3 class="s-h3" style="font-size:1.35rem;margin:8px 0 4px">'+esc(fev.name||fev.title)+'</h3><p class="s-role" style="margin:0 0 10px">'+esc(fdt.full)+(fdt.t?' · '+esc(fdt.t):'')+(fev.location?' · '+esc(fev.location):'')+'</p>' +
                    (flnk!=='#' ? '<a class="s-btn s-btn-primary" style="padding:9px 18px;font-size:.82rem" target="_blank" rel="noopener noreferrer" href="'+esc(flnk)+'">'+esc(cfg.ctaText||'Register')+' &#8599;</a>' : '') +
                    '</div></article>';
                }

                if (!isRegs && cfg.allowViewSwitch) {
                  html += '<div style="display:flex;justify-content:flex-end;gap:6px;flex-wrap:wrap;margin-bottom:16px">' +
                    [['featured_strip','Featured'],['poster','Poster'],['cards','Tiles'],['list','List'],['table','Table'],['month','Month']].map(function(v){
                      return '<button type="button" data-ev-view="'+v[0]+'" class="s-yt-pill'+(activeLayout===v[0]?' is-active':'')+'">'+v[1]+'</button>';
                    }).join('') + '</div>';
                }

                if (showFilters && activeLayout !== 'month' && base.length) {
                  html += '<div class="s-card" style="padding:16px;margin-bottom:20px;display:grid;gap:10px">';
                  if (monthKeys.length > 1) {
                    html += '<div class="s-yt-pills"><button type="button" data-ev-mo="all" class="s-yt-pill'+(selMonth==='all'?' is-active':'')+'">All Dates ('+base.length+')</button>' +
                      monthKeys.map(function(mk){ return '<button type="button" data-ev-mo="'+esc(mk)+'" class="s-yt-pill'+(selMonth===mk?' is-active':'')+'">'+esc(monthsMap[mk])+'</button>'; }).join('') + '</div>';
                  }
                  if (cfg.showTagFilters && tagKeys.length) {
                    html += '<div class="s-yt-pills"><button type="button" data-ev-tag="" class="s-yt-pill'+(!selTag?' is-active':'')+'">All Ministries</button>' +
                      tagKeys.map(function(tk){ return '<button type="button" data-ev-tag="'+esc(tk)+'" class="s-yt-pill'+(selTag===tk?' is-active':'')+'">'+esc(tk)+'</button>'; }).join('') + '</div>';
                  }
                  if (cfg.showLocationFilters && locKeys.length > 1) {
                    html += '<div class="s-yt-pills"><button type="button" data-ev-loc="" class="s-yt-pill'+(!selLoc?' is-active':'')+'">All Locations</button>' +
                      locKeys.map(function(lk){ return '<button type="button" data-ev-loc="'+esc(lk)+'" class="s-yt-pill'+(selLoc===lk?' is-active':'')+'">'+esc(lk)+'</button>'; }).join('') + '</div>';
                  }
                  html += '<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap"><input type="search" class="s-input s-ev-q" value="'+esc(searchQ)+'" placeholder="'+(isRegs?'Search registrations...':'Search events...')+'" style="max-width:360px" /><small class="s-muted">Showing '+items.length+' of '+base.length+'</small></div></div>';
                }

                if (activeLayout === 'month' && !isRegs) {
                  var byDay = {};
                  base.forEach(function(ev){
                    var dt = new Date(ev.startsAt||ev.starts_at||ev.date||''); if(isNaN(dt.getTime())) return;
                    var k = dt.getFullYear()+'-'+String(dt.getMonth()+1).padStart(2,'0')+'-'+String(dt.getDate()).padStart(2,'0');
                    (byDay[k] = byDay[k] || []).push(ev);
                  });
                  var y=calCur.getFullYear(), mo=calCur.getMonth();
                  var first=new Date(y,mo,1).getDay(), dim=new Date(y,mo+1,0).getDate();
                  var label=calCur.toLocaleDateString('en-US',{month:'long',year:'numeric'});
                  var cells='';
                  for(var p=0;p<first;p++) cells+='<div class="s-cal-cell" style="opacity:.4;cursor:default"></div>';
                  for(var d=1;d<=dim;d++){
                    var k=y+'-'+String(mo+1).padStart(2,'0')+'-'+String(d).padStart(2,'0');
                    var evs=byDay[k]||[];
                    var dotCount = Math.min(evs.length, 3);
                    var dotsHtml = dotCount ? ('<span class="s-cal-dots" aria-hidden="true">' + Array.from({length:dotCount},function(){return '<span class="s-cal-dot"></span>';}).join('') + '</span>') : '';
                    cells+='<button type="button" class="s-cal-cell'+(selCalDay===k?' is-sel':'')+'" data-cal-day="'+k+'" aria-label="'+esc(label+' '+d+(evs.length?', '+evs.length+' event'+(evs.length===1?'':'s'):''))+'"><strong style="font-size:.8rem">'+d+'</strong>'+
                      dotsHtml+
                      evs.slice(0,2).map(function(e){return '<span class="s-cal-pill">'+esc(e.name||e.title)+'</span>';}).join('')+
                      (evs.length>2?'<small class="s-cal-more">+'+(evs.length-2)+' more</small>':'')+
                    '</button>';
                  }
                  var det='';
                  if(selCalDay){
                    var listDay=byDay[selCalDay]||[];
                    det='<div class="s-card s-cal-detail" style="margin-top:16px"><div class="s-eyebrow">Events on '+esc(selCalDay)+'</div>'+
                      (listDay.length ? listDay.map(function(ev){
                        var f=fmtDt(ev.startsAt||ev.starts_at||ev.date), lnk=getLink(ev);
                        return '<div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:12px;padding:10px 0;border-top:1px solid var(--border)"><div style="min-width:0;flex:1 1 180px"><strong>'+esc(ev.name||ev.title)+'</strong><div class="s-muted" style="font-size:.82rem">'+esc(f.t)+(ev.location?' · '+esc(ev.location):'')+'</div></div>'+(lnk!=='#'?'<a class="s-btn s-btn-primary" style="padding:8px 14px;font-size:.8rem" target="_blank" rel="noopener noreferrer" href="'+esc(lnk)+'">'+esc(cfg.ctaText||'Details')+'</a>':'')+'</div>';
                      }).join('') : '<p class="s-muted" style="margin:0">No events scheduled on this date.</p>')+'</div>';
                  }
                  html += '<div class="s-card" style="padding:0;overflow:hidden"><div style="padding:14px 16px;background:var(--surface-alt);display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap"><strong>'+esc(label)+'</strong><div style="display:flex;gap:6px"><button type="button" class="s-dialog-btn" data-cal-nav="-1" aria-label="Previous month">&lsaquo;</button><button type="button" class="s-dialog-btn" data-cal-today="1">Today</button><button type="button" class="s-dialog-btn" data-cal-nav="1" aria-label="Next month">&rsaquo;</button></div></div><div style="display:grid;grid-template-columns:repeat(7,1fr);text-align:center;font-size:.7rem;font-weight:700;padding:8px 0;color:var(--muted)"><div>S<span class="s-cal-day-rest">un</span></div><div>M<span class="s-cal-day-rest">on</span></div><div>T<span class="s-cal-day-rest">ue</span></div><div>W<span class="s-cal-day-rest">ed</span></div><div>T<span class="s-cal-day-rest">hu</span></div><div>F<span class="s-cal-day-rest">ri</span></div><div>S<span class="s-cal-day-rest">at</span></div></div><div class="s-cal-grid">'+cells+'</div></div>'+det;
                } else if (!items.length) {
                  html += '<div class="s-card">No upcoming '+(isRegs?'registrations':'events')+' match your criteria.</div>';
                } else if (activeLayout === 'featured_strip') {
                  var lead = items.find(function(x){return x.featured;}) || items[0];
                  var strip = items.filter(function(x){return x !== lead;}).slice(0, 3);
                  var lf = fmtDt(lead.startsAt||lead.starts_at||lead.date), limg = getImg(lead), llnk = getLink(lead);
                  var ldesc = lead.description ? String(lead.description).replace(/<[^>]+>/g,'').trim().slice(0, 220) : '';
                  var lFit = cfg.imageFit === 'contain' ? 'contain' : 'cover';
                  html += '<article class="s-card s-ev-feat-split">' +
                    '<div class="s-ev-feat-media" style="'+(limg?'':'background:linear-gradient(135deg,var(--primary),#0f172a)')+'">' +
                      (limg ? '<img loading="lazy" src="'+esc(safeHref(limg))+'" alt="'+esc(lead.name||lead.title||'')+'" style="width:100%;height:100%;object-fit:'+lFit+';display:block" />' : '<div style="padding:28px;text-align:center;color:#fff"><div style="font-size:.75rem;font-weight:800;letter-spacing:.16em;opacity:.8">'+esc(lf.m)+' '+esc(lf.d)+'</div><div style="font-family:var(--font-h);font-size:1.5rem;font-weight:700;margin-top:4px">'+esc(lead.name||lead.title||'')+'</div></div>') +
                    '</div>' +
                    '<div class="s-ev-feat-body">' +
                      '<div style="font-size:.82rem;font-weight:700;color:var(--primary)">'+esc(lf.full)+(lf.t?' · '+esc(lf.t):'')+'</div>' +
                      '<h3 class="s-h3" style="font-family:var(--font-h);font-size:1.65rem;margin:0">'+esc(lead.name||lead.title)+'</h3>' +
                      (ldesc ? '<p class="s-muted" style="margin:0;line-height:1.6">'+esc(ldesc)+'</p>' : '') +
                      (lead.location ? '<div class="s-muted" style="font-size:.82rem">&#128205; '+esc(lead.location)+'</div>' : '') +
                      (llnk!=='#' ? '<div style="margin-top:8px"><a class="s-btn s-btn-primary" target="_blank" rel="noopener noreferrer" href="'+esc(llnk)+'">'+esc(cfg.ctaText||'Learn More')+' &rarr;</a></div>' : '') +
                    '</div></article>';
                  if (strip.length) {
                    html += '<div class="s-card s-ev-strip-3">' + strip.map(function(ev){
                      var ef = fmtDt(ev.startsAt||ev.starts_at||ev.date), elnk = getLink(ev);
                      var shortMo = ef.m ? (ef.m.charAt(0) + ef.m.slice(1).toLowerCase()) : '';
                      var inner = '<div style="font-size:.78rem;font-weight:700;color:var(--primary)">'+esc(shortMo)+' '+esc(ef.d)+(ef.t?' · '+esc(ef.t):'')+'</div>' +
                        '<div style="font-weight:700;font-size:.95rem;line-height:1.35">'+esc(ev.name||ev.title)+'</div>' +
                        (ev.location ? '<div class="s-muted" style="font-size:.76rem">'+esc(ev.location)+'</div>' : '');
                      return elnk!=='#' ? '<a class="s-ev-strip-item" target="_blank" rel="noopener noreferrer" href="'+esc(elnk)+'">'+inner+'</a>' : '<div class="s-ev-strip-item">'+inner+'</div>';
                    }).join('') + '</div>';
                  }
                } else if (activeLayout === 'simplified_list') {
                  html += '<div class="s-stack">' + items.map(function(ev){
                    var f=fmtDt(ev.startsAt||ev.starts_at||ev.date), lnk=getLink(ev);
                    return '<div class="s-card" style="padding:16px 20px;display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:12px"><div><strong>'+esc(ev.name||ev.title)+'</strong><div class="s-muted" style="font-size:.82rem">'+esc(f.full)+(f.t?' · '+esc(f.t):'')+(ev.location?' · '+esc(ev.location):'')+'</div></div>'+(lnk!=='#'?'<a class="s-btn s-btn-primary" style="padding:8px 16px;font-size:.82rem" target="_blank" rel="noopener noreferrer" href="'+esc(lnk)+'">'+esc(cfg.ctaText||'More Info')+' &#8599;</a>':'')+'</div>';
                  }).join('') + '</div>';
                } else if (activeLayout === 'list') {
                  html += '<div class="s-stack">' + items.map(function(ev){
                    var f=fmtDt(ev.startsAt||ev.starts_at||ev.date), lnk=getLink(ev), img=getImg(ev);
                    return '<article class="s-card" style="padding:0;overflow:hidden;display:flex;flex-wrap:wrap">' +
                      (img ? '<div class="s-ev-list-media"'+(evListMediaStyle ? ' style="'+evListMediaStyle+'"' : '')+'><img loading="lazy" src="'+esc(safeHref(img))+'" alt="'+esc(ev.name||'')+'" style="'+evImgStyle+'" /></div>' : '') +
                      '<div style="flex:1;min-width:min(100%,220px);padding:20px;display:flex;flex-direction:column"><div class="s-role" style="margin-top:0">'+esc(f.full)+(f.t?' · '+esc(f.t):'')+'</div><h3 class="s-h3" style="margin-top:2px">'+esc(ev.name||ev.title)+'</h3>' +
                      (ev.location ? '<p class="s-muted" style="font-size:.84rem;margin:2px 0 8px">&#128205; '+esc(ev.location)+'</p>' : '') +
                      (ev.description ? '<p class="s-muted" style="font-size:.88rem;margin:0 0 12px">'+esc(String(ev.description).replace(/<[^>]+>/g,'').slice(0,180))+'</p>' : '') +
                      (lnk!=='#' ? '<div style="margin-top:auto"><a class="s-btn s-btn-primary" style="padding:8px 16px;font-size:.82rem" target="_blank" rel="noopener noreferrer" href="'+esc(lnk)+'">'+esc(cfg.ctaText||'Details')+' &#8599;</a></div>' : '') +
                      '</div></article>';
                  }).join('') + '</div>';
                } else if (activeLayout === 'poster') {
                  html += '<div class="'+gridClass(cfg.gridCols)+'">' + items.map(function(ev){
                    var f=fmtDt(ev.startsAt||ev.starts_at||ev.date), lnk=getLink(ev), img=getImg(ev);
                    var pillStyle = cfg.posterCtaAccent ? 'background:var(--primary);color:#fff' : 'background:rgba(255,255,255,.95);color:#0f172a';
                    return '<article class="s-card" style="padding:0;overflow:hidden;display:flex;flex-direction:column">' +
                      '<div style="position:relative;width:100%;'+(useAutoEvImg?'min-height:160px;':ratioStyle)+'background:'+(img?'var(--surface-alt)':'linear-gradient(135deg,var(--primary),#1e293b)')+';display:flex;align-items:center;justify-content:center;overflow:hidden">' +
                        (img ? '<img loading="lazy" src="'+esc(safeHref(img))+'" alt="'+esc(ev.name||'')+'" style="'+evImgStyle+'" />' : '') +
                        '<span style="position:absolute;top:12px;left:12px;padding:4px 12px;border-radius:999px;background:rgba(255,255,255,.95);color:#0f172a;font-size:.74rem;font-weight:800">'+esc(f.full)+'</span>' +
                        (lnk!=='#' ? '<a target="_blank" rel="noopener noreferrer" href="'+esc(lnk)+'" style="position:absolute;top:12px;right:12px;padding:4px 12px;border-radius:999px;font-size:.74rem;font-weight:800;text-decoration:none;'+pillStyle+'">'+esc(cfg.posterCtaText||'Register')+'</a>' : '') +
                      '</div><div style="padding:18px;text-align:center"><h3 class="s-h3" style="margin:0 0 4px">'+esc(ev.name||ev.title)+'</h3><div class="s-muted" style="font-size:.8rem">'+esc([f.full,f.t,ev.location].filter(Boolean).join(' · '))+'</div></div></article>';
                  }).join('') + '</div>';
                } else if (activeLayout === 'table') {
                  var ts = cfg.tableStyle || 'clean', th = cfg.tableHeaderStyle || 'accent', td = cfg.tableDensity || 'comfortable', tdf = cfg.tableDateFormat || 'badge';
                  var pad = td==='compact'?'10px 14px':td==='spacious'?'20px 24px':'16px 20px';
                  var hdrStyle = th==='accent'?'background:var(--primary);color:#fff':th==='tinted'?'background:var(--surface-alt);color:var(--primary)':'background:var(--surface-alt);color:var(--muted);border-bottom:1px solid var(--border)';
                  html += (ts==='card' ? '<div class="s-stack">' : '<div class="s-card" style="padding:0;overflow:hidden;'+(ts==='bordered'?'border:2px solid var(--border);':'')+'">' + (th!=='hidden'?'<div style="padding:11px 18px;font-size:.72rem;font-weight:800;text-transform:uppercase;letter-spacing:.12em;display:flex;justify-content:space-between;'+hdrStyle+'"><span>Upcoming Schedule</span><span>'+items.length+' Events</span></div>':'')) +
                    items.map(function(ev, idx){
                      var f=fmtDt(ev.startsAt||ev.starts_at||ev.date), lnk=getLink(ev);
                      var dtObj = ev.startsAt||ev.starts_at||ev.date ? new Date(ev.startsAt||ev.starts_at||ev.date) : null;
                      var numDt = dtObj && !isNaN(dtObj.getTime()) ? ((dtObj.getMonth()+1)+'/'+dtObj.getDate()+'/'+String(dtObj.getFullYear()).slice(-2)) : f.full;
                      var bg = (ts==='striped' && idx%2===1) ? 'background:var(--surface-alt);' : '';
                      var rowCls = ts==='card' ? 'class="s-card"' : '';
                      return '<div '+rowCls+' style="padding:'+pad+';'+bg+(ts==='card'?'':'border-bottom:1px solid var(--border);')+'display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:14px">' +
                        '<div style="display:flex;align-items:center;gap:14px">' +
                          (tdf==='badge' ? '<div style="min-width:52px;padding:6px;border-radius:10px;background:var(--surface-alt);color:var(--primary);text-align:center;font-weight:800"><div style="font-size:.65rem">'+esc(f.m)+'</div><div style="font-size:1.15rem;line-height:1">'+esc(f.d)+'</div></div>' : '<strong style="color:var(--primary);font-size:.82rem;min-width:78px">'+esc(tdf==='numeric'?numDt:f.full)+'</strong>') +
                          '<div><strong>'+esc(ev.name||ev.title||'Event')+'</strong><div class="s-muted" style="font-size:.82rem">'+(cfg.showTime!==false?esc(f.full)+(f.t?' · '+esc(f.t):''):'')+(cfg.showLocation!==false&&ev.location?' · '+esc(ev.location):'')+'</div>'+(cfg.showDescription&&ev.description?'<div class="s-muted" style="font-size:.8rem;margin-top:4px">'+esc(String(ev.description).replace(/<[^>]+>/g,'').slice(0,140))+'</div>':'')+'</div></div>' +
                        (cfg.showAction!==false && lnk!=='#' ? '<a class="s-btn s-btn-primary" style="padding:8px 16px;font-size:.82rem" target="_blank" rel="noopener noreferrer" href="'+esc(lnk)+'">'+esc(cfg.ctaText||'Details')+'</a>' : '') + '</div>';
                    }).join('') + '</div>';
                } else {
                  html += '<div class="'+gridClass(cfg.gridCols)+'">' + items.map(function(ev){
                    var f=fmtDt(ev.startsAt||ev.starts_at||ev.date), lnk=getLink(ev), img=getImg(ev);
                    var descTxt = ev.description ? String(ev.description).replace(/<[^>]+>/g,'').trim().slice(0,180) : '';
                    return '<article class="s-card" style="padding:0;overflow:hidden;display:flex;flex-direction:column">' +
                      (img ? '<div style="width:100%;'+ratioStyle+'background:var(--surface-alt);display:flex;align-items:center;justify-content:center;overflow:hidden"><img loading="lazy" src="'+esc(safeHref(img))+'" alt="'+esc(ev.name||'Event')+'" style="'+evImgStyle+'" /></div>' : '') +
                      '<div style="padding:20px;flex:1;display:flex;flex-direction:column">' +
                      (cfg.showTime !== false ? '<div class="s-role" style="margin-top:0">'+esc(f.full)+(f.t?' · '+esc(f.t):'')+'</div>' : '') +
                      '<h3 class="s-h3" style="margin-top:2px">'+esc(ev.name||ev.title||'Event')+'</h3>' +
                      (cfg.showLocation !== false && ev.location ? '<p class="s-muted" style="font-size:.84rem;margin:4px 0 8px">&#128205; '+esc(ev.location)+'</p>' : '') +
                      (descTxt ? '<p class="s-muted s-clamp-2" style="font-size:.88rem;margin:0 0 12px">'+esc(descTxt)+'</p>' : '') +
                      (lnk!=='#' ? '<div style="margin-top:auto;padding-top:8px"><a class="s-btn s-btn-primary" style="padding:9px 18px;font-size:.82rem" target="_blank" rel="noopener noreferrer" href="'+esc(lnk)+'">'+esc(cfg.ctaText||'Details')+' &#8599;</a></div>' : '') +
                      '</div></article>';
                  }).join('') + '</div>';
                }

                if (!isRegs && cfg.showWeeklyRhythm && cfg.weeklyRhythmText) {
                  html += '<div class="s-card" style="margin-top:20px;padding:16px 20px;display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:12px"><div style="font-size:.84rem"><strong style="color:var(--primary);text-transform:uppercase;letter-spacing:.08em;margin-right:8px">Weekly Rhythm:</strong>'+esc(String(cfg.weeklyRhythmText).replace(/\\|/g,' · '))+'</div>'+(cfg.planVisitUrl?'<a class="s-link-more" href="'+esc(safeHref(cfg.planVisitUrl))+'">Plan Your Visit &rarr;</a>':'')+'</div>';
                }
                if (!isRegs && cfg.showCalendarLink && base[0] && base[0].churchCenterCalendarUrl) {
                  html += '<div style="margin-top:12px;text-align:right"><a class="s-link-more" target="_blank" rel="noopener noreferrer" href="'+esc(safeHref(base[0].churchCenterCalendarUrl))+'">Open Live Calendar &#8599;</a></div>';
                }

                el.innerHTML = html;
                el.querySelectorAll('[data-ev-view]').forEach(function(b){ b.onclick=function(){ activeLayout=b.getAttribute('data-ev-view'); renderEvents(); }; });
                el.querySelectorAll('[data-ev-mo]').forEach(function(b){ b.onclick=function(){ selMonth=b.getAttribute('data-ev-mo'); renderEvents(); }; });
                el.querySelectorAll('[data-ev-tag]').forEach(function(b){ b.onclick=function(){ selTag=b.getAttribute('data-ev-tag'); renderEvents(); }; });
                el.querySelectorAll('[data-ev-loc]').forEach(function(b){ b.onclick=function(){ selLoc=b.getAttribute('data-ev-loc'); renderEvents(); }; });
                el.querySelectorAll('[data-cal-nav]').forEach(function(b){ b.onclick=function(){ calCur=new Date(calCur.getFullYear(),calCur.getMonth()+Number(b.getAttribute('data-cal-nav')),1); renderEvents(); }; });
                el.querySelectorAll('[data-cal-today]').forEach(function(b){ b.onclick=function(){ var t=new Date(); calCur=new Date(t.getFullYear(),t.getMonth(),1); selCalDay=t.getFullYear()+'-'+String(t.getMonth()+1).padStart(2,'0')+'-'+String(t.getDate()).padStart(2,'0'); renderEvents(); var dEl=el.querySelector('.s-cal-detail'); if(dEl&&window.innerWidth<=640) dEl.scrollIntoView({behavior:'smooth',block:'nearest'}); }; });
                el.querySelectorAll('[data-cal-day]').forEach(function(b){ b.onclick=function(){ selCalDay=b.getAttribute('data-cal-day'); renderEvents(); var dEl=el.querySelector('.s-cal-detail'); if(dEl&&window.innerWidth<=640) dEl.scrollIntoView({behavior:'smooth',block:'nearest'}); }; });
                var qi = el.querySelector('.s-ev-q');
                if (qi) {
                  qi.addEventListener('input', function(){ searchQ = qi.value.trim().toLowerCase(); renderEvents(); var nq=el.querySelector('.s-ev-q'); if(nq){nq.focus(); nq.setSelectionRange(nq.value.length,nq.value.length);} });
                }
              }
              renderEvents();
            }).catch(function(){ el.innerHTML = ''; });
        }

        // 2. Featured Single Event Spotlight (Hero, Card, OR Compact)
        else if (type === 'tool_featured_event') {
          var src = cfg.source || 'auto';
          var pinned = cfg.eventId || '';
          Promise.resolve(src === 'auto' && !pinned
            ? fetch(API + '/api/public/featured-event/' + encodeURIComponent(churchId)).then(function(r){return r.ok?r.json():null;}).catch(function(){return null;})
            : null
          ).then(function(feat){
            var effId = pinned || (feat && feat.eventId) || '';
            var ep = (src === 'registrations' || (feat && feat.eventSource === 'registrations')) ? 'registrations' : 'events';
            return fetch(API + '/api/public/' + ep + '/' + encodeURIComponent(churchId)).then(function(r){return r.ok?r.json():[];}).then(function(list){
              var arr = Array.isArray(list) ? list : [];
              return (effId && arr.find(function(x){return String(x.id)===String(effId);})) || arr.find(function(x){return x.featured;}) || arr[0] || null;
            });
          }).then(function(ev){
            if (!ev) { el.innerHTML = '<div class="s-card">No featured event posted right now.</div>'; return; }
            var dtRaw = ev.startsAt || ev.starts_at || ev.date;
            var dt = dtRaw ? new Date(dtRaw) : null;
            var validDt = dt && !isNaN(dt.getTime()) ? dt : null;
            var img = ev.imageUrl || ev.image_url || ev.logoUrl || ev.logo_url || '';
            var link = safeHref(ev.publicUrl || ev.public_url || ev.registrationUrl || ev.registration_url || ev.url);
            var st = cfg.eventStyle || 'card';
            var showLoc = cfg.showLocation !== false;
            var dateStr = validDt ? (validDt.toLocaleDateString('en-US',{weekday:'long',month:'long',day:'numeric'})+' · '+validDt.toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'})) : '';

            var featFit = cfg.imageFit === 'cover' ? 'cover' : 'contain';
            var featAuto = cfg.imageRatio === 'auto';
            var rawFeatPs = Number(cfg.photoSize);
            var featPhotoSize = isFinite(rawFeatPs) && rawFeatPs > 0 ? Math.max(140, Math.min(460, Math.round(rawFeatPs))) : 0;
            var featScaledH = featPhotoSize ? Math.max(120, Math.min(560, Math.round(featPhotoSize * (cfg.imageRatio === '1:1' ? 1.45 : 1)))) : 0;
            var featUseAutoImg = featAuto && !featScaledH;
            var featImgStyle = featUseAutoImg ? 'width:100%;height:auto;display:block' : ('position:absolute;inset:0;width:100%;height:100%;object-fit:'+featFit+';display:block');
            if (st === 'hero') {
              el.innerHTML = '<article style="position:relative;overflow:hidden;border-radius:var(--r-card);min-height:'+(featPhotoSize ? Math.max(260, featPhotoSize + 120) : 360)+'px;display:flex;align-items:flex-end;padding:36px;color:#fff;background:'+(img?'linear-gradient(to top,rgba(15,23,42,.92),rgba(15,23,42,.35)),url('+esc(safeHref(img))+') center/cover':'linear-gradient(135deg,var(--primary),#0f172a)')+'">' +
                '<div style="max-width:640px"><span class="s-pill">Featured Event</span><h3 class="s-h1" style="font-size:clamp(1.8rem,4vw,2.8rem);margin:6px 0 10px">'+esc(ev.name||ev.title)+'</h3>' +
                (dateStr ? '<p style="margin:0 0 8px;opacity:.92;font-weight:700">'+esc(dateStr)+'</p>' : '') +
                (showLoc && ev.location ? '<p style="margin:0 0 14px;opacity:.85">&#128205; '+esc(ev.location)+'</p>' : '') +
                '<div class="s-feat-cd" style="margin-bottom:18px"></div>' +
                (link!=='#' ? '<a class="s-btn s-btn-primary" target="_blank" rel="noopener noreferrer" href="'+esc(link)+'">'+esc(cfg.ctaText||'Register Now')+' &#8599;</a>' : '') + '</div></article>';
            } else if (st === 'compact') {
              var compactThumbW = featPhotoSize ? Math.round(featPhotoSize * 0.55) : 96;
              el.innerHTML = '<article class="s-card" style="padding:18px 22px;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:16px">' +
                '<div style="display:flex;align-items:center;gap:14px">' +
                  (img ? '<div style="width:'+compactThumbW+'px;aspect-ratio:16/9;border-radius:10px;background:var(--surface-alt);display:flex;align-items:center;justify-content:center;overflow:hidden;flex-shrink:0"><img src="'+esc(safeHref(img))+'" alt="'+esc(ev.name||'')+'" style="width:100%;height:100%;object-fit:'+featFit+';display:block" /></div>' : '') +
                  '<div><div class="s-eyebrow" style="margin-bottom:2px">Featured'+(dateStr?' · '+esc(dateStr):'')+'</div><strong style="font-size:1.05rem">'+esc(ev.name||ev.title)+'</strong>'+(showLoc&&ev.location?'<div class="s-muted" style="font-size:.82rem">&#128205; '+esc(ev.location)+'</div>':'')+'</div></div>' +
                (link!=='#' ? '<a class="s-btn s-btn-primary" style="padding:10px 18px;font-size:.85rem" target="_blank" rel="noopener noreferrer" href="'+esc(link)+'">'+esc(cfg.ctaText||'Register Now')+' &#8599;</a>' : '') + '</article>';
            } else {
              var featRatio = featScaledH ? ('height:'+featScaledH+'px;') : (featAuto ? 'min-height:200px;' : (cfg.imageRatio === '1:1' ? 'aspect-ratio:1/1;' : 'aspect-ratio:16/9;'));
              el.innerHTML = '<article class="s-card s-grid-2" style="padding:0;overflow:hidden;gap:0;align-items:stretch">' +
                '<div style="background:'+(img?'var(--surface-alt)':'linear-gradient(135deg,var(--primary),#0f172a)')+';padding:16px;display:flex;align-items:center;justify-content:center">' +
                  '<div style="position:relative;width:100%;'+featRatio+(img?'border-radius:calc(var(--r-card) * 0.55);':'')+'color:#fff;display:flex;align-items:center;justify-content:center;overflow:hidden">' +
                    (img ? '<img src="'+esc(safeHref(img))+'" alt="'+esc(ev.name||'Featured Event')+'" style="'+featImgStyle+'" />'
                      : (validDt ? '<div style="text-align:center;padding:24px"><div style="font-size:.8rem;font-weight:800;text-transform:uppercase;letter-spacing:.18em">'+esc(validDt.toLocaleDateString('en-US',{month:'long'}))+'</div><div style="font-size:3.5rem;font-weight:800;line-height:1">'+validDt.getDate()+'</div></div>' : '')) +
                  '</div>' +
                '</div>' +
                '<div style="padding:28px"><span class="s-badge">Featured Event</span><h3 class="s-h2" style="font-size:1.8rem;margin:10px 0">'+esc(ev.name||ev.title)+'</h3>' +
                  (dateStr ? '<p class="s-muted" style="font-size:.9rem;margin:0 0 8px">'+esc(dateStr)+'</p>' : '') +
                  (showLoc && ev.location ? '<p class="s-muted" style="font-size:.88rem;margin:0 0 12px">&#128205; '+esc(ev.location)+'</p>' : '') +
                  (ev.description ? '<p class="s-muted" style="font-size:.9rem;margin:0 0 18px">'+esc(String(ev.description).replace(/<[^>]+>/g,'').slice(0,220))+'</p>' : '') +
                  '<div class="s-feat-cd" style="margin-bottom:18px"></div>' +
                  (link!=='#' ? '<a class="s-btn s-btn-primary" target="_blank" rel="noopener noreferrer" href="'+esc(link)+'">'+esc(cfg.ctaText||'Register Now')+' &#8599;</a>' : '') +
                '</div></article>';
            }
            if (validDt && cfg.showCountdown !== false) {
              var cdEl = el.querySelector('.s-feat-cd');
              function tick(){ if(cdEl) cdEl.innerHTML = countdownHtml(fmtCountdown(validDt.getTime()-Date.now())); }
              tick(); setInterval(tick, 1000);
            }
          }).catch(function(){ el.innerHTML = ''; });
        }

        // 3. Groups Directory (Grid or List + Photos + Tags + Interactive Type Filter Pills)
        else if (type === 'tool_groups') {
          fetch(API + '/api/public/groups/' + encodeURIComponent(churchId))
            .then(function(r){ return r.ok ? r.json() : []; })
            .then(function(list){
              var base = Array.isArray(list) && list.length ? list : (cfg.fallbackGroups || []);
              if (cfg.groupType && String(cfg.groupType).trim()) {
                var gt = String(cfg.groupType).trim().toLowerCase();
                base = base.filter(function(g){ return String(g.groupTypeName||g.groupType||'').toLowerCase().indexOf(gt) !== -1; });
              }
              if (!base.length) { el.innerHTML = '<div class="s-card">Groups coming soon.</div>'; return; }
              var typesMap = {};
              base.forEach(function(g){ var t = g.groupTypeName||g.groupType; if(t) typesMap[t]=1; });
              var typeKeys = Object.keys(typesMap).sort();
              var selType = '', searchQ = '';
              var rawGrpPs = Number(cfg.photoSize);
              var grpPhotoSize = isFinite(rawGrpPs) && rawGrpPs > 0 ? Math.max(120, Math.min(400, Math.round(rawGrpPs))) : 0;
              var grpScaledH = grpPhotoSize ? Math.max(110, Math.min(520, Math.round(grpPhotoSize * (cfg.imageRatio === '1:1' ? 1.45 : 1)))) : 0;
              var ratioStyle = grpScaledH ? ('height:'+grpScaledH+'px') : (cfg.imageRatio === '1:1' ? 'aspect-ratio:1/1' : 'aspect-ratio:16/9');
              var grpListMediaStyle = grpPhotoSize ? ('--ev-media-size:'+grpPhotoSize+'px;--ev-media-h:'+Math.round(grpPhotoSize*0.68)+'px;--ev-media-mob-h:'+Math.round(grpPhotoSize*0.68)+'px') : '--ev-media-size:220px;--ev-media-h:150px';
              var rawMax = Number(cfg.maxItems == null ? 12 : cfg.maxItems);
              var maxN = isFinite(rawMax) && rawMax > 0 ? rawMax : 0;
              var showTags = cfg.showTags !== false;
              var showSearch = cfg.showSearch !== false;

              function drawGroups(){
                var filtered = base.filter(function(g){
                  if (selType && String(g.groupTypeName||g.groupType||'') !== selType) return false;
                  if (searchQ && ((g.name||'')+' '+(g.groupTypeName||g.groupType||'')+' '+(g.schedule||'')+' '+(g.description||'')).toLowerCase().indexOf(searchQ) === -1) return false;
                  return true;
                });
                var items = maxN > 0 ? filtered.slice(0, maxN) : filtered;
                var h = '';
                if (showSearch) {
                  h += '<div class="s-card" style="padding:16px;margin-bottom:20px;display:grid;gap:10px">';
                  if (typeKeys.length > 1) {
                    h += '<div class="s-yt-pills"><button type="button" data-grp-type="" class="s-yt-pill'+(!selType?' is-active':'')+'">All Groups ('+base.length+')</button>' +
                      typeKeys.map(function(tk){ return '<button type="button" data-grp-type="'+esc(tk)+'" class="s-yt-pill'+(selType===tk?' is-active':'')+'">'+esc(tk)+'</button>'; }).join('') + '</div>';
                  }
                  h += '<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap"><input type="search" class="s-input s-grp-q" value="'+esc(searchQ)+'" placeholder="Search groups by name, type, or schedule..." style="max-width:360px" /><small class="s-muted">Showing '+items.length+' '+(items.length===1?'group':'groups')+'</small></div></div>';
                }
                if (!items.length) {
                  h += '<div class="s-card">No groups match your search.</div>';
                } else if (cfg.layout === 'list') {
                  h += '<div class="s-stack">' + items.map(function(g){
                    var link = safeHref(g.publicUrl || g.churchCenterUrl);
                    var tLbl = g.groupTypeName || g.groupType || '';
                    var loc = g.locationTypePreference === 'virtual' ? 'Online' : g.locationTypePreference === 'physical' ? 'In Person' : (g.locationTypePreference || '');
                    return '<article class="s-card" style="padding:0;overflow:hidden;display:flex;flex-wrap:wrap">' +
                      (g.headerImage ? '<div class="s-ev-list-media" style="'+grpListMediaStyle+'"><img loading="lazy" src="'+esc(safeHref(g.headerImage))+'" alt="'+esc(g.name||'')+'" style="width:100%;height:100%;object-fit:cover;display:block" /></div>' : '') +
                      '<div style="flex:1;min-width:min(100%,220px);padding:20px;display:flex;flex-direction:column">' +
                        (showTags && (tLbl||loc) ? '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px">'+(tLbl?'<span class="s-badge">'+esc(tLbl)+'</span>':'')+(loc?'<span class="s-badge" style="opacity:.75">'+esc(loc)+'</span>':'')+'</div>' : '') +
                        '<h3 class="s-h3" style="margin-top:0">'+esc(g.name||'Group')+'</h3>' +
                        (cfg.showSchedule!==false && g.schedule ? '<p class="s-role" style="margin:0 0 8px">'+esc(g.schedule)+'</p>' : '') +
                        (g.description ? '<p class="s-muted" style="margin:0 0 12px;font-size:.88rem">'+esc(String(g.description).replace(/<[^>]+>/g,'').replace(/&nbsp;/g,' ').slice(0,200))+'</p>' : '') +
                        (link!=='#' ? '<div style="margin-top:auto"><a class="s-btn s-btn-primary" style="padding:8px 16px;font-size:.82rem" target="_blank" rel="noopener noreferrer" href="'+esc(link)+'">Join Group &#8599;</a></div>' : '') +
                      '</div></article>';
                  }).join('') + '</div>';
                } else {
                  h += '<div class="'+gridClass(cfg.gridCols)+'">' + items.map(function(g){
                    var link = safeHref(g.publicUrl || g.churchCenterUrl);
                    var tLbl = g.groupTypeName || g.groupType || '';
                    var loc = g.locationTypePreference === 'virtual' ? 'Online' : g.locationTypePreference === 'physical' ? 'In Person' : (g.locationTypePreference || '');
                    return '<article class="s-card" style="padding:0;overflow:hidden;display:flex;flex-direction:column">' +
                      (g.headerImage ? '<div style="width:100%;'+ratioStyle+';overflow:hidden"><img loading="lazy" src="'+esc(safeHref(g.headerImage))+'" alt="'+esc(g.name||'')+'" style="width:100%;height:100%;object-fit:cover;display:block" /></div>' : '') +
                      '<div style="padding:20px;flex:1;display:flex;flex-direction:column">' +
                        (showTags && (tLbl||loc) ? '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px">'+(tLbl?'<span class="s-badge">'+esc(tLbl)+'</span>':'')+(loc?'<span class="s-badge" style="opacity:.75">'+esc(loc)+'</span>':'')+'</div>' : '') +
                        '<h3 class="s-h3" style="margin-top:0">'+esc(g.name||'Group')+'</h3>' +
                        (cfg.showSchedule!==false && g.schedule ? '<p class="s-role">'+esc(g.schedule)+'</p>' : '') +
                        (g.description ? '<p class="s-muted" style="flex:1;font-size:.88rem">'+esc(String(g.description).replace(/<[^>]+>/g,'').replace(/&nbsp;/g,' ').slice(0,180))+'</p>' : '') +
                        (link!=='#' ? '<div style="margin-top:12px"><a class="s-btn s-btn-primary" style="padding:8px 16px;font-size:.82rem" target="_blank" rel="noopener noreferrer" href="'+esc(link)+'">Join Group &#8599;</a></div>' : '') +
                      '</div></article>';
                  }).join('') + '</div>';
                }
                el.innerHTML = h;
                el.querySelectorAll('[data-grp-type]').forEach(function(b){ b.onclick=function(){ selType=b.getAttribute('data-grp-type'); drawGroups(); }; });
                var qi = el.querySelector('.s-grp-q');
                if (qi) qi.addEventListener('input', function(){ searchQ=qi.value.trim().toLowerCase(); drawGroups(); var nq=el.querySelector('.s-grp-q'); if(nq){nq.focus(); nq.setSelectionRange(nq.value.length,nq.value.length);} });
              }
              drawGroups();
            }).catch(function(){ el.innerHTML = ''; });
        }

        // 4. Barnabas Form (Custom pco_forms schema OR Built-in Plan a Visit / Contact Inquiry)
        else if (type === 'tool_form') {
          var formUid = 'sf_' + Math.random().toString(36).slice(2, 8);
          function inferFieldInput(f){
            var hint = ((f.mapToPco||'') + ' ' + (f.id||'') + ' ' + (f.label||'')).toLowerCase();
            var t = f.type === 'date' ? 'date'
              : (f.type === 'email' || hint.indexOf('email') !== -1) ? 'email'
              : (f.type === 'phone' || /(phone|mobile|cell|sms)/.test(hint)) ? 'tel'
              : 'text';
            var ac = hint.indexOf('first') !== -1 ? 'given-name'
              : hint.indexOf('last') !== -1 ? 'family-name'
              : hint.indexOf('email') !== -1 ? 'email'
              : /(phone|mobile|cell)/.test(hint) ? 'tel'
              : (hint.indexOf('street') !== -1 || hint.indexOf('address') !== -1) ? 'street-address'
              : hint.indexOf('city') !== -1 ? 'address-level2'
              : hint.indexOf('state') !== -1 ? 'address-level1'
              : (hint.indexOf('zip') !== -1 || hint.indexOf('postal') !== -1) ? 'postal-code'
              : hint.indexOf('birth') !== -1 ? 'bday'
              : '';
            return { type: t, autoComplete: ac };
          }
          function renderDefaultInquiry(){
            var isVisit = (cfg.formPurpose || 'visit') === 'visit';
            el.innerHTML = '<form class="s-card" style="max-width:640px;margin:0 auto;display:grid;gap:14px">' +
              '<div><label for="'+formUid+'_name" style="display:block;font-size:.86rem;font-weight:700;margin-bottom:6px">Your Name <span style="color:#ef4444" aria-hidden="true">*</span></label>' +
              '<input id="'+formUid+'_name" required name="name" autocomplete="name" placeholder="Your full name" class="s-input" /></div>' +
              '<div><label for="'+formUid+'_email" style="display:block;font-size:.86rem;font-weight:700;margin-bottom:6px">Email Address <span style="color:#ef4444" aria-hidden="true">*</span></label>' +
              '<input id="'+formUid+'_email" required type="email" name="email" autocomplete="email" autocorrect="off" autocapitalize="none" placeholder="you@example.com" class="s-input" /></div>' +
              '<div><label for="'+formUid+'_phone" style="display:block;font-size:.86rem;font-weight:700;margin-bottom:6px">Phone Number</label>' +
              '<input id="'+formUid+'_phone" type="tel" name="phone" autocomplete="tel" placeholder="(555) 123-4567" class="s-input" /></div>' +
              (isVisit ? '<div><label for="'+formUid+'_date" style="display:block;font-size:.86rem;font-weight:700;margin-bottom:6px">Which Sunday?</label><input id="'+formUid+'_date" type="date" name="plannedDate" class="s-input" /></div>' : '') +
              '<div><label for="'+formUid+'_notes" style="display:block;font-size:.86rem;font-weight:700;margin-bottom:6px">'+(isVisit ? 'Anything we should know?' : 'Message')+'</label>' +
              '<textarea id="'+formUid+'_notes" name="notes" rows="3" placeholder="Write your note here..." class="s-input"></textarea></div>' +
              '<p class="s-form-err" role="alert" style="display:none;color:#dc2626;font-size:.86rem;font-weight:600;margin:0"></p>' +
              '<button class="s-btn s-btn-primary" type="submit">'+esc(cfg.submitLabel||(isVisit?'Plan My Visit':'Send Message'))+'</button></form>';
            el.querySelector('form').addEventListener('submit', function(ev){
              ev.preventDefault();
              var frm = ev.target;
              var btn = frm.querySelector('button[type="submit"]');
              var errEl = frm.querySelector('.s-form-err');
              if (errEl) { errEl.style.display = 'none'; errEl.textContent = ''; }
              if (btn) btn.disabled = true;
              var fd = new FormData(frm);
              var body = {
                purpose: cfg.formPurpose || 'visit',
                name: fd.get('name'),
                email: fd.get('email'),
                phone: fd.get('phone'),
                plannedDate: fd.get('plannedDate') || '',
                notes: fd.get('notes')
              };
              if (cfg.workflowId) body.workflowId = cfg.workflowId;
              fetch(API + '/api/public/site/' + encodeURIComponent(churchId) + '/inquiry', {
                method: 'POST', headers: {'Content-Type':'application/json'},
                body: JSON.stringify(body)
              }).then(function(r){
                if (!r.ok) return r.json().catch(function(){return {};}).then(function(j){ throw new Error(j.error || 'Unable to submit right now.'); });
                el.innerHTML = '<div class="s-card" role="status" aria-live="polite" style="text-align:center"><strong>Thank you!</strong> We received your note and will be in touch soon.</div>';
              }).catch(function(err){
                if (btn) btn.disabled = false;
                if (errEl) { errEl.textContent = (err && err.message) || 'Unable to submit right now. Please try again.'; errEl.style.display = 'block'; }
              });
            });
          }
          if (cfg.formId) {
            fetch(API + '/api/public/form/' + encodeURIComponent(churchId) + '/' + encodeURIComponent(cfg.formId))
              .then(function(r){ return r.ok ? r.json() : null; })
              .then(function(form){
                var fieldList = (form && Array.isArray(form.customFields) && form.customFields.length)
                  ? form.customFields
                  : (form && Array.isArray(form.fields) ? form.fields : []);
                if (!form || !fieldList.length) { renderDefaultInquiry(); return; }
                var hasFile = fieldList.some(function(f){ return f && f.type === 'file'; });
                if (hasFile) {
                  var embedSrc = API + '/form/' + encodeURIComponent(churchId) + '/' + encodeURIComponent(cfg.formId) + '?embedded=true';
                  el.innerHTML = '<div class="s-card" style="max-width:680px;margin:0 auto;padding:0;overflow:hidden"><div style="padding:10px 16px;background:var(--surface-alt);border-bottom:1px solid var(--border);display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap"><strong>'+esc(form.name||'Church Form')+'</strong><a class="s-link-more" href="'+esc(embedSrc.replace('?embedded=true',''))+'" target="_blank" rel="noopener noreferrer">Open Full Screen &#8599;</a></div><iframe class="s-embed-iframe" title="'+esc(form.name||'Church Form')+'" src="'+esc(embedSrc)+'" style="width:100%;min-height:540px;height:680px;border:0;display:block"></iframe></div>';
                  return;
                }
                var fieldsHtml = fieldList.map(function(f, fi){
                  var fid = formUid + '_f' + fi;
                  var req = f.required ? ' required' : '';
                  var star = f.required ? ' <span style="color:#ef4444" aria-hidden="true">*</span>' : '';
                  if (f.type === 'section_heading') {
                    return '<div style="padding-top:8px;padding-bottom:4px;border-bottom:1px solid var(--border)"><h4 style="margin:0;font-size:.9rem;font-weight:800;text-transform:uppercase;letter-spacing:.06em">'+esc(f.label||'')+'</h4></div>';
                  }
                  if (f.type === 'text_block') {
                    return '<p class="s-muted" style="margin:0;font-size:.9rem;white-space:pre-line">'+esc(f.label||'')+'</p>';
                  }
                  if (f.type === 'checkboxes') {
                    var opts = (f.options || []).map(function(o, oi){
                      var oid = fid + '_' + oi;
                      return '<div style="display:flex;align-items:center;gap:8px"><input type="checkbox" id="'+oid+'" name="'+esc(f.id)+'" value="'+esc(o)+'" style="width:16px;height:16px;accent-color:var(--primary)" /><label for="'+oid+'" style="font-size:.9rem;cursor:pointer">'+esc(o)+'</label></div>';
                    }).join('');
                    return '<fieldset style="border:0;padding:0;margin:0"><legend style="display:block;font-size:.86rem;font-weight:700;margin-bottom:8px">'+esc(f.label||'')+star+'</legend><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:10px;padding:12px;border:1px solid var(--border);border-radius:12px">'+opts+'</div></fieldset>';
                  }
                  if (f.type === 'checkbox_single' || f.type === 'checkbox') {
                    return '<div style="display:flex;align-items:center;gap:10px"><input type="checkbox" id="'+fid+'" name="'+esc(f.id)+'" value="true" style="width:16px;height:16px;accent-color:var(--primary)"'+req+' /><label for="'+fid+'" style="font-size:.9rem;font-weight:600;cursor:pointer">'+esc(f.label||'')+star+'</label></div>';
                  }
                  var lbl = '<label for="'+fid+'" style="display:block;font-size:.86rem;font-weight:700;margin-bottom:6px">'+esc(f.label||'')+star+'</label>';
                  if (f.type === 'paragraph' || f.type === 'textarea') {
                    return '<div>'+lbl+'<textarea id="'+fid+'" class="s-input" rows="3" name="'+esc(f.id)+'" placeholder="'+esc(f.placeholder||'')+'"'+req+'></textarea></div>';
                  }
                  if (f.type === 'select') {
                    return '<div>'+lbl+'<select id="'+fid+'" class="s-input" name="'+esc(f.id)+'"'+req+'><option value="">'+esc(f.placeholder||'Select an option...')+'</option>'+(f.options||[]).map(function(o){return '<option value="'+esc(o)+'">'+esc(o)+'</option>';}).join('')+'</select></div>';
                  }
                  var hint = inferFieldInput(f);
                  var extraAttrs = (hint.autoComplete ? ' autocomplete="'+esc(hint.autoComplete)+'"' : '') + (hint.type === 'email' ? ' autocorrect="off" autocapitalize="none"' : '');
                  return '<div>'+lbl+'<input id="'+fid+'" class="s-input" type="'+hint.type+'" name="'+esc(f.id)+'" placeholder="'+esc(f.placeholder||'')+'"'+extraAttrs+req+' /></div>';
                }).join('');
                el.innerHTML = '<form class="s-card" style="max-width:640px;margin:0 auto;display:grid;gap:14px">'+fieldsHtml+'<p class="s-form-err" role="alert" style="display:none;color:#dc2626;font-size:.86rem;font-weight:600;margin:0"></p><button class="s-btn s-btn-primary" type="submit">'+esc(cfg.submitLabel||'Submit')+'</button></form>';
                el.querySelector('form').addEventListener('submit', function(ev){
                  ev.preventDefault();
                  var frm = ev.target;
                  var btn = frm.querySelector('button[type="submit"]');
                  var errEl = frm.querySelector('.s-form-err');
                  if (errEl) { errEl.style.display = 'none'; errEl.textContent = ''; }
                  var fd = new FormData(frm);
                  var payload = {};
                  var missing = [];
                  fieldList.forEach(function(f){
                    if (!f || f.type === 'section_heading' || f.type === 'text_block') return;
                    if (f.type === 'checkboxes') {
                      var vals = fd.getAll(f.id).map(String);
                      payload[f.id] = vals;
                      if (f.required && !vals.length) missing.push(f.label || f.id);
                    } else if (f.type === 'checkbox_single' || f.type === 'checkbox') {
                      var chk = fd.has(f.id);
                      payload[f.id] = chk;
                      if (f.required && !chk) missing.push(f.label || f.id);
                    } else {
                      var v = String(fd.get(f.id) || '').trim();
                      payload[f.id] = v;
                      if (f.required && !v) missing.push(f.label || f.id);
                    }
                  });
                  if (missing.length) {
                    if (errEl) { errEl.textContent = 'Please complete required fields: ' + missing.join(', '); errEl.style.display = 'block'; }
                    return;
                  }
                  if (btn) btn.disabled = true;
                  fetch(API + '/api/public/form/' + encodeURIComponent(churchId) + '/' + encodeURIComponent(cfg.formId) + '/submit', {
                    method: 'POST', headers: {'Content-Type':'application/json'},
                    body: JSON.stringify(payload)
                  }).then(function(r){
                    if (!r.ok) return r.json().catch(function(){return {};}).then(function(j){ throw new Error(j.error || 'Submission failed'); });
                    el.innerHTML = '<div class="s-card" role="status" aria-live="polite" style="text-align:center"><strong>Thank you!</strong> Your form submission has been received.</div>';
                  }).catch(function(err){
                    if (btn) btn.disabled = false;
                    if (errEl) { errEl.textContent = (err && err.message) || 'Unable to submit right now. Please try again.'; errEl.style.display = 'block'; }
                  });
                });
              }).catch(renderDefaultInquiry);
          } else {
            renderDefaultInquiry();
          }
        }

        // 5. Church Forms Directory Hub (Grid or List + Visible Form Filtering + Modal toggle)
        else if (type === 'tool_forms_directory') {
          fetch(API + '/api/public/site/' + encodeURIComponent(churchId) + '/forms-hub')
            .then(function(r){ return r.ok ? r.json() : { forms: [] }; })
            .then(function(data){
              var list = Array.isArray(data.forms) ? data.forms : [];
              var vis = Array.isArray(cfg.visibleFormIds) ? cfg.visibleFormIds.filter(Boolean) : [];
              if (vis.length) list = list.filter(function(f){ return vis.indexOf(String(f.id)) !== -1; });
              if (!list.length) { el.innerHTML = '<div class="s-card">No active church forms posted right now.</div>'; return; }
              var rawMax = Number(cfg.maxItems == null ? 12 : cfg.maxItems);
              var maxN = isFinite(rawMax) && rawMax > 0 ? rawMax : 0;
              var openModal = cfg.openInModal !== false;
              function drawForms(q){
                var filtered = list.filter(function(f){ return !q || (String(f.name)+' '+String(f.description||'')).toLowerCase().indexOf(q)!==-1; });
                if (maxN > 0) filtered = filtered.slice(0, maxN);
                var grid = el.querySelector('.s-forms-grid');
                if(!grid) return;
                if (cfg.layout === 'list') {
                  grid.className = 's-forms-grid';
                  grid.style.cssText = 'display:flex;flex-direction:column;gap:12px';
                  grid.innerHTML = filtered.map(function(f){
                    var btn = (openModal && f.embedUrl)
                      ? '<button type="button" class="s-btn s-btn-primary" style="padding:9px 16px;font-size:.82rem" data-embed-modal-url="'+esc(f.embedUrl)+'" data-embed-modal-title="'+esc(f.name)+'">'+esc(cfg.ctaLabel||'Open Form')+' &rarr;</button>'
                      : '<a class="s-btn s-btn-primary" style="padding:9px 16px;font-size:.82rem" target="_blank" rel="noopener noreferrer" href="'+esc(safeHref(f.publicUrl))+'">'+esc(cfg.ctaLabel||'Open Form')+' &#8599;</a>';
                    return '<article class="s-card" style="padding:18px 22px;display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:14px"><div><h3 class="s-h3" style="margin:0">'+esc(f.name)+'</h3>'+(f.description?'<p class="s-muted" style="margin:4px 0 0;font-size:.88rem">'+esc(f.description)+'</p>':'')+'</div>'+btn+'</article>';
                  }).join('');
                } else {
                  grid.style.cssText = '';
                  grid.className = 's-forms-grid ' + gridClass(cfg.gridCols);
                  grid.innerHTML = filtered.map(function(f){
                    var btn = (openModal && f.embedUrl)
                      ? '<button type="button" class="s-btn s-btn-primary" style="padding:9px 16px;font-size:.82rem" data-embed-modal-url="'+esc(f.embedUrl)+'" data-embed-modal-title="'+esc(f.name)+'">'+esc(cfg.ctaLabel||'Open Form')+' &rarr;</button>'
                      : '<a class="s-btn s-btn-primary" style="padding:9px 16px;font-size:.82rem" target="_blank" rel="noopener noreferrer" href="'+esc(safeHref(f.publicUrl))+'">'+esc(cfg.ctaLabel||'Open Form')+' &#8599;</a>';
                    return '<article class="s-card" style="display:flex;flex-direction:column"><h3 class="s-h3" style="margin-top:0">'+esc(f.name)+'</h3>' +
                      (f.description ? '<p class="s-muted" style="flex:1;font-size:.88rem">'+esc(f.description)+'</p>' : '<div style="flex:1"></div>') +
                      '<div style="margin-top:14px">'+btn+'</div></article>';
                  }).join('');
                }
              }
              el.innerHTML = (cfg.showSearch !== false && list.length > 3 ? '<div style="max-width:420px;margin-bottom:18px"><input type="search" class="s-input s-forms-q" placeholder="Search church forms..." /></div>' : '') + '<div class="s-forms-grid"></div>';
              drawForms('');
              var qi = el.querySelector('.s-forms-q');
              if (qi) qi.addEventListener('input', function(){ drawForms(qi.value.trim().toLowerCase()); });
            }).catch(function(){ el.innerHTML = ''; });
        }

        // 6. Live Pledge Campaign (Designed Campaign Card, Theme-Native Studio, & Exact Embed + Custom Buttons & Links)
        else if (type === 'tool_pledge_campaign') {
          var viewMode = (cfg.viewMode === 'studio_native' || cfg.viewMode === 'embed_widget') ? cfg.viewMode : 'campaign_card';
          var basePfx = String(cfg._basePrefix || '');

          function pledgeSafeHref(raw) {
            var s = String(raw || '').trim();
            if (!s) return '';
            if (/^(https?:\\/\\/|#|mailto:|tel:)/i.test(s)) return s;
            if (s.charAt(0) === '/') return basePfx ? (basePfx + s) : s;
            if (/^[a-z0-9][a-z0-9.-]*\\.[a-z]{2,}(\\/|$)/i.test(s)) return 'https://' + s;
            return '';
          }

          function sanitizeBtns(rawList) {
            if (!Array.isArray(rawList)) return [];
            var validStyles = { primary: 1, secondary: 1, outline: 1, link: 1 };
            var res = [];
            for (var i = 0; i < rawList.length && res.length < 8; i++) {
              var it = rawList[i];
              if (!it || typeof it !== 'object') continue;
              var lbl = String(it.label || '').trim().slice(0, 60);
              var hr = pledgeSafeHref(it.href);
              if (!lbl || !hr) continue;
              var st = validStyles[String(it.style || 'outline')] ? String(it.style) : 'outline';
              var isExt = /^https?:\\/\\//i.test(hr);
              res.push({ label: lbl, href: hr, style: st, openInNewTab: typeof it.openInNewTab === 'boolean' ? it.openInNewTab : isExt });
            }
            return res;
          }

          // Mode 3: Exact Campaign Pledges Embed Widget iframe with auto-height
          if (viewMode === 'embed_widget') {
            var fid = 'pco_pledge_' + Math.random().toString(36).slice(2, 9);
            var qs = ['widget=true', 'type=pledge_campaign', 'churchId=' + encodeURIComponent(churchId), 'autoHeight=true', 'iframeId=' + encodeURIComponent(fid)];
            if (cfg.campaignId) qs.push('campaignId=' + encodeURIComponent(cfg.campaignId));
            if (cfg.graphicStyle && cfg.graphicStyle !== 'auto') qs.push('graphicStyle=' + encodeURIComponent(cfg.graphicStyle));
            if (cfg.progressBasis && cfg.progressBasis !== 'auto') qs.push('progressBasis=' + encodeURIComponent(cfg.progressBasis));
            if (cfg.colorTheme && cfg.colorTheme !== 'auto' && cfg.colorTheme !== 'site') qs.push('color=' + encodeURIComponent(cfg.colorTheme));
            if (cfg.themeMode === 'light' || cfg.themeMode === 'dark') qs.push('theme=' + encodeURIComponent(cfg.themeMode));
            if (cfg.givingEmbedMode === 'modal' || cfg.givingEmbedMode === 'direct_link') qs.push('givingMode=' + encodeURIComponent(cfg.givingEmbedMode));
            if (cfg.showGivingButton === false) qs.push('showGivingButton=false');
            if (cfg.givingButtonText) qs.push('givingBtnText=' + encodeURIComponent(cfg.givingButtonText));
            if (cfg.givingButtonUrl) qs.push('givingButtonUrl=' + encodeURIComponent(cfg.givingButtonUrl));
            if (cfg.pledgeButtonText) qs.push('pledgeBtnText=' + encodeURIComponent(cfg.pledgeButtonText));
            if (cfg.allowOnlinePledging === false) qs.push('allowPledges=false');
            var cBtns = sanitizeBtns(cfg.customButtons);
            if (cBtns.length) qs.push('customButtons=' + encodeURIComponent(JSON.stringify(cBtns)));
            var iframeSrc = API + '/?' + qs.join('&');
            el.innerHTML = '<iframe id="' + esc(fid) + '" title="Pledge Campaign" src="' + esc(iframeSrc) + '" style="width:100%;min-height:520px;height:680px;border:0;border-radius:var(--r-card);overflow:hidden;display:block" loading="lazy" allow="clipboard-write"></iframe>';
            window.addEventListener('message', function(ev){
              if (ev.data && ev.data.type === 'pco-widget-resize' && ev.data.iframeId === fid && Number(ev.data.height) > 120) {
                var fr = document.getElementById(fid);
                if (fr) fr.style.height = Math.min(2200, Math.ceil(Number(ev.data.height)) + 12) + 'px';
              }
            });
            return;
          }

          var pUrl = cfg.campaignId
            ? API + '/api/public/pledge-campaign/' + encodeURIComponent(churchId) + '/' + encodeURIComponent(cfg.campaignId)
            : API + '/api/public/pledge-campaigns/' + encodeURIComponent(churchId);
          fetch(pUrl)
            .then(function(r){ return r.ok ? r.json() : null; })
            .then(function(data){
              var c = Array.isArray(data) ? data[0] : data;
              if (!c) { el.innerHTML = '<div class="s-card">Campaign details coming soon.</div>'; return; }

              var palettes = {
                indigo: { p: '#4f46e5', e: '#818cf8', pl: 'rgba(99,102,241,.42)' },
                blue: { p: '#2563eb', e: '#60a5fa', pl: 'rgba(59,130,246,.42)' },
                emerald: { p: '#059669', e: '#34d399', pl: 'rgba(16,185,129,.38)' },
                amber: { p: '#d97706', e: '#fbbf24', pl: 'rgba(245,158,11,.38)' },
                rose: { p: '#e11d48', e: '#fb7185', pl: 'rgba(244,63,94,.38)' },
                violet: { p: '#7c3aed', e: '#a78bfa', pl: 'rgba(139,92,246,.42)' }
              };
              var validGs = { progress_bar:1, thermometer:1, radial_gauge:1, card_hero:1, minimal:1 };
              var rawGs = String(cfg.graphicStyle || 'auto');
              var gs = (rawGs !== 'auto' && validGs[rawGs]) ? rawGs : (validGs[c.graphicStyle] ? c.graphicStyle : 'progress_bar');
              var rawBasis = String(cfg.progressBasis || 'auto');
              var basis = (rawBasis === 'both' || rawBasis === 'received' || rawBasis === 'pledged') ? rawBasis : ((c.progressBasis === 'received' || c.progressBasis === 'pledged') ? c.progressBasis : 'both');
              var rawCol = String(cfg.colorTheme || 'auto');
              var colKey = rawCol === 'auto' ? (palettes[c.colorTheme] ? c.colorTheme : (viewMode === 'studio_native' ? 'site' : 'indigo')) : rawCol;
              var pal = palettes[colKey] || null;
              var accP = pal ? pal.p : 'var(--primary)';
              var accE = pal ? pal.e : 'var(--primary)';
              var plTrack = pal ? pal.pl : 'rgba(99,102,241,.38)';

              var pBg = bgInfo(cfg);
              var hasCardBg = Boolean(pBg && pBg.placement === 'card');
              var isCampaignCard = viewMode === 'campaign_card' && !hasCardBg;
              var rawTm = String(cfg.themeMode || 'auto');
              var tm = (rawTm === 'light' || rawTm === 'dark' || rawTm === 'site') ? rawTm : (viewMode === 'studio_native' ? 'site' : (c.themeMode === 'dark' || c.theme === 'dark' ? 'dark' : 'light'));
              var isDarkCard = isCampaignCard && tm === 'dark';
              var useLight = hasCardBg ? !pBg.isLight : (isDarkCard || (!isCampaignCard && gs === 'card_hero'));
              var fgCol = hasCardBg ? (useLight ? '#fff' : '#0f172a') : (isDarkCard ? '#f8fafc' : (isCampaignCard ? '#0f172a' : (gs === 'card_hero' ? '#fff' : 'var(--text)')));
              var mutCol = useLight ? 'rgba(255,255,255,.82)' : (hasCardBg ? '#334155' : (isCampaignCard ? '#64748b' : 'var(--muted)'));
              var accCol = (hasCardBg || (!isCampaignCard && gs === 'card_hero')) ? (useLight ? '#fff' : accP) : accP;
              var trkCol = useLight ? 'rgba(255,255,255,.22)' : (isCampaignCard ? '#e2e8f0' : 'var(--surface-alt)');
              var filCol = (hasCardBg || (!isCampaignCard && gs === 'card_hero')) ? (useLight ? '#fff' : accP) : ('linear-gradient(90deg,' + accP + ',' + accE + ')');

              var goal = Number(c.goalCents != null ? Number(c.goalCents)/100 : (c.goalAmount || c.goal || 0));
              var recv = Number(c.totalReceivedCents != null ? Number(c.totalReceivedCents)/100 : (c.totalRaised || 0));
              var pldg = Number(c.totalPledgedCents != null ? Number(c.totalPledgedCents)/100 : (c.totalPledged || 0));
              var rPctEx = goal > 0 ? (recv / goal) * 100 : 0;
              var pPctEx = goal > 0 ? (pldg / goal) * 100 : 0;
              var rPct = Math.min(100, Math.max(0, Math.round(rPctEx)));
              var pPct = Math.min(100, Math.max(0, Math.round(pPctEx)));
              var rPctStr = goal > 0 ? rPctEx.toFixed(1) : '0';
              var pPctStr = goal > 0 ? pPctEx.toFixed(1) : '0';
              var showRecv = basis !== 'pledged';
              var showPldg = basis !== 'received';
              var isPldgPri = basis === 'pledged' || (recv === 0 && pldg > 0 && basis !== 'received');
              var priAmt = isPldgPri ? pldg : recv;
              var priPctStr = isPldgPri ? pPctStr : rPctStr;
              var priLbl = isPldgPri ? 'Pledged' : 'Given';

              var customGiveUrl = pledgeSafeHref(cfg.givingButtonUrl) || pledgeSafeHref(c.givingButtonUrl);
              var giveHref = customGiveUrl || pledgeSafeHref(c.churchCenterUrl);
              var showGive = (typeof cfg.showGivingButton === 'boolean' ? cfg.showGivingButton : c.showGivingButton !== false) && Boolean(giveHref);
              var gBtnText = cfg.givingButtonText || c.givingButtonText || 'Give Toward Campaign';
              var pBtnText = cfg.pledgeButtonText || c.pledgeButtonText || 'Make a Faith Pledge';
              var allowPledge = (typeof cfg.allowOnlinePledging === 'boolean' ? cfg.allowOnlinePledging : c.allowOnlinePledging !== false) && Boolean(c.id || cfg.campaignId);
              var rawGMode = (cfg.givingEmbedMode === 'modal' || cfg.givingEmbedMode === 'direct_link') ? cfg.givingEmbedMode : (c.givingEmbedMode || 'modal');
              var gMode = (customGiveUrl && !/churchcenter\\.com/i.test(customGiveUrl)) ? 'direct_link' : rawGMode;
              if (showGive && gMode === 'modal' && !document.querySelector('script[src="https://js.churchcenter.com/modal/v1"]')) {
                var ccSc = document.createElement('script'); ccSc.src = 'https://js.churchcenter.com/modal/v1'; ccSc.async = true; document.head.appendChild(ccSc);
              }

              var blockBtns = sanitizeBtns(cfg.customButtons);
              var campBtns = sanitizeBtns(c.customButtons);
              var customBtns = blockBtns.length ? blockBtns : (cfg.hideCampaignCustomButtons ? [] : campBtns);
              var btnItems = customBtns.filter(function(b){ return b.style !== 'link'; });
              var linkItems = customBtns.filter(function(b){ return b.style === 'link'; });

              var pledgeBtnHtml = allowPledge
                ? '<button type="button" class="s-btn s-pledge-toggle" style="' + ((useLight && !isDarkCard) ? 'background:#fff;color:#0f172a' : ('background:' + accP + ';color:#fff')) + '">&#9829; ' + esc(pBtnText) + '</button>'
                : '';
              var giveBtnHtml = showGive
                ? (gMode === 'modal'
                  ? '<a class="s-btn" data-open-in-church-center-modal="true" style="background:' + (isDarkCard ? '#334155' : '#0f172a') + ';color:#fff" href="' + esc(giveHref) + '">' + esc(gBtnText) + '</a>'
                  : '<a class="s-btn" style="background:' + (isDarkCard ? '#334155' : '#0f172a') + ';color:#fff" ' + (/^https?:\\/\\//i.test(giveHref) ? 'target="_blank" rel="noopener noreferrer" ' : '') + 'href="' + esc(giveHref) + '">' + esc(gBtnText) + (/^https?:\\/\\//i.test(giveHref) ? ' &#8599;' : ' &rarr;') + '</a>')
                : '';
              var extraBtnsHtml = btnItems.map(function(b){
                var st = b.style === 'primary'
                  ? ((useLight && !isDarkCard) ? 'background:#fff;color:#0f172a' : ('background:' + accP + ';color:#fff'))
                  : b.style === 'secondary'
                  ? (useLight ? 'background:rgba(255,255,255,.16);color:#fff' : 'background:var(--surface-alt);color:var(--text)')
                  : (useLight ? 'border:1.5px solid rgba(255,255,255,.65);color:#fff;background:transparent' : 'border:1.5px solid var(--border);color:' + fgCol + ';background:transparent');
                return '<a class="s-btn" style="' + st + '" ' + (b.openInNewTab ? 'target="_blank" rel="noopener noreferrer" ' : '') + 'href="' + esc(b.href) + '">' + esc(b.label) + (b.openInNewTab ? ' &#8599;' : ' &rarr;') + '</a>';
              }).join('');
              var extraLinksHtml = linkItems.length
                ? '<div style="display:flex;flex-wrap:wrap;gap:16px;margin-top:10px">' + linkItems.map(function(b){
                    return '<a style="font-size:.82rem;font-weight:700;color:' + accCol + ';text-decoration:underline;text-underline-offset:4px" ' + (b.openInNewTab ? 'target="_blank" rel="noopener noreferrer" ' : '') + 'href="' + esc(b.href) + '">' + esc(b.label) + (b.openInNewTab ? ' &#8599;' : ' &rarr;') + '</a>';
                  }).join('') + '</div>'
                : '';
              var actionBar = (pledgeBtnHtml || giveBtnHtml || extraBtnsHtml || extraLinksHtml)
                ? '<div style="margin-top:16px">' + ((pledgeBtnHtml || giveBtnHtml || extraBtnsHtml) ? '<div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center">' + pledgeBtnHtml + giveBtnHtml + extraBtnsHtml + '</div>' : '') + extraLinksHtml + '</div>'
                : '';

              var descTxt = c.description ? String(c.description).replace(/<[^>]+>/g, ' ').replace(/\\s+/g, ' ').trim() : '';
              var campTitle = c.headline || c.title || c.name || 'Campaign';
              var showDates = cfg.showDates !== false;
              var showCountdown = cfg.showCountdown !== false;
              var showBanner = cfg.showBanner !== false;
              var showMilestones = cfg.showMilestones !== false;
              var milestones = (showMilestones && gs !== 'minimal' && Array.isArray(c.milestones)) ? c.milestones : [];
              var milestonesHtml = milestones.length
                ? '<div style="margin-top:18px"><div style="font-size:.7rem;font-weight:800;text-transform:uppercase;letter-spacing:.08em;color:' + mutCol + ';margin-bottom:8px">Campaign Milestones</div><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px">' +
                  milestones.map(function(m, idx){
                    var amt = parseFloat(m.amount) || 0;
                    var reached = Math.max(pldg, recv) >= amt && amt > 0;
                    return '<div style="padding:10px 12px;border-radius:12px;border:1px solid ' + (reached ? 'rgba(16,185,129,.45)' : (useLight ? 'rgba(255,255,255,.2)' : 'var(--border)')) + ';background:' + (reached ? 'rgba(16,185,129,.12)' : (useLight ? 'rgba(255,255,255,.08)' : 'var(--surface-alt)')) + ';display:flex;align-items:center;gap:10px"><span style="width:24px;height:24px;border-radius:8px;background:' + (reached ? '#10b981' : 'rgba(148,163,184,.3)') + ';color:#fff;display:flex;align-items:center;justify-content:center;font-size:.75rem;flex-shrink:0">&#10003;</span><div style="min-width:0"><strong style="display:block;font-size:.8rem;color:' + fgCol + '">' + esc(m.title || ('Milestone ' + (idx+1))) + '</strong><small style="color:' + mutCol + '">$' + amt.toLocaleString() + '</small></div></div>';
                  }).join('') + '</div></div>'
                : '';

              var fmtDate = function(v){ if(!v) return ''; var m = String(v).match(/^(\\d{4})-(\\d{2})-(\\d{2})/); return m ? (m[2]+'/'+m[3]+'/'+m[1].slice(-2)) : ''; };
              var dateStr = (showDates && (c.startDate || c.endDate || c.startsAt || c.endsAt)) ? ((fmtDate(c.startDate || c.startsAt) || 'Open') + ' \u2192 ' + (fmtDate(c.endDate || c.endsAt) || 'Ongoing')) : '';
              var endRaw = c.endDate || c.endsAt || '';
              var cdHtml = (showCountdown && endRaw) ? '<span class="s-pledge-cd" data-end="' + esc(endRaw) + '" style="font-family:monospace;font-weight:800;font-size:.72rem;padding:4px 10px;border-radius:999px;background:rgba(0,0,0,.38);color:#fcd34d;border:1px solid rgba(255,255,255,.15)"></span>' : '';

              var graphicHtml = '';
              if (gs === 'minimal') {
                graphicHtml = '<div style="display:grid;gap:10px"><div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px;font-weight:700;font-size:.92rem;color:' + fgCol + '"><span>' + esc(campTitle) + '</span>' + (goal > 0 ? '<span style="color:' + accCol + '">$' + Math.round(priAmt).toLocaleString() + ' / $' + Math.round(goal).toLocaleString() + ' (' + priPctStr + '%)</span>' : '') + '</div>' +
                  (goal > 0 ? '<div style="position:relative;height:12px;border-radius:999px;background:' + trkCol + ';overflow:hidden">' + (showPldg && pPct > 0 ? '<div style="position:absolute;inset:0 auto 0 0;width:' + Math.max(4, pPct) + '%;background:' + (basis === 'pledged' ? filCol : plTrack) + ';border-radius:999px"></div>' : '') + (showRecv && rPct > 0 ? '<div style="position:relative;height:100%;width:' + Math.max(4, rPct) + '%;background:' + filCol + ';border-radius:999px"></div>' : '') + '</div>' : '') + actionBar + '</div>';
              } else if (gs === 'thermometer') {
                var pY = 170 - (Math.min(100, pPct) / 100) * 140;
                var pH = (Math.min(100, pPct) / 100) * 140 + 10;
                var rY = 170 - (Math.min(100, rPct) / 100) * 140;
                var rH = (Math.min(100, rPct) / 100) * 140 + 10;
                graphicHtml = '<div style="display:flex;flex-wrap:wrap;align-items:center;gap:28px"><div style="width:110px;height:240px;flex-shrink:0"><svg viewBox="0 0 100 240" style="width:100%;height:100%"><rect x="35" y="20" width="30" height="160" rx="15" fill="' + trkCol + '" /><circle cx="50" cy="195" r="30" fill="' + trkCol + '" /><circle cx="50" cy="195" r="24" fill="' + (basis==='pledged'?'#6366f1':'#10b981') + '" />' +
                  (showPldg && pPct > 0 ? '<rect x="40" y="' + pY + '" width="20" height="' + pH + '" rx="10" fill="#6366f1" opacity="' + (basis==='pledged'?'1':'0.55') + '" />' : '') +
                  (showRecv && rPct > 0 ? '<rect x="40" y="' + rY + '" width="20" height="' + rH + '" rx="10" fill="#10b981" />' : '') +
                  '</svg></div><div style="flex:1;min-width:min(100%,220px)">' + (!isCampaignCard ? '<h3 class="s-h3" style="margin:0 0 6px;font-size:1.35rem;color:' + fgCol + '">' + esc(campTitle) + '</h3>' : '') +
                  '<div style="font-size:.7rem;font-weight:800;text-transform:uppercase;color:' + accCol + '">' + (basis==='pledged'?'Total Pledged Toward Goal':'Total Given Toward Fund') + '</div>' +
                  '<div style="font-size:2.1rem;font-weight:900;color:' + fgCol + ';line-height:1.1;margin:4px 0 8px">$' + Math.round(priAmt).toLocaleString() + '</div>' +
                  '<div style="display:flex;flex-wrap:wrap;gap:8px;font-size:.78rem;font-weight:700;margin-bottom:12px">' + (showRecv ? '<span style="padding:3px 9px;border-radius:8px;background:rgba(16,185,129,.15);color:#10b981">' + rPctStr + '% Given</span>' : '') + (showPldg ? '<span style="padding:3px 9px;border-radius:8px;background:rgba(99,102,241,.15);color:#6366f1">' + pPctStr + '% Pledged</span>' : '') + (goal > 0 ? '<span style="color:' + mutCol + '">Target: $' + Math.round(goal).toLocaleString() + '</span>' : '') + '</div>' +
                  (!isCampaignCard && descTxt ? '<p style="color:' + mutCol + ';margin:0 0 10px">' + esc(descTxt) + '</p>' : '') + '</div></div>' + milestonesHtml + actionBar;
              } else if (gs === 'radial_gauge') {
                var pOff = 314.159 - (314.159 * pPct) / 100;
                var rOff = 314.159 - (314.159 * rPct) / 100;
                graphicHtml = '<div style="display:flex;flex-wrap:wrap;align-items:center;gap:28px"><div style="position:relative;width:150px;height:150px;flex-shrink:0"><svg viewBox="0 0 120 120" style="width:100%;height:100%;transform:rotate(-90deg)"><circle cx="60" cy="60" r="50" fill="none" stroke="' + trkCol + '" stroke-width="12" />' +
                  (showPldg ? '<circle cx="60" cy="60" r="50" fill="none" stroke="' + (basis==='pledged'?accP:plTrack) + '" stroke-width="12" stroke-linecap="round" stroke-dasharray="314.159" stroke-dashoffset="' + pOff + '" />' : '') +
                  (showRecv ? '<circle cx="60" cy="60" r="50" fill="none" stroke="' + (hasCardBg && useLight ? '#fff' : '#10b981') + '" stroke-width="12" stroke-linecap="round" stroke-dasharray="314.159" stroke-dashoffset="' + rOff + '" />' : '') +
                  '</svg><div style="position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center"><strong style="font-size:1.45rem;color:' + fgCol + '">' + priPctStr + '%</strong><small style="color:' + accCol + ';font-size:.66rem;text-transform:uppercase;font-weight:800">' + priLbl + '</small></div></div><div style="flex:1;min-width:min(100%,220px)">' + (!isCampaignCard ? '<h3 class="s-h3" style="margin:0 0 6px;font-size:1.35rem;color:' + fgCol + '">' + esc(campTitle) + '</h3>' : '') +
                  '<div style="font-size:1.9rem;font-weight:900;color:' + accCol + '">$' + Math.round(priAmt).toLocaleString() + '</div>' +
                  '<div style="display:flex;flex-wrap:wrap;gap:18px;margin-top:8px;font-size:.86rem">' + (showPldg && basis !== 'pledged' ? '<div><small style="display:block;color:' + mutCol + ';font-weight:700">PLEDGED (' + pPctStr + '%)</small><strong>$' + Math.round(pldg).toLocaleString() + '</strong></div>' : '') + (goal > 0 ? '<div><small style="display:block;color:' + mutCol + ';font-weight:700">GOAL</small><strong>$' + Math.round(goal).toLocaleString() + '</strong></div>' : '') + '<div><small style="display:block;color:' + mutCol + ';font-weight:700">PLEDGES</small><strong>' + (c.pledgeCount || 0) + '</strong></div></div>' +
                  (!isCampaignCard && descTxt ? '<p style="color:' + mutCol + ';margin:10px 0 0">' + esc(descTxt) + '</p>' : '') + '</div></div>' + milestonesHtml + actionBar;
              } else {
                var kpiHtml = gs === 'card_hero'
                  ? '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin-bottom:16px">' +
                    (showRecv ? '<div style="padding:14px;border-radius:14px;border:1px solid ' + (useLight ? 'rgba(255,255,255,.2)' : 'var(--border)') + ';background:' + (useLight ? 'rgba(255,255,255,.1)' : 'var(--surface-alt)') + ';text-align:center"><small style="display:block;font-weight:800;font-size:.68rem;color:' + mutCol + '">GIVEN (' + rPctStr + '%)</small><strong style="font-size:1.45rem;color:' + fgCol + '">$' + Math.round(recv).toLocaleString() + '</strong></div>' : '') +
                    (showPldg ? '<div style="padding:14px;border-radius:14px;border:1px solid ' + (useLight ? 'rgba(255,255,255,.2)' : 'var(--border)') + ';background:' + (useLight ? 'rgba(255,255,255,.1)' : 'var(--surface-alt)') + ';text-align:center"><small style="display:block;font-weight:800;font-size:.68rem;color:' + mutCol + '">PLEDGED (' + pPctStr + '%)</small><strong style="font-size:1.45rem;color:' + fgCol + '">$' + Math.round(pldg).toLocaleString() + '</strong></div>' : '') +
                    '<div style="padding:14px;border-radius:14px;border:1px solid ' + (useLight ? 'rgba(255,255,255,.2)' : 'var(--border)') + ';background:' + (useLight ? 'rgba(255,255,255,.1)' : 'var(--surface-alt)') + ';text-align:center"><small style="display:block;font-weight:800;font-size:.68rem;color:' + mutCol + '">GOAL &middot; ' + (c.pledgeCount || 0) + ' PLEDGES</small><strong style="font-size:1.45rem;color:' + fgCol + '">$' + Math.round(goal).toLocaleString() + '</strong></div></div>'
                  : '<div style="display:flex;justify-content:space-between;align-items:baseline;flex-wrap:wrap;gap:10px;margin-bottom:12px"><div>' + (!isCampaignCard ? '<h3 class="s-h3" style="margin:0 0 4px;font-size:1.35rem;color:' + fgCol + '">' + esc(campTitle) + '</h3>' : '') +
                    '<div style="font-size:1.65rem;font-weight:900;color:' + fgCol + '">' + (showRecv ? ('$' + Math.round(recv).toLocaleString() + ' <small style="font-size:.82rem;font-weight:600;color:' + mutCol + '">Given</small>') : '') + (showRecv && showPldg ? ' &middot; ' : '') + (showPldg ? ('<span style="color:' + accCol + '">$' + Math.round(pldg).toLocaleString() + '</span> <small style="font-size:.82rem;font-weight:600;color:' + mutCol + '">Pledged</small>') : '') + '</div></div><div style="display:flex;gap:14px;text-align:right">' + (showRecv ? '<div><strong style="font-size:1.15rem">' + rPctStr + '%</strong><small style="display:block;font-size:.66rem;color:' + mutCol + '">GIVEN</small></div>' : '') + (showPldg ? '<div><strong style="font-size:1.15rem;color:' + accCol + '">' + pPctStr + '%</strong><small style="display:block;font-size:.66rem;color:' + mutCol + '">PLEDGED</small></div>' : '') + '</div></div>';
                graphicHtml = kpiHtml +
                  (goal > 0 ? '<div style="position:relative;height:18px;border-radius:999px;background:' + trkCol + ';overflow:hidden;padding:2px">' + (showPldg && pPct > 0 ? '<div style="position:absolute;top:2px;bottom:2px;left:2px;width:calc(' + Math.max(4, pPct) + '% - 4px);background:' + (basis==='pledged'?filCol:plTrack) + ';border-radius:999px"></div>' : '') + (showRecv && rPct > 0 ? '<div style="position:relative;height:100%;width:' + Math.max(4, rPct) + '%;background:' + filCol + ';border-radius:999px"></div>' : '') + '</div><div style="display:flex;justify-content:space-between;font-size:.78rem;font-weight:700;color:' + mutCol + ';margin-top:6px"><span>' + (showRecv ? ('Given: $' + Math.round(recv).toLocaleString()) : '') + (showRecv && showPldg ? ' &middot; ' : '') + (showPldg ? ('Pledged: $' + Math.round(pldg).toLocaleString()) : '') + '</span><span>Goal: $' + Math.round(goal).toLocaleString() + '</span></div>' : '') +
                  (!isCampaignCard && descTxt ? '<p style="color:' + mutCol + ';margin:14px 0 0">' + esc(descTxt) + '</p>' : '') + milestonesHtml + actionBar;
              }

              var pledgePanel = allowPledge
                ? '<form class="s-card s-pledge-form" style="display:none;margin-top:16px;gap:10px;max-width:540px"><div class="s-form-row-2"><label style="display:flex;align-items:center;gap:8px;min-block-size:var(--target-size);padding:10px 12px;border:1px solid var(--border);border-radius:10px;font-size:.86rem;font-weight:700;cursor:pointer"><input type="radio" name="pledgeType" value="monthly" checked /> Monthly Pledge</label><label style="display:flex;align-items:center;gap:8px;min-block-size:var(--target-size);padding:10px 12px;border:1px solid var(--border);border-radius:10px;font-size:.86rem;font-weight:700;cursor:pointer"><input type="radio" name="pledgeType" value="one_time" /> One-Time Gift</label></div>' +
                  '<div class="s-pledge-monthly s-form-row-2"><input type="number" min="1" step="1" name="monthlyAmount" value="100" placeholder="Monthly amount ($)" class="s-input" /><select name="durationMonths" class="s-input"><option value="6">6 months</option><option value="12" selected>12 months</option><option value="18">18 months</option><option value="24">24 months</option><option value="36">36 months</option></select></div>' +
                  '<input type="number" min="1" step="1" name="amount" value="500" placeholder="Total pledge amount ($)" class="s-input s-pledge-onetime" style="display:none" />' +
                  '<div class="s-form-row-2"><input required name="firstName" autocomplete="given-name" placeholder="First name *" class="s-input" /><input required name="lastName" autocomplete="family-name" placeholder="Last name *" class="s-input" /></div>' +
                  '<input required type="email" name="email" autocomplete="email" autocorrect="off" autocapitalize="none" placeholder="Email address *" class="s-input" />' +
                  '<textarea rows="2" name="notes" placeholder="Notes (optional)" class="s-input"></textarea>' +
                  '<div class="s-pledge-msg" style="font-size:.84rem;font-weight:700"></div><button type="submit" class="s-btn" style="justify-self:start;background:' + accP + ';color:#fff">Confirm Pledge</button></form>'
                : '';

              if (isCampaignCard) {
                var heroImg = c.bannerUrl || c.imageUrl || '';
                var heroHtml = (showBanner && gs !== 'minimal')
                  ? '<div style="position:relative;overflow:hidden;min-height:' + (gs==='card_hero'?'240px':'190px') + ';display:flex;flex-direction:column;justify-content:flex-end;padding:28px;color:#fff;background:' + (heroImg ? '#0f172a' : ('linear-gradient(135deg,#0f172a 0%,' + accP + ' 140%)')) + '">' +
                    (heroImg ? '<img src="' + esc(safeHref(heroImg)) + '" alt="' + esc(campTitle) + '" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:.45" /><div style="position:absolute;inset:0;background:linear-gradient(to top,#020617,rgba(2,6,23,.55),rgba(2,6,23,.2))"></div>' : '') +
                    '<div style="position:relative;z-index:1"><div style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:10px"><span style="font-size:.7rem;font-weight:800;text-transform:uppercase;padding:4px 10px;border-radius:999px;background:rgba(255,255,255,.16);border:1px solid rgba(255,255,255,.22)">Pledge Campaign</span>' +
                    (c.fundName ? '<span style="font-size:.72rem;font-weight:700;padding:4px 10px;border-radius:999px;background:rgba(0,0,0,.4)">' + esc(c.fundName) + '</span>' : '') +
                    (dateStr ? '<span style="font-size:.72rem;font-weight:700;padding:4px 10px;border-radius:999px;background:rgba(0,0,0,.4)">' + esc(dateStr) + '</span>' : '') +
                    cdHtml + '</div><h3 class="s-h2" style="color:#fff;margin:0 0 8px">' + esc(campTitle) + '</h3>' + (descTxt ? '<p style="margin:0;color:rgba(241,245,249,.9);max-width:640px;font-size:.94rem">' + esc(descTxt.slice(0, 260)) + '</p>' : '') + '</div></div>'
                  : '';
                el.innerHTML = '<div style="border-radius:var(--r-card);overflow:hidden;border:1px solid ' + (isDarkCard ? '#1e293b' : 'var(--border)') + ';background:' + (isDarkCard ? '#0f172a' : '#fff') + ';color:' + fgCol + ';box-shadow:0 16px 40px rgba(15,23,42,.12)">' + heroHtml + '<div style="padding:' + (gs==='minimal'?'20px 24px':'28px') + '">' + graphicHtml + '</div></div>' + pledgePanel;
              } else {
                var bgHtml = hasCardBg ? bgLayers(pBg, false) : '';
                var cardBaseCls = (gs === 'card_hero' && !hasCardBg ? 's-banner' : 's-card') + (hasCardBg ? ' s-bg-host' : '');
                var cardBgStyle = hasCardBg ? ('background:transparent;border-color:transparent;color:' + fgCol + ';') : (gs === 'card_hero' ? ('background:' + accP + ';color:#fff;text-align:left;') : '');
                el.innerHTML = '<div class="' + cardBaseCls + '" style="' + cardBgStyle + (gs==='minimal'?'padding:18px 22px;':'') + '">' + bgHtml + '<div class="s-bg-inner">' + graphicHtml + '</div></div>' + pledgePanel;
              }

              // Live countdown ticker
              var cdEl = el.querySelector('.s-pledge-cd');
              if (cdEl) {
                var rawE = cdEl.getAttribute('data-end') || '';
                var tDate = /^\\d{4}-\\d{2}-\\d{2}$/.test(rawE) ? new Date(rawE + 'T23:59:59') : new Date(rawE);
                if (!isNaN(tDate.getTime())) {
                  var tickCd = function(){
                    var diff = tDate.getTime() - Date.now();
                    if (diff <= 0) { cdEl.textContent = 'Campaign Ended'; return; }
                    var sec = Math.floor(diff / 1000);
                    var d = Math.floor(sec / 86400), h = Math.floor((sec % 86400) / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
                    cdEl.textContent = (d > 0 ? d + 'd ' : '') + h + 'h ' + String(m).padStart(2,'0') + 'm ' + String(s).padStart(2,'0') + 's';
                  };
                  tickCd();
                  setInterval(tickCd, 1000);
                }
              }

              // Pledge form toggle & Monthly/One-Time submission
              var ptBtn = el.querySelector('.s-pledge-toggle');
              var pForm = el.querySelector('.s-pledge-form');
              if (ptBtn && pForm) {
                ptBtn.onclick = function(){ var open = pForm.style.display === 'none'; pForm.style.display = open ? 'grid' : 'none'; if(open) pForm.scrollIntoView({behavior:'smooth',block:'nearest'}); };
                var monBox = pForm.querySelector('.s-pledge-monthly');
                var oneInp = pForm.querySelector('.s-pledge-onetime');
                pForm.querySelectorAll('input[name="pledgeType"]').forEach(function(rad){
                  rad.addEventListener('change', function(){
                    var isMon = rad.value === 'monthly';
                    if (monBox) monBox.style.display = isMon ? 'grid' : 'none';
                    if (oneInp) oneInp.style.display = isMon ? 'none' : 'block';
                  });
                });
                pForm.addEventListener('submit', function(ev){
                  ev.preventDefault();
                  var fd = new FormData(pForm), msg = pForm.querySelector('.s-pledge-msg'), subBtn = pForm.querySelector('button[type="submit"]');
                  var pType = String(fd.get('pledgeType') || 'monthly');
                  var mAmt = Math.max(1, Number(fd.get('monthlyAmount') || 100));
                  var mDur = Math.max(1, Number(fd.get('durationMonths') || 12));
                  var tot = pType === 'monthly' ? (mAmt * mDur) : Math.max(1, Number(fd.get('amount') || 0));
                  if (subBtn) subBtn.disabled = true;
                  fetch(API + '/api/public/pledge-campaign/' + encodeURIComponent(churchId) + '/' + encodeURIComponent(c.id || cfg.campaignId) + '/pledge', {
                    method: 'POST', headers: {'Content-Type':'application/json'},
                    body: JSON.stringify({ firstName: fd.get('firstName'), lastName: fd.get('lastName'), email: fd.get('email'), pledgeType: pType, amount: String(tot), monthlyAmount: pType === 'monthly' ? mAmt : null, durationMonths: pType === 'monthly' ? mDur : null, notes: fd.get('notes') || '' })
                  }).then(function(r){ return r.json().then(function(j){ return {ok:r.ok,j:j}; }); }).then(function(res){
                    if (!res.ok || (res.j && res.j.error)) throw new Error((res.j && res.j.error) || 'Could not submit pledge');
                    pForm.innerHTML = '<strong style="color:#059669">Thank you! Your faith pledge ($' + tot.toLocaleString() + ') has been recorded.</strong>';
                  }).catch(function(err){
                    if (msg) { msg.style.color = '#dc2626'; msg.textContent = (err && err.message) || 'Unable to submit pledge right now.'; }
                    if (subBtn) subBtn.disabled = false;
                  });
                });
              }
            }).catch(function(){ el.innerHTML = ''; });
        }

        // 7. Newsletter Signup (Card Banner OR Full-Width Section Photo)
        else if (type === 'tool_newsletter') {
          var nBg = bgInfo(cfg);
          var nCardBg = Boolean(nBg && nBg.placement === 'card');
          var nSecBg = Boolean(nBg && nBg.placement === 'section');
          var nLight = Boolean(nBg && !nBg.isLight);
          var nFg = nBg ? (nLight ? '#fff' : '#0f172a') : 'var(--text)';
          var nMut = nLight ? 'rgba(255,255,255,.88)' : (nBg ? '#334155' : 'var(--muted)');
          var nInpStyle = nLight ? 'background:rgba(255,255,255,.96);color:#0f172a;border-color:rgba(255,255,255,.4);' : '';
          var nBoxCls = nSecBg ? '' : ('s-card' + (nCardBg ? ' s-bg-host' : ''));
          var nBoxStyle = nSecBg ? ('max-width:720px;margin:0 auto;text-align:center;padding:24px 12px;color:'+nFg) : nCardBg ? ('max-width:720px;margin:0 auto;text-align:center;padding:44px 28px;background:transparent;border-color:transparent;color:'+nFg) : 'max-width:720px;margin:0 auto;text-align:center;padding:40px 28px';
          el.innerHTML = '<div class="'+nBoxCls+'" style="'+nBoxStyle+'">' + bgLayers(nBg, false) + '<div class="s-bg-inner">' +
            (cfg._heading ? '<h2 class="s-h2" style="color:'+nFg+';margin-bottom:8px">'+esc(cfg._heading)+'</h2>' : '') +
            (cfg._subheading ? '<p style="color:'+nMut+';max-width:520px;margin:0 auto 22px;font-size:.94rem">'+esc(cfg._subheading)+'</p>' : '') +
            '<form class="s-news-form">' +
              '<input type="text" name="name" autocomplete="given-name" placeholder="First name" class="s-input s-news-name" style="'+nInpStyle+'" />' +
              '<input required type="email" name="email" autocomplete="email" autocorrect="off" autocapitalize="none" placeholder="Your email address" class="s-input s-news-email" style="'+nInpStyle+'" />' +
              '<button class="s-btn '+(nLight?'':'s-btn-primary')+'" style="'+(nLight?'background:#fff;color:#0f172a':'')+'" type="submit">'+esc(cfg.buttonLabel||'Subscribe')+'</button></form></div></div>';
          el.querySelector('form').addEventListener('submit', function(ev){
            ev.preventDefault();
            var fd = new FormData(ev.target);
            fetch(API + '/api/public/newsletter-widget/' + encodeURIComponent(churchId) + '/subscribe', {
              method: 'POST', headers: {'Content-Type':'application/json'},
              body: JSON.stringify({ name: fd.get('name') || '', email: fd.get('email'), widgetId: cfg.widgetId || undefined })
            }).then(function(){
              var inner = el.querySelector('.s-bg-inner');
              if (inner) inner.innerHTML = '<strong style="color:'+nFg+'">Subscribed!</strong><p style="color:'+nMut+';margin:6px 0 0">Watch your inbox for updates.</p>';
            });
          });
        }

        // 8. Live Photo Gallery (Fixed SSR Parity + Photo Framing + Native Lightbox!)
        else if (type === 'tool_photo_gallery') {
          if (!cfg.galleryToken) { el.innerHTML = '<div class="s-card">Photo gallery coming soon.</div>'; return; }
          fetch(API + '/api/public/gallery/' + encodeURIComponent(cfg.galleryToken))
            .then(function(r){ return r.ok ? r.json() : null; })
            .then(function(data){
              var photos = (Array.isArray(data && data.photos) ? data.photos : Array.isArray(data && data.files) ? data.files : []).slice(0, cfg.maxPhotos || 12);
              if (!photos.length) { el.innerHTML = '<div class="s-card">No photos published yet.</div>'; return; }
              var cropCls = cfg.photoCrop === 'landscape' ? ' is-landscape' : cfg.photoCrop === 'portrait' ? ' is-portrait' : cfg.photoCrop === 'natural' ? ' is-natural' : '';
              var defFocusPos = cfg.photoFocusY === 'top' ? 'top' : cfg.photoFocusY === 'bottom' ? 'bottom' : 'center';
              var focusMap = (cfg.imageFocuses && typeof cfg.imageFocuses === 'object') ? cfg.imageFocuses : {};
              var rawGalPs = Number(cfg.photoSize);
              var galPhotoSize = isFinite(rawGalPs) && rawGalPs > 0 ? Math.max(120, Math.min(420, Math.round(rawGalPs))) : 0;
              var galGridStyle = galPhotoSize ? (' style="grid-template-columns:repeat(auto-fill,minmax(min(100%,'+galPhotoSize+'px),1fr))"') : '';
              el.innerHTML = '<div class="s-photo-grid"'+galGridStyle+'>' + photos.map(function(p, idx){
                var rawF = (p.url && focusMap[p.url]) ? focusMap[p.url] : focusMap[String(idx)];
                var f = focusCss(rawF, defFocusPos);
                var styleAttr = cfg.photoCrop === 'natural' && !rawF ? '' : (' style="'+f.css+'"');
                var zAttr = f.zoomed ? ' data-zoomed="1"' : '';
                return '<button type="button" class="s-photo-tile'+cropCls+'" data-photo-src="'+esc(safeHref(p.url))+'" data-photo-cap="'+esc(p.caption||'Church photo')+'"><img loading="lazy" src="'+esc(safeHref(p.url))+'" alt="'+esc(p.caption||'Church photo')+'"'+styleAttr+zAttr+' /></button>';
              }).join('') + '</div>';
              el.querySelectorAll('[data-photo-src]').forEach(function(b){
                b.onclick = function(){ if(window.__barnabasOpenModal) window.__barnabasOpenModal(b.getAttribute('data-photo-cap'), b.getAttribute('data-photo-src'), true); };
              });
            }).catch(function(){ el.innerHTML = ''; });
        }

        // 9. Guest Photo Uploader
        else if (type === 'tool_photo_upload') {
          if (!cfg.uploadToken) { el.innerHTML = '<div class="s-card">Photo upload album not connected yet.</div>'; return; }
          fetch(API + '/api/public/album-upload/' + encodeURIComponent(cfg.uploadToken))
            .then(function(r){ return r.ok ? r.json() : null; })
            .then(function(info){
              el.innerHTML = '<form class="s-card" style="max-width:640px;margin:0 auto;display:grid;gap:14px">' +
                (info && info.title ? '<h3 class="s-h3" style="margin:0">'+esc(info.title)+'</h3>' : '') +
                (info && (info.prompt||info.description) ? '<p class="s-muted" style="margin:0;font-size:.9rem">'+esc(info.prompt||info.description)+'</p>' : '') +
                '<input type="file" accept="image/*" multiple required name="photos" class="s-input" />' +
                '<div class="s-form-row-2"><input name="guestName" autocomplete="name" placeholder="Your name (optional)" class="s-input" /><input name="caption" placeholder="Caption (optional)" class="s-input" /></div>' +
                '<div class="s-up-status" style="font-size:.86rem;font-weight:700"></div>' +
                '<button class="s-btn s-btn-primary" type="submit">Upload Photos</button></form>';
              el.querySelector('form').addEventListener('submit', function(ev){
                ev.preventDefault();
                var formEl = ev.target;
                var files = Array.from(formEl.querySelector('input[type="file"]').files || []).slice(0, 10);
                var gName = formEl.querySelector('[name="guestName"]').value.trim();
                var cap = formEl.querySelector('[name="caption"]').value.trim();
                var status = el.querySelector('.s-up-status');
                var btn = formEl.querySelector('button[type="submit"]');
                if (!files.length) return;
                btn.disabled = true;
                status.style.color = '';
                var readBlob = function(blob){
                  return new Promise(function(resolve, reject){
                    var rd = new FileReader();
                    rd.onload = function(){ resolve(String(rd.result || '')); };
                    rd.onerror = reject;
                    rd.readAsDataURL(blob);
                  });
                };
                var renderJpeg = function(source, maxDim, quality){
                  return new Promise(function(resolve){
                    var mime = String(source.type || '').toLowerCase();
                    if (mime === 'image/gif' || mime === 'image/svg+xml') { resolve(null); return; }
                    var objUrl = URL.createObjectURL(source);
                    var img = new Image();
                    img.onload = function(){
                      URL.revokeObjectURL(objUrl);
                      try {
                        var ow = img.naturalWidth || img.width;
                        var oh = img.naturalHeight || img.height;
                        if (!ow || !oh) { resolve(null); return; }
                        var sc = Math.min(1, maxDim / Math.max(ow, oh));
                        var w = Math.max(1, Math.round(ow * sc));
                        var h = Math.max(1, Math.round(oh * sc));
                        var cv = document.createElement('canvas');
                        cv.width = w; cv.height = h;
                        var ctx = cv.getContext('2d');
                        if (!ctx) { resolve(null); return; }
                        ctx.fillStyle = '#ffffff';
                        ctx.fillRect(0, 0, w, h);
                        ctx.drawImage(img, 0, 0, w, h);
                        cv.toBlob(function(b){ resolve(b ? { blob: b, resized: w < ow || h < oh } : null); }, 'image/jpeg', quality);
                      } catch (e) { resolve(null); }
                    };
                    img.onerror = function(){ URL.revokeObjectURL(objUrl); resolve(null); };
                    img.src = objUrl;
                  });
                };
                var preparePhoto = function(file){
                  var mime = String(file.type || '').toLowerCase();
                  var isHeic = mime === 'image/heic' || mime === 'image/heif' || /\\.(heic|heif)$/i.test(file.name || '');
                  return renderJpeg(file, 2048, 0.84).then(function(res){
                    if (res && res.blob.size > 3.5 * 1024 * 1024) {
                      return renderJpeg(file, 2048, 0.72).then(function(r2){
                        var best = (r2 && r2.blob.size < res.blob.size) ? r2 : res;
                        if (best.blob.size > 5 * 1024 * 1024) {
                          return renderJpeg(file, 1600, 0.72).then(function(r3){ return (r3 && r3.blob.size < best.blob.size) ? r3 : best; });
                        }
                        return best;
                      });
                    }
                    return res;
                  }).then(function(res){
                    var useOpt = res && (isHeic || res.resized || res.blob.size < file.size);
                    var chosen = useOpt ? res.blob : file;
                    var outName = useOpt ? String(file.name || 'photo.jpg').replace(/\\.[^/.]+$/, '') + '.jpg' : file.name;
                    var outMime = useOpt ? 'image/jpeg' : (mime || 'image/jpeg');
                    return Promise.all([
                      readBlob(chosen),
                      renderJpeg(chosen, 640, 0.78).then(function(t){ return t ? readBlob(t.blob) : undefined; })
                    ]).then(function(pair){
                      return { fileName: outName, mimeType: outMime, base64Data: pair[0], thumbnailBase64: pair[1] };
                    });
                  });
                };
                var uploadedCount = 0;
                var firstError = '';
                var chain = Promise.resolve();
                files.forEach(function(file, idx){
                  chain = chain.then(function(){
                    status.textContent = 'Optimizing & uploading photo ' + (idx + 1) + ' of ' + files.length + '...';
                    return preparePhoto(file).then(function(payload){
                      return fetch(API + '/api/public/album-upload/' + encodeURIComponent(cfg.uploadToken) + '/upload', {
                        method: 'POST', headers: {'Content-Type':'application/json'},
                        body: JSON.stringify({
                          fileName: payload.fileName,
                          mimeType: payload.mimeType,
                          base64Data: payload.base64Data,
                          thumbnailBase64: payload.thumbnailBase64,
                          guestName: gName || undefined,
                          caption: cap || undefined
                        })
                      }).then(function(r){
                        return r.json().catch(function(){ return {}; }).then(function(d){
                          if (!r.ok) throw new Error(d.error || ('Upload failed (HTTP ' + r.status + ')'));
                          uploadedCount += 1;
                        });
                      });
                    }).catch(function(err){
                      if (!firstError) firstError = (err && err.message) ? err.message : 'Upload failed.';
                    });
                  });
                });
                chain.then(function(){
                  if (uploadedCount === files.length) {
                    status.style.color = '#059669';
                    status.textContent = 'Thank you! ' + uploadedCount + ' photo' + (uploadedCount === 1 ? ' has' : 's have') + ' been submitted.';
                    formEl.reset();
                  } else if (uploadedCount > 0) {
                    status.style.color = '#d97706';
                    status.textContent = 'Uploaded ' + uploadedCount + ' of ' + files.length + ' photos. ' + firstError;
                  } else {
                    status.style.color = '#dc2626';
                    status.textContent = firstError || 'Unable to upload photos. Please try again.';
                  }
                }).finally(function(){ btn.disabled = false; });
              });
            }).catch(function(){ el.innerHTML = ''; });
        }

        // 10. Live Digital Bulletin
        else if (type === 'tool_bulletin') {
          var bQs = cfg.bulletinId ? ('?bulletinId=' + encodeURIComponent(cfg.bulletinId)) : '';
          fetch(API + '/api/public/site/' + encodeURIComponent(churchId) + '/bulletin' + bQs)
            .then(function(r){ return r.ok ? r.json() : null; })
            .then(function(b){
              if (!b) { el.innerHTML = '<div class="s-card">Weekly bulletin coming soon.</div>'; return; }
              if (cfg.displayMode === 'card_link') {
                el.innerHTML = '<div class="s-card" style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:16px"><div><div class="s-eyebrow" style="margin-bottom:4px">Current Issue</div><h3 class="s-h3" style="margin:0">'+esc(b.title)+'</h3></div><a class="s-btn s-btn-primary" target="_blank" rel="noopener noreferrer" href="'+esc(safeHref(b.fullUrl))+'">Open Bulletin &#8599;</a></div>';
              } else {
                var h = Math.max(360, Math.min(1800, Number(cfg.height || 760) || 760));
                el.innerHTML = '<div class="s-card" style="padding:0;overflow:hidden"><div style="padding:12px 18px;background:var(--surface-alt);border-bottom:1px solid var(--border);display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap"><strong>'+esc(b.title)+'</strong><a class="s-link-more" target="_blank" rel="noopener noreferrer" href="'+esc(safeHref(b.fullUrl))+'">Open Full Screen &#8599;</a></div><iframe class="s-embed-iframe" title="'+esc(b.title)+'" src="'+esc(safeHref(b.publicUrl))+'" loading="lazy" style="width:100%;height:'+h+'px;border:0;display:block;background:#fff"></iframe></div>';
              }
            }).catch(function(){ el.innerHTML = ''; });
        }

        // 11. Live Poll / Survey
        else if (type === 'tool_poll') {
          if (!cfg.pollId) { el.innerHTML = '<div class="s-card">Poll coming soon.</div>'; return; }
          fetch(API + '/api/public/site/' + encodeURIComponent(churchId) + '/poll/' + encodeURIComponent(cfg.pollId))
            .then(function(r){ return r.ok ? r.json() : null; })
            .then(function(poll){
              if (!poll) { el.innerHTML = '<div class="s-card">Poll unavailable.</div>'; return; }
              if (poll.status !== 'active') { el.innerHTML = '<div class="s-card"><strong>'+esc(poll.title)+'</strong><p class="s-muted">This poll is currently '+esc(poll.status)+'.</p></div>'; return; }
              var qsHtml = (poll.questions || []).map(function(q, qi){
                var opts = q.type === 'yes_no' ? ['Yes','No'] : q.type === 'thumbs_up_down' ? ['Thumbs Up','Thumbs Down'] : (q.options || []);
                var inputHtml = '';
                if (q.type === 'text') inputHtml = '<textarea class="s-input" rows="2" name="q_'+esc(q.id)+'"'+(q.required?' required':'')+'></textarea>';
                else if (q.type === 'rating') {
                  inputHtml = '<div style="display:flex;gap:8px;flex-wrap:wrap">' + Array.from({length:Number(q.ratingMax||5)},function(_,i){return i+1;}).map(function(n){
                    return '<label style="display:inline-flex;align-items:center;gap:4px;padding:8px 12px;border:1px solid var(--border);border-radius:10px;cursor:pointer"><input type="radio" name="q_'+esc(q.id)+'" value="'+n+'"'+(q.required?' required':'')+' /> '+n+'</label>';
                  }).join('') + '</div>';
                } else {
                  var inpType = q.type === 'multiple_choice' ? 'checkbox' : 'radio';
                  inputHtml = '<div style="display:grid;gap:8px">' + opts.map(function(o){
                    return '<label style="display:flex;align-items:center;gap:10px;padding:10px 12px;border:1px solid var(--border);border-radius:10px;cursor:pointer"><input type="'+inpType+'" name="q_'+esc(q.id)+'" value="'+esc(o)+'"'+(inpType==='radio'&&q.required?' required':'')+' /> <span>'+esc(o)+'</span></label>';
                  }).join('') + '</div>';
                }
                return '<div style="display:grid;gap:8px"><strong style="font-size:.95rem">'+(qi+1)+'. '+esc(q.text||q.question)+'</strong>'+inputHtml+'</div>';
              }).join('');
              el.innerHTML = '<form class="s-card" style="max-width:640px;margin:0 auto;display:grid;gap:18px"><div><h3 class="s-h3" style="margin:0">'+esc(poll.title)+'</h3>'+(poll.description?'<p class="s-muted" style="margin:4px 0 0;font-size:.9rem">'+esc(poll.description)+'</p>':'')+'</div>'+qsHtml+
                (poll.requireName?'<input required name="_name" placeholder="Your name" class="s-input" />':'')+
                (poll.requireEmail?'<input required type="email" name="_email" placeholder="Your email" class="s-input" />':'')+
                '<button class="s-btn s-btn-primary" type="submit" style="justify-self:start">Submit Response</button></form>';
              el.querySelector('form').addEventListener('submit', function(ev){
                ev.preventDefault();
                var fd = new FormData(ev.target);
                var answers = {};
                (poll.questions || []).forEach(function(q){
                  answers[q.id] = q.type === 'multiple_choice' ? fd.getAll('q_' + q.id) : (fd.get('q_' + q.id) || '');
                });
                fetch(API + '/api/public/site/' + encodeURIComponent(churchId) + '/poll/' + encodeURIComponent(cfg.pollId) + '/respond', {
                  method: 'POST', headers: {'Content-Type':'application/json'},
                  body: JSON.stringify({ answers: answers, respondentName: fd.get('_name') || undefined, respondentEmail: fd.get('_email') || undefined, sessionToken: 'site_' + Date.now() })
                }).then(function(r){ return r.json(); }).then(function(res){
                  var resultsHtml = '';
                  if (res && res.summary) {
                    resultsHtml = (poll.questions || []).map(function(q){
                      var c = res.summary[q.id] || {};
                      var keys = Object.keys(c);
                      var tot = keys.reduce(function(s,k){return s+Number(c[k]||0);}, 0) || 1;
                      return '<div style="margin-top:14px"><strong>'+esc(q.text||q.question)+'</strong>' + keys.map(function(k){
                        var pct = Math.round((Number(c[k]||0)/tot)*100);
                        return '<div style="margin-top:6px"><div style="display:flex;justify-content:space-between;font-size:.82rem"><span>'+esc(k)+'</span><span>'+pct+'% ('+c[k]+')</span></div><div class="s-progress-track" style="height:10px;margin-top:3px"><div class="s-progress-fill" style="width:'+pct+'%"></div></div></div>';
                      }).join('') + '</div>';
                    }).join('');
                  }
                  el.innerHTML = '<div class="s-card" style="max-width:640px;margin:0 auto"><strong>Thank you for voting!</strong>'+resultsHtml+'</div>';
                });
              });
            }).catch(function(){ el.innerHTML = ''; });
        }

        // 12. Sermon Notes & Study Guide
        else if (type === 'tool_sermon_notes') {
          var nQs = cfg.noteId ? ('?noteId=' + encodeURIComponent(cfg.noteId)) : '';
          fetch(API + '/api/public/site/' + encodeURIComponent(churchId) + '/note' + nQs)
            .then(function(r){ return r.ok ? r.json() : null; })
            .then(function(note){
              if (!note) { el.innerHTML = '<div class="s-card">Sermon notes will be posted soon.</div>'; return; }
              var safeNote = String(note.content || '').replace(/<(script|iframe|object|embed|style)\\b[^>]*>[\\s\\S]*?<\\/\\1>/gi, '').replace(/\\son[a-z]+\\s*=\\s*(?:"[^"]*"|'[^']*'|[^\\s>]+)/gi, '').replace(/\\n/g, '<br/>');
              var storeKey = 'barnabas_notes_' + churchId + '_' + note.id;
              var saved = ''; try { saved = localStorage.getItem(storeKey) || ''; } catch(e){}
              el.innerHTML = '<article class="s-card" style="max-width:780px;margin:0 auto;padding:0;overflow:hidden">' +
                '<div style="padding:18px 24px;background:var(--surface-alt);border-bottom:1px solid var(--border);display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:12px"><div><h3 class="s-h3" style="margin:0">'+esc(note.title)+'</h3><small class="s-muted">'+esc(note.authorName||'Church Staff')+'</small></div><button type="button" class="s-dialog-btn" onclick="window.print()">Print Notes</button></div>' +
                '<div class="s-rich-text" style="padding:24px">'+safeNote+'</div>' +
                (cfg.allowPersonalNotes !== false ? '<div style="padding:18px 24px;border-top:1px solid var(--border)"><label style="display:block;font-size:.75rem;font-weight:800;text-transform:uppercase;letter-spacing:.1em;color:var(--primary);margin-bottom:8px">My Personal Takeaways (Saved on this device)</label><textarea rows="4" class="s-input s-my-notes" placeholder="Write your reflections or action steps...">'+esc(saved)+'</textarea></div>' : '') +
                '</article>';
              var ta = el.querySelector('.s-my-notes');
              if (ta) ta.addEventListener('input', function(){ try { localStorage.setItem(storeKey, ta.value); } catch(e){} });
            }).catch(function(){ el.innerHTML = ''; });
        }

        // 13. Livestream Status & Service Countdown Banner (with visibility-aware auto-polling)
        else if (type === 'tool_livestream_banner') {
          (function(){
            var cdTimer = null;
            var lastBannerKey = '';
            var lastPollAt = 0;
            function renderBanner(st) {
              var isLive = Boolean(cfg.forceLive || (st && st.isLive));
              var vid = (st && st.liveVideoId && /^[A-Za-z0-9_-]{11}$/.test(String(st.liveVideoId))) ? String(st.liveVideoId) : '';
              var bKey = (isLive ? 'L:' : 'O:') + vid + ':' + String((st && st.liveTitle) || '');
              if (bKey === lastBannerKey) return;
              lastBannerKey = bKey;
              if (cdTimer) { clearInterval(cdTimer); cdTimer = null; }
              var nextSvc = nextServiceFromTimes(cfg._serviceTimes || []);
              var watchUrl = safeHref(cfg.streamUrl || (st && st.watchUrl) || cfg._youtubeUrl || '/sermons');
              var offHref = safeHref(cfg.offlineHref || '/sermons');
              if (offHref.startsWith('/') && cfg._basePrefix) offHref = cfg._basePrefix + offHref;
              var lBg = bgInfo(cfg);
              var lCardBg = Boolean(lBg && lBg.placement === 'card');
              var lSecBg = Boolean(lBg && lBg.placement === 'section');
              var lLight = lBg ? !lBg.isLight : (isLive || cfg._variant === 'accent');
              var lFg = lLight ? '#fff' : (lBg ? '#0f172a' : 'var(--text)');
              var boxCls = lSecBg ? '' : ('s-card' + (lCardBg ? ' s-bg-host' : ''));
              var boxStyle = lSecBg
                ? ('padding:16px 0;color:'+lFg)
                : lCardBg
                ? ('background:transparent;border-color:'+(isLive?'#dc2626':'transparent')+';color:'+lFg+';padding:32px')
                : (isLive ? 'background:#991b1b;color:#fff;border-color:#dc2626;padding:32px' : (cfg._variant === 'accent' ? 'background:var(--primary);color:#fff;border-color:transparent;padding:32px' : 'padding:32px'));
              el.innerHTML = '<div class="'+boxCls+'" style="'+boxStyle+'">' + bgLayers(lBg, isLive) + '<div class="s-bg-inner" style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:24px">' +
                '<div style="max-width:600px">' +
                  (isLive ? '<span class="s-live-pill"><span class="s-live-dot" aria-hidden="true"></span> LIVE NOW</span>' : '<div class="s-eyebrow" style="'+(lLight?'color:#fff;opacity:.85':'')+'">'+esc(cfg._eyebrow||'Worship Online')+'</div>') +
                  '<h2 class="s-h2" style="margin:8px 0;color:'+lFg+'">'+esc((isLive && st && st.liveTitle) || cfg._heading || 'Join Us Live This Sunday')+'</h2>' +
                  (cfg._subheading ? '<p style="margin:0;opacity:.9;color:'+lFg+'">'+esc(cfg._subheading)+'</p>' : '') +
                  (!isLive && nextSvc ? '<p style="margin:10px 0 0;font-size:.82rem;font-weight:700;opacity:.88;color:'+lFg+'">Next Gathering: '+esc(nextSvc.day)+' at '+esc(nextSvc.timeText)+' — '+esc(nextSvc.label)+'</p>' : '') +
                '</div>' +
                '<div style="display:flex;flex-direction:column;align-items:flex-end;gap:14px">' +
                  (!isLive && nextSvc && cfg.showCountdown !== false ? '<div class="s-live-cd"></div>' : '') +
                  (isLive && vid
                    ? '<button type="button" class="s-btn" style="background:#fff;color:#0f172a" data-yt-play="'+esc(vid)+'" data-yt-title="'+esc((st && st.liveTitle)||'Live Service')+'" data-yt-url="'+esc(watchUrl)+'">&#9654; '+esc(cfg.liveLabel||'Watch Live Now')+'</button>'
                    : '<a class="s-btn '+(lLight?'':'s-btn-primary')+'" style="'+(lLight?'background:#fff;color:#0f172a':'')+'" href="'+esc(isLive?watchUrl:offHref)+'"'+((isLive?watchUrl:offHref).startsWith('http')?' target="_blank" rel="noopener noreferrer"':'')+'>&#9654; '+esc(isLive?(cfg.liveLabel||'Watch Live Now'):(cfg.offlineLabel||'Watch Recent Sermons'))+'</a>') +
                '</div></div></div>';
              if (!isLive && nextSvc && cfg.showCountdown !== false) {
                var cdBox = el.querySelector('.s-live-cd');
                function tickLive(){ if(cdBox) cdBox.innerHTML = countdownHtml(fmtCountdown(nextSvc.target.getTime()-Date.now())); }
                tickLive(); cdTimer = setInterval(tickLive, 1000);
              }
            }
            function pollBanner() {
              lastPollAt = Date.now();
              fetch(API + '/api/public/site/' + encodeURIComponent(churchId) + '/live-status')
                .then(function(r){ return r.ok ? r.json() : {}; })
                .catch(function(){ return {}; })
                .then(renderBanner);
            }
            pollBanner();
            setInterval(function(){ if (!document.hidden) pollBanner(); }, 60000);
            document.addEventListener('visibilitychange', function(){
              if (!document.hidden && Date.now() - lastPollAt > 20000) pollBanner();
            });
          })();
        }

        // 13b. Automatic YouTube Live Player (embeds active live stream; auto-hides or falls back when offline)
        else if (type === 'tool_youtube_live') {
          (function(){
            var sec = el.closest('section');
            var offlineMode = cfg.offlineBehavior || 'hide';
            var layout = cfg.layout || 'cinema_player';
            var showUpcoming = Boolean(cfg.showUpcoming);
            var autoplayMuted = cfg.autoplayMuted !== false;
            var showChatBtn = cfg.showLiveChatButton !== false;
            var showViewers = cfg.showViewerCount !== false;
            var badgeText = cfg.liveBadgeLabel || 'LIVE NOW';
            var pollMs = Math.max(30, Math.min(300, Number(cfg.pollIntervalSec) || 60)) * 1000;
            var reducedMotion = Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
            var lastRenderKey = '';
            var wasLive = false;
            var cdTimer = null;
            var lastPollAt = 0;

            function validVid(raw) {
              var s = String(raw || '').trim();
              return /^[A-Za-z0-9_-]{11}$/.test(s) ? s : '';
            }
            function liveEmbedSrc(vid, autoplay, muted, useStd) {
              var host = useStd ? 'https://www.youtube.com' : 'https://www.youtube-nocookie.com';
              var q = 'rel=0&modestbranding=1&playsinline=1';
              if (autoplay) q = 'autoplay=1&' + (muted ? 'mute=1&' : '') + q;
              return host + '/embed/' + encodeURIComponent(vid) + '?' + q;
            }
            function liveChatSrc(vid) {
              var h = String(window.location.hostname || '').toLowerCase();
              if (!h || h === 'localhost' || h === '127.0.0.1' || !/^[a-z0-9.-]+$/.test(h)) return '';
              return 'https://www.youtube.com/live_chat?v=' + encodeURIComponent(vid) + '&embed_domain=' + encodeURIComponent(h);
            }
            function resolveHref(raw) {
              var h = safeHref(raw || '/sermons');
              if (h.startsWith('/') && cfg._basePrefix) h = cfg._basePrefix + h;
              return h;
            }
            function bindInlinePlayButtons() {
              el.querySelectorAll('[data-ytlive-start]').forEach(function(btn){
                btn.addEventListener('click', function(){
                  var vid = validVid(btn.getAttribute('data-ytlive-start'));
                  var ttl = btn.getAttribute('data-ytlive-title') || 'Live Video';
                  var useStd = btn.getAttribute('data-ytlive-std') === '1';
                  var auto = btn.getAttribute('data-ytlive-auto') !== '0';
                  var box = btn.closest('.s-ytlive-stage');
                  if (!vid || !box) return;
                  box.innerHTML = '<iframe src="' + esc(liveEmbedSrc(vid, auto, false, useStd)) + '" title="' + esc(ttl) + '" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe>';
                });
              });
              var chatToggle = el.querySelector('.s-ytlive-chat-toggle');
              var chatBody = el.querySelector('.s-ytlive-chat-body');
              if (chatToggle && chatBody) {
                chatToggle.addEventListener('click', function(){
                  var collapsed = chatBody.classList.toggle('is-collapsed');
                  chatToggle.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
                  chatToggle.textContent = collapsed ? 'Show Chat' : 'Hide Chat';
                });
              }
            }
            function renderActions(vid, watchUrl) {
              var html = '<div style="display:flex;flex-wrap:wrap;align-items:center;gap:10px">';
              if (cfg.actionCtaLabel && cfg.actionCtaHref) {
                var actHref = resolveHref(cfg.actionCtaHref);
                html += '<a class="s-btn s-btn-primary" href="' + esc(actHref) + '"' + (actHref.startsWith('http') ? ' target="_blank" rel="noopener noreferrer"' : '') + '>' + esc(cfg.actionCtaLabel) + ' &rarr;</a>';
              }
              if (showChatBtn && layout !== 'player_with_chat' && vid) {
                html += '<a class="s-btn s-btn-outline" href="https://www.youtube.com/live_chat?is_popout=1&v=' + encodeURIComponent(vid) + '" target="_blank" rel="noopener noreferrer">Live Chat</a>';
              }
              if (showChatBtn) {
                html += '<a class="s-btn s-btn-outline" href="' + esc(watchUrl) + '" target="_blank" rel="noopener noreferrer">Watch on YouTube &#8599;</a>';
              }
              html += '</div>';
              return html;
            }
            function renderState(st) {
              var liveVid = st && st.isLive ? validVid(st.liveVideoId) : '';
              var upVid = !liveVid && showUpcoming && st && st.isUpcoming ? validVid(st.upcomingVideoId) : '';
              var viewers = (liveVid && showViewers && typeof st.concurrentViewers === 'number' && st.concurrentViewers > 0) ? st.concurrentViewers : null;

              if (liveVid) {
                if (sec) sec.hidden = false;
                var liveKey = 'live:' + liveVid;
                if (lastRenderKey === liveKey) {
                  // Already rendering this active stream: update viewer count in place without reloading iframe
                  var vEl = el.querySelector('[data-ytlive-viewers]');
                  if (vEl && viewers !== null) vEl.textContent = viewers.toLocaleString() + ' watching';
                  return;
                }
                var announceNow = !wasLive;
                wasLive = true;
                lastRenderKey = liveKey;
                if (cdTimer) { clearInterval(cdTimer); cdTimer = null; }

                var title = (st && st.liveTitle) || cfg._heading || 'Live Worship Service';
                var watchUrl = safeHref((st && st.watchUrl) || ('https://www.youtube.com/watch?v=' + liveVid));
                var thumb = safeHref((st && st.liveThumbnailUrl) || ('https://i.ytimg.com/vi/' + liveVid + '/hqdefault.jpg'));
                var useStd = layout === 'player_with_chat';
                var autoMount = autoplayMuted && !reducedMotion;
                var pillHtml = '<span class="s-live-pill"><span class="s-live-dot" aria-hidden="true"></span> ' + esc(badgeText) + '</span>';
                var viewerHtml = viewers !== null ? '<span class="s-ytlive-viewers" data-ytlive-viewers>' + esc(viewers.toLocaleString()) + ' watching</span>' : '';
                var stageHtml = '<div class="s-ytlive-stage">' + (autoMount
                  ? '<iframe src="' + esc(liveEmbedSrc(liveVid, true, true, useStd)) + '" title="Live video: ' + esc(title) + '" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe>'
                  : '<button type="button" class="s-yt-thumb-btn" data-ytlive-start="' + esc(liveVid) + '" data-ytlive-title="Live video: ' + esc(title) + '" data-ytlive-std="' + (useStd ? '1' : '0') + '" aria-label="Play live stream: ' + esc(title) + '"><img class="s-yt-thumb-img" src="' + esc(thumb) + '" alt="' + esc(title) + '" /><span class="s-yt-play-overlay"><span class="s-yt-play-circle s-yt-play-lg" style="background:#dc2626">&#9654;</span></span></button>') + '</div>';
                var srHtml = '<span class="s-sr-only" aria-live="polite">' + (announceNow ? esc('Live broadcast has started: ' + title) : '') + '</span>';

                if (layout === 'split_live') {
                  el.innerHTML = srHtml + '<div class="s-card s-ytlive-card s-ytlive-split">' +
                    '<div style="background:#020617">' + stageHtml + '</div>' +
                    '<div style="padding:28px;display:flex;flex-direction:column;justify-content:center;gap:14px">' +
                      '<div style="display:flex;flex-wrap:wrap;align-items:center;gap:10px">' + pillHtml + viewerHtml + '</div>' +
                      '<h2 class="s-h2" style="margin:0;font-size:clamp(1.45rem,2.8vw,2rem)">' + esc(title) + '</h2>' +
                      (cfg._subheading ? '<p class="s-muted" style="margin:0">' + esc(cfg._subheading) + '</p>' : '') +
                      renderActions(liveVid, watchUrl) +
                    '</div></div>';
                } else if (layout === 'player_with_chat') {
                  var chatUrl = liveChatSrc(liveVid);
                  var popoutUrl = 'https://www.youtube.com/live_chat?is_popout=1&v=' + encodeURIComponent(liveVid);
                  el.innerHTML = srHtml + '<div class="s-card s-ytlive-card">' +
                    '<div class="s-ytlive-head"><div style="display:flex;flex-wrap:wrap;align-items:center;gap:12px;min-width:0">' + pillHtml + '<h2 class="s-h3" style="margin:0;font-size:1.25rem">' + esc(title) + '</h2>' + viewerHtml + '</div>' + renderActions(liveVid, watchUrl) + '</div>' +
                    '<div class="s-ytlive-chat-grid">' +
                      '<div style="background:#020617">' + stageHtml + '</div>' +
                      '<div class="s-ytlive-chat-col">' +
                        '<div class="s-ytlive-chat-bar"><span>Live Chat</span><button type="button" class="s-ytlive-chat-toggle" aria-expanded="false">Show Chat</button></div>' +
                        '<div class="s-ytlive-chat-body is-collapsed">' + (chatUrl
                          ? '<iframe src="' + esc(chatUrl) + '" title="YouTube Live Chat"></iframe>'
                          : '<div style="padding:28px;text-align:center"><p class="s-muted" style="margin:0 0 12px;font-size:.86rem">Join the conversation on YouTube Live Chat.</p><a class="s-btn s-btn-outline" href="' + esc(popoutUrl) + '" target="_blank" rel="noopener noreferrer">Open Live Chat &#8599;</a></div>') + '</div>' +
                      '</div>' +
                    '</div></div>';
                } else {
                  el.innerHTML = srHtml + '<div class="s-card s-ytlive-card">' +
                    '<div class="s-ytlive-head"><div style="display:flex;flex-wrap:wrap;align-items:center;gap:12px;min-width:0">' + pillHtml + '<div><h2 class="s-h3" style="margin:0;font-size:1.3rem">' + esc(title) + '</h2>' + (cfg._subheading ? '<p class="s-muted" style="margin:4px 0 0;font-size:.86rem">' + esc(cfg._subheading) + '</p>' : '') + '</div></div>' + viewerHtml + '</div>' +
                    stageHtml +
                    ((showChatBtn || (cfg.actionCtaLabel && cfg.actionCtaHref))
                      ? '<div class="s-ytlive-foot"><span class="s-muted" style="font-size:.8rem;font-weight:600">Streaming live from YouTube</span>' + renderActions(liveVid, watchUrl) + '</div>'
                      : '') +
                  '</div>';
                }
                bindInlinePlayButtons();
                return;
              }

              wasLive = false;

              if (upVid) {
                if (sec) sec.hidden = false;
                var upKey = 'upcoming:' + upVid;
                if (lastRenderKey === upKey) return;
                lastRenderKey = upKey;
                if (cdTimer) { clearInterval(cdTimer); cdTimer = null; }
                var upTitle = (st && st.upcomingTitle) || cfg._heading || 'Upcoming Live Broadcast';
                var upThumb = safeHref((st && st.upcomingThumbnailUrl) || ('https://i.ytimg.com/vi/' + upVid + '/hqdefault.jpg'));
                var upWatch = safeHref((st && st.watchUrl) || ('https://www.youtube.com/watch?v=' + upVid));
                var schedMs = st && st.scheduledStartTime ? Date.parse(st.scheduledStartTime) : NaN;
                var schedLabel = !isNaN(schedMs) ? new Date(schedMs).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
                el.innerHTML = '<div class="s-card s-ytlive-card s-ytlive-split">' +
                  '<div class="s-ytlive-stage"><button type="button" class="s-yt-thumb-btn" data-ytlive-start="' + esc(upVid) + '" data-ytlive-title="Upcoming stream: ' + esc(upTitle) + '" data-ytlive-auto="0" aria-label="Preview upcoming broadcast: ' + esc(upTitle) + '"><img class="s-yt-thumb-img" loading="lazy" src="' + esc(upThumb) + '" alt="' + esc(upTitle) + '" /><span class="s-yt-play-overlay"><span class="s-yt-play-circle s-yt-play-lg">&#9654;</span></span></button></div>' +
                  '<div style="padding:28px;display:flex;flex-direction:column;justify-content:center;gap:12px">' +
                    '<div class="s-eyebrow">Upcoming Live Broadcast</div>' +
                    '<h2 class="s-h2" style="margin:0;font-size:clamp(1.4rem,2.6vw,1.9rem)">' + esc(upTitle) + '</h2>' +
                    (schedLabel ? '<p class="s-muted" style="margin:0;font-size:.86rem;font-weight:600">Starts ' + esc(schedLabel) + '</p>' : '') +
                    (!isNaN(schedMs) && schedMs > Date.now() ? '<div class="s-ytlive-cd"></div>' : '') +
                    '<div><a class="s-btn s-btn-primary" href="' + esc(upWatch) + '" target="_blank" rel="noopener noreferrer">Notify Me on YouTube &#8599;</a></div>' +
                  '</div></div>';
                bindInlinePlayButtons();
                if (!isNaN(schedMs) && schedMs > Date.now()) {
                  var upCdBox = el.querySelector('.s-ytlive-cd');
                  function tickUp(){ if(upCdBox) upCdBox.innerHTML = countdownHtml(fmtCountdown(schedMs - Date.now())); }
                  tickUp(); cdTimer = setInterval(tickUp, 1000);
                }
                return;
              }

              // Offline state
              var offKey = 'offline:' + offlineMode;
              if (offlineMode === 'hide') {
                if (sec) sec.hidden = true;
                if (lastRenderKey !== offKey) {
                  lastRenderKey = offKey;
                  if (cdTimer) { clearInterval(cdTimer); cdTimer = null; }
                  el.innerHTML = '';
                }
                return;
              }

              if (sec) sec.hidden = false;
              if (lastRenderKey === offKey) return;
              lastRenderKey = offKey;
              if (cdTimer) { clearInterval(cdTimer); cdTimer = null; }

              var offHref = resolveHref(cfg.offlineCtaHref || '/sermons');
              var offBtnLabel = cfg.offlineCtaLabel || 'Watch Recent Sermons';

              if (offlineMode === 'latest_sermon' && cfg._latestSermon && validVid(cfg._latestSermon.videoId)) {
                var ls = cfg._latestSermon;
                var lsVid = validVid(ls.videoId);
                var lsMeta = [ls.speaker, ls.scripture].filter(Boolean).join(' · ');
                el.innerHTML = '<div class="s-card s-ytlive-card s-ytlive-split">' +
                  '<div class="s-ytlive-stage"><button type="button" class="s-yt-thumb-btn" data-ytlive-start="' + esc(lsVid) + '" data-ytlive-title="' + esc(ls.title) + '" aria-label="Play latest sermon: ' + esc(ls.title) + '"><img class="s-yt-thumb-img" loading="lazy" src="' + esc(ls.thumbnailUrl || ('https://i.ytimg.com/vi/' + lsVid + '/hqdefault.jpg')) + '" alt="' + esc(ls.title) + '" /><span class="s-yt-play-overlay"><span class="s-yt-play-circle s-yt-play-lg">&#9654;</span></span></button></div>' +
                  '<div style="padding:28px;display:flex;flex-direction:column;justify-content:center;gap:12px">' +
                    '<div class="s-eyebrow">Latest Replay · Flips Live Automatically</div>' +
                    '<h2 class="s-h2" style="margin:0;font-size:clamp(1.4rem,2.6vw,1.9rem)">' + esc(ls.title) + '</h2>' +
                    (lsMeta ? '<p class="s-muted" style="margin:0;font-size:.84rem">' + esc(lsMeta) + '</p>' : '') +
                    (ls.description ? '<p class="s-muted" style="margin:0;font-size:.88rem;line-height:1.55">' + esc(ls.description) + '</p>' : '') +
                    '<div style="display:flex;flex-wrap:wrap;gap:10px;padding-top:4px"><button type="button" class="s-btn s-btn-primary" data-yt-play="' + esc(lsVid) + '" data-yt-title="' + esc(ls.title) + '" data-yt-url="https://www.youtube.com/watch?v=' + esc(lsVid) + '">&#9654; Watch Latest Message</button>' +
                    (offHref ? '<a class="s-btn s-btn-outline" href="' + esc(offHref) + '">' + esc(offBtnLabel) + '</a>' : '') + '</div>' +
                  '</div></div>';
                bindInlinePlayButtons();
                return;
              }

              var nextSvc = offlineMode === 'countdown' ? nextServiceFromTimes(cfg._serviceTimes || []) : null;
              el.innerHTML = '<div class="s-card" style="padding:32px;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:24px">' +
                '<div style="max-width:600px">' +
                  '<div class="s-eyebrow">' + esc(cfg._eyebrow || 'Watch Live') + '</div>' +
                  '<h2 class="s-h2" style="margin:8px 0">' + esc(cfg.offlineHeading || 'We’re Not Live Right Now') + '</h2>' +
                  (cfg.offlineMessage ? '<p class="s-muted" style="margin:0">' + esc(cfg.offlineMessage) + '</p>' : '') +
                  (nextSvc ? '<p style="margin:10px 0 0;font-size:.84rem;font-weight:700;color:var(--primary)">Next Gathering: ' + esc(nextSvc.day) + ' at ' + esc(nextSvc.timeText) + ' — ' + esc(nextSvc.label) + '</p>' : '') +
                '</div>' +
                '<div style="display:flex;flex-direction:column;align-items:flex-end;gap:14px">' +
                  (nextSvc ? '<div class="s-ytlive-cd"></div>' : '') +
                  (offHref ? '<a class="s-btn s-btn-primary" href="' + esc(offHref) + '"' + (offHref.startsWith('http') ? ' target="_blank" rel="noopener noreferrer"' : '') + '>&#9654; ' + esc(offBtnLabel) + '</a>' : '') +
                '</div></div>';
              if (nextSvc) {
                var cdEl = el.querySelector('.s-ytlive-cd');
                function tickOff(){ if(cdEl) cdEl.innerHTML = countdownHtml(fmtCountdown(nextSvc.target.getTime() - Date.now())); }
                tickOff(); cdTimer = setInterval(tickOff, 1000);
              }
            }

            function pollLive() {
              lastPollAt = Date.now();
              var url = API + '/api/public/site/' + encodeURIComponent(churchId) + '/live-status';
              if (cfg.channelUrl && String(cfg.channelUrl).trim()) {
                url += '?channel=' + encodeURIComponent(String(cfg.channelUrl).trim());
              }
              fetch(url)
                .then(function(r){ return r.ok ? r.json() : {}; })
                .catch(function(){ return {}; })
                .then(renderState);
            }

            pollLive();
            setInterval(function(){ if (!document.hidden) pollLive(); }, pollMs);
            document.addEventListener('visibilitychange', function(){
              if (!document.hidden && Date.now() - lastPollAt > 20000) pollLive();
            });
          })();
        }

        // 14. Prayer Request Intake & Optional Interactive Public Prayer Wall
        else if (type === 'tool_prayer_request') {
          var showWall = cfg.showPrayerWall !== false;
          var allowPub = cfg.allowPublicOption !== false;
          el.innerHTML = '<div class="'+(showWall?'s-grid-2':'')+'" style="'+(showWall?'align-items:start':'max-width:640px;margin:0 auto')+'">' +
            '<form class="s-card s-prayer-form" style="display:grid;gap:12px">' +
              '<div class="s-form-row-2"><input name="name" autocomplete="name" placeholder="Your name" class="s-input" /><input type="email" name="email" autocomplete="email" autocorrect="off" autocapitalize="none" placeholder="Email (optional)" class="s-input" /></div>' +
              '<textarea required name="request" rows="4" placeholder="How can we pray for you?" class="s-input"></textarea>' +
              (allowPub ? '<div style="display:flex;gap:12px;flex-wrap:wrap;font-size:.86rem"><label style="display:inline-flex;align-items:center;gap:6px;min-block-size:var(--target-size)"><input type="radio" name="vis" value="private" checked /> Pastors Only (Confidential)</label><label style="display:inline-flex;align-items:center;gap:6px;min-block-size:var(--target-size)"><input type="radio" name="vis" value="public" /> Share on Church Prayer Wall</label></div><label style="display:inline-flex;align-items:center;gap:6px;min-block-size:var(--target-size);font-size:.84rem"><input type="checkbox" name="anon" /> Post anonymously if shared on wall</label>' : '') +
              '<div class="s-prayer-msg" style="font-size:.84rem;font-weight:700"></div>' +
              '<button class="s-btn s-btn-primary" type="submit">'+esc(cfg.submitLabel||'Submit Prayer Request')+'</button>' +
            '</form>' +
            (showWall ? '<div><h3 class="s-h3" style="margin-top:0">Church Prayer Wall</h3><div class="s-prayer-wall s-stack"></div></div>' : '') +
          '</div>';
          function renderWall(list){
            var wall = el.querySelector('.s-prayer-wall'); if(!wall) return;
            if (!list.length) { wall.innerHTML = '<div class="s-card s-muted">Be the first to share a prayer request or praise report.</div>'; return; }
            wall.innerHTML = list.map(function(p){
              return '<article class="s-card" style="padding:18px"><div style="display:flex;justify-content:space-between;margin-bottom:6px"><strong style="font-size:.85rem;color:var(--primary)">'+esc(p.displayName)+'</strong><small class="s-muted">'+esc(p.createdAt?new Date(p.createdAt).toLocaleDateString('en-US',{month:'short',day:'numeric'}):'')+'</small></div><p style="margin:0 0 12px;font-size:.92rem;white-space:pre-line">'+esc(p.request)+'</p><button type="button" class="s-dialog-btn" data-pray-id="'+esc(p.id)+'">&#10084; I Prayed ('+Number(p.prayedCount||0)+')</button></article>';
            }).join('');
            wall.querySelectorAll('[data-pray-id]').forEach(function(btn){
              btn.onclick = function(){
                if (btn.disabled) return; btn.disabled = true;
                var pid = btn.getAttribute('data-pray-id');
                fetch(API + '/api/public/site/' + encodeURIComponent(churchId) + '/prayer/' + encodeURIComponent(pid) + '/pray', { method: 'POST' })
                  .then(function(r){ return r.json(); })
                  .then(function(d){ btn.textContent = '❤ Prayed (' + (d.prayedCount || 1) + ')'; btn.style.background='var(--primary)'; btn.style.color='#fff'; });
              };
            });
          }
          var wallItems = [];
          if (showWall) {
            fetch(API + '/api/public/site/' + encodeURIComponent(churchId) + '/prayers?limit=' + (cfg.maxWallItems || 12))
              .then(function(r){ return r.ok ? r.json() : { prayers: [] }; })
              .then(function(d){ wallItems = Array.isArray(d.prayers) ? d.prayers : []; renderWall(wallItems); });
          }
          el.querySelector('.s-prayer-form').addEventListener('submit', function(ev){
            ev.preventDefault();
            var f = ev.target, fd = new FormData(f);
            var isPriv = allowPub ? (fd.get('vis') !== 'public') : true;
            var msg = el.querySelector('.s-prayer-msg');
            fetch(API + '/api/public/site/' + encodeURIComponent(churchId) + '/prayer', {
              method: 'POST', headers: {'Content-Type':'application/json'},
              body: JSON.stringify({ name: fd.get('name'), email: fd.get('email'), request: fd.get('request'), isPrivate: isPriv, isAnonymous: Boolean(fd.get('anon')), requireApproval: Boolean(cfg.requireApproval) })
            }).then(function(r){ return r.json(); }).then(function(res){
              if (res && res.postedToWall && res.prayer) { wallItems.unshift(res.prayer); renderWall(wallItems); }
              msg.style.color = '#059669';
              msg.textContent = res && res.postedToWall ? 'Shared on the church prayer wall!' : 'Sent confidentially to our pastoral team.';
              f.reset();
            });
          });
        }

        // 15. Sermon Podcast Audio Feed Player
        else if (type === 'tool_podcast') {
          var fbPod = String(cfg._fallbackRss || '').trim();
          var fbIsDir = /podcasts\\.apple\\.com|open\\.spotify\\.com/i.test(fbPod);
          var rss = String(cfg.rssFeedUrl || (!fbIsDir ? fbPod : '')).trim();
          var appleHref = String(cfg.applePodcastsUrl || (/podcasts\\.apple\\.com/i.test(fbPod) ? fbPod : '')).trim();
          var spotifyHref = String(cfg.spotifyUrl || (/open\\.spotify\\.com/i.test(fbPod) ? fbPod : '')).trim();
          var badges = [
            appleHref ? '<a class="s-dialog-btn" style="text-decoration:none" target="_blank" rel="noopener noreferrer" href="'+esc(safeHref(appleHref))+'">Apple Podcasts &#8599;</a>' : '',
            spotifyHref ? '<a class="s-dialog-btn" style="text-decoration:none" target="_blank" rel="noopener noreferrer" href="'+esc(safeHref(spotifyHref))+'">Spotify &#8599;</a>' : '',
            rss ? '<a class="s-dialog-btn" style="text-decoration:none" target="_blank" rel="noopener noreferrer" href="'+esc(safeHref(rss))+'">RSS Feed &#8599;</a>' : ''
          ].filter(Boolean).join('');
          if (!rss) { el.innerHTML = (badges?'<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px">'+badges+'</div>':'') + '<div class="s-card">Podcast RSS feed coming soon.</div>'; return; }
          fetch(API + '/api/public/site/' + encodeURIComponent(churchId) + '/podcast?feedUrl=' + encodeURIComponent(rss) + '&limit=' + (cfg.maxEpisodes || 8))
            .then(function(r){ return r.ok ? r.json() : null; })
            .then(function(feed){
              if (!feed || !Array.isArray(feed.episodes) || !feed.episodes.length) { el.innerHTML = '<div class="s-card">No podcast episodes available yet.</div>'; return; }
              var first = feed.episodes[0];
              el.innerHTML = (badges ? '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:16px">'+badges+'</div>' : '') +
                '<div class="s-card" style="padding:0;overflow:hidden">' +
                  '<div style="padding:22px;background:var(--surface-alt);border-bottom:1px solid var(--border);display:flex;flex-wrap:wrap;gap:18px;align-items:center">' +
                    (feed.imageUrl ? '<img src="'+esc(safeHref(feed.imageUrl))+'" alt="'+esc(feed.title)+'" style="width:88px;height:88px;border-radius:14px;object-fit:cover" />' : '') +
                    '<div style="flex:1;min-width:min(100%,220px)"><div class="s-eyebrow" style="margin-bottom:4px">'+esc(feed.title)+'</div><strong class="s-pod-now" style="display:block;font-size:1.05rem;margin-bottom:10px">'+esc(first.title)+'</strong><audio controls preload="metadata" class="s-pod-audio" src="'+esc(safeHref(first.audioUrl))+'" style="width:100%"></audio></div>' +
                  '</div>' +
                  '<div>' + feed.episodes.map(function(ep, idx){
                    return '<button type="button" data-pod-url="'+esc(safeHref(ep.audioUrl))+'" data-pod-title="'+esc(ep.title)+'" style="width:100%;text-align:left;padding:14px 20px;border:0;border-bottom:1px solid var(--border);background:'+(idx===0?'var(--surface-alt)':'transparent')+';color:var(--text);cursor:pointer;display:flex;justify-content:space-between;align-items:center;gap:12px;font-family:inherit"><span><strong style="display:block;font-size:.92rem">'+esc(ep.title)+'</strong><small class="s-muted">'+esc(ep.publishedAt?new Date(ep.publishedAt).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'}):'')+(ep.duration?' · '+esc(ep.duration):'')+'</small></span><span style="color:var(--primary);font-weight:700;font-size:.82rem">&#9654; Play</span></button>';
                  }).join('') + '</div></div>';
              var audio = el.querySelector('.s-pod-audio');
              var nowTitle = el.querySelector('.s-pod-now');
              el.querySelectorAll('[data-pod-url]').forEach(function(b){
                b.onclick = function(){
                  if (audio) { audio.src = b.getAttribute('data-pod-url'); audio.play().catch(function(){}); }
                  if (nowTitle) nowTitle.textContent = b.getAttribute('data-pod-title') || '';
                };
              });
            }).catch(function(){ el.innerHTML = ''; });
        }
      });
    })();
  </script>
  ${snapshot.customCode?.bodyEndHtml ? String(snapshot.customCode.bodyEndHtml).slice(0, 50000) : ''}
</body>
</html>`;
}

const app = express();

app.get('/healthz', (_req: Request, res: Response) => {
  res.json({ ok: true, service: 'church-sites-renderer' });
});

app.get('/robots.txt', (req: Request, res: Response) => {
  const host = normalizeHost(String(req.headers['x-forwarded-host'] || req.hostname));
  res.type('text/plain').send(`User-agent: *\nAllow: /\nSitemap: https://${host}/sitemap.xml\n`);
});

app.get('/sitemap.xml', async (req: Request, res: Response) => {
  try {
    const host = normalizeHost(String(req.headers['x-forwarded-host'] || req.hostname));
    const churchId = await resolveChurchIdByHost(host);
    if (!churchId) return res.status(404).send('Not found');
    const snapshot = await loadPublishedSnapshot(churchId);
    if (!snapshot) return res.status(404).send('Not published');

    const urls = (snapshot.pages || [])
      .filter((p: any) => p.slug === '/' || p.enabled !== false)
      .map(
        (p: any) =>
          `<url><loc>https://${escapeHtml(host)}${escapeHtml(p.slug === '/' ? '' : p.slug)}</loc><lastmod>${escapeHtml(
            snapshot.publishedAt
          )}</lastmod></url>`
      )
      .join('');

    res.set('Cache-Control', 'public, s-maxage=3600');
    res
      .type('application/xml')
      .send(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}</urlset>`);
  } catch {
    res.status(500).send('Sitemap error');
  }
});

// Catch-all multi-tenant public website router (supports both custom domains/subdomains AND instant `/s/:subdomain/*` URLs)
app.use(async (req: Request, res: Response) => {
  try {
    const rawPath = req.path || '/';
    const subMatch = rawPath.match(/^\/s\/([a-z0-9-]+)(\/.*)?$/i);
    let churchId: string | null = null;
    let basePrefix = '';
    let reqPath = rawPath.replace(/\/$/, '') || '/';
    const host = normalizeHost(String(req.query.__host || req.headers['x-forwarded-host'] || req.hostname));

    if (subMatch) {
      const slug = subMatch[1].toLowerCase();
      churchId = await resolveChurchIdBySubdomain(slug);
      basePrefix = `/s/${slug}`;
      reqPath = (subMatch[2] || '/').replace(/\/$/, '') || '/';
    } else {
      churchId = await resolveChurchIdByHost(host);
    }

    if (!churchId) {
      return res
        .status(404)
        .send('<h1>Website Not Connected</h1><p>This domain is not yet connected to a published church website.</p>');
    }

    const snapshot = await loadPublishedSnapshot(churchId);
    if (!snapshot) {
      return res.status(404).send('<h1>Coming Soon</h1><p>This church website has not been published yet.</p>');
    }

    // 1. Check 301/302 Legacy Redirects first (SEO preservation), guarding against self-redirect loops
    const redirectRule = (snapshot.redirects || []).find((r: any) => {
      const from = String(r.fromPath || '').replace(/\/$/, '').toLowerCase() || '/';
      const to = String(r.toPath || '').replace(/\/$/, '').toLowerCase() || '/';
      return from === reqPath.toLowerCase() && Boolean(r.toPath) && to !== reqPath.toLowerCase();
    });
    if (redirectRule && redirectRule.toPath) {
      return res.redirect(
        redirectRule.statusCode === 302 ? 302 : 301,
        safeUrl(redirectRule.toPath, basePrefix)
      );
    }

    // 2. Resolve enabled page
    const activePages = (snapshot.pages || []).filter((p: any) => p.slug === '/' || p.enabled !== false);
    const page =
      activePages.find((p: any) => p.slug === reqPath) ||
      activePages.find((p: any) => String(p.slug || '').toLowerCase() === reqPath.toLowerCase()) ||
      (reqPath === '/' ? activePages[0] : null);

    if (!page) {
      return res
        .status(404)
        .send(
          `<h1>Page Not Found</h1><p><a href="${escapeHtml(safeUrl('/', basePrefix))}">Return to ${escapeHtml(
            snapshot.brand?.churchName
          )}</a></p>`
        );
    }

    // 3. Emit versioned ETag (including Cloud Run revision) + fresh revalidation headers so both
    //    published edits AND renderer deployments invalidate stale edge/browser caches immediately
    const etag = `W/"r${encodeURIComponent(RENDERER_REVISION)}-v${snapshot.version || 0}-${encodeURIComponent(String(snapshot.publishedAt || ''))}-${encodeURIComponent(page.slug || '/')}"`;
    res.set('ETag', etag);
    res.set('X-Site-Version', String(snapshot.version || 0));
    res.set('X-Renderer-Revision', RENDERER_REVISION);
    res.set('Cache-Control', 'public, max-age=0, s-maxage=15, must-revalidate, stale-if-error=86400');
    res.set('Cache-Tag', `site-${churchId}`);
    res.set('X-Content-Type-Options', 'nosniff');
    if (req.headers['if-none-match'] === etag) {
      return res.status(304).end();
    }
    return res.type('text/html').send(renderSiteHtml(snapshot, page, host, basePrefix));
  } catch (err: any) {
    console.error('[church-sites] Render error:', err?.message || err);
    return res.status(500).send('Temporary error rendering church website.');
  }
});

app.listen(PORT, () => {
  console.log(`[church-sites] Multi-tenant public renderer listening on port ${PORT}`);
});
