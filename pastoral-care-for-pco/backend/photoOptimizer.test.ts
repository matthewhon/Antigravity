import assert from 'node:assert/strict';
import { execFileSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import ffmpegInstaller from '@ffmpeg-installer/ffmpeg';
import {
  ALLOWED_GUEST_IMAGE_MIMES,
  generatePhotoThumbnail,
  optimizeUploadedPhoto,
  readJpegExifOrientation,
  resolveGuestImageMime,
} from './photoOptimizer';

function buildMinimalExifJpeg(orientation: number, littleEndian = false): Buffer {
  // Minimal JPEG: SOI + APP1(Exif\0\0 + TIFF header + 1 IFD entry for Orientation 0x0112) + EOI
  const tiff = Buffer.alloc(26);
  if (littleEndian) {
    tiff.write('II', 0, 'ascii');
    tiff.writeUInt16LE(42, 2);
    tiff.writeUInt32LE(8, 4); // IFD0 offset
    tiff.writeUInt16LE(1, 8); // 1 entry
    tiff.writeUInt16LE(0x0112, 10); // Orientation tag
    tiff.writeUInt16LE(3, 12); // SHORT
    tiff.writeUInt32LE(1, 14); // count
    tiff.writeUInt16LE(orientation, 18);
  } else {
    tiff.write('MM', 0, 'ascii');
    tiff.writeUInt16BE(42, 2);
    tiff.writeUInt32BE(8, 4);
    tiff.writeUInt16BE(1, 8);
    tiff.writeUInt16BE(0x0112, 10);
    tiff.writeUInt16BE(3, 12);
    tiff.writeUInt32BE(1, 14);
    tiff.writeUInt16BE(orientation, 18);
  }
  const exifHeader = Buffer.from('Exif\0\0', 'ascii');
  const app1Payload = Buffer.concat([exifHeader, tiff]);
  const app1Len = Buffer.alloc(2);
  app1Len.writeUInt16BE(app1Payload.length + 2, 0);
  return Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff, 0xe1]),
    app1Len,
    app1Payload,
    Buffer.from([0xff, 0xd9]),
  ]);
}

async function run() {
  // 1. MIME resolution from explicit field, data URL, and file extension
  assert.equal(resolveGuestImageMime('image/jpg', 'pic.jpg', ''), 'image/jpeg');
  assert.equal(resolveGuestImageMime('IMAGE/PNG; charset=binary', 'pic.png', ''), 'image/png');
  assert.equal(resolveGuestImageMime('', 'IMG_1234.HEIC', ''), 'image/heic');
  assert.equal(resolveGuestImageMime('', 'photo.avif', ''), 'image/avif');
  assert.equal(
    resolveGuestImageMime('', 'unknown', 'data:image/webp;base64,UklGRg=='),
    'image/webp'
  );
  assert.equal(ALLOWED_GUEST_IMAGE_MIMES.has(resolveGuestImageMime('application/pdf', 'doc.pdf', '')), false);

  // 2. EXIF orientation parser (big-endian & little-endian)
  assert.equal(readJpegExifOrientation(buildMinimalExifJpeg(6, false)), 6);
  assert.equal(readJpegExifOrientation(buildMinimalExifJpeg(8, true)), 8);
  assert.equal(readJpegExifOrientation(buildMinimalExifJpeg(3, true)), 3);
  assert.equal(readJpegExifOrientation(Buffer.from('not-a-jpeg')), 1);

  // 3. Real high-res 4000x3000 PNG compresses significantly into <= 2048px JPEG
  const tmpPng = path.join(os.tmpdir(), `opt_test_${Date.now()}.png`);
  try {
    execFileSync(
      ffmpegInstaller.path,
      ['-y', '-f', 'lavfi', '-i', 'testsrc2=size=4000x3000:duration=1', '-frames:v', '1', tmpPng],
      { stdio: 'pipe' }
    );
    const largePng = fs.readFileSync(tmpPng);
    assert.ok(largePng.length > 500_000, 'Generated test PNG should be > 500 KB');

    const result = await optimizeUploadedPhoto(largePng, 'image/png', 'SundayWorship.png');
    assert.equal(result.compressed, true);
    assert.equal(result.mimeType, 'image/jpeg');
    assert.equal(result.fileName, 'SundayWorship.jpg');
    assert.equal(result.originalSizeBytes, largePng.length);
    assert.ok(
      result.buffer.length < largePng.length * 0.5,
      `Expected >50% size reduction, got ${result.buffer.length} vs ${largePng.length}`
    );
    // Verify JPEG magic bytes (FF D8)
    assert.equal(result.buffer[0], 0xff);
    assert.equal(result.buffer[1], 0xd8);

    // 4. Server-side thumbnail generation produces a smaller JPEG
    const thumb = await generatePhotoThumbnail(result.buffer, result.mimeType, 640);
    assert.ok(thumb && thumb.length > 0, 'Thumbnail should be generated');
    assert.equal(thumb![0], 0xff);
    assert.equal(thumb![1], 0xd8);
    assert.ok(thumb!.length < result.buffer.length, 'Thumbnail should be smaller than full image');
  } finally {
    if (fs.existsSync(tmpPng)) fs.unlinkSync(tmpPng);
  }

  // 5. GIFs are preserved untouched
  const fakeGif = Buffer.from('GIF89a' + 'x'.repeat(500_000));
  const gifRes = await optimizeUploadedPhoto(fakeGif, 'image/gif', 'anim.gif');
  assert.equal(gifRes.compressed, false);
  assert.equal(gifRes.mimeType, 'image/gif');
  assert.equal(gifRes.fileName, 'anim.gif');
  assert.equal(gifRes.buffer.length, fakeGif.length);

  // 6. Undecodable/corrupt bytes fall back safely to original buffer without throwing
  const badBytes = Buffer.alloc(400_000, 0xab);
  const fallbackRes = await optimizeUploadedPhoto(badBytes, 'image/heic', 'phone.heic');
  assert.equal(fallbackRes.compressed, false);
  assert.equal(fallbackRes.buffer.length, badBytes.length);
  assert.equal(fallbackRes.fileName, 'phone.heic');

  console.log('✓ All photoOptimizer tests passed!');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
