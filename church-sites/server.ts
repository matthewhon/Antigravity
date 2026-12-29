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
const BARNABAS_API_ORIGIN = (
  process.env.BARNABAS_API_ORIGIN || 'https://pastoralcare.barnabassoftware.com'
).replace(/\/$/, '');

if (!admin.apps.length) {
  admin.initializeApp({ projectId: 'pastoral-care-for-pco' });
}
const db = getFirestore(admin.app(), 'pcforpco');

// Lightweight in-memory TTL cache (60s) sitting behind Cloudflare's edge cache
interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}
const CACHE_TTL_MS = 60_000;
const hostCache = new Map<string, CacheEntry<string | null>>();
const snapshotCache = new Map<string, CacheEntry<any | null>>();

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
  subdomainBaseCache = { value: resolved, expiresAt: now + CACHE_TTL_MS };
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
  hostCache.set(cacheKey, { value: churchId, expiresAt: now + CACHE_TTL_MS });
  return churchId;
}

async function resolveChurchIdByHost(hostname: string): Promise<string | null> {
  const now = Date.now();
  const hit = hostCache.get(hostname);
  if (hit && hit.expiresAt > now) return hit.value;

  const snap = await db.collection('site_domains').doc(hostname).get();
  const churchId = snap.exists ? String(snap.data()?.churchId || '') || null : null;
  hostCache.set(hostname, { value: churchId, expiresAt: now + CACHE_TTL_MS });
  return churchId;
}

async function loadPublishedSnapshot(churchId: string): Promise<any | null> {
  const now = Date.now();
  const hit = snapshotCache.get(churchId);
  if (hit && hit.expiresAt > now) return hit.value;

  const snap = await db.collection('published_sites').doc(churchId).get();
  const data = snap.exists ? snap.data() : null;
  snapshotCache.set(churchId, { value: data, expiresAt: now + CACHE_TTL_MS });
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
};

function resolveSsrTheme(themeId?: string): Record<string, string> {
  const aliases: Record<string, string> = {
    sanctuary: 'cathedral',
    harbor: 'stillwater',
    evergreen: 'meadow',
    midnight: 'revival',
  };
  const key = (themeId && (THEME_TOKENS[themeId] ? themeId : aliases[themeId])) || 'beacon';
  return THEME_TOKENS[key] || THEME_TOKENS.beacon;
}

function renderBlockHtml(block: any, snapshot: any, basePrefix = ''): string {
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

      if (hv === 'editorial_above') {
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
          ${heroImg ? `<img class="s-hero-wide-img" src="${escapeHtml(safeUrl(heroImg))}" alt="${escapeHtml(block.heading || 'Sanctuary')}" />` : ''}`;
      }

      if (hv === 'split_polaroid') {
        const p2 = imgs[1] || heroImg;
        const p3 = imgs[2] || heroImg;
        return `
          <div class="s-grid-2" style="padding:18px 0">
            <div>
              ${eyebrow}
              <h1 class="s-h1" style="font-style:italic">${escapeHtml(block.heading || snapshot.brand?.churchName)}</h1>
              ${block.subheading ? `<p class="s-muted" style="font-size:1.05rem;margin:0 0 24px">${escapeHtml(block.subheading)}</p>` : ''}
              <div class="s-cta-row" style="justify-content:flex-start">${pCta}</div>
              ${times.length ? `<p class="s-muted" style="font-size:.85rem;margin-top:20px;padding-top:14px;border-top:1px solid var(--border)"><strong>Join us:</strong> ${escapeHtml(times.slice(0, 2).map(t => `${t.day} ${t.time}`).join(' · '))}</p>` : ''}
            </div>
            <div class="s-polaroid-stage">
              ${heroImg ? `<div class="s-polaroid s-pol-1"><img src="${escapeHtml(safeUrl(heroImg))}" alt="Church" /></div>` : ''}
              ${p2 ? `<div class="s-polaroid s-pol-2"><img src="${escapeHtml(safeUrl(p2))}" alt="Worship" /></div>` : ''}
              ${p3 ? `<div class="s-polaroid s-pol-3"><img src="${escapeHtml(safeUrl(p3))}" alt="Community" /></div>` : ''}
            </div>
          </div>`;
      }

      if (hv === 'bento_hub') {
        return `
          <div class="s-bento-hero">
            <div class="s-hero" style="min-height:430px;text-align:left;align-items:flex-end;justify-content:flex-start;padding:36px;${heroImg ? `background-image:linear-gradient(to top,rgba(0,0,0,.8),rgba(0,0,0,.2)),url('${escapeHtml(safeUrl(heroImg))}')` : 'background:linear-gradient(135deg,var(--primary),#0f172a)'}">
              <div style="max-width:540px">
                ${block.eyebrow ? `<span class="s-pill">${escapeHtml(block.eyebrow)}</span>` : ''}
                <h1 class="s-h1" style="font-size:clamp(2rem,4vw,3.1rem)">${escapeHtml(block.heading || snapshot.brand?.churchName)}</h1>
                ${block.subheading ? `<p class="s-hero-sub" style="font-size:1rem">${escapeHtml(block.subheading)}</p>` : ''}
                <div class="s-cta-row" style="justify-content:flex-start">${pCta}${sCta}</div>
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
                  <a href="${escapeHtml(safeUrl('/events', basePrefix))}" style="color:#fff">Events</a>
                  <a href="${escapeHtml(safeUrl('/groups', basePrefix))}" style="color:#fff">Groups</a>
                  <a href="${escapeHtml(safeUrl('/visit', basePrefix))}" style="color:#fff">Visit &rarr;</a>
                </div>
              </div>
            </div>
          </div>`;
      }

      if (hv === 'swiss_poster') {
        return `
          <div style="padding:24px 0 16px">
            <div class="s-eyebrow">&#9670; ${escapeHtml(block.eyebrow || cityState || 'JOIN US')}</div>
            <h1 class="s-h1" style="font-size:clamp(2.8rem,6.5vw,4.8rem);line-height:.98;max-width:860px">${escapeHtml(block.heading || snapshot.brand?.churchName)}</h1>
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
              <div style="min-height:280px;background:#f4f4f5">
                ${heroImg ? `<img src="${escapeHtml(safeUrl(heroImg))}" alt="Church" style="width:100%;height:100%;object-fit:cover;display:block" />` : ''}
              </div>
            </div>
          </div>`;
      }

      if (hv === 'panoramic_below_cta') {
        return `
          <div class="s-hero" style="min-height:420px;text-align:left;align-items:flex-end;justify-content:flex-start;padding:42px;${heroImg ? `background-image:linear-gradient(to top,rgba(0,0,0,.65),rgba(0,0,0,.15)),url('${escapeHtml(safeUrl(heroImg))}')` : 'background:var(--primary)'}">
            <h1 class="s-h1" style="margin:0;font-weight:500;max-width:720px">${escapeHtml(block.heading || snapshot.brand?.churchName)}</h1>
          </div>
          <div class="s-grid-2" style="margin-top:28px;align-items:end">
            <div>
              ${eyebrow}
              ${block.subheading ? `<p class="s-muted" style="font-size:1.15rem;margin:0">${escapeHtml(block.subheading)}</p>` : ''}
            </div>
            <div style="display:flex;justify-content:flex-end">${pCta}</div>
          </div>`;
      }

      if (hv === 'floating_corner_rails') {
        return `
          <div class="s-hero" style="min-height:520px;text-align:left;align-items:flex-end;justify-content:space-between;gap:28px;flex-wrap:wrap;padding:44px;${heroImg ? `background-image:linear-gradient(to right,rgba(0,0,0,.78),rgba(0,0,0,.28)),url('${escapeHtml(safeUrl(heroImg))}')` : 'background:#111'}">
            <div style="max-width:580px">
              ${block.eyebrow ? `<p style="font-size:.72rem;letter-spacing:.22em;text-transform:uppercase;opacity:.8">${escapeHtml(block.eyebrow)}</p>` : ''}
              <h1 class="s-h1">${escapeHtml(block.heading || snapshot.brand?.churchName)}</h1>
              ${block.subheading ? `<p class="s-hero-sub">${escapeHtml(block.subheading)}</p>` : ''}
              ${block.data?.primaryCta?.label ? `<a class="s-btn s-btn-outline-light" href="${escapeHtml(safeUrl(block.data.primaryCta.href, basePrefix))}">${escapeHtml(block.data.primaryCta.label)} &rarr;</a>` : ''}
            </div>
            <div style="background:var(--bg);color:var(--text);padding:24px;min-width:250px;box-shadow:0 20px 50px rgba(0,0,0,.35)">
              <div style="font-size:.68rem;font-weight:700;text-transform:uppercase;letter-spacing:.2em;opacity:.6;margin-bottom:8px">Join Us</div>
              ${times.slice(0, 2).map(t => `<div style="font-weight:700;font-size:.9rem">${escapeHtml(t.day)} &middot; ${escapeHtml(t.time)}</div>`).join('')}
              ${cityState ? `<div style="font-size:.75rem;text-transform:uppercase;opacity:.7;margin-top:8px">${escapeHtml(cityState)}</div>` : ''}
              <a href="${escapeHtml(safeUrl('/visit', basePrefix))}" style="display:inline-block;margin-top:14px;color:inherit;font-size:.78rem;font-weight:800;text-transform:uppercase;letter-spacing:.1em">Plan a Visit &rarr;</a>
            </div>
          </div>`;
      }

      if (hv === 'dark_concert') {
        return `
          <div style="overflow:hidden;border-radius:var(--r-card)">
            <div class="s-hero" style="border-radius:0;min-height:500px;text-align:left;justify-content:flex-start;padding:56px 44px;${heroImg ? `background-image:linear-gradient(to right,rgba(17,18,22,.92),rgba(17,18,22,.45)),url('${escapeHtml(safeUrl(heroImg))}')` : 'background:#111216'}">
              <div style="max-width:640px">
                ${block.eyebrow ? `<span class="s-pill" style="background:var(--accent);color:#111;font-weight:800">${escapeHtml(block.eyebrow)}</span>` : ''}
                <h1 class="s-h1" style="font-size:clamp(2.8rem,6vw,4.5rem);line-height:.98">${escapeHtml(block.heading || snapshot.brand?.churchName)}</h1>
                ${block.subheading ? `<p class="s-hero-sub">${escapeHtml(block.subheading)}</p>` : ''}
                <div class="s-cta-row" style="justify-content:flex-start">${pCta}${sCta}</div>
              </div>
            </div>
            <div style="background:var(--ann-bg);color:var(--ann-fg);padding:14px 28px;font-size:.78rem;font-weight:800;letter-spacing:.14em;text-transform:uppercase;display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px">
              <span>${escapeHtml(times.slice(0, 2).map(t => `${t.day} ${t.time}`).join(' · ') || 'JOIN US THIS SUNDAY')}</span>
              <span>${escapeHtml(fullAddr)}</span>
            </div>
          </div>`;
      }

      if (hv === 'lower_left_bar') {
        return `
          <div style="overflow:hidden;border-radius:var(--r-card);background:#1F2A1E">
            <div class="s-hero" style="border-radius:0;min-height:460px;text-align:left;align-items:flex-end;justify-content:flex-start;padding:44px;${heroImg ? `background-image:linear-gradient(to top,rgba(0,0,0,.8),rgba(0,0,0,.2)),url('${escapeHtml(safeUrl(heroImg))}')` : 'background:#1F2A1E'}">
              <div style="max-width:620px">
                ${block.eyebrow ? `<p style="font-size:.75rem;letter-spacing:.2em;text-transform:uppercase;opacity:.85;margin:0 0 8px">${escapeHtml(block.eyebrow)}</p>` : ''}
                <h1 class="s-h1" style="font-style:italic">${escapeHtml(block.heading || snapshot.brand?.churchName)}</h1>
                ${block.subheading ? `<p class="s-hero-sub">${escapeHtml(block.subheading)}</p>` : ''}
                <div class="s-cta-row" style="justify-content:flex-start">${pCta}</div>
              </div>
            </div>
            <div style="background:rgba(0,0,0,.45);color:#fff;padding:14px 36px;font-size:.82rem;display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px">
              <strong>${escapeHtml(times.slice(0, 2).map(t => `${t.day} ${t.time}`).join(' · ') || 'Sundays')}</strong>
              <span>${escapeHtml(fullAddr)}</span>
            </div>
          </div>`;
      }

      // Beacon (framed) & Cornerstone (centered_pills)
      return `
        <div class="s-hero" style="${heroImg ? `background-image:linear-gradient(to top, rgba(0,0,0,0.75), rgba(0,0,0,0.35)), url('${escapeHtml(safeUrl(heroImg))}')` : 'background:linear-gradient(135deg, var(--primary), #111827)'}">
          <div class="s-hero-inner">
            ${hv === 'centered_pills' && times.length
              ? `<div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;margin-bottom:18px">${times.slice(0, 2).map(t => `<span class="s-pill" style="margin:0">${escapeHtml(t.day)} at ${escapeHtml(t.time)}</span>`).join('')}</div>`
              : block.eyebrow ? `<span class="s-pill">${escapeHtml(block.eyebrow)}</span>` : ''}
            <h1 class="s-h1">${escapeHtml(block.heading || snapshot.brand?.churchName)}</h1>
            ${block.subheading ? `<p class="s-hero-sub">${escapeHtml(block.subheading)}</p>` : ''}
            <div class="s-cta-row">${pCta}${sCta}</div>
          </div>
        </div>`;
    }

    case 'split_feature': {
      const imgs: string[] = Array.isArray(block.data?.images) ? block.data.images.filter(Boolean).slice(0, 4) : [];
      return `
        <div class="s-grid-2">
          <div>
            ${eyebrow}${heading}
            <p class="s-body">${escapeHtml(block.data?.body || '').replace(/\n/g, '<br/>')}</p>
            ${block.data?.cta?.label ? `<p style="margin-top:24px"><a class="s-btn s-btn-outline" href="${escapeHtml(safeUrl(block.data.cta.href, basePrefix))}">${escapeHtml(block.data.cta.label)} &rarr;</a></p>` : ''}
          </div>
          <div class="${imgs.length >= 2 ? 's-collage' : ''}">
            ${imgs.map(u => `<img class="s-img" loading="lazy" src="${escapeHtml(safeUrl(u))}" alt="${escapeHtml(block.heading || 'Church life')}" />`).join('')}
          </div>
        </div>`;
    }

    case 'service_times_map': {
      const addr = snapshot.churchInfo?.address || {};
      const addrLine = [addr.street, [addr.city, addr.state].filter(Boolean).join(', '), addr.zip].filter(Boolean).join(' · ');
      const mapQuery = encodeURIComponent([addr.street, addr.city, addr.state, addr.zip].filter(Boolean).join(', '));
      const times = Array.isArray(snapshot.churchInfo?.serviceTimes) ? snapshot.churchInfo.serviceTimes : [];
      return `
        <div class="s-grid-2">
          <div class="s-card">
            ${eyebrow}${heading}${sub}
            <div class="s-stack" style="margin:20px 0">
              ${times.map((t: any) => `<div class="s-time-row"><strong>${escapeHtml(t.day)} &middot; ${escapeHtml(t.time)}</strong><div>${escapeHtml(t.label)}</div></div>`).join('')}
            </div>
            ${addrLine ? `<p class="s-meta">&#128205; ${escapeHtml(addrLine)}</p>` : ''}
            ${snapshot.churchInfo?.phone ? `<p class="s-meta">&#128222; ${escapeHtml(snapshot.churchInfo.phone)}</p>` : ''}
            <div class="s-cta-row" style="justify-content:flex-start;margin-top:24px">
              <a class="s-btn s-btn-primary" href="${escapeHtml(safeUrl('/visit', basePrefix))}">Plan Your Visit &rarr;</a>
              ${mapQuery ? `<a class="s-btn s-btn-outline" target="_blank" rel="noopener noreferrer" href="https://www.google.com/maps/search/?api=1&query=${mapQuery}">Get Directions</a>` : ''}
            </div>
          </div>
          <div class="s-card" style="padding:0;overflow:hidden;min-height:340px">
            ${mapQuery ? `<iframe title="Church Map" loading="lazy" style="width:100%;height:100%;min-height:340px;border:0" src="https://maps.google.com/maps?q=${mapQuery}&t=&z=14&ie=UTF8&iwloc=&output=embed"></iframe>` : ''}
          </div>
        </div>`;
    }

    case 'ministries_grid': {
      const items = Array.isArray(block.data?.items) ? block.data.items : [];
      if (cv === 'color_blocks') {
        const bgs = [
          'background:var(--primary);color:#fff',
          'background:var(--accent);color:#231915',
          'background:var(--surface);color:var(--text)',
          'background:var(--footer-bg);color:var(--footer-fg)',
        ];
        return `
          ${eyebrow}${heading}${sub}
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));border-radius:var(--r-card);overflow:hidden">
            ${items.map((m: any, i: number) => `<article style="padding:28px;${bgs[i % bgs.length]}"><div style="font-size:.7rem;font-weight:700;text-transform:uppercase;opacity:.75">${escapeHtml(m.ageGroup || `0${i + 1}`)}</div><h3 class="s-h3" style="font-family:var(--font-h);font-size:1.4rem">${escapeHtml(m.name)}</h3><p style="font-size:.9rem;opacity:.88">${escapeHtml(m.description || '')}</p></article>`).join('')}
          </div>`;
      }
      if (cv === 'hairline_editorial' || cv === 'swiss_rules' || cv === 'airy_unboxed') {
        return `
          ${eyebrow}${heading}${sub}
          <div style="border-top:1px solid var(--border)">
            ${items.map((m: any, i: number) => `<div style="padding:22px 0;border-bottom:1px solid var(--border);display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:16px;align-items:baseline"><h3 class="s-h3" style="margin:0;font-family:var(--font-h)"><span style="color:var(--primary);margin-right:10px">0${i + 1}</span>${escapeHtml(m.name)}</h3><p class="s-muted" style="margin:0">${escapeHtml(m.description || '')}</p><div style="font-size:.8rem;font-weight:700;color:var(--primary)">${escapeHtml([m.ageGroup, m.schedule].filter(Boolean).join(' · ') || 'Every Week')}</div></div>`).join('')}
          </div>`;
      }
      return `
        ${eyebrow}${heading}${sub}
        <div class="${cv === 'circular_rustic' ? 's-grid-2' : 's-grid-4'}">
          ${items
            .map((m: any) =>
              cv === 'circular_rustic'
                ? `<article class="s-card" style="display:flex;gap:18px;align-items:flex-start">${m.imageUrl ? `<img class="s-avatar" loading="lazy" src="${escapeHtml(safeUrl(m.imageUrl))}" alt="${escapeHtml(m.name)}" />` : `<div class="s-avatar s-avatar-init">${escapeHtml(String(m.name || 'M').slice(0, 2).toUpperCase())}</div>`}<div>${m.ageGroup ? `<div class="s-role" style="margin-top:0">${escapeHtml(m.ageGroup)}</div>` : ''}<h3 class="s-h3" style="margin-top:0">${escapeHtml(m.name)}</h3><p class="s-muted" style="margin:0">${escapeHtml(m.description || '')}</p></div></article>`
                : `<article class="s-card" style="padding:0;overflow:hidden">${m.imageUrl ? `<img class="s-card-img" loading="lazy" src="${escapeHtml(safeUrl(m.imageUrl))}" alt="${escapeHtml(m.name)}" />` : `<div class="s-card-grad">${escapeHtml(m.name)}</div>`}<div style="padding:20px">${m.ageGroup ? `<span class="s-badge">${escapeHtml(m.ageGroup)}</span>` : ''}<h3 class="s-h3">${escapeHtml(m.name)}</h3><p class="s-muted">${escapeHtml(m.description || '')}</p></div></article>`
            )
            .join('')}
        </div>`;
    }

    case 'staff_grid': {
      const items = Array.isArray(block.data?.items) ? block.data.items : [];
      return `
        ${eyebrow}${heading}${sub}
        <div class="s-grid-3">
          ${items
            .map((p: any) => {
              const initials = String(p.name || 'S')
                .split(/\s+/)
                .slice(0, 2)
                .map(w => w[0]?.toUpperCase() || '')
                .join('');
              return `
                <article class="s-card" style="display:flex;gap:16px;align-items:flex-start">
                  ${p.imageUrl ? `<img class="s-avatar" loading="lazy" src="${escapeHtml(safeUrl(p.imageUrl))}" alt="${escapeHtml(p.name)}" />` : `<div class="s-avatar s-avatar-init">${escapeHtml(initials)}</div>`}
                  <div>
                    <h3 class="s-h3" style="margin:0">${escapeHtml(p.name)}</h3>
                    <div class="s-role">${escapeHtml(p.role || '')}</div>
                    ${p.bio ? `<p class="s-muted">${escapeHtml(p.bio)}</p>` : ''}
                  </div>
                </article>`;
            })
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
      const url = safeUrl(block.data?.givingUrl || snapshot.churchInfo?.givingUrl);
      return `
        <div class="s-banner">
          ${eyebrow}
          <h2 class="s-h2" style="color:#fff">${escapeHtml(block.heading || 'Generosity Changes Things')}</h2>
          <p style="opacity:.92;max-width:600px;margin:12px auto 28px">${escapeHtml(block.subheading || '')}</p>
          <a class="s-btn" style="background:#fff;color:#0f172a" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(block.data?.ctaLabel || 'Give Online')}</a>
        </div>`;
    }

    case 'tool_events':
    case 'tool_registrations':
    case 'tool_groups':
    case 'tool_form':
    case 'tool_pledge_campaign':
    case 'tool_newsletter':
    case 'tool_photo_gallery': {
      // Progressive live hydration container powered by edge-cached BARNABAS_API_ORIGIN endpoints
      return `
        ${eyebrow}${heading}${sub}
        <div
          class="barnabas-live-tool"
          data-tool-type="${escapeHtml(block.type)}"
          data-church-id="${escapeHtml(snapshot.churchId)}"
          data-config="${escapeHtml(JSON.stringify(block.data || {}))}"
        >
          <div class="s-card" style="text-align:center;color:var(--muted)">Loading live church data...</div>
        </div>`;
    }

    default:
      return `${eyebrow}${heading}${sub}`;
  }
}

function renderSiteHtml(snapshot: any, page: any, hostname: string, basePrefix = ''): string {
  const t = resolveSsrTheme(snapshot.themeId);
  const primary = snapshot.themeId === 'beacon' && snapshot.brand?.primaryColor ? snapshot.brand.primaryColor : t.defaultPrimary;
  const headerBg =
    t.headerMode === 'primary'
      ? primary
      : t.headerMode === 'dark'
      ? t.footerBg
      : t.headerMode === 'bg'
      ? t.bg
      : t.surface;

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
  const blocks: any[] = Array.isArray(page.blocks) ? page.blocks.filter((b: any) => b.visible !== false) : [];

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(title)}</title>
  <meta name="description" content="${escapeHtml(description)}" />
  <link rel="canonical" href="${escapeHtml(canonical)}" />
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
      --bg:${t.bg}; --surface:${t.surface}; --surface-alt:${t.surfaceAlt}; --border:${t.border};
      --text:${t.text}; --muted:${t.muted}; --primary:${primary}; --accent:${t.accent || primary};
      --ann-bg:${t.annBg || t.footerBg}; --ann-fg:${t.annFg || '#ffffff'};
      --header-bg:${headerBg}; --header-fg:${t.headerFg};
      --footer-bg:${t.footerBg}; --footer-fg:${t.footerFg};
      --font-h:${t.headingFont}; --font-b:${t.bodyFont};
      --h-transform:${t.headingTransform}; --r-card:${t.radiusCard}; --r-btn:${t.radiusBtn};
    }
    .s-ann-bar{background:var(--ann-bg);color:var(--ann-fg);padding:7px 20px;font-size:.72rem;font-weight:700;letter-spacing:.12em;text-transform:uppercase;text-align:center}
    .s-header.is-floating{background:transparent;border-bottom:0;padding:12px 20px 4px}
    .s-header.is-floating .s-header-in{background:rgba(255,255,255,.92);backdrop-filter:blur(10px);border:1px solid var(--border);border-radius:999px;padding:0 24px;height:60px;box-shadow:0 8px 28px rgba(15,23,42,.08)}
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
    body{margin:0;background:var(--bg);color:var(--text);font-family:var(--font-b);line-height:1.6}
    .s-wrap{max-width:1160px;margin:0 auto;padding:0 20px}
    .s-header{position:sticky;top:0;z-index:30;background:var(--header-bg);color:var(--header-fg);border-bottom:1px solid rgba(255,255,255,.12)}
    .s-header-in{display:flex;align-items:center;justify-content:space-between;height:70px;gap:16px}
    .s-logo{color:inherit;text-decoration:none;font-family:var(--font-h);font-weight:700;font-size:1.25rem;display:flex;align-items:center;gap:10px}
    .s-logo img{height:40px;max-width:160px;object-fit:contain}
    .s-nav{display:flex;align-items:center;gap:22px;flex-wrap:wrap}
    .s-nav a{color:inherit;text-decoration:none;font-size:.9rem;font-weight:600;opacity:.92}
    .s-nav a:hover{opacity:1}
    .s-sec{padding:64px 0}
    .s-sec-alt{background:var(--surface-alt)}
    .s-sec-hero{padding:24px 0}
    .s-hero{min-height:480px;border-radius:var(--r-card);background-size:cover;background-position:center;display:flex;align-items:center;justify-content:center;color:#fff;text-align:center;padding:48px 24px}
    .s-hero-inner{max-width:780px}
    .s-pill{display:inline-block;padding:6px 14px;border-radius:999px;background:rgba(255,255,255,.18);font-size:.75rem;font-weight:700;letter-spacing:.16em;text-transform:uppercase;margin-bottom:16px}
    .s-h1{font-family:var(--font-h);text-transform:var(--h-transform);font-size:clamp(2.4rem,5vw,4rem);line-height:1.06;margin:0 0 18px}
    .s-h2{font-family:var(--font-h);text-transform:var(--h-transform);font-size:clamp(1.8rem,3.2vw,2.6rem);line-height:1.12;margin:0 0 12px}
    .s-h3{font-size:1.1rem;font-weight:700;margin:10px 0 6px}
    .s-eyebrow{font-size:.75rem;font-weight:800;letter-spacing:.16em;text-transform:uppercase;color:var(--primary);margin:0 0 8px}
    .s-sub,.s-muted,.s-body{color:var(--muted)}
    .s-hero-sub{font-size:1.15rem;opacity:.94;margin:0 0 28px}
    .s-cta-row{display:flex;gap:12px;justify-content:center;flex-wrap:wrap}
    .s-btn{display:inline-flex;align-items:center;gap:8px;padding:12px 26px;border-radius:var(--r-btn);font-weight:700;font-size:.9rem;text-decoration:none;border:0;cursor:pointer}
    .s-btn-primary{background:var(--primary);color:#fff}
    .s-btn-outline-light{border:2px solid rgba(255,255,255,.85);color:#fff}
    .s-btn-outline{border:2px solid var(--primary);color:var(--primary)}
    .s-card{background:var(--surface);border:1px solid var(--border);border-radius:var(--r-card);padding:28px${t.cardVariant === 'contrast_dark' ? ';color:#F8FAFC' : ''}}
    ${t.cardVariant === 'contrast_dark' ? '.s-card .s-muted,.s-card .s-sub{color:#A1A6B3}' : ''}
    .s-grid-2{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:32px;align-items:center}
    .s-grid-3{display:grid;grid-template-columns:repeat(auto-fit,minmax(270px,1fr));gap:24px}
    .s-grid-4{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:20px}
    .s-collage{display:grid;grid-template-columns:1fr 1fr;gap:12px}
    .s-img{width:100%;aspect-ratio:4/3;object-fit:cover;border-radius:var(--r-card)}
    .s-card-img{width:100%;height:180px;object-fit:cover;display:block}
    .s-card-grad{height:160px;background:linear-gradient(135deg,var(--primary),#1e293b);color:#fff;font-family:var(--font-h);font-size:1.2rem;padding:16px;display:flex;align-items:flex-end}
    .s-badge{display:inline-block;font-size:.7rem;font-weight:700;text-transform:uppercase;padding:3px 10px;border-radius:999px;background:var(--surface-alt);color:var(--primary)}
    .s-avatar{width:64px;height:64px;border-radius:999px;object-fit:cover;flex-shrink:0}
    .s-avatar-init{background:var(--primary);color:#fff;display:flex;align-items:center;justify-content:center;font-weight:700}
    .s-role{font-size:.8rem;font-weight:700;color:var(--primary);margin:2px 0 8px}
    .s-stack{display:flex;flex-direction:column;gap:12px}
    .s-time-row{background:var(--surface-alt);padding:12px 16px;border-radius:12px;font-size:.9rem}
    .s-meta{font-size:.9rem;margin:6px 0}
    .s-banner{background:var(--primary);color:#fff;border-radius:var(--r-card);padding:56px 28px;text-align:center}
    .s-footer{background:var(--footer-bg);color:var(--footer-fg);padding:56px 0 36px;margin-top:48px}
    .s-footer a{color:inherit;text-decoration:none;opacity:.85}
    .s-float{position:fixed;bottom:22px;right:22px;z-index:40;background:var(--primary);color:#fff;padding:12px 22px;border-radius:999px;font-weight:700;text-decoration:none;box-shadow:0 10px 30px rgba(0,0,0,.25)}
    .s-nav a[aria-current="page"]{text-decoration:underline;text-underline-offset:5px;opacity:1}
    .s-nav-drop{position:relative}
    .s-nav-drop-btn{color:inherit;font-size:.9rem;font-weight:600;opacity:.92;background:none;border:0;cursor:pointer;font-family:inherit;padding:4px 0}
    .s-nav-drop-btn:hover{opacity:1}
    .s-nav-drop-list{position:absolute;right:0;top:calc(100% + 10px);min-width:210px;background:var(--surface);color:var(--text);border:1px solid var(--border);border-radius:14px;box-shadow:0 16px 40px rgba(0,0,0,.18);padding:6px 0;list-style:none;margin:0;z-index:60}
    .s-nav-drop-list[hidden]{display:none}
    .s-nav-drop-list a{display:block;padding:9px 16px;font-size:.88rem;font-weight:600;color:var(--text);text-decoration:none}
    .s-nav-drop-list a:hover,.s-nav-drop-list a[aria-current="page"]{background:var(--surface-alt);color:var(--primary)}
    .s-menu-btn{display:none;background:rgba(255,255,255,.14);color:inherit;border:1px solid rgba(255,255,255,.22);border-radius:10px;padding:7px 12px;font-weight:700;font-size:.85rem;cursor:pointer}
    .s-mobile-drawer{border-top:1px solid rgba(255,255,255,.14);padding:14px 20px 18px;background:var(--header-bg);color:var(--header-fg)}
    .s-mobile-drawer[hidden]{display:none}
    .s-mobile-drawer a{display:block;color:inherit;text-decoration:none;padding:9px 8px;font-weight:600;font-size:.95rem;border-radius:8px}
    .s-mobile-drawer a:hover{background:rgba(255,255,255,.1)}
    .s-mobile-sub{padding-left:14px;margin:2px 0 8px 10px;border-left:2px solid rgba(255,255,255,.2)}
    .s-head-row{display:flex;align-items:flex-end;justify-content:space-between;gap:16px;flex-wrap:wrap;margin-bottom:20px}
    .s-link-more{color:var(--primary);text-decoration:none;font-weight:700;font-size:.9rem;white-space:nowrap}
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
    .s-yt-search{max-width:440px;width:100%;padding:11px 14px;border-radius:12px;border:1px solid var(--border);background:var(--surface);color:var(--text);font-size:.9rem}
    .s-yt-pills{display:flex;gap:8px;overflow-x:auto;padding-bottom:4px}
    .s-yt-pill{padding:7px 14px;border-radius:999px;border:1px solid var(--border);background:var(--surface);color:var(--text);font-size:.78rem;font-weight:700;cursor:pointer;white-space:nowrap;flex:none}
    .s-yt-pill.is-active{background:var(--primary);border-color:var(--primary);color:#fff}
    .s-rail{display:flex;gap:16px;overflow-x:auto;padding-bottom:8px;scroll-snap-type:x proximity;overscroll-behavior-x:contain;touch-action:manipulation}
    @media (prefers-reduced-motion:no-preference){.s-rail{scroll-behavior:smooth}}
    .s-rail-btn{width:36px;height:36px;border-radius:999px;border:1px solid var(--border);background:var(--surface);color:var(--text);font-size:20px;line-height:1;cursor:pointer;touch-action:manipulation}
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
    .s-dialog-btn{background:none;border:1px solid var(--border);color:var(--text);border-radius:8px;padding:5px 10px;cursor:pointer;font-weight:700}
    .s-dialog-stage{aspect-ratio:16/9;background:#000;width:100%}
    .s-dialog-box.is-vertical .s-dialog-stage{aspect-ratio:9/16;max-height:76dvh}
    .s-dialog-stage iframe{width:100%;height:100%;border:0;display:block}
    @media (max-width:860px){.s-yt-split,.s-pl-theater{grid-template-columns:1fr}}
    @media (max-width:720px){.s-nav{display:none}.s-menu-btn{display:inline-flex;align-items:center;gap:6px}}
  </style>
</head>
<body>
  ${t.annPos === 'top' ? `<div class="s-ann-bar">${escapeHtml([(snapshot.churchInfo?.serviceTimes?.[0] ? `${snapshot.churchInfo.serviceTimes[0].day} · ${snapshot.churchInfo.serviceTimes[0].time}` : ''), [addr.city, addr.state].filter(Boolean).join(', ')].filter(Boolean).join(' · ') || snapshot.brand?.churchName)}</div>` : ''}
  <header class="s-header${t.headerVariant === 'floating_pill' ? ' is-floating' : ''}">
    <div class="s-wrap s-header-in">
      <a class="s-logo" href="${escapeHtml(safeUrl('/', basePrefix))}">
        ${snapshot.brand?.logoUrl ? `<img src="${escapeHtml(safeUrl(snapshot.brand.logoUrl))}" alt="${escapeHtml(snapshot.brand.churchName)}" />` : escapeHtml(snapshot.brand?.churchName)}
      </a>
      <nav class="s-nav" aria-label="Primary">
        ${navItems
          .map(n => {
            const hasChildren = Array.isArray(n.children) && n.children.length > 0;
            if (hasChildren) {
              const dropId = `drop_${String(n.id || 'nav').replace(/[^a-zA-Z0-9_-]/g, '')}`;
              return `
                <div class="s-nav-drop" data-nav-drop>
                  <button type="button" class="s-nav-drop-btn" aria-expanded="false" aria-controls="${escapeHtml(dropId)}" data-nav-drop-btn="${escapeHtml(dropId)}">
                    ${escapeHtml(n.label)} &#9662;
                  </button>
                  <ul id="${escapeHtml(dropId)}" class="s-nav-drop-list" hidden>
                    ${n.children
                      .map(
                        (c: any) =>
                          `<li><a href="${escapeHtml(safeUrl(c.href, basePrefix))}"${!c.isExternal && page.slug === c.href ? ' aria-current="page"' : ''}${c.isExternal ? ' target="_blank" rel="noopener noreferrer"' : ''}>${escapeHtml(c.label)}</a></li>`
                      )
                      .join('')}
                  </ul>
                </div>`;
            }
            return `<a href="${escapeHtml(safeUrl(n.href, basePrefix))}"${!n.isExternal && page.slug === n.href ? ' aria-current="page"' : ''}${n.isExternal ? ' target="_blank" rel="noopener noreferrer"' : ''}>${escapeHtml(n.label)}</a>`;
          })
          .join('')}
      </nav>
      <button type="button" class="s-menu-btn" aria-expanded="false" aria-controls="s-mobile-drawer" id="s-menu-btn">&#9776; Menu</button>
    </div>
    <div id="s-mobile-drawer" class="s-mobile-drawer" hidden>
      <a href="${escapeHtml(safeUrl('/', basePrefix))}"${page.slug === '/' ? ' aria-current="page"' : ''}>Home</a>
      ${navItems
        .map(n => {
          const hasChildren = Array.isArray(n.children) && n.children.length > 0;
          if (hasChildren) {
            return `
              <div style="padding:8px 8px 2px;font-size:.75rem;text-transform:uppercase;letter-spacing:.12em;opacity:.7;font-weight:700">${escapeHtml(n.label)}</div>
              <div class="s-mobile-sub">
                ${n.children
                  .map(
                    (c: any) =>
                      `<a href="${escapeHtml(safeUrl(c.href, basePrefix))}"${!c.isExternal && page.slug === c.href ? ' aria-current="page"' : ''}${c.isExternal ? ' target="_blank" rel="noopener noreferrer"' : ''}>${escapeHtml(c.label)}</a>`
                  )
                  .join('')}
              </div>`;
          }
          return `<a href="${escapeHtml(safeUrl(n.href, basePrefix))}"${!n.isExternal && page.slug === n.href ? ' aria-current="page"' : ''}${n.isExternal ? ' target="_blank" rel="noopener noreferrer"' : ''}>${escapeHtml(n.label)}</a>`;
        })
        .join('')}
    </div>
  </header>
  ${t.annPos === 'below_nav' ? `<div class="s-ann-bar">${escapeHtml([(snapshot.churchInfo?.serviceTimes?.[0] ? `${snapshot.churchInfo.serviceTimes[0].day} · ${snapshot.churchInfo.serviceTimes[0].time}` : ''), [addr.city, addr.state].filter(Boolean).join(', ')].filter(Boolean).join(' · ') || snapshot.brand?.churchName)}</div>` : ''}

  <main>
    ${blocks
      .map(
        b =>
          `<section class="s-sec ${b.type === 'hero' ? 's-sec-hero' : b.variant === 'alt' ? 's-sec-alt' : ''}"><div class="s-wrap">${renderBlockHtml(b, snapshot, basePrefix)}</div></section>`
      )
      .join('')}
  </main>

  <footer class="s-footer">
    <div class="s-wrap s-grid-3">
      <div>
        <h3 class="s-h3" style="margin-top:0">${escapeHtml(snapshot.brand?.churchName)}</h3>
        <p style="opacity:.8;font-size:.88rem">${escapeHtml([addr.street, [addr.city, addr.state].filter(Boolean).join(', '), addr.zip].filter(Boolean).join(' · '))}</p>
        ${snapshot.churchInfo?.phone ? `<p style="opacity:.8;font-size:.88rem">${escapeHtml(snapshot.churchInfo.phone)}</p>` : ''}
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
    </div>
    <div class="s-wrap" style="margin-top:36px;padding-top:20px;border-top:1px solid rgba(255,255,255,.12);font-size:.8rem;opacity:.65;display:flex;justify-content:space-between;flex-wrap:wrap;gap:12px">
      <span>&copy; ${new Date().getFullYear()} ${escapeHtml(snapshot.brand?.churchName)}</span>
      <span>Powered by Barnabas Church Studio</span>
    </div>
  </footer>

  ${snapshot.floatingWidget?.enabled ? `<a class="s-float" href="${escapeHtml(safeUrl(snapshot.floatingWidget.fallbackHref || '/visit', basePrefix))}">${escapeHtml(snapshot.floatingWidget.icon || '👋')} ${escapeHtml(snapshot.floatingWidget.label || 'Plan a Visit')}</a>` : ''}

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

      // 1. Mobile drawer & header Watch dropdowns
      var menuBtn = document.getElementById('s-menu-btn');
      var drawer = document.getElementById('s-mobile-drawer');
      if (menuBtn && drawer) {
        menuBtn.addEventListener('click', function(){
          var open = !drawer.hidden;
          drawer.hidden = open;
          menuBtn.setAttribute('aria-expanded', String(!open));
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
      document.addEventListener('click', closeAllDrops);
      document.addEventListener('keydown', function(e){ if (e.key === 'Escape') closeAllDrops(); });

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

      // 3. Accessible Playlist Tabs (click + ArrowLeft/ArrowRight/Home/End)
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
          panels.forEach(function(p, i){ p.hidden = i !== idx; });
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
    })();
  </script>

  <script>
    // Progressive hydration for live Barnabas Website Tools (Events, Groups, Forms, Newsletter, Pledges)
    (function(){
      var API = ${JSON.stringify(BARNABAS_API_ORIGIN)};
      document.querySelectorAll('.barnabas-live-tool').forEach(function(el){
        var type = el.getAttribute('data-tool-type');
        var churchId = el.getAttribute('data-church-id');
        var cfg = {};
        try { cfg = JSON.parse(el.getAttribute('data-config') || '{}'); } catch(e){}
        if (type === 'tool_events' || type === 'tool_registrations') {
          var ep = (type === 'tool_registrations' || cfg.source === 'registrations') ? 'registrations' : 'events';
          fetch(API + '/api/public/' + ep + '/' + encodeURIComponent(churchId))
            .then(function(r){ return r.ok ? r.json() : []; })
            .then(function(list){
              var items = (Array.isArray(list) ? list : []).slice(0, cfg.maxItems || 6);
              if (!items.length) { el.innerHTML = '<div class="s-card">No upcoming events posted right now.</div>'; return; }
              el.innerHTML = '<div class="s-grid-3">' + items.map(function(ev){
                var link = ev.public_url || ev.registration_url || ev.url || '';
                return '<article class="s-card"><h3 class="s-h3" style="margin-top:0">' + (ev.name || ev.title || 'Event') + '</h3>' +
                  (ev.location ? '<p class="s-muted">' + ev.location + '</p>' : '') +
                  (link ? '<a class="s-btn s-btn-primary" target="_blank" rel="noopener noreferrer" href="' + link + '">' + (cfg.ctaText || 'Details') + '</a>' : '') +
                  '</article>';
              }).join('') + '</div>';
            }).catch(function(){ el.innerHTML = ''; });
        } else if (type === 'tool_groups') {
          fetch(API + '/api/public/groups/' + encodeURIComponent(churchId))
            .then(function(r){ return r.ok ? r.json() : []; })
            .then(function(list){
              var items = (Array.isArray(list) && list.length ? list : (cfg.fallbackGroups || [])).slice(0, cfg.maxItems || 12);
              if (!items.length) { el.innerHTML = '<div class="s-card">Groups coming soon.</div>'; return; }
              el.innerHTML = '<div class="s-grid-3">' + items.map(function(g){
                return '<article class="s-card"><h3 class="s-h3" style="margin-top:0">' + (g.name || 'Group') + '</h3>' +
                  (g.schedule ? '<p class="s-role">' + g.schedule + '</p>' : '') +
                  (g.description ? '<p class="s-muted">' + String(g.description).replace(/<[^>]+>/g,'') + '</p>' : '') +
                  '</article>';
              }).join('') + '</div>';
            }).catch(function(){ el.innerHTML = ''; });
        } else if (type === 'tool_form') {
          el.innerHTML = '<form class="s-card" style="max-width:640px;margin:0 auto;display:grid;gap:14px">' +
            '<input required name="name" placeholder="Your full name" style="padding:12px;border-radius:10px;border:1px solid var(--border)" />' +
            '<input required type="email" name="email" placeholder="Email address" style="padding:12px;border-radius:10px;border:1px solid var(--border)" />' +
            '<input name="phone" placeholder="Phone number (optional)" style="padding:12px;border-radius:10px;border:1px solid var(--border)" />' +
            '<textarea name="notes" rows="3" placeholder="Anything we should know?" style="padding:12px;border-radius:10px;border:1px solid var(--border)"></textarea>' +
            '<button class="s-btn s-btn-primary" type="submit">' + (cfg.submitLabel || 'Submit') + '</button></form>';
          el.querySelector('form').addEventListener('submit', function(ev){
            ev.preventDefault();
            var fd = new FormData(ev.target);
            fetch(API + '/api/public/site/' + encodeURIComponent(churchId) + '/inquiry', {
              method: 'POST', headers: {'Content-Type':'application/json'},
              body: JSON.stringify({ purpose: cfg.formPurpose || 'visit', name: fd.get('name'), email: fd.get('email'), phone: fd.get('phone'), notes: fd.get('notes') })
            }).then(function(){ el.innerHTML = '<div class="s-card" style="text-align:center"><strong>Thank you!</strong> We received your note and will be in touch soon.</div>'; });
          });
        } else if (type === 'tool_newsletter') {
          el.innerHTML = '<form class="s-card" style="max-width:560px;margin:0 auto;display:flex;gap:10px;flex-wrap:wrap">' +
            '<input required type="email" name="email" placeholder="Enter your email address" style="flex:1;min-width:200px;padding:12px;border-radius:10px;border:1px solid var(--border)" />' +
            '<button class="s-btn s-btn-primary" type="submit">' + (cfg.buttonLabel || 'Subscribe') + '</button></form>';
          el.querySelector('form').addEventListener('submit', function(ev){
            ev.preventDefault();
            var fd = new FormData(ev.target);
            fetch(API + '/api/public/newsletter-widget/' + encodeURIComponent(churchId) + '/subscribe', {
              method: 'POST', headers: {'Content-Type':'application/json'},
              body: JSON.stringify({ email: fd.get('email'), widgetId: cfg.widgetId || undefined })
            }).then(function(){ el.innerHTML = '<div class="s-card" style="text-align:center"><strong>Subscribed!</strong> Watch your inbox for updates.</div>'; });
          });
        }
      });
    })();
  </script>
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

    // 1. Check 301/302 Legacy Redirects first (SEO preservation)
    const redirectRule = (snapshot.redirects || []).find(
      (r: any) => String(r.fromPath || '').toLowerCase() === reqPath.toLowerCase()
    );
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

    // 3. Emit Cloudflare resilience headers (stale-while-revalidate + stale-if-error + per-tenant cache tag)
    res.set('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=86400, stale-if-error=86400');
    res.set('Cache-Tag', `site-${churchId}`);
    res.set('X-Content-Type-Options', 'nosniff');
    return res.type('text/html').send(renderSiteHtml(snapshot, page, host, basePrefix));
  } catch (err: any) {
    console.error('[church-sites] Render error:', err?.message || err);
    return res.status(500).send('Temporary error rendering church website.');
  }
});

app.listen(PORT, () => {
  console.log(`[church-sites] Multi-tenant public renderer listening on port ${PORT}`);
});
