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
  /about|belief|faith|doctrine|story|mission/i,
  /staff|team|leader|pastor/i,
  /ministr|kid|child|youth|student|single|outreach/i,
  /group|class|bible|small-?group/i,
  /sermon|watch|message|live/i,
  /event|calendar|upcoming/i,
  /contact|location/i,
  /give|giving|donat/i,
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
          const headings = Array.from(document.querySelectorAll('h1,h2,h3'))
            .map(el => (el.textContent || '').replace(/\s+/g, ' ').trim())
            .filter(Boolean)
            .slice(0, 30);
          const links = Array.from(document.querySelectorAll('a[href]'))
            .map(a => ({
              href: (a as HTMLAnchorElement).href,
              text: (a.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 100),
            }))
            .filter(l => l.href.startsWith('http'))
            .slice(0, 200);

          const images: Array<{ url: string; alt: string; context: 'logo' | 'hero' | 'content' }> = [];
          const seen = new Set<string>();
          const pushImg = (url: string, alt: string, ctx: 'logo' | 'hero' | 'content') => {
            if (!url || !url.startsWith('http') || seen.has(url)) return;
            seen.add(url);
            images.push({ url, alt, context: ctx });
          };

          document.querySelectorAll('img').forEach(img => {
            const src = img.currentSrc || img.src || img.getAttribute('data-src') || '';
            const alt = img.alt || '';
            const cls = `${img.className} ${img.id} ${alt} ${src}`.toLowerCase();
            const isLogo = /logo|brand|shield|emblem/i.test(cls);
            const rect = img.getBoundingClientRect();
            const isHero = !isLogo && (rect.top < 700 && rect.width >= 600);
            pushImg(src, alt, isLogo ? 'logo' : isHero ? 'hero' : 'content');
          });
          document.querySelectorAll('video[poster]').forEach(v => {
            pushImg((v as HTMLVideoElement).poster, 'Hero video poster', 'hero');
          });
          if (ogImage) pushImg(ogImage, title, 'hero');

          const text = (document.body?.innerText || '').replace(/\n{3,}/g, '\n\n').trim().slice(0, 18_000);
          return { title, metaDescription: metaDesc, headings, text, images, links };
        });

        return {
          url: finalUrl,
          path: new URL(finalUrl).pathname || '/',
          ...extracted,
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
    const logoCandidates: string[] = [];
    const heroCandidates: string[] = [];
    const galleryCandidates: string[] = [];
    const seenImg = new Set<string>();

    for (const p of pages) {
      for (const l of p.links) {
        if (!socialLinks.youtube && /youtube\.com\/(@|channel\/|c\/|user\/)/i.test(l.href)) socialLinks.youtube = l.href;
        if (!socialLinks.facebook && /facebook\.com\/(?!sharer)/i.test(l.href)) socialLinks.facebook = l.href;
        if (!socialLinks.instagram && /instagram\.com\//i.test(l.href)) socialLinks.instagram = l.href;
        if (/(churchcenter\.com\/giving|tithe\.ly|pushpay\.com|subsplash\.com\/.*give|easytithe)/i.test(l.href)) {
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

    return res.json({
      origin,
      rootUrl: homePage.url,
      pages,
      discoveredUrls: pages.map(p => p.url),
      socialLinks,
      givingUrls: Array.from(givingSet),
      logoCandidates: logoCandidates.slice(0, 6),
      heroCandidates: heroCandidates.slice(0, 10),
      galleryCandidates: galleryCandidates.slice(0, 30),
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
