/**
 * Isolated Playwright Chromium Crawler Worker (`site-scanner-worker`).
 *
 * Isolates memory-intensive headless browser rendering (GoHighLevel, Wix, Squarespace,
 * Subsplash church websites) from both `pastoral-care-for-pco` and `church-sites`.
 * Enforces strict SSRF DNS checks, request interception inside Chromium, per-page timeouts,
 * and shared-secret authentication (`X-Scanner-Secret`).
 */
import crypto from 'crypto';
import dns from 'dns/promises';
import express, { Request, Response } from 'express';
import { chromium } from 'playwright-core';

const PORT = Number(process.env.PORT) || 8080;
const WORKER_SECRET = process.env.SITE_SCANNER_WORKER_SECRET?.trim() || '';
const PAGE_TIMEOUT_MS = 12_000;
const MAX_PAGES_HARD_CAP = 15;

const HIGH_SIGNAL = [
  /visit|new-?here|plan|sunday|welcome|connect/i,
  /about|belief|faith|doctrine|story|mission|vision/i,
  /staff|team|leader|pastor|elder/i,
  /ministr|kid|child|youth|student|teen|single|outreach|preschool|school/i,
  /group|class|bible|small-?group/i,
  /sermon|watch|message|media|live|stream|podcast|audio|playlist|series|shorts/i,
  /event|calendar|upcoming|registrat|camp|vbs/i,
  /prayer|pray|care|bulletin|notes|study-?guide/i,
  /next-?step|serve|volunteer|baptism|growth-?track|gifts|form|sign-?up/i,
  /photo|gallery|album/i,
  /contact|location|direction/i,
  /give|giving|donat|generos|pledge|campaign/i,
];

function isPrivateIp(ip: string): boolean {
  const clean = ip.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!clean) return true;
  if (clean.includes(':')) {
    return clean === '::' || clean === '::1' || clean.startsWith('fe80:') || clean.startsWith('fc') || clean.startsWith('fd');
  }
  const parts = clean.split('.').map(Number);
  if (parts.length !== 4 || parts.some(n => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b] = parts;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127) ||
    a >= 224
  );
}

async function assertSafePublicUrl(raw: string): Promise<URL> {
  const u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('Only http/https allowed');
  const host = u.hostname.toLowerCase();
  if (!host.includes('.') || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new Error('Private hostname blocked');
  }
  const records = await dns.lookup(host, { all: true });
  if (!records.length || records.some(r => isPrivateIp(r.address))) {
    throw new Error(`DNS resolved to private IP for ${host}`);
  }
  return u;
}

function scorePath(pathname: string, text: string): number {
  if (/\.(pdf|jpg|png|webp|mp4|zip|css|js)$/i.test(pathname)) return -100;
  if (/\/(wp-admin|login|cart|privacy|terms)/i.test(pathname)) return -100;
  let score = 10;
  const hay = `${pathname} ${text}`;
  HIGH_SIGNAL.forEach((re, i) => {
    if (re.test(hay)) score += 30 - i;
  });
  return score - pathname.split('/').filter(Boolean).length * 4;
}

const app = express();
app.use(express.json({ limit: '1mb' }));

app.get('/healthz', (_req: Request, res: Response) => {
  res.json({ ok: true, service: 'site-scanner-worker' });
});

app.post('/crawl', async (req: Request, res: Response) => {
  // Fail-closed shared secret verification in production
  if (!WORKER_SECRET) {
    return res.status(503).json({ error: 'Worker secret is not configured' });
  }
  const provided = String(req.headers['x-scanner-secret'] || '');
  const valid =
    provided.length === WORKER_SECRET.length &&
    crypto.timingSafeEqual(Buffer.from(provided), Buffer.from(WORKER_SECRET));
  if (!valid) return res.status(401).json({ error: 'Unauthorized worker call' });

  const rawUrl = String(req.body?.url || '').trim();
  const maxPages = Math.min(MAX_PAGES_HARD_CAP, Math.max(1, Number(req.body?.maxPages || 12)));

  let rootUrl: URL;
  try {
    rootUrl = await assertSafePublicUrl(rawUrl);
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'Invalid URL' });
  }

  const browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
  });

  try {
    const context = await browser.newContext({
      userAgent: 'BarnabasSiteScanner/1.0 (+https://barnabassoftware.com)',
      viewport: { width: 1440, height: 900 },
    });

    // Block media/fonts and private IPs inside Playwright to keep crawls fast and SSRF-safe
    await context.route('**/*', async route => {
      const reqUrl = route.request().url();
      const resourceType = route.request().resourceType();
      if (resourceType === 'media' || resourceType === 'font') {
        return route.abort();
      }
      try {
        const parsed = new URL(reqUrl);
        if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
          const h = parsed.hostname.toLowerCase();
          if (h === 'localhost' || h === '169.254.169.254' || h.endsWith('.internal')) {
            return route.abort();
          }
        }
      } catch {
        return route.abort();
      }
      return route.continue();
    });

    const crawlSinglePage = async (targetUrl: string) => {
      const page = await context.newPage();
      try {
        await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: PAGE_TIMEOUT_MS });
        await page.waitForLoadState('networkidle', { timeout: 4500 }).catch(() => {});
        const finalUrl = page.url();
        const extracted = await page.evaluate(() => {
          const title = document.title || '';
          const metaDesc =
            document.querySelector('meta[name="description"]')?.getAttribute('content') ||
            document.querySelector('meta[property="og:description"]')?.getAttribute('content') ||
            '';
          const ogImage = document.querySelector('meta[property="og:image"]')?.getAttribute('content') || '';
          const themeColor = document.querySelector('meta[name="theme-color"]')?.getAttribute('content') || '';
          const primaryColorHint = /^#[0-9a-f]{6}$/i.test(themeColor.trim()) ? themeColor.trim() : undefined;
          const isInsideChrome = (el: Element): boolean => {
            if (el.closest('nav, footer')) return true;
            const hdr = el.closest('header');
            return Boolean(hdr && hdr.querySelector('nav'));
          };

          const mainHeadings = Array.from(document.querySelectorAll('h1,h2,h3,h4'))
            .filter(el => !isInsideChrome(el))
            .map(el => (el.textContent || '').replace(/\s+/g, ' ').trim())
            .filter(t => t.length > 0 && t.length <= 180)
            .slice(0, 30);
          const headings =
            mainHeadings.length > 0
              ? mainHeadings
              : Array.from(document.querySelectorAll('h1,h2,h3,h4'))
                  .map(el => (el.textContent || '').replace(/\s+/g, ' ').trim())
                  .filter(t => t.length > 0 && t.length <= 180)
                  .slice(0, 30);

          const isRawUrl = (txt: string) => !txt || /^https?:\/\//i.test(txt) || /^www\./i.test(txt);
          const inferBadgeLabel = (href: string): string => {
            const lower = href.toLowerCase();
            if (/apps\.apple\.com|itunes\.apple\.com/.test(lower)) return 'Download on the App Store';
            if (/play\.google\.com\/store\/apps/.test(lower)) return 'Get it on Google Play';
            return '';
          };
          const linksByHref = new Map<string, { href: string; text: string; inChrome?: boolean }>();
          document.querySelectorAll('a[href]').forEach(a => {
            const href = (a as HTMLAnchorElement).href;
            if (!href || !href.startsWith('http')) return;
            const rawText =
              (a.textContent || '').replace(/\s+/g, ' ').trim() ||
              (a.querySelector('img[alt]')?.getAttribute('alt') || '').trim() ||
              (a.getAttribute('aria-label') || '').trim() ||
              (a.getAttribute('title') || '').trim();
            const label = !isRawUrl(rawText) ? rawText.slice(0, 100) : inferBadgeLabel(href);
            const inChrome = isInsideChrome(a);
            const existing = linksByHref.get(href);
            if (!existing) {
              linksByHref.set(href, { href, text: label, ...(inChrome ? { inChrome: true } : {}) });
            } else {
              if (isRawUrl(existing.text) && !isRawUrl(label)) existing.text = label;
              if (existing.inChrome && !inChrome) delete existing.inChrome;
            }
          });
          const links = Array.from(linksByHref.values()).slice(0, 200);

          const formCount = Array.from(document.querySelectorAll('form')).filter(form => {
            if (isInsideChrome(form)) return false;
            if ((form.getAttribute('role') || '').toLowerCase() === 'search') return false;
            return Boolean(
              form.querySelector(
                'textarea, select, input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="reset"]):not([type="search"])'
              )
            );
          }).length;

          const rssFeeds = Array.from(
            document.querySelectorAll('link[rel~="alternate"][type*="rss+xml"], link[rel~="alternate"][type*="atom+xml"]')
          )
            .map(el => ({
              href: (el as HTMLLinkElement).href,
              title: el.getAttribute('title') || 'RSS Feed',
            }))
            .filter(r => r.href && r.href.startsWith('http') && !/comments\/feed/i.test(r.href))
            .slice(0, 8);

          const iframes = Array.from(document.querySelectorAll('iframe[src]'))
            .map(el => ({
              src: (el as HTMLIFrameElement).src,
              title: (el.getAttribute('title') || '').slice(0, 100),
            }))
            .filter(
              f =>
                f.src.startsWith('http') &&
                !/googletagmanager|doubleclick|recaptcha|hcaptcha|turnstile/i.test(f.src)
            )
            .slice(0, 20);

          const images: Array<{
            url: string;
            alt: string;
            context: 'logo' | 'hero' | 'content';
            nearestHeading?: string;
            occurrences?: number;
            linkedHref?: string;
          }> = [];
          const byUrl = new Map<
            string,
            {
              url: string;
              alt: string;
              context: 'logo' | 'hero' | 'content';
              nearestHeading?: string;
              occurrences: number;
              linkedHref?: string;
            }
          >();
          const pushImg = (
            url: string,
            alt: string,
            ctx: 'logo' | 'hero' | 'content',
            nearestHeading?: string,
            linkedHref?: string
          ) => {
            if (!url || !url.startsWith('http')) return;
            const existing = byUrl.get(url);
            if (existing) {
              existing.occurrences += 1;
              if (!existing.alt && alt) existing.alt = alt;
              if (!existing.nearestHeading && nearestHeading) existing.nearestHeading = nearestHeading;
              if (!existing.linkedHref && linkedHref) existing.linkedHref = linkedHref;
              return;
            }
            const entry = {
              url,
              alt,
              context: ctx,
              occurrences: 1,
              ...(nearestHeading ? { nearestHeading } : {}),
              ...(linkedHref ? { linkedHref } : {}),
            };
            byUrl.set(url, entry);
            images.push(entry);
          };

          const allHeadingEls = Array.from(document.querySelectorAll('h1,h2,h3,h4'))
            .map(el => ({
              el,
              text: (el.textContent || '').replace(/\s+/g, ' ').trim(),
              rect: el.getBoundingClientRect(),
            }))
            .filter(h => h.text.length > 0 && h.text.length <= 180);

          const findNearestHeadingForImg = (img: Element): string | undefined => {
            // Strategy 1: Walk up to enclosing row/card container that holds exactly one heading
            let node: Element | null = img.parentElement;
            for (let depth = 0; depth < 6 && node && node !== document.body && node !== document.documentElement; depth++) {
              const hs = Array.from(node.querySelectorAll('h2,h3,h4'))
                .map(el => (el.textContent || '').replace(/\s+/g, ' ').trim())
                .filter(t => t.length > 0 && t.length <= 180);
              if (hs.length === 1) return hs[0];
              if (hs.length > 1) break;
              node = node.parentElement;
            }
            // Strategy 2: Closest h2/h3/h4 by vertical viewport center distance (handles split left/right rows)
            const rect = img.getBoundingClientRect();
            const imgMidY = rect.top + rect.height / 2;
            let bestText: string | undefined;
            let bestDist = Infinity;
            for (const h of allHeadingEls) {
              const tag = h.el.tagName.toLowerCase();
              if (tag === 'h1' && allHeadingEls.some(x => x.el.tagName.toLowerCase() !== 'h1')) continue;
              const hMidY = h.rect.top + h.rect.height / 2;
              const dist = Math.abs(imgMidY - hMidY);
              if (dist < bestDist && dist < 420) {
                bestDist = dist;
                bestText = h.text;
              }
            }
            return bestText;
          };

          document.querySelectorAll('img').forEach(img => {
            const src = img.currentSrc || img.src || img.getAttribute('data-src') || '';
            const alt = img.alt || '';
            const cls = `${img.className} ${img.id} ${alt} ${src}`.toLowerCase();
            const isLogo = /logo|brand|shield|emblem/i.test(cls);
            const rect = img.getBoundingClientRect();
            const isHero = !isLogo && (rect.top < 700 && rect.width >= 600);
            const ctx: 'logo' | 'hero' | 'content' = isLogo ? 'logo' : isHero ? 'hero' : 'content';
            const nearestHeading = isLogo ? undefined : findNearestHeadingForImg(img);
            const parentLink = img.closest('a[href]') as HTMLAnchorElement | null;
            const linkedHref = parentLink?.href && parentLink.href.startsWith('http') ? parentLink.href : undefined;
            pushImg(src, alt, ctx, nearestHeading, linkedHref);
          });
          document.querySelectorAll('video[poster]').forEach(v => {
            pushImg((v as HTMLVideoElement).poster, 'Hero video poster', 'hero');
          });
          if (ogImage) pushImg(ogImage, title, 'hero');

          const text = (document.body?.innerText || '').replace(/\n{3,}/g, '\n\n').trim().slice(0, 18_000);
          let mainText: string | undefined;
          const mainEl = document.querySelector('main, [role="main"], article') as HTMLElement | null;
          if (mainEl) {
            const mText = (mainEl.innerText || '').replace(/\n{3,}/g, '\n\n').trim().slice(0, 18_000);
            if (mText.length >= 20) mainText = mText;
          } else if (document.body) {
            const chromeEls = Array.from(document.querySelectorAll('nav, footer, header')).filter(
              el => el.tagName !== 'HEADER' || Boolean(el.querySelector('nav'))
            );
            if (chromeEls.length > 0) {
              const prevDisplay = chromeEls.map(el => (el as HTMLElement).style.display);
              chromeEls.forEach(el => {
                (el as HTMLElement).style.display = 'none';
              });
              const stripped = (document.body.innerText || '').replace(/\n{3,}/g, '\n\n').trim().slice(0, 18_000);
              chromeEls.forEach((el, idx) => {
                (el as HTMLElement).style.display = prevDisplay[idx];
              });
              if (stripped.length >= 20 && stripped.length < text.length * 0.95) {
                mainText = stripped;
              }
            }
          }
          return {
            title,
            metaDescription: metaDesc,
            headings,
            text,
            ...(mainText ? { mainText } : {}),
            formCount,
            images,
            links,
            iframes,
            rssFeeds,
            primaryColorHint,
          };
        });

        const { primaryColorHint: pageColorHint, ...pageRest } = extracted;
        return {
          url: finalUrl,
          path: new URL(finalUrl).pathname || '/',
          ...pageRest,
          primaryColorHint: pageColorHint,
        };
      } finally {
        await page.close();
      }
    };

    const homePage = await crawlSinglePage(rootUrl.toString());
    const origin = new URL(homePage.url).origin;
    const pages = [homePage];
    const visited = new Set<string>([homePage.path.replace(/\/$/, '') || '/']);

    const candidates = new Map<string, { url: string; score: number }>();
    for (const l of homePage.links) {
      try {
        const u = new URL(l.href);
        if (u.origin !== origin) continue;
        const p = u.pathname.replace(/\/$/, '') || '/';
        if (visited.has(p)) continue;
        const score = scorePath(p, l.text);
        if (score < 0) continue;
        const prev = candidates.get(p);
        if (!prev || score > prev.score) candidates.set(p, { url: `${origin}${p}`, score });
      } catch {
        // ignore
      }
    }

    const targets = Array.from(candidates.values())
      .sort((a, b) => b.score - a.score)
      .slice(0, maxPages - 1);

    for (const target of targets) {
      try {
        const p = await crawlSinglePage(target.url);
        pages.push(p);
      } catch {
        // Continue crawling remaining pages
      }
    }

    const socialLinks: Record<string, string> = {};
    const givingSet = new Set<string>();
    const podcastLinks: { rssFeedUrl?: string; applePodcastsUrl?: string; spotifyUrl?: string } = {};
    const livestreamSet = new Set<string>();
    const embeddedYtSet = new Set<string>();
    const customEmbeds: Array<{ pagePath: string; label: string; src: string }> = [];
    const seenEmbedSrc = new Set<string>();
    const logoCandidates: string[] = [];
    const heroCandidates: string[] = [];
    const galleryCandidates: string[] = [];
    const seenImg = new Set<string>();

    const podcastRssRe =
      /(anchor\.fm\/s\/.*\/rss|feeds\.buzzsprout\.com|feeds\.transistor\.fm|feed\.podbean\.com|feeds\.captivate\.fm|feeds\.simplecast\.com|libsyn\.com\/rss|subsplash\.com\/.*\/rss|feedburner\.com|\/feed\/podcast|podcast.*\.xml$|rss\.xml$)/i;
    const liveRe =
      /(online\.church|live\.church|boxcast\.tv|restream\.io|resi\.io|churchstreaming\.tv|vimeo\.com\/event|youtube\.com\/(?:@[^/]+\/live|channel\/[^/]+\/live|live\/)|subsplash\.com\/.*live|facebook\.com\/.*\/live)/i;
    const givingRe =
      /(churchcenter\.com\/giving|tithe\.ly|pushpay\.com|subsplash\.com\/.*give|easytithe\.com|secure\.anedot|givebutter|breezechms\.com\/give|kindrid\.com|vancopayments|shelbygiving|mogiv\.com|faithstreet|paypal\.com\/donate)/i;
    const ytIdRe = /(?:v=|youtu\.be\/|\/embed\/|\/shorts\/|\/live\/)([A-Za-z0-9_-]{11})/;

    for (const p of pages) {
      for (const rss of p.rssFeeds || []) {
        if (!podcastLinks.rssFeedUrl && (/podcast|sermon|audio|media/i.test(`${rss.title} ${rss.href}`) || podcastRssRe.test(rss.href))) {
          podcastLinks.rssFeedUrl = rss.href;
        }
      }
      for (const iframe of p.iframes || []) {
        const ytM = /youtube|youtu\.be/i.test(iframe.src) ? iframe.src.match(ytIdRe) : null;
        if (ytM) {
          embeddedYtSet.add(ytM[1]);
          continue;
        }
        if (liveRe.test(iframe.src)) {
          livestreamSet.add(iframe.src);
          continue;
        }
        if (!/(google\.com\/maps|maps\.google\.com)/i.test(iframe.src) && !seenEmbedSrc.has(iframe.src) && customEmbeds.length < 8) {
          seenEmbedSrc.add(iframe.src);
          customEmbeds.push({
            pagePath: p.path || '/',
            label: iframe.title || 'Embedded Widget',
            src: iframe.src,
          });
        }
      }
      for (const l of p.links) {
        if (!socialLinks.youtube && /youtube\.com\/(@|channel\/|c\/|user\/)/i.test(l.href)) socialLinks.youtube = l.href;
        if (!socialLinks.facebook && /facebook\.com\/(?!sharer|share\.php)/i.test(l.href)) socialLinks.facebook = l.href;
        if (!socialLinks.instagram && /instagram\.com\//i.test(l.href)) socialLinks.instagram = l.href;
        if (!socialLinks.tiktok && /tiktok\.com\/@/i.test(l.href)) socialLinks.tiktok = l.href;
        if (!podcastLinks.applePodcastsUrl && /podcasts\.apple\.com/i.test(l.href)) podcastLinks.applePodcastsUrl = l.href;
        if (!podcastLinks.spotifyUrl && /open\.spotify\.com\/show/i.test(l.href)) podcastLinks.spotifyUrl = l.href;
        if (!podcastLinks.rssFeedUrl && podcastRssRe.test(l.href)) podcastLinks.rssFeedUrl = l.href;
        const bestPodcastUrl = podcastLinks.rssFeedUrl || podcastLinks.applePodcastsUrl || podcastLinks.spotifyUrl;
        if (!socialLinks.podcast && bestPodcastUrl) {
          socialLinks.podcast = bestPodcastUrl;
        }
        if (liveRe.test(l.href) || (/watch\s*live|livestream/i.test(l.text) && !l.href.startsWith(origin))) {
          livestreamSet.add(l.href);
        }
        if (givingRe.test(l.href) || (/give|donate|generos/i.test(l.text) && !l.href.startsWith(origin))) {
          givingSet.add(l.href);
        }
      }
      for (const img of p.images) {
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

    return res.json({
      origin,
      rootUrl: homePage.url,
      pages: pages.map(({ primaryColorHint: _c, ...rest }) => rest),
      discoveredUrls: pages.map(p => p.url),
      socialLinks,
      givingUrls: Array.from(givingSet),
      ...(hasPodcast ? { podcastLinks } : {}),
      ...(livestreamSet.size > 0 ? { livestreamUrls: Array.from(livestreamSet).slice(0, 4) } : {}),
      ...(embeddedYtSet.size > 0 ? { embeddedYoutubeIds: Array.from(embeddedYtSet).slice(0, 6) } : {}),
      ...(customEmbeds.length > 0 ? { customEmbeds } : {}),
      logoCandidates: logoCandidates.slice(0, 6),
      heroCandidates: heroCandidates.slice(0, 10),
      galleryCandidates: galleryCandidates.slice(0, 30),
      ...(homePage.primaryColorHint ? { primaryColorHint: homePage.primaryColorHint } : {}),
      combinedRawText,
    });
  } catch (err: any) {
    console.error('[site-scanner-worker] Crawl error:', err?.message || err);
    return res.status(500).json({ error: err?.message || 'Playwright crawl failed' });
  } finally {
    await browser.close();
  }
});

app.listen(PORT, () => {
  console.log(`[site-scanner-worker] Playwright crawler worker listening on port ${PORT}`);
});
