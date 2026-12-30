import crypto from 'crypto';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';
import ffmpegInstaller from '@ffmpeg-installer/ffmpeg';

const execFileAsync = promisify(execFile);

export const ALLOWED_GUEST_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
  'image/avif',
  'image/gif',
]);

const EXT_TO_MIME: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.heic': 'image/heic',
  '.heif': 'image/heif',
  '.avif': 'image/avif',
  '.gif': 'image/gif',
};

const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/heic': '.heic',
  'image/heif': '.heif',
  'image/avif': '.avif',
  'image/gif': '.gif',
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

/**
 * Resolves a normalized image MIME type from the explicit field, a data-URL
 * prefix (`data:image/...;base64,`), or the filename extension.
 */
export function resolveGuestImageMime(
  mimeType?: unknown,
  fileName?: unknown,
  dataPayload?: unknown
): string {
  const explicit = String(mimeType || '').split(';')[0].toLowerCase().trim();
  if (ALLOWED_GUEST_IMAGE_MIMES.has(explicit)) {
    return explicit === 'image/jpg' ? 'image/jpeg' : explicit;
  }

  if (typeof dataPayload === 'string') {
    const match = dataPayload.match(/^data:([^;,]+);base64,/i);
    if (match) {
      const fromDataUrl = match[1].toLowerCase().trim();
      if (ALLOWED_GUEST_IMAGE_MIMES.has(fromDataUrl)) {
        return fromDataUrl === 'image/jpg' ? 'image/jpeg' : fromDataUrl;
      }
    }
  }

  const ext = path.extname(String(fileName || '').trim()).toLowerCase();
  if (ext && EXT_TO_MIME[ext]) {
    return EXT_TO_MIME[ext];
  }

  return explicit;
}

/**
 * Reads the EXIF Orientation tag (1..8) from a JPEG buffer so server-side
 * ffmpeg transcoding preserves portrait/landscape orientation.
 * Returns 1 (normal) if not a JPEG or no orientation tag is found.
 */
export function readJpegExifOrientation(buffer: Buffer): number {
  if (buffer.length < 12 || buffer[0] !== 0xff || buffer[1] !== 0xd8) {
    return 1;
  }

  let offset = 2;
  while (offset + 4 <= buffer.length) {
    if (buffer[offset] !== 0xff) break;
    const marker = buffer[offset + 1];
    offset += 2;

    // Start of Scan (SOS) or End of Image (EOI) — metadata ends here
    if (marker === 0xda || marker === 0xd9) break;
    // Standalone markers without length
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;

    if (offset + 2 > buffer.length) break;
    const segLen = buffer.readUInt16BE(offset);
    if (segLen < 2 || offset + segLen > buffer.length) break;

    // APP1 marker (0xE1) with "Exif\0\0" header
    if (marker === 0xe1 && segLen >= 16) {
      const exifStart = offset + 2;
      if (buffer.toString('ascii', exifStart, exifStart + 6) === 'Exif\0\0') {
        const tiffStart = exifStart + 6;
        if (tiffStart + 8 > offset + segLen) return 1;
        const endian = buffer.toString('ascii', tiffStart, tiffStart + 2);
        const littleEndian = endian === 'II';
        if (!littleEndian && endian !== 'MM') return 1;

        const readU16 = (pos: number) =>
          littleEndian ? buffer.readUInt16LE(pos) : buffer.readUInt16BE(pos);
        const readU32 = (pos: number) =>
          littleEndian ? buffer.readUInt32LE(pos) : buffer.readUInt32BE(pos);

        if (readU16(tiffStart + 2) !== 42) return 1;
        const ifdOffset = readU32(tiffStart + 4);
        const ifdStart = tiffStart + ifdOffset;
        if (ifdStart + 2 > offset + segLen) return 1;

        const entryCount = readU16(ifdStart);
        for (let i = 0; i < entryCount; i++) {
          const entryPos = ifdStart + 2 + i * 12;
          if (entryPos + 12 > offset + segLen) break;
          if (readU16(entryPos) === 0x0112) {
            const val = readU16(entryPos + 8);
            return val >= 1 && val <= 8 ? val : 1;
          }
        }
        return 1;
      }
    }

    offset += segLen;
  }

  return 1;
}

function exifOrientationToFfmpegFilter(orientation: number): string | null {
  switch (orientation) {
    case 2:
      return 'hflip';
    case 3:
      return 'hflip,vflip';
    case 4:
      return 'vflip';
    case 5:
      return 'transpose=0';
    case 6:
      return 'transpose=1';
    case 7:
      return 'transpose=3';
    case 8:
      return 'transpose=2';
    default:
      return null;
  }
}

function replaceExtensionWithJpg(fileName: string): string {
  const trimmed = (fileName || 'photo.jpg').trim();
  const ext = path.extname(trimmed);
  if (!ext) return `${trimmed}.jpg`;
  return `${trimmed.slice(0, -ext.length)}.jpg`;
}

async function transcodeWithFfmpeg(
  buffer: Buffer,
  mimeType: string,
  maxDim: number,
  qscale: number
): Promise<Buffer | null> {
  const tmpId = `photo_${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;
  const inExt = MIME_TO_EXT[mimeType] || '.img';
  const inPath = path.join(os.tmpdir(), `${tmpId}${inExt}`);
  const outPath = path.join(os.tmpdir(), `${tmpId}_out.jpg`);

  try {
    await fs.writeFile(inPath, buffer);
    const filters: string[] = [];
    if (mimeType === 'image/jpeg' || mimeType === 'image/jpg') {
      const orientation = readJpegExifOrientation(buffer);
      const orientFilter = exifOrientationToFfmpegFilter(orientation);
      if (orientFilter) filters.push(orientFilter);
    }
    filters.push(`scale='min(${maxDim},iw)':'min(${maxDim},ih)':force_original_aspect_ratio=decrease`);

    await execFileAsync(
      ffmpegInstaller.path,
      [
        '-y',
        '-hide_banner',
        '-loglevel',
        'error',
        '-i',
        inPath,
        '-vf',
        filters.join(','),
        '-frames:v',
        '1',
        '-q:v',
        String(qscale),
        outPath,
      ],
      { timeout: 20_000 }
    );

    const outBuf = await fs.readFile(outPath);
    return outBuf.length > 0 ? outBuf : null;
  } catch {
    return null;
  } finally {
    await Promise.all([
      fs.unlink(inPath).catch(() => {}),
      fs.unlink(outPath).catch(() => {}),
    ]);
  }
}

export interface OptimizedPhotoResult {
  buffer: Buffer;
  mimeType: string;
  fileName: string;
  compressed: boolean;
  originalSizeBytes: number;
}

/**
 * Compresses and resizes an uploaded raster photo on the server (max 2048px longest side,
 * high-quality JPEG) to keep guest album storage and gallery loads fast.
 *
 * Animated GIFs are preserved untouched. If decoding fails (e.g. an unsupported HEIC profile),
 * the original buffer is safely returned unchanged so the guest upload never fails.
 */
export async function optimizeUploadedPhoto(
  buffer: Buffer,
  mimeType: string,
  fileName: string,
  opts: { maxDim?: number; skipBelowBytes?: number } = {}
): Promise<OptimizedPhotoResult> {
  const originalSizeBytes = buffer.length;
  const maxDim = opts.maxDim ?? 2048;
  const skipBelowBytes = opts.skipBelowBytes ?? 350 * 1024;
  const normalizedMime = mimeType.toLowerCase().trim();

  // Preserve animated GIFs as-is
  if (normalizedMime === 'image/gif') {
    return { buffer, mimeType: normalizedMime, fileName, compressed: false, originalSizeBytes };
  }

  const isNonBrowserFormat =
    normalizedMime === 'image/heic' || normalizedMime === 'image/heif';
  const isAlreadyCompactWebFormat =
    (normalizedMime === 'image/jpeg' ||
      normalizedMime === 'image/jpg' ||
      normalizedMime === 'image/webp' ||
      normalizedMime === 'image/png') &&
    buffer.length <= skipBelowBytes;

  // Skip already-compact web images to avoid redundant lossy re-compression
  if (isAlreadyCompactWebFormat) {
    return { buffer, mimeType: normalizedMime, fileName, compressed: false, originalSizeBytes };
  }

  let optimizedBuf: Buffer | null = null;

  // Prefer sharp when installed; otherwise use the bundled ffmpeg binary
  const sharp = await tryLoadSharp();
  if (sharp) {
    try {
      optimizedBuf = await sharp(buffer)
        .rotate()
        .resize(maxDim, maxDim, { fit: 'inside', withoutEnlargement: true })
        .flatten({ background: '#ffffff' })
        .jpeg({ quality: 84, mozjpeg: true })
        .toBuffer();
    } catch {
      optimizedBuf = null;
    }
  }

  if (!optimizedBuf) {
    optimizedBuf = await transcodeWithFfmpeg(buffer, normalizedMime, maxDim, 4);
  }

  if (optimizedBuf && optimizedBuf.length > 0) {
    const shouldUseOptimized = isNonBrowserFormat || optimizedBuf.length < buffer.length;
    if (shouldUseOptimized) {
      return {
        buffer: optimizedBuf,
        mimeType: 'image/jpeg',
        fileName: replaceExtensionWithJpg(fileName),
        compressed: true,
        originalSizeBytes,
      };
    }
  }

  return {
    buffer,
    mimeType: normalizedMime,
    fileName,
    compressed: false,
    originalSizeBytes,
  };
}

/**
 * Generates a lightweight 640px JPEG thumbnail on the server when the client
 * didn't provide one (e.g. older cached pages or non-Canvas-decodable formats).
 */
export async function generatePhotoThumbnail(
  buffer: Buffer,
  mimeType: string,
  maxDim = 640
): Promise<Buffer | null> {
  const normalizedMime = mimeType.toLowerCase().trim();
  if (normalizedMime === 'image/gif') return null;

  const sharp = await tryLoadSharp();
  if (sharp) {
    try {
      const thumb = await sharp(buffer)
        .rotate()
        .resize(maxDim, maxDim, { fit: 'inside', withoutEnlargement: true })
        .flatten({ background: '#ffffff' })
        .jpeg({ quality: 78, mozjpeg: true })
        .toBuffer();
      if (thumb.length > 0) return thumb;
    } catch {
      // fall through to ffmpeg
    }
  }

  return transcodeWithFfmpeg(buffer, normalizedMime, maxDim, 5);
}
