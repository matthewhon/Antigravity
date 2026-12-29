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
    bg: '#F5F3EE',
    surface: '#FFFFFF',
    surfaceAlt: '#ECE9E1',
    border: '#E2DDD3',
    text: '#1E2226',
    muted: '#5D646E',
    defaultPrimary: '#2F6FED',
    headerMode: 'primary',
    headerFg: '#FFFFFF',
    footerBg: '#2A2D32',
    footerFg: '#F3F4F6',
    headingFont: '"Oswald", system-ui, sans-serif',
    bodyFont: '"Montserrat", system-ui, sans-serif',
    headingTransform: 'uppercase',
    radiusCard: '20px',
    radiusBtn: '9999px',
    fontsQuery: 'family=Oswald:wght@500;600;700&family=Montserrat:wght@400;500;600;700',
  },
  sanctuary: {
    bg: '#FAF7F2',
    surface: '#FFFFFF',
    surfaceAlt: '#F2ECE1',
    border: '#E6DDD0',
    text: '#1F1B18',
    muted: '#665D54',
    defaultPrimary: '#8B5E3C',
    headerMode: 'surface',
    headerFg: '#1F1B18',
    footerBg: '#1F1B18',
    footerFg: '#F5F0E8',
    headingFont: '"Playfair Display", Georgia, serif',
    bodyFont: '"Inter", system-ui, sans-serif',
    headingTransform: 'none',
    radiusCard: '14px',
    radiusBtn: '10px',
    fontsQuery: 'family=Playfair+Display:wght@500;600;700&family=Inter:wght@400;500;600;700',
  },
  harbor: {
    bg: '#F8FAFC',
    surface: '#FFFFFF',
    surfaceAlt: '#F1F5F9',
    border: '#E2E8F0',
    text: '#0F172A',
    muted: '#475569',
    defaultPrimary: '#0F766E',
    headerMode: 'surface',
    headerFg: '#0F172A',
    footerBg: '#0F172A',
    footerFg: '#F1F5F9',
    headingFont: '"Plus Jakarta Sans", system-ui, sans-serif',
    bodyFont: '"Inter", system-ui, sans-serif',
    headingTransform: 'none',
    radiusCard: '16px',
    radiusBtn: '12px',
    fontsQuery: 'family=Plus+Jakarta+Sans:wght@500;600;700;800&family=Inter:wght@400;500;600',
  },
  evergreen: {
    bg: '#F4F6F1',
    surface: '#FFFFFF',
    surfaceAlt: '#E7ECE2',
    border: '#D5DEC9',
    text: '#1D2921',
    muted: '#506055',
    defaultPrimary: '#2D5A3D',
    headerMode: 'dark',
    headerFg: '#F4F6F1',
    footerBg: '#1D2921',
    footerFg: '#E7ECE2',
    headingFont: '"Fraunces", Georgia, serif',
    bodyFont: '"DM Sans", system-ui, sans-serif',
    headingTransform: 'none',
    radiusCard: '24px',
    radiusBtn: '9999px',
    fontsQuery: 'family=Fraunces:wght@500;600;700&family=DM+Sans:wght@400;500;600;700',
  },
  midnight: {
    bg: '#0B0F19',
    surface: '#131A2A',
    surfaceAlt: '#1B253A',
    border: '#27344E',
    text: '#F8FAFC',
    muted: '#94A3B8',
    defaultPrimary: '#6366F1',
    headerMode: 'dark',
    headerFg: '#F8FAFC',
    footerBg: '#060910',
    footerFg: '#CBD5E1',
    headingFont: '"Space Grotesk", system-ui, sans-serif',
    bodyFont: '"Inter", system-ui, sans-serif',
    headingTransform: 'none',
    radiusCard: '18px',
    radiusBtn: '12px',
    fontsQuery: 'family=Space+Grotesk:wght@500;600;700&family=Inter:wght@400;500;600',
  },
};

function renderBlockHtml(block: any, snapshot: any, basePrefix = ''): string {
  const heading = block.heading ? `<h2 class="s-h2">${escapeHtml(block.heading)}</h2>` : '';
  const eyebrow = block.eyebrow ? `<p class="s-eyebrow">${escapeHtml(block.eyebrow)}</p>` : '';
  const sub = block.subheading ? `<p class="s-sub">${escapeHtml(block.subheading)}</p>` : '';

  switch (block.type) {
    case 'hero': {
      const heroImg = Array.isArray(block.data?.images) ? block.data.images[0] : '';
      return `
        <div class="s-hero" style="${heroImg ? `background-image:linear-gradient(to top, rgba(0,0,0,0.75), rgba(0,0,0,0.35)), url('${escapeHtml(safeUrl(heroImg))}')` : 'background:linear-gradient(135deg, var(--primary), #111827)'}">
          <div class="s-hero-inner">
            ${block.eyebrow ? `<span class="s-pill">${escapeHtml(block.eyebrow)}</span>` : ''}
            <h1 class="s-h1">${escapeHtml(block.heading || snapshot.brand?.churchName)}</h1>
            ${block.subheading ? `<p class="s-hero-sub">${escapeHtml(block.subheading)}</p>` : ''}
            <div class="s-cta-row">
              ${block.data?.primaryCta?.label ? `<a class="s-btn s-btn-primary" href="${escapeHtml(safeUrl(block.data.primaryCta.href, basePrefix))}">${escapeHtml(block.data.primaryCta.label)} &rarr;</a>` : ''}
              ${block.data?.secondaryCta?.label ? `<a class="s-btn s-btn-outline-light" href="${escapeHtml(safeUrl(block.data.secondaryCta.href, basePrefix))}">${escapeHtml(block.data.secondaryCta.label)}</a>` : ''}
            </div>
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
      return `
        ${eyebrow}${heading}${sub}
        <div class="s-grid-4">
          ${items
            .map(
              (m: any) => `
            <article class="s-card" style="padding:0;overflow:hidden">
              ${m.imageUrl ? `<img class="s-card-img" loading="lazy" src="${escapeHtml(safeUrl(m.imageUrl))}" alt="${escapeHtml(m.name)}" />` : `<div class="s-card-grad">${escapeHtml(m.name)}</div>`}
              <div style="padding:20px">
                ${m.ageGroup ? `<span class="s-badge">${escapeHtml(m.ageGroup)}</span>` : ''}
                <h3 class="s-h3">${escapeHtml(m.name)}</h3>
                <p class="s-muted">${escapeHtml(m.description || '')}</p>
              </div>
            </article>`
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
      const sermons = (Array.isArray(snapshot.sermons) ? snapshot.sermons : [])
        .filter((s: any) => !s.isShort)
        .slice(0, Number(block.data?.maxItems || 4));
      return `
        ${eyebrow}${heading}${sub}
        <div class="s-grid-3" style="margin-top:24px">
          ${sermons
            .map(
              (s: any) => `
            <a class="s-card" style="padding:0;overflow:hidden;text-decoration:none;color:inherit;display:block" href="${escapeHtml(safeUrl(s.youtubeUrl))}" target="_blank" rel="noopener noreferrer">
              <img class="s-card-img" loading="lazy" src="${escapeHtml(safeUrl(s.thumbnailUrl))}" alt="${escapeHtml(s.title)}" />
              <div style="padding:16px">
                <h3 class="s-h3" style="margin-top:0">${escapeHtml(s.title)}</h3>
                <p class="s-muted">${escapeHtml([s.speaker, s.publishedAt ? new Date(s.publishedAt).toLocaleDateString() : '', s.scripture].filter(Boolean).join(' · '))}</p>
              </div>
            </a>`
            )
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
  const t = THEME_TOKENS[snapshot.themeId] || THEME_TOKENS.beacon;
  const primary = snapshot.brand?.primaryColor || t.defaultPrimary;
  const headerBg = t.headerMode === 'primary' ? primary : t.headerMode === 'dark' ? t.footerBg : t.surface;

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
      --text:${t.text}; --muted:${t.muted}; --primary:${primary};
      --header-bg:${headerBg}; --header-fg:${t.headerFg};
      --footer-bg:${t.footerBg}; --footer-fg:${t.footerFg};
      --font-h:${t.headingFont}; --font-b:${t.bodyFont};
      --h-transform:${t.headingTransform}; --r-card:${t.radiusCard}; --r-btn:${t.radiusBtn};
    }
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
    .s-card{background:var(--surface);border:1px solid var(--border);border-radius:var(--r-card);padding:28px}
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
    @media (max-width:720px){.s-nav{display:none}}
  </style>
</head>
<body>
  <header class="s-header">
    <div class="s-wrap s-header-in">
      <a class="s-logo" href="${escapeHtml(safeUrl('/', basePrefix))}">
        ${snapshot.brand?.logoUrl ? `<img src="${escapeHtml(safeUrl(snapshot.brand.logoUrl))}" alt="${escapeHtml(snapshot.brand.churchName)}" />` : escapeHtml(snapshot.brand?.churchName)}
      </a>
      <nav class="s-nav" aria-label="Main navigation">
        ${navItems
          .map(
            n =>
              `<a href="${escapeHtml(safeUrl(n.href, basePrefix))}"${n.isExternal ? ' target="_blank" rel="noopener noreferrer"' : ''}>${escapeHtml(n.label)}</a>`
          )
          .join('')}
      </nav>
    </div>
  </header>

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

    // 2. Resolve page
    const page =
      (snapshot.pages || []).find((p: any) => p.slug === reqPath) ||
      (reqPath === '/' ? snapshot.pages?.[0] : null);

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
