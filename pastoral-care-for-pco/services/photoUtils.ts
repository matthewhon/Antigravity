import QRCode from 'qrcode';

/**
 * Returns YYYY-MM-DD in local time for a Date, timestamp, or YYYY-MM-DD string.
 */
export function toDateKey(input?: string | number | Date): string {
  if (typeof input === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input)) {
    return input;
  }
  const d = input ? new Date(input) : new Date();
  if (Number.isNaN(d.getTime())) {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  }
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * Computes the Sunday (YYYY-MM-DD) starting the calendar week (Sunday–Saturday)
 * for any given date. All files and albums within the same calendar week share
 * this key so teams can pull them up by weekend/week.
 */
export function getCalendarWeekKey(input?: string | number | Date): string {
  const dateKey = toDateKey(input);
  const [y, m, day] = dateKey.split('-').map(Number);
  const d = new Date(y, m - 1, day);
  const dayOfWeek = d.getDay(); // 0 = Sunday, 6 = Saturday
  d.setDate(d.getDate() - dayOfWeek);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * Formats a calendar week key (Sunday YYYY-MM-DD) as a friendly label,
 * e.g. "Week of Dec 6, 2026" and range "Dec 6 – Dec 12".
 */
export function formatCalendarWeekLabel(weekKey: string): { title: string; range: string; monthKey: string } {
  const [y, m, day] = weekKey.split('-').map(Number);
  const start = new Date(y, m - 1, day);
  const end = new Date(y, m - 1, day + 6);

  const monthFmt = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  const shortFmt = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });

  return {
    title: `Week of ${monthFmt.format(start)}`,
    range: `${shortFmt.format(start)} – ${shortFmt.format(end)}`,
    monthKey: `${y}-${String(m).padStart(2, '0')}`,
  };
}

/**
 * Generates a cryptographically strong URL-safe share token.
 */
export function generateShareToken(byteLength = 16): string {
  const bytes = new Uint8Array(byteLength);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < byteLength; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

const IMAGE_EXT_REGEX = /\.(jpe?g|png|gif|webp|heic|heif|avif|bmp)$/i;

/**
 * Checks whether a selected File is a supported image, handling mobile browsers
 * that sometimes leave `file.type` blank for camera roll / HEIC images.
 */
export function isSupportedImageFile(file: File): boolean {
  if (file.type && file.type.startsWith('image/')) return true;
  return IMAGE_EXT_REGEX.test(file.name || '');
}

async function renderBlobToJpeg(
  source: Blob,
  maxDim: number,
  quality: number
): Promise<{ blob: Blob; origWidth: number; origHeight: number; width: number; height: number } | null> {
  let bitmap: ImageBitmap | null = null;
  let imgUrl: string | null = null;
  try {
    let drawSource: CanvasImageSource;
    let origWidth: number;
    let origHeight: number;

    if (typeof createImageBitmap === 'function') {
      try {
        bitmap = await createImageBitmap(source);
        drawSource = bitmap;
        origWidth = bitmap.width;
        origHeight = bitmap.height;
      } catch {
        bitmap = null;
        imgUrl = URL.createObjectURL(source);
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
          const el = new Image();
          el.onload = () => resolve(el);
          el.onerror = reject;
          el.src = imgUrl!;
        });
        drawSource = img;
        origWidth = img.naturalWidth || img.width;
        origHeight = img.naturalHeight || img.height;
      }
    } else {
      imgUrl = URL.createObjectURL(source);
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = reject;
        el.src = imgUrl!;
      });
      drawSource = img;
      origWidth = img.naturalWidth || img.width;
      origHeight = img.naturalHeight || img.height;
    }

    if (!origWidth || !origHeight) return null;

    const scale = Math.min(1, maxDim / Math.max(origWidth, origHeight));
    const width = Math.max(1, Math.round(origWidth * scale));
    const height = Math.max(1, Math.round(origHeight * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    // Fill white behind transparent PNGs so JPEG encoding never produces black regions
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(drawSource, 0, 0, width, height);

    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
    if (!blob) return null;
    return { blob, origWidth, origHeight, width, height };
  } catch {
    return null;
  } finally {
    if (bitmap) bitmap.close();
    if (imgUrl) URL.revokeObjectURL(imgUrl);
  }
}

export interface BrowserOptimizedImage {
  blob: Blob;
  fileName: string;
  mimeType: string;
  compressed: boolean;
}

/**
 * Resizes and compresses large phone/camera images in the browser before upload
 * (max 2048px longest edge, JPEG quality 0.84, typically 250–650 KB instead of 8–20 MB).
 * Animated GIFs and SVGs are returned untouched; undecodable files (e.g. HEIC on desktop Chrome)
 * gracefully fall back to the original File so the server can optimize them after upload.
 */
export async function optimizeImageForUpload(
  file: File,
  opts: { maxDim?: number; quality?: number; maxTargetBytes?: number } = {}
): Promise<BrowserOptimizedImage> {
  const maxDim = opts.maxDim ?? 2048;
  const quality = opts.quality ?? 0.84;
  const maxTargetBytes = opts.maxTargetBytes ?? 3.5 * 1024 * 1024;
  const mime = (file.type || '').toLowerCase();

  if (mime === 'image/gif' || mime === 'image/svg+xml') {
    return { blob: file, fileName: file.name, mimeType: mime || 'image/gif', compressed: false };
  }

  let rendered = await renderBlobToJpeg(file, maxDim, quality);
  if (!rendered) {
    return {
      blob: file,
      fileName: file.name,
      mimeType: mime || 'image/jpeg',
      compressed: false,
    };
  }

  // If still above target size (e.g. ultra-dense panoramas), try a tighter pass
  if (rendered.blob.size > maxTargetBytes) {
    const tighter = await renderBlobToJpeg(file, maxDim, 0.72);
    if (tighter && tighter.blob.size < rendered.blob.size) {
      rendered = tighter;
    }
    if (rendered.blob.size > maxTargetBytes * 1.4) {
      const smaller = await renderBlobToJpeg(file, 1600, 0.72);
      if (smaller && smaller.blob.size < rendered.blob.size) {
        rendered = smaller;
      }
    }
  }

  const isHeic = mime === 'image/heic' || mime === 'image/heif' || /\.(heic|heif)$/i.test(file.name || '');
  const wasResized = rendered.width < rendered.origWidth || rendered.height < rendered.origHeight;
  const isSmaller = rendered.blob.size < file.size;

  if (!isHeic && !wasResized && !isSmaller) {
    return {
      blob: file,
      fileName: file.name,
      mimeType: mime || 'image/jpeg',
      compressed: false,
    };
  }

  const jpgName = (file.name || 'photo.jpg').replace(/\.[^/.]+$/, '') + '.jpg';
  return {
    blob: rendered.blob,
    fileName: jpgName,
    mimeType: 'image/jpeg',
    compressed: true,
  };
}

/**
 * Generates a lightweight JPEG thumbnail (~640px max dimension) in the browser
 * so photo albums and public galleries load rapidly without downloading multi-MB originals.
 */
export async function createImageThumbnail(file: Blob | File, maxDim = 640, quality = 0.8): Promise<Blob | null> {
  const mime = (file.type || '').toLowerCase();
  if (mime === 'image/svg+xml' || mime === 'image/gif') return null;
  if (file instanceof File && !isSupportedImageFile(file)) return null;
  const rendered = await renderBlobToJpeg(file, maxDim, quality);
  return rendered ? rendered.blob : null;
}

/**
 * Generates a 1920x1080 widescreen projection slide PNG data URL featuring
 * the album title, church name, optional prompt, and a large scannable QR code
 * for ProPresenter / worship screens or bulletins.
 */
export async function generateQrSlideDataUrl(opts: {
  url: string;
  title: string;
  subtitle?: string;
  churchName?: string;
  prompt?: string;
}): Promise<string> {
  const canvas = document.createElement('canvas');
  canvas.width = 1920;
  canvas.height = 1080;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas not supported');

  // Deep modern dark slate/indigo gradient background
  const grad = ctx.createLinearGradient(0, 0, 1920, 1080);
  grad.addColorStop(0, '#0f172a');
  grad.addColorStop(0.55, '#1e1b4b');
  grad.addColorStop(1, '#0f172a');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1920, 1080);

  // Subtle decorative glow behind QR card
  const glow = ctx.createRadialGradient(1390, 540, 60, 1390, 540, 460);
  glow.addColorStop(0, 'rgba(99, 102, 241, 0.35)');
  glow.addColorStop(1, 'rgba(99, 102, 241, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(900, 80, 960, 920);

  // Left text column
  const leftX = 140;
  if (opts.churchName) {
    ctx.fillStyle = '#a5b4fc';
    ctx.font = '600 32px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillText(opts.churchName.toUpperCase(), leftX, 240);
  }

  ctx.fillStyle = '#ffffff';
  ctx.font = '800 84px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  wrapText(ctx, opts.title, leftX, 360, 860, 98);

  const bodyText = opts.prompt || 'Scan the QR code with your phone camera to share your photos directly to this album — no app or account needed.';
  ctx.fillStyle = '#cbd5e1';
  ctx.font = '400 38px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  wrapText(ctx, bodyText, leftX, 600, 820, 56);

  if (opts.subtitle) {
    ctx.fillStyle = '#818cf8';
    ctx.font = '600 30px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillText(opts.subtitle, leftX, 880);
  }

  // Right white rounded card for QR code
  const cardX = 1120;
  const cardY = 210;
  const cardSize = 580;
  ctx.fillStyle = '#ffffff';
  roundRect(ctx, cardX, cardY, cardSize, cardSize + 70, 36);
  ctx.fill();

  const qrDataUrl = await QRCode.toDataURL(opts.url, {
    width: 500,
    margin: 2,
    color: { dark: '#0f172a', light: '#ffffff' },
  });

  const qrImg = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = reject;
    el.src = qrDataUrl;
  });
  ctx.drawImage(qrImg, cardX + 40, cardY + 40, 500, 500);

  ctx.fillStyle = '#475569';
  ctx.font = '700 28px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('SCAN TO UPLOAD PHOTOS', cardX + cardSize / 2, cardY + cardSize + 36);
  ctx.textAlign = 'left';

  return canvas.toDataURL('image/png');
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, maxWidth: number, lineHeight: number) {
  const words = text.split(/\s+/);
  let line = '';
  let currentY = y;
  for (const word of words) {
    const testLine = line ? `${line} ${word}` : word;
    if (ctx.measureText(testLine).width > maxWidth && line) {
      ctx.fillText(line, x, currentY);
      line = word;
      currentY += lineHeight;
    } else {
      line = testLine;
    }
  }
  if (line) ctx.fillText(line, x, currentY);
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
