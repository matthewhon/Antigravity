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
import { isPrivateOrReservedIp, validateExternalCrawlUrl } from '../shared/siteValidation';

export interface CrawledPage {
  url: string;
  path: string;
  title: string;
  metaDescription: string;
  headings: string[];
  text: string;
  images: Array<{ url: string; alt: string; context: 'logo' | 'hero' | 'content' }>;
  links: Array<{ href: string; text: string }>;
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
  /ministr|kid|child|youth|student|teen|single|men|women|outreach|music|worship/i,
  /group|class|bible|small-?group|connect-?group|sunday-?school/i,
  /sermon|watch|message|media|live|podcast/i,
  /event|calendar|upcoming/i,
  /contact|location|direction/i,
  /give|giving|donat|generos/i,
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

function parseHtmlPage(html: string, pageUrl: string): {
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

  // Extract headings
  const headings: string[] = [];
  const headingRe = /<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/gi;
  let hm: RegExpExecArray | null;
  while ((hm = headingRe.exec(html)) !== null && headings.length < 30) {
    const txt = stripTagsToText(hm[1]).replace(/\s+/g, ' ').trim();
    if (txt && txt.length <= 180) headings.push(txt);
  }

  // Extract links
  const links: Array<{ href: string; text: string }> = [];
  const seenLinks = new Set<string>();
  const linkRe = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  let lm: RegExpExecArray | null;
  while ((lm = linkRe.exec(html)) !== null && links.length < 250) {
    const rawHref = extractAttr(lm[1], 'href');
    const abs = resolveAbsUrl(rawHref, pageUrl);
    if (!abs || seenLinks.has(abs)) continue;
    seenLinks.add(abs);
    const txt = stripTagsToText(lm[2]).replace(/\s+/g, ' ').trim().slice(0, 100);
    links.push({ href: abs, text: txt });
  }

  // Extract images from <img>, <video poster>, and inline CSS background-image
  const images: CrawledPage['images'] = [];
  const seenImgs = new Set<string>();
  const addImg = (rawSrc: string, alt: string, context: 'logo' | 'hero' | 'content') => {
    const abs = resolveAbsUrl(rawSrc, pageUrl);
    if (!abs || seenImgs.has(abs)) return;
    if (/pixel|spacer|1x1|doubleclick|facebook\.com\/tr|google-analytics|gravatar/i.test(abs)) return;
    seenImgs.add(abs);
    images.push({ url: abs, alt, context });
  };

  const imgRe = /<img\b[^>]*>/gi;
  let im: RegExpExecArray | null;
  while ((im = imgRe.exec(html)) !== null && images.length < 80) {
    const tag = im[0];
    const src =
      extractAttr(tag, 'src') ||
      extractAttr(tag, 'data-src') ||
      extractAttr(tag, 'data-lazy-src') ||
      (extractAttr(tag, 'srcset').split(',')[0] || '').trim().split(' ')[0];
    const alt = extractAttr(tag, 'alt');
    const cls = `${extractAttr(tag, 'class')} ${extractAttr(tag, 'id')} ${alt} ${src}`.toLowerCase();
    const isLogo = /logo|brand|shield|emblem/i.test(cls);
    const isHero = !isLogo && /hero|banner|cover|header|slider|slide/i.test(cls);
    if (src) addImg(src, alt, isLogo ? 'logo' : isHero ? 'hero' : 'content');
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

  if (ogImage) addImg(ogImage, title, 'hero');

  const text = stripTagsToText(html).slice(0, 18_000);

  return {
    page: {
      url: pageUrl,
      path: parsedUrl.pathname || '/',
      title,
      metaDescription,
      headings,
      text,
      images,
      links,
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
  sourceUrl: string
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
        body: JSON.stringify({ url: sourceUrl, maxPages: MAX_PAGES }),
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

export async function crawlChurchWebsite(
  rawUrl: string,
  onProgress?: (msg: string, discoveredUrls: string[]) => Promise<void> | void
): Promise<SiteCrawlResult> {
  const validated = validateExternalCrawlUrl(rawUrl);
  if (!validated.ok || !validated.url) throw new Error(validated.error || 'Invalid URL');

  // Prefer isolated Playwright worker when deployed in production
  const remoteResult = await tryRemoteWorkerCrawl(validated.url.toString());
  if (remoteResult) return remoteResult;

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

  // Aggregate social links, giving portals, logos, hero & gallery candidates across all pages
  const socialLinks: SiteCrawlResult['socialLinks'] = {};
  const givingSet = new Set<string>();
  const logoCandidates: string[] = [];
  const heroCandidates: string[] = [];
  const galleryCandidates: string[] = [];
  const seenImg = new Set<string>();

  for (const page of pages) {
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
      } else if (!socialLinks.podcast && /(podcasts\.apple\.com|open\.spotify\.com\/show)/i.test(h)) {
        socialLinks.podcast = h;
      }
      if (
        /(churchcenter\.com\/giving|tithe\.ly|pushpay\.com|subsplash\.com\/.*give|easytithe\.com|secure\.anedot|givebutter|breezechms\.com\/give)/i.test(h) ||
        (/give|donate/i.test(link.text) && !h.startsWith(origin))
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

  return {
    origin,
    rootUrl: homeResp.finalUrl,
    pages,
    discoveredUrls,
    socialLinks,
    givingUrls: Array.from(givingSet),
    logoCandidates: logoCandidates.slice(0, 6),
    heroCandidates: heroCandidates.slice(0, 10),
    galleryCandidates: galleryCandidates.slice(0, 30),
    primaryColorHint: parsedHome.primaryColorHint,
    combinedRawText,
  };
}
