/**
 * Downloads discovered external website images safely (with SSRF checks & MIME/size limits),
 * optionally optimizes them to WebP via sharp when available, uploads them into the church's
 * Firebase Storage namespace (`tenants/{churchId}/site-media/imported/`), and registers them
 * in Firestore `tenantFiles` so they appear in the church's File Manager and Website Studio.
 */
import crypto from 'crypto';
import { getDb, getStorage } from './firebase';
import { assertPublicDns } from './siteCrawler';
import { validateExternalCrawlUrl } from '../shared/siteValidation';

const MAX_IMAGE_BYTES = 8 * 1024 * 1024; // 8 MB
const IMAGE_TIMEOUT_MS = 10_000;
const MAX_IMPORTED_IMAGES = 28;

const ALLOWED_MIME_MAP: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/avif': 'avif',
  'image/svg+xml': 'svg',
};

let sharpLoaderPromise: Promise<any> | null = null;
async function tryLoadSharp(): Promise<any> {
  if (!sharpLoaderPromise) {
    sharpLoaderPromise = import(/* @vite-ignore */ 'sharp' as string)
      .then((m: any) => m.default || m)
      .catch(() => null);
  }
  return sharpLoaderPromise;
}

export interface ImportedMediaResult {
  sourceUrl: string;
  hostedUrl: string;
  gcsPath: string;
  contentType: string;
  sizeBytes: number;
}

async function fetchImageBufferSafely(sourceUrl: string): Promise<{ buffer: Buffer; contentType: string } | null> {
  const validated = validateExternalCrawlUrl(sourceUrl);
  if (!validated.ok) return null;
  await assertPublicDns(validated.url.hostname);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), IMAGE_TIMEOUT_MS);
  try {
    const resp = await fetch(validated.url.toString(), {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': 'BarnabasSiteScanner/1.0 (+https://barnabassoftware.com)',
        Accept: 'image/webp,image/avif,image/png,image/jpeg,image/*,*/*;q=0.5',
      },
    });
    if (!resp.ok) return null;

    // Re-verify final redirected URL is public
    if (resp.url && resp.url !== validated.url.toString()) {
      const finalCheck = validateExternalCrawlUrl(resp.url);
      if (!finalCheck.ok) return null;
      await assertPublicDns(finalCheck.url.hostname);
    }

    const rawMime = (resp.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!ALLOWED_MIME_MAP[rawMime]) return null;

    const arrayBuf = await resp.arrayBuffer();
    if (arrayBuf.byteLength < 600 || arrayBuf.byteLength > MAX_IMAGE_BYTES) {
      // Skip tiny 1x1 tracking pixels or oversized binaries
      return null;
    }

    return { buffer: Buffer.from(arrayBuf), contentType: rawMime };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function importSingleSiteImage(
  churchId: string,
  sourceUrl: string,
  category: 'logo' | 'hero' | 'gallery'
): Promise<ImportedMediaResult | null> {
  const downloaded = await fetchImageBufferSafely(sourceUrl);
  if (!downloaded) return null;

  let finalBuffer = downloaded.buffer;
  let finalMime = downloaded.contentType;
  let ext = ALLOWED_MIME_MAP[finalMime] || 'jpg';

  // Convert raster images to optimized WebP (<=1600px) when sharp is installed
  if (finalMime !== 'image/svg+xml' && finalMime !== 'image/gif') {
    const sharp = await tryLoadSharp();
    if (sharp) {
      try {
        const maxWidth = category === 'logo' ? 800 : 1600;
        finalBuffer = await sharp(downloaded.buffer)
          .rotate()
          .resize({ width: maxWidth, withoutEnlargement: true })
          .webp({ quality: 82 })
          .toBuffer();
        finalMime = 'image/webp';
        ext = 'webp';
      } catch {
        // Keep validated original buffer if sharp cannot decode
      }
    }
  }

  const hash = crypto.createHash('sha1').update(sourceUrl).digest('hex').slice(0, 14);
  const gcsPath = `tenants/${churchId}/site-media/imported/${category}-${hash}.${ext}`;
  const downloadToken = crypto.randomUUID();

  try {
    const bucket = getStorage().bucket();
    const file = bucket.file(gcsPath);
    await file.save(finalBuffer, {
      contentType: finalMime,
      resumable: false,
      metadata: {
        cacheControl: 'public, max-age=31536000, immutable',
        metadata: {
          firebaseStorageDownloadTokens: downloadToken,
          churchId,
          importedFromUrl: sourceUrl,
        },
      },
    });

    const hostedUrl = `https://firebasestorage.googleapis.com/v0/b/${bucket.name}/o/${encodeURIComponent(
      gcsPath
    )}?alt=media&token=${downloadToken}`;

    // Best-effort registration in tenantFiles so it appears in the church's File Manager & Website Studio
    try {
      const db = getDb();
      const fileId = `site_imp_${hash}`;
      await db.collection('tenantFiles').doc(fileId).set(
        {
          id: fileId,
          churchId,
          uploaderUid: 'system_site_scanner',
          originalName: `${category}-${hash}.${ext}`,
          folder: 'Website Imports',
          publicUrl: hostedUrl,
          thumbnailUrl: hostedUrl,
          gcsPath,
          mimeType: finalMime,
          sizeBytes: finalBuffer.byteLength,
          tags: ['website-import', category],
          approvalStatus: 'approved',
          uploadSource: 'team',
          createdAt: Date.now(),
        },
        { merge: true }
      );
    } catch {
      // Non-fatal
    }

    return {
      sourceUrl,
      hostedUrl,
      gcsPath,
      contentType: finalMime,
      sizeBytes: finalBuffer.byteLength,
    };
  } catch (err: any) {
    console.warn(`[SiteMediaImporter] Failed uploading ${sourceUrl}:`, err?.message || err);
    return null;
  }
}

/**
 * Re-hosts up to MAX_IMPORTED_IMAGES discovered URLs in parallel batches of 4,
 * returning a map of `sourceUrl -> hostedFirebaseStorageUrl`.
 */
export async function importDiscoveredMedia(
  churchId: string,
  candidates: Array<{ url: string; category: 'logo' | 'hero' | 'gallery' }>
): Promise<Map<string, string>> {
  const unique: Array<{ url: string; category: 'logo' | 'hero' | 'gallery' }> = [];
  const seen = new Set<string>();
  for (const c of candidates) {
    if (!c.url || seen.has(c.url)) continue;
    seen.add(c.url);
    unique.push(c);
    if (unique.length >= MAX_IMPORTED_IMAGES) break;
  }

  const hostedMap = new Map<string, string>();
  for (let i = 0; i < unique.length; i += 4) {
    const batch = unique.slice(i, i + 4);
    const settled = await Promise.allSettled(
      batch.map(item => importSingleSiteImage(churchId, item.url, item.category))
    );
    for (const r of settled) {
      if (r.status === 'fulfilled' && r.value) {
        hostedMap.set(r.value.sourceUrl, r.value.hostedUrl);
      }
    }
  }

  return hostedMap;
}
