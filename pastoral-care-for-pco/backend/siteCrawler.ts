/**
 * SSRF-safe multi-page church website crawler.
 *
 * Production architecture:
 * - When `SITE_SCANNER_WORKER_URL` is set, delegates JS-rendered crawling to the isolated
 *   `site-scanner-worker` Cloud Run service (Playwright Chromium + strict memory/CPU caps).
 * - Otherwise, executes a fast, hardened server-side HTTP crawl with sitemap discovery,
 *   prioritized church page discovery, and full metadata/image/social link extraction.
 */
import dns from 'dns/promises';
import { getSitePlatformConfig } from './sitePlatformConfig';
import {
  extractYoutubeVideoId,
  isPrivateOrReservedIp,
  validateExternalCrawlUrl,
} from '../shared/siteValidation';

export interface CrawledPage {
  url: string;
  path: string;
  title: string;
  metaDescription: string;
  headings: string[];
  text: string;
  mainText?: string;
  formCount?: number;
  images: Array<{
    url: string;
    alt: string;
    context: 'logo' | 'hero' | 'content';
    nearestHeading?: string;
    occurrences?: number;
    linkedHref?: string;
  }>;
  links: Array<{ href: string; text: string; inChrome?: boolean }>;
  iframes?: Array<{ src: string; title: string }>;
  rssFeeds?: Array<{ href: string; title: string }>;
}

export interface SiteCrawlResult {
  origin: string;
  rootUrl: string;
  pages: CrawledPage[];
  discoveredUrls: string[];
  socialLinks: {
    facebook?: string;
    instagram?: string;
    youtube?: string;
    podcast?: string;
    tiktok?: string;
  };
  givingUrls: string[];
  podcastLinks?: {
    rssFeedUrl?: string;
    applePodcastsUrl?: string;
    spotifyUrl?: string;
  };
  livestreamUrls?: string[];
  embeddedYoutubeIds?: string[];
  customEmbeds?: Array<{ pagePath: string; label: string; src: string }>;
  logoCandidates: string[];
  heroCandidates: string[];
  galleryCandidates: string[];
  primaryColorHint?: string;
  combinedRawText: string;
}

const MAX_PAGES = 15;
const PAGE_TIMEOUT_MS = 10_000;
const MAX_HTML_BYTES = 2_500_000;
const MAX_REDIRECTS = 4;

const HIGH_SIGNAL_PATH_PATTERNS = [
  /visit|new-?here|plan|sunday|welcome|connect/i,
  /about|belief|faith|doctrine|story|mission|vision|who-we-are/i,
  /staff|team|leader|pastor|elder/i,
  /ministr|kid|child|youth|student|teen|single|men|women|outreach|music|worship|preschool|school/i,
  /group|class|bible|small-?group|connect-?group|sunday-?school/i,
  /sermon|watch|message|media|live|stream|podcast|audio|playlist|series|shorts/i,
  /event|calendar|upcoming|registrat|camp|vbs/i,
  /prayer|pray|care|bulletin|notes|study-?guide/i,
  /next-?step|serve|volunteer|baptism|growth-?track|gifts|form|sign-?up/i,
  /photo|gallery|album/i,
  /contact|location|direction/i,
  /give|giving|donat|generos|pledge|campaign/i,
];

const SKIP_PATH_PATTERNS = [
  /\.(pdf|jpg|jpeg|png|gif|webp|svg|mp4|mp3|zip|css|js|xml|json|ico)$/i,
  /\/(wp-admin|wp-login|wp-json|cart|checkout|account|login|privacy|terms|cookie|tag\/|author\/|feed\/)/i,
];

/**
 * Resolves DNS and asserts every returned IP address is public (SSRF protection).
 */
export async function assertPublicDns(hostname: string): Promise<void> {
  if (/^[\d.]+$/.test(hostname) || hostname.includes(':')) {
    if (isPrivateOrReservedIp(hostname)) {
      throw new Error(`Blocked private IP address: ${hostname}`);
    }
    return;
  }
  const records = await dns.lookup(hostname, { all: true });
  if (!records || records.length === 0) {
    throw new Error(`Could not resolve hostname: ${hostname}`);
  }
  for (const rec of records) {
    if (isPrivateOrReservedIp(rec.address)) {
      throw new Error(`Blocked resolution to private IP (${rec.address}) for ${hostname}`);
    }
  }
}

/**
 * Safe HTTP GET with SSRF verification on the initial host AND every redirect hop.
 */
export async function safeFetchText(
  initialUrl: string,
  timeoutMs = PAGE_TIMEOUT_MS,
  maxBytes = MAX_HTML_BYTES
): Promise<{ finalUrl: string; status: number; contentType: string; body: string }> {
  let currentUrl = initialUrl;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const validated = validateExternalCrawlUrl(currentUrl);
    if (!validated.ok || !validated.url) throw new Error(validated.error || 'Invalid URL');
    await assertPublicDns(validated.url.hostname);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const resp = await fetch(validated.url.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'BarnabasSiteScanner/1.0 (+https://barnabassoftware.com)',
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        },
      });

      if (resp.status >= 300 && resp.status < 400) {
        const loc = resp.headers.get('location');
        if (!loc) throw new Error(`Redirect (${resp.status}) missing Location header`);
        currentUrl = new URL(loc, validated.url).toString();
        continue;
      }

      const contentType = resp.headers.get('content-type') || '';
      const reader = resp.body?.getReader();
      if (!reader) {
        return { finalUrl: validated.url.toString(), status: resp.status, contentType, body: '' };
      }

      const chunks: Uint8Array[] = [];
      let total = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          total += value.byteLength;
          if (total > maxBytes) {
            chunks.push(value.subarray(0, Math.max(0, value.byteLength - (total - maxBytes))));
            await reader.cancel();
            break;
          }
          chunks.push(value);
        }
      }
      const body = Buffer.concat(chunks).toString('utf8');
      return { finalUrl: validated.url.toString(), status: resp.status, contentType, body };
    } finally {
      clearTimeout(timer);
    }
  }

  throw new Error('Too many redirects while crawling site.');
}

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)));
}

function stripTagsToText(html: string): string {
  return decodeHtmlEntities(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
      .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<\/(p|div|li|h[1-6]|tr|br|section|article|header|footer)>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
      .replace(/[ \t]+/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
  );
}

function resolveAbsUrl(raw: string, base: string): string | null {
  if (!raw) return null;
  const cleaned = decodeHtmlEntities(raw.trim());
  if (!cleaned || cleaned.startsWith('data:') || cleaned.startsWith('javascript:') || cleaned.startsWith('mailto:') || cleaned.startsWith('tel:') || cleaned.startsWith('#')) {
    return null;
  }
  try {
    const u = new URL(cleaned, base);
    if (u.protocol === 'http:' || u.protocol === 'https:') return u.toString();
  } catch {
    return null;
  }
  return null;
}

function extractAttr(tag: string, attrName: string): string {
  const re = new RegExp(`${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i');
  const m = tag.match(re);
  return m ? decodeHtmlEntities((m[1] ?? m[2] ?? m[3] ?? '').trim()) : '';
}

function isRawUrlText(text: string): boolean {
  const t = text.trim();
  return !t || /^https?:\/\//i.test(t) || /^www\./i.test(t);
}

/**
 * Infers a clean button label for well-known destinations when a link wraps an
 * image/badge without visible text or alt text (e.g. App Store / Google Play badges).
 */
export function inferLinkLabelFromHref(href: string): string {
  const lower = String(href || '').toLowerCase();
  if (/apps\.apple\.com|itunes\.apple\.com/.test(lower)) return 'Download on the App Store';
  if (/play\.google\.com\/store\/apps/.test(lower)) return 'Get it on Google Play';
  return '';
}

/**
 * Deduplicates crawled page links while preferring human-readable labels over
 * unlabeled image-link duplicates and inferring labels for app store badges.
 */
export function enrichCrawledPageLinks(
  links: Array<{ href: string; text: string; inChrome?: boolean }>
): Array<{ href: string; text: string; inChrome?: boolean }> {
  const byHref = new Map<string, { href: string; text: string; inChrome?: boolean }>();
  for (const raw of links || []) {
    if (!raw || typeof raw.href !== 'string') continue;
    const href = raw.href.trim();
    if (!/^https?:\/\//i.test(href)) continue;
    const cleanText = String(raw.text || '').replace(/\s+/g, ' ').trim().slice(0, 100);
    const label = !isRawUrlText(cleanText) ? cleanText : inferLinkLabelFromHref(href);
    const inChrome = Boolean(raw.inChrome);

    const existing = byHref.get(href);
    if (!existing) {
      byHref.set(href, { href, text: label, ...(inChrome ? { inChrome: true } : {}) });
    } else {
      if (isRawUrlText(existing.text) && !isRawUrlText(label)) {
        existing.text = label;
      }
      if (existing.inChrome && !inChrome) {
        delete existing.inChrome;
      }
    }
  }
  return Array.from(byHref.values());
}

function findChromeRanges(html: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  const chromeRe = /<(nav|footer)\b[^>]*>[\s\S]*?<\/\1>|<header\b[^>]*>[\s\S]*?<\/header>/gi;
  let m: RegExpExecArray | null;
  while ((m = chromeRe.exec(html)) !== null) {
    const snippet = m[0];
    if (/^<header\b/i.test(snippet) && !/<nav\b/i.test(snippet)) {
      continue;
    }
    ranges.push([m.index, m.index + snippet.length]);
  }
  return ranges;
}

function isPosInRanges(pos: number, ranges: Array<[number, number]>): boolean {
  for (const [start, end] of ranges) {
    if (pos >= start && pos < end) return true;
  }
  return false;
}

export function parseHtmlPage(html: string, pageUrl: string): {
  page: CrawledPage;
  ogImage?: string;
  primaryColorHint?: string;
} {
  const parsedUrl = new URL(pageUrl);
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? decodeHtmlEntities(titleMatch[1].replace(/\s+/g, ' ').trim()) : '';

  let metaDescription = '';
  let ogImage: string | undefined;
  let primaryColorHint: string | undefined;

  const metaTags = html.match(/<meta\b[^>]*>/gi) || [];
  for (const tag of metaTags) {
    const name = (extractAttr(tag, 'name') || extractAttr(tag, 'property')).toLowerCase();
    const content = extractAttr(tag, 'content');
    if (!content) continue;
    if ((name === 'description' || name === 'og:description') && !metaDescription) {
      metaDescription = content;
    } else if (name === 'og:image' && !ogImage) {
      ogImage = resolveAbsUrl(content, pageUrl) || undefined;
    } else if (name === 'theme-color' && /^#[0-9a-f]{6}$/i.test(content)) {
      primaryColorHint = content;
    }
  }

  const chromeRanges = findChromeRanges(html);

  // Extract headings (h1-h4 so funnel/landing pages using h4 subheadings are captured)
  const headings: string[] = [];
  const headingRe = /<h[1-4][^>]*>([\s\S]*?)<\/h[1-4]>/gi;
  let hm: RegExpExecArray | null;
  while ((hm = headingRe.exec(html)) !== null && headings.length < 30) {
    if (isPosInRanges(hm.index, chromeRanges)) continue;
    const txt = stripTagsToText(hm[1]).replace(/\s+/g, ' ').trim();
    if (txt && txt.length <= 180) headings.push(txt);
  }
  if (headings.length === 0) {
    headingRe.lastIndex = 0;
    while ((hm = headingRe.exec(html)) !== null && headings.length < 30) {
      const txt = stripTagsToText(hm[1]).replace(/\s+/g, ' ').trim();
      if (txt && txt.length <= 180) headings.push(txt);
    }
  }

  // Extract links (keeping human labels when an image link and text button share an href)
  // Also record image-to-link href mapping for clickable banners & app store badges.
  const rawLinks: Array<{ href: string; text: string; inChrome?: boolean }> = [];
  const imgLinkedHrefMap = new Map<string, string>();
  const linkRe = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  let lm: RegExpExecArray | null;
  while ((lm = linkRe.exec(html)) !== null && rawLinks.length < 350) {
    const rawHref = extractAttr(lm[1], 'href');
    const abs = resolveAbsUrl(rawHref, pageUrl);
    if (!abs) continue;
    const innerHtml = lm[2];
    const inChrome = isPosInRanges(lm.index, chromeRanges);

    // Record any <img> nested inside this <a> so badge/clickable-banner images know their destination
    const innerImgRe = /<img\b[^>]*>/gi;
    let im: RegExpExecArray | null;
    let innerImgAlt = '';
    while ((im = innerImgRe.exec(innerHtml)) !== null) {
      const src =
        extractAttr(im[0], 'src') ||
        extractAttr(im[0], 'data-src') ||
        extractAttr(im[0], 'data-lazy-src');
      const absImg = resolveAbsUrl(src, pageUrl);
      if (absImg && !imgLinkedHrefMap.has(absImg)) {
        imgLinkedHrefMap.set(absImg, abs);
      }
      if (!innerImgAlt) innerImgAlt = extractAttr(im[0], 'alt');
    }

    const visibleText = stripTagsToText(innerHtml).replace(/\s+/g, ' ').trim();
    const fallbackLabel =
      visibleText ||
      innerImgAlt ||
      extractAttr(lm[1], 'aria-label') ||
      extractAttr(lm[1], 'title') ||
      '';
    rawLinks.push({
      href: abs,
      text: fallbackLabel.slice(0, 100),
      ...(inChrome ? { inChrome: true } : {}),
    });
  }
  const links = enrichCrawledPageLinks(rawLinks).slice(0, 250);

  // Count substantive inline forms (excluding search bars)
  let formCount = 0;
  const formRe = /<form\b([^>]*)>([\s\S]*?)<\/form>/gi;
  let fm: RegExpExecArray | null;
  while ((fm = formRe.exec(html)) !== null) {
    if (isPosInRanges(fm.index, chromeRanges)) continue;
    const attrs = fm[1];
    const inner = fm[2];
    if (/role\s*=\s*["']?search["']?/i.test(attrs)) continue;
    const nonSearchInput =
      /<textarea\b|<select\b|<input\b(?![^>]*type\s*=\s*["']?(?:hidden|submit|button|reset|search)["']?)/i.test(
        inner
      );
    if (nonSearchInput) formCount += 1;
  }

  // Extract images from <img>, <video poster>, and inline CSS background-image
  // Also track per-URL occurrences (to spot repeated placeholder images) and
  // associate each content image with its nearest section heading (handling both
  // heading-before-image and image-left / heading-right row patterns).
  const images: CrawledPage['images'] = [];
  const imgByUrl = new Map<string, CrawledPage['images'][number]>();
  const addImg = (
    rawSrc: string,
    alt: string,
    context: 'logo' | 'hero' | 'content',
    nearestHeading?: string
  ) => {
    const abs = resolveAbsUrl(rawSrc, pageUrl);
    if (!abs) return;
    if (/pixel|spacer|1x1|doubleclick|facebook\.com\/tr|google-analytics|gravatar/i.test(abs)) return;
    const linkedHref = imgLinkedHrefMap.get(abs);
    const existing = imgByUrl.get(abs);
    if (existing) {
      existing.occurrences = (existing.occurrences || 1) + 1;
      if (!existing.alt && alt) existing.alt = alt;
      if (!existing.nearestHeading && nearestHeading) existing.nearestHeading = nearestHeading;
      if (!existing.linkedHref && linkedHref) existing.linkedHref = linkedHref;
      return;
    }
    const entry: CrawledPage['images'][number] = {
      url: abs,
      alt,
      context,
      occurrences: 1,
      ...(nearestHeading ? { nearestHeading } : {}),
      ...(linkedHref ? { linkedHref } : {}),
    };
    imgByUrl.set(abs, entry);
    images.push(entry);
  };

  // Strip nav/header/footer chrome when computing heading-to-image proximity so menu items don't pollute pairing
  const bodyHtml = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ');

  type HtmlToken =
    | { kind: 'heading'; level: number; text: string; pos: number }
    | { kind: 'img'; src: string; alt: string; context: 'logo' | 'hero' | 'content'; pos: number };

  const tokens: HtmlToken[] = [];
  const tokenRe = /<(h[1-4])\b[^>]*>([\s\S]*?)<\/\1>|<img\b[^>]*>/gi;
  let tm: RegExpExecArray | null;
  while ((tm = tokenRe.exec(bodyHtml)) !== null && tokens.length < 300) {
    if (tm[1]) {
      const level = Number(tm[1].slice(1));
      const txt = stripTagsToText(tm[2]).replace(/\s+/g, ' ').trim();
      if (txt && txt.length <= 180) {
        tokens.push({ kind: 'heading', level, text: txt, pos: tm.index });
      }
    } else {
      const tag = tm[0];
      const src =
        extractAttr(tag, 'src') ||
        extractAttr(tag, 'data-src') ||
        extractAttr(tag, 'data-lazy-src') ||
        (extractAttr(tag, 'srcset').split(',')[0] || '').trim().split(' ')[0];
      if (!src) continue;
      const alt = extractAttr(tag, 'alt');
      const cls = `${extractAttr(tag, 'class')} ${extractAttr(tag, 'id')} ${alt} ${src}`.toLowerCase();
      const isLogo = /logo|brand|shield|emblem/i.test(cls);
      const isHero = !isLogo && /hero|banner|cover|header|slider|slide/i.test(cls);
      tokens.push({
        kind: 'img',
        src,
        alt,
        context: isLogo ? 'logo' : isHero ? 'hero' : 'content',
        pos: tm.index,
      });
    }
  }

  // Detect whether content rows on this page follow image-before-heading order
  // (e.g., 2-column rows with image on left and H2/H3 on right) vs heading-before-image.
  const firstContentImgIdx = tokens.findIndex(t => t.kind === 'img' && t.context === 'content');
  const firstSubHeadingIdx = tokens.findIndex(t => t.kind === 'heading' && t.level >= 2);
  const imagePrecedesHeadingPattern =
    firstContentImgIdx !== -1 &&
    firstSubHeadingIdx !== -1 &&
    firstContentImgIdx < firstSubHeadingIdx;

  for (let i = 0; i < tokens.length && images.length < 80; i++) {
    const tok = tokens[i];
    if (tok.kind !== 'img') continue;
    let nearestHeading: string | undefined;
    if (tok.context !== 'logo') {
      let prevH: { text: string; level: number; dist: number } | undefined;
      for (let j = i - 1; j >= 0; j--) {
        const cand = tokens[j];
        if (cand.kind === 'heading') {
          prevH = { text: cand.text, level: cand.level, dist: tok.pos - cand.pos };
          break;
        }
      }
      let nextH: { text: string; level: number; dist: number } | undefined;
      for (let j = i + 1; j < tokens.length; j++) {
        const cand = tokens[j];
        if (cand.kind === 'img' && cand.context === 'content') break;
        if (cand.kind === 'heading' && cand.level >= 2) {
          nextH = { text: cand.text, level: cand.level, dist: cand.pos - tok.pos };
          break;
        }
      }
      if (imagePrecedesHeadingPattern && nextH && nextH.dist < 4000) {
        nearestHeading = nextH.text;
      } else if (prevH && (prevH.level >= 2 || !nextH)) {
        nearestHeading = prevH.text;
      } else if (nextH && nextH.dist < 4000) {
        nearestHeading = nextH.text;
      }
    }
    addImg(tok.src, tok.alt, tok.context, nearestHeading);
  }

  // Video poster images (common for church hero drone videos!)
  const videoRe = /<video\b[^>]*>/gi;
  let vm: RegExpExecArray | null;
  while ((vm = videoRe.exec(html)) !== null) {
    const poster = extractAttr(vm[0], 'poster');
    if (poster) addImg(poster, 'Hero video poster', 'hero');
  }

  // CSS background-image: url(...)
  const bgRe = /background-image\s*:\s*url\(\s*['"]?([^'")\s]+)['"]?\s*\)/gi;
  let bm: RegExpExecArray | null;
  while ((bm = bgRe.exec(html)) !== null && images.length < 95) {
    if (bm[1]) addImg(bm[1], '', images.length < 5 ? 'hero' : 'content');
  }

  // Extract <link rel="alternate" type="application/rss+xml"> podcast/RSS feeds
  const rssFeeds: Array<{ href: string; title: string }> = [];
  const linkTags = html.match(/<link\b[^>]*>/gi) || [];
  for (const tag of linkTags) {
    const rel = extractAttr(tag, 'rel').toLowerCase();
    const type = extractAttr(tag, 'type').toLowerCase();
    if (rel.includes('alternate') && (type.includes('rss+xml') || type.includes('atom+xml'))) {
      const href = resolveAbsUrl(extractAttr(tag, 'href'), pageUrl);
      if (href && !/comments\/feed/i.test(href)) {
        rssFeeds.push({ href, title: extractAttr(tag, 'title') || 'RSS Feed' });
      }
    }
  }

  // Extract <iframe> embeds (YouTube, livestream, podcasts, giving/calendar widgets)
  const iframes: Array<{ src: string; title: string }> = [];
  const seenIframes = new Set<string>();
  const iframeRe = /<iframe\b[^>]*>/gi;
  let ifm: RegExpExecArray | null;
  while ((ifm = iframeRe.exec(html)) !== null && iframes.length < 25) {
    const tag = ifm[0];
    const src = resolveAbsUrl(extractAttr(tag, 'src') || extractAttr(tag, 'data-src'), pageUrl);
    if (!src || seenIframes.has(src)) continue;
    if (/googletagmanager|doubleclick|facebook\.com\/plugins\/like|recaptcha|hcaptcha|turnstile|stripe\.com\/.*controller/i.test(src)) {
      continue;
    }
    seenIframes.add(src);
    iframes.push({ src, title: extractAttr(tag, 'title') || '' });
  }

  if (ogImage) addImg(ogImage, title, 'hero');

  const text = stripTagsToText(html).slice(0, 18_000);
  let mainHtml = html;
  if (chromeRanges.length > 0) {
    let cursor = 0;
    let out = '';
    for (const [start, end] of chromeRanges) {
      if (start > cursor) out += html.slice(cursor, start);
      cursor = Math.max(cursor, end);
    }
    if (cursor < html.length) out += html.slice(cursor);
    mainHtml = out;
  }
  const strippedMain = stripTagsToText(mainHtml).slice(0, 18_000);
  const mainText = strippedMain.length >= 20 ? strippedMain : text;

  return {
    page: {
      url: pageUrl,
      path: parsedUrl.pathname || '/',
      title,
      metaDescription,
      headings,
      text,
      ...(mainText !== text ? { mainText } : {}),
      formCount,
      images,
      links,
      ...(iframes.length > 0 ? { iframes } : {}),
      ...(rssFeeds.length > 0 ? { rssFeeds } : {}),
    },
    ogImage,
    primaryColorHint,
  };
}

function scoreCandidatePath(urlPath: string, anchorText: string): number {
  if (SKIP_PATH_PATTERNS.some(re => re.test(urlPath))) return -100;
  let score = 10;
  const combined = `${urlPath} ${anchorText}`;
  HIGH_SIGNAL_PATH_PATTERNS.forEach((re, idx) => {
    if (re.test(combined)) score += 30 - idx;
  });
  const depth = urlPath.split('/').filter(Boolean).length;
  score -= depth * 4;
  return score;
}

/**
 * Optionally delegates crawl to the isolated `site-scanner-worker` Cloud Run service
 * (which has Playwright Chromium for full JS-rendered sites like GoHighLevel/Wix).
 */
async function tryRemoteWorkerCrawl(
  sourceUrl: string,
  maxPages = MAX_PAGES
): Promise<SiteCrawlResult | null> {
  const cfg = await getSitePlatformConfig();
  const workerUrl = cfg.scannerWorkerUrl;
  if (!workerUrl) return null;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 90_000);
    try {
      const resp = await fetch(`${workerUrl}/crawl`, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          ...(cfg.scannerWorkerSecret
            ? { 'X-Scanner-Secret': cfg.scannerWorkerSecret }
            : {}),
        },
        body: JSON.stringify({ url: sourceUrl, maxPages }),
      });
      if (!resp.ok) {
        console.warn(`[SiteCrawler] Remote worker returned HTTP ${resp.status}; falling back to built-in crawler.`);
        return null;
      }
      return (await resp.json()) as SiteCrawlResult;
    } finally {
      clearTimeout(timer);
    }
  } catch (err: any) {
    console.warn(`[SiteCrawler] Remote worker unavailable (${err?.message}); falling back to built-in crawler.`);
    return null;
  }
}

const PODCAST_RSS_RE =
  /(anchor\.fm\/s\/.*\/rss|feeds\.buzzsprout\.com|feeds\.transistor\.fm|feed\.podbean\.com|feeds\.captivate\.fm|feeds\.simplecast\.com|feeds\.soundcloud\.com|feeds\.megaphone\.fm|libsyn\.com\/rss|subsplash\.com\/.*\/rss|feedburner\.com|\/feed\/podcast|podcast.*\.xml$|rss\.xml$)/i;

const LIVESTREAM_URL_RE =
  /(online\.church|live\.church|boxcast\.tv|restream\.io|resi\.io|churchstreaming\.tv|vimeo\.com\/event|youtube\.com\/(?:@[^/]+\/live|channel\/[^/]+\/live|live\/)|subsplash\.com\/.*live|facebook\.com\/.*\/live)/i;

const GIVING_URL_RE =
  /(churchcenter\.com\/giving|tithe\.ly|pushpay\.com|subsplash\.com\/.*give|easytithe\.com|secure\.anedot|givebutter|breezechms\.com\/give|kindrid\.com|vancopayments|shelbygiving|mogiv\.com|faithstreet|paypal\.com\/donate)/i;

const IGNORE_CUSTOM_EMBED_RE =
  /(google\.com\/maps|maps\.google\.com|youtube\.com|youtu\.be|youtube-nocookie\.com|googletagmanager|doubleclick|recaptcha|hcaptcha|turnstile)/i;

export function aggregateCrawlSignals(
  pages: CrawledPage[],
  origin: string,
  rootUrl: string,
  discoveredUrls: string[],
  primaryColorHint?: string
): SiteCrawlResult {
  const socialLinks: SiteCrawlResult['socialLinks'] = {};
  const givingSet = new Set<string>();
  const podcastLinks: NonNullable<SiteCrawlResult['podcastLinks']> = {};
  const livestreamSet = new Set<string>();
  const ytVideoIds = new Set<string>();
  const customEmbeds: Array<{ pagePath: string; label: string; src: string }> = [];
  const seenEmbedSrc = new Set<string>();
  const logoCandidates: string[] = [];
  const heroCandidates: string[] = [];
  const galleryCandidates: string[] = [];
  const seenImg = new Set<string>();

  for (const page of pages) {
    for (const rss of page.rssFeeds || []) {
      if (!podcastLinks.rssFeedUrl && (/podcast|sermon|audio|media/i.test(`${rss.title} ${rss.href}`) || PODCAST_RSS_RE.test(rss.href))) {
        podcastLinks.rssFeedUrl = rss.href;
      }
    }

    for (const iframe of page.iframes || []) {
      const src = iframe.src;
      const ytId = extractYoutubeVideoId(src);
      if (ytId) {
        ytVideoIds.add(ytId);
        continue;
      }
      if (LIVESTREAM_URL_RE.test(src)) {
        livestreamSet.add(src);
        continue;
      }
      if (/open\.spotify\.com\/embed\/show/i.test(src) && !podcastLinks.spotifyUrl) {
        podcastLinks.spotifyUrl = src.replace('/embed/show/', '/show/');
        continue;
      }
      if (/embed\.podcasts\.apple\.com/i.test(src) && !podcastLinks.applePodcastsUrl) {
        podcastLinks.applePodcastsUrl = src.replace('embed.podcasts.apple.com', 'podcasts.apple.com');
        continue;
      }
      if (!IGNORE_CUSTOM_EMBED_RE.test(src) && !seenEmbedSrc.has(src) && customEmbeds.length < 8) {
        seenEmbedSrc.add(src);
        let label = iframe.title?.trim() || '';
        if (!label) {
          try {
            label = `${new URL(src).hostname.replace(/^www\./, '')} Embed`;
          } catch {
            label = 'Embedded Widget';
          }
        }
        customEmbeds.push({ pagePath: page.path || '/', label: label.slice(0, 80), src });
      }
    }

    for (const link of page.links) {
      const h = link.href;
      if (!socialLinks.youtube && /youtube\.com\/(@|channel\/|c\/|user\/)/i.test(h)) {
        socialLinks.youtube = h;
      } else if (!socialLinks.facebook && /facebook\.com\/(?!sharer|share\.php)/i.test(h)) {
        socialLinks.facebook = h;
      } else if (!socialLinks.instagram && /instagram\.com\//i.test(h)) {
        socialLinks.instagram = h;
      } else if (!socialLinks.tiktok && /tiktok\.com\/@/i.test(h)) {
        socialLinks.tiktok = h;
      }

      if (!podcastLinks.applePodcastsUrl && /podcasts\.apple\.com/i.test(h)) {
        podcastLinks.applePodcastsUrl = h;
      }
      if (!podcastLinks.spotifyUrl && /open\.spotify\.com\/show/i.test(h)) {
        podcastLinks.spotifyUrl = h;
      }
      if (!podcastLinks.rssFeedUrl && PODCAST_RSS_RE.test(h)) {
        podcastLinks.rssFeedUrl = h;
      }
      if (!socialLinks.podcast && (podcastLinks.rssFeedUrl || podcastLinks.applePodcastsUrl || podcastLinks.spotifyUrl)) {
        socialLinks.podcast = podcastLinks.rssFeedUrl || podcastLinks.applePodcastsUrl || podcastLinks.spotifyUrl;
      }

      if (LIVESTREAM_URL_RE.test(h) || (/watch\s*live|livestream/i.test(link.text) && !h.startsWith(origin))) {
        livestreamSet.add(h);
      }

      const linkedYtId = extractYoutubeVideoId(h);
      if (linkedYtId && ytVideoIds.size < 6) {
        ytVideoIds.add(linkedYtId);
      }

      if (
        GIVING_URL_RE.test(h) ||
        (/give|donate|generos/i.test(link.text) && !h.startsWith(origin))
      ) {
        givingSet.add(h);
      }
    }

    for (const img of page.images) {
      if (seenImg.has(img.url)) continue;
      seenImg.add(img.url);
      if (img.context === 'logo') logoCandidates.push(img.url);
      else if (img.context === 'hero') heroCandidates.push(img.url);
      else galleryCandidates.push(img.url);
    }
  }

  const combinedRawText = pages
    .map(p => `=== PAGE: ${p.path} (${p.title}) ===\n${p.text.slice(0, 6000)}`)
    .join('\n\n')
    .slice(0, 85_000);

  const hasPodcast = Boolean(podcastLinks.rssFeedUrl || podcastLinks.applePodcastsUrl || podcastLinks.spotifyUrl);

  return {
    origin,
    rootUrl,
    pages,
    discoveredUrls,
    socialLinks,
    givingUrls: Array.from(givingSet),
    ...(hasPodcast ? { podcastLinks } : {}),
    ...(livestreamSet.size > 0 ? { livestreamUrls: Array.from(livestreamSet).slice(0, 4) } : {}),
    ...(ytVideoIds.size > 0 ? { embeddedYoutubeIds: Array.from(ytVideoIds).slice(0, 6) } : {}),
    ...(customEmbeds.length > 0 ? { customEmbeds } : {}),
    logoCandidates: logoCandidates.slice(0, 6),
    heroCandidates: heroCandidates.slice(0, 10),
    galleryCandidates: galleryCandidates.slice(0, 30),
    primaryColorHint,
    combinedRawText,
  };
}

/**
 * Crawls a single specific church web page (for AI Page Builder URL import).
 */
export async function crawlSingleChurchPage(rawUrl: string): Promise<SiteCrawlResult> {
  const validated = validateExternalCrawlUrl(rawUrl);
  if (!validated.ok || !validated.url) throw new Error(validated.error || 'Invalid URL');

  const remote = await tryRemoteWorkerCrawl(validated.url.toString(), 1);
  if (remote && Array.isArray(remote.pages) && remote.pages.length > 0) {
    return aggregateCrawlSignals(
      remote.pages.slice(0, 1),
      remote.origin || validated.url.origin,
      remote.rootUrl || validated.url.toString(),
      [remote.rootUrl || validated.url.toString()],
      remote.primaryColorHint
    );
  }

  const resp = await safeFetchText(validated.url.toString());
  const finalUrl = new URL(resp.finalUrl);
  const parsed = parseHtmlPage(resp.body, resp.finalUrl);
  return aggregateCrawlSignals(
    [parsed.page],
    finalUrl.origin,
    resp.finalUrl,
    [resp.finalUrl],
    parsed.primaryColorHint
  );
}

export async function crawlChurchWebsite(
  rawUrl: string,
  onProgress?: (msg: string, discoveredUrls: string[]) => Promise<void> | void
): Promise<SiteCrawlResult> {
  const validated = validateExternalCrawlUrl(rawUrl);
  if (!validated.ok || !validated.url) throw new Error(validated.error || 'Invalid URL');

  // Prefer isolated Playwright worker when deployed in production (re-aggregate signals for parity even on older workers)
  const remoteResult = await tryRemoteWorkerCrawl(validated.url.toString(), MAX_PAGES);
  if (remoteResult && Array.isArray(remoteResult.pages) && remoteResult.pages.length > 0) {
    const aggregated = aggregateCrawlSignals(
      remoteResult.pages,
      remoteResult.origin || validated.url.origin,
      remoteResult.rootUrl || validated.url.toString(),
      remoteResult.discoveredUrls?.length ? remoteResult.discoveredUrls : remoteResult.pages.map(p => p.url),
      remoteResult.primaryColorHint
    );
    return {
      ...aggregated,
      socialLinks: { ...remoteResult.socialLinks, ...aggregated.socialLinks },
      givingUrls: Array.from(new Set([...(remoteResult.givingUrls || []), ...aggregated.givingUrls])),
      podcastLinks: aggregated.podcastLinks || remoteResult.podcastLinks,
      livestreamUrls: aggregated.livestreamUrls || remoteResult.livestreamUrls,
      embeddedYoutubeIds: aggregated.embeddedYoutubeIds || remoteResult.embeddedYoutubeIds,
      customEmbeds: aggregated.customEmbeds || remoteResult.customEmbeds,
    };
  }

  const homeResp = await safeFetchText(validated.url.toString());
  const homeUrl = new URL(homeResp.finalUrl);
  const origin = homeUrl.origin;

  const parsedHome = parseHtmlPage(homeResp.body, homeResp.finalUrl);
  const pages: CrawledPage[] = [parsedHome.page];
  const visited = new Set<string>([homeUrl.pathname.replace(/\/$/, '') || '/']);

  const candidateMap = new Map<string, { url: string; score: number }>();

  const registerCandidate = (absHref: string, anchorText = '') => {
    try {
      const u = new URL(absHref);
      if (u.origin !== origin) return;
      const cleanPath = u.pathname.replace(/\/$/, '') || '/';
      if (visited.has(cleanPath)) return;
      const score = scoreCandidatePath(cleanPath, anchorText);
      if (score < 0) return;
      const cleanUrl = `${origin}${cleanPath}`;
      const prev = candidateMap.get(cleanPath);
      if (!prev || score > prev.score) {
        candidateMap.set(cleanPath, { url: cleanUrl, score });
      }
    } catch {
      // ignore invalid
    }
  };

  // Discover links from home page
  for (const link of parsedHome.page.links) {
    registerCandidate(link.href, link.text);
  }

  // Try sitemap.xml discovery (non-fatal)
  try {
    const smResp = await safeFetchText(`${origin}/sitemap.xml`, 5000, 500_000);
    if (smResp.status === 200 && smResp.body.includes('<loc>')) {
      const locRe = /<loc>([^<]+)<\/loc>/gi;
      let m: RegExpExecArray | null;
      while ((m = locRe.exec(smResp.body)) !== null) {
        registerCandidate(m[1].trim(), 'sitemap');
      }
    }
  } catch {
    // Sitemap is optional
  }

  const prioritized = Array.from(candidateMap.values())
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_PAGES - 1);

  const discoveredUrls = [homeResp.finalUrl, ...prioritized.map(c => c.url)];
  if (onProgress) {
    await onProgress(`Found ${discoveredUrls.length} church pages to scan...`, discoveredUrls);
  }

  // Crawl prioritized pages in small batches of 3 for speed and courtesy
  for (let i = 0; i < prioritized.length; i += 3) {
    const batch = prioritized.slice(i, i + 3);
    const settled = await Promise.allSettled(
      batch.map(async item => {
        const resp = await safeFetchText(item.url);
        if (resp.status >= 200 && resp.status < 300 && resp.contentType.includes('html')) {
          return parseHtmlPage(resp.body, resp.finalUrl).page;
        }
        return null;
      })
    );
    for (const r of settled) {
      if (r.status === 'fulfilled' && r.value) {
        pages.push(r.value);
      }
    }
    if (onProgress) {
      await onProgress(`Scanned ${pages.length} of ${discoveredUrls.length} pages...`, discoveredUrls);
    }
  }

  return aggregateCrawlSignals(
    pages,
    origin,
    homeResp.finalUrl,
    discoveredUrls,
    parsedHome.primaryColorHint
  );
}
