import crypto from 'crypto';
import JSZip from 'jszip';
import { getDb, getStorage } from './firebase';
import {
  ALLOWED_GUEST_IMAGE_MIMES,
  generatePhotoThumbnail,
  optimizeUploadedPhoto,
  resolveGuestImageMime,
} from './photoOptimizer';

// Simple in-memory rate limiter for guest uploads (per IP + token)
const guestUploadRateMap = new Map<string, { count: number; resetAt: number }>();
const GUEST_RATE_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const GUEST_RATE_MAX_FILES = 40;
const MAX_GUEST_FILE_BYTES = 22 * 1024 * 1024; // 22 MB pre-compression limit

function checkGuestRateLimit(key: string): boolean {
  const now = Date.now();
  const entry = guestUploadRateMap.get(key);
  if (!entry || now > entry.resetAt) {
    guestUploadRateMap.set(key, { count: 1, resetAt: now + GUEST_RATE_WINDOW_MS });
    return true;
  }
  if (entry.count >= GUEST_RATE_MAX_FILES) {
    return false;
  }
  entry.count += 1;
  return true;
}

function sanitizeFileName(name: string): string {
  return (name || 'photo.jpg').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120);
}

function slugify(text: string): string {
  return (text || 'album')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'album';
}

function getCalendarWeekKeyServer(dateStr: string): string {
  const [y, m, day] = dateStr.split('-').map(Number);
  const d = new Date(y, (m || 1) - 1, day || 1);
  d.setDate(d.getDate() - d.getDay());
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

async function trackEgress(churchId: string, bytes: number) {
  if (!churchId || !bytes) return;
  try {
    const db = getDb();
    const today = new Date().toISOString().split('T')[0];
    const usageId = `${churchId}_${today}`;
    const usageRef = db.collection('billingUsage').doc(usageId);
    const admin = await import('firebase-admin');
    await usageRef.set(
      {
        id: usageId,
        churchId,
        date: today,
        egressBytes: admin.default.firestore.FieldValue.increment(bytes),
      },
      { merge: true }
    );
  } catch (err) {
    console.warn('[PhotoAlbums] Failed to track egress:', err);
  }
}

async function getChurchBranding(churchId: string): Promise<{ name: string; logoUrl?: string }> {
  try {
    const snap = await getDb().collection('churches').doc(churchId).get();
    const data = snap.data() || {};
    return {
      name: data.name || 'Church Photo Album',
      logoUrl: data.logoUrl || data.logo || undefined,
    };
  } catch {
    return { name: 'Church Photo Album' };
  }
}

async function findAlbumByGuestToken(token: string) {
  const db = getDb();
  const snap = await db
    .collection('photoAlbums')
    .where('guestUploadToken', '==', token)
    .where('guestUploadEnabled', '==', true)
    .limit(1)
    .get();
  if (snap.empty) return null;
  const doc = snap.docs[0];
  const data = doc.data();
  if (data.guestUploadExpiresAt && Date.now() > data.guestUploadExpiresAt) {
    return null;
  }
  return { id: doc.id, ...data } as any;
}

async function findAlbumByGalleryToken(token: string) {
  const db = getDb();
  const snap = await db
    .collection('photoAlbums')
    .where('publicGalleryToken', '==', token)
    .where('publicGalleryEnabled', '==', true)
    .limit(1)
    .get();
  if (snap.empty) return null;
  const doc = snap.docs[0];
  return { id: doc.id, ...doc.data() } as any;
}

/**
 * GET /api/public/album-upload/:token
 * Returns album metadata & church branding for the public guest upload page.
 */
export const getPublicAlbumUploadInfo = async (req: any, res: any) => {
  try {
    const token = String(req.params.token || '').trim();
    if (!token || token.length < 10) {
      return res.status(404).json({ error: 'Upload link not found or expired.' });
    }

    const album = await findAlbumByGuestToken(token);
    if (!album) {
      return res.status(404).json({ error: 'This upload link is disabled or has expired.' });
    }

    const church = await getChurchBranding(album.churchId);
    return res.json({
      albumId: album.id,
      title: album.title,
      description: album.description || '',
      eventDate: album.eventDate || '',
      eventName: album.eventName || '',
      prompt: album.guestUploadPrompt || '',
      requireApproval: album.requireApproval !== false,
      churchName: church.name,
      churchLogoUrl: church.logoUrl || null,
    });
  } catch (err: any) {
    console.error('[PhotoAlbums] getPublicAlbumUploadInfo error:', err);
    return res.status(500).json({ error: 'Failed to load upload page.' });
  }
};

/**
 * POST /api/public/album-upload/:token/upload
 * Accepts a guest photo upload (base64 data URL or raw base64), validates type/size,
 * uploads to GCS, and saves a pending TenantFile record for staff approval.
 */
export const uploadGuestPhoto = async (req: any, res: any) => {
  try {
    const token = String(req.params.token || '').trim();
    if (!token || token.length < 10) {
      return res.status(404).json({ error: 'Upload link not found.' });
    }

    const clientIp = String(req.headers['x-forwarded-for'] || req.ip || 'unknown').split(',')[0].trim();
    if (!checkGuestRateLimit(`${clientIp}:${token}`)) {
      return res.status(429).json({ error: 'Upload limit reached. Please wait a few minutes and try again.' });
    }

    const album = await findAlbumByGuestToken(token);
    if (!album) {
      return res.status(404).json({ error: 'This upload link is disabled or has expired.' });
    }

    const {
      fileName,
      mimeType,
      base64Data,
      dataUrl,
      thumbnailBase64,
      guestName,
      guestEmail,
      caption,
    } = req.body || {};

    const imagePayload =
      typeof base64Data === 'string' && base64Data.trim()
        ? base64Data
        : typeof dataUrl === 'string' && dataUrl.trim()
          ? dataUrl
          : '';

    if (!imagePayload) {
      return res.status(400).json({ error: 'Missing image data.' });
    }

    const normalizedMime = resolveGuestImageMime(mimeType, fileName, imagePayload);
    if (!ALLOWED_GUEST_IMAGE_MIMES.has(normalizedMime)) {
      return res.status(400).json({ error: 'Only image files (JPG, PNG, WebP, HEIC, AVIF, GIF) are accepted.' });
    }

    const rawBase64 = imagePayload.includes(',') ? imagePayload.split(',')[1] : imagePayload;
    const rawBuffer = Buffer.from(rawBase64, 'base64');
    if (!rawBuffer.length || rawBuffer.length > MAX_GUEST_FILE_BYTES) {
      return res.status(400).json({ error: 'Image is empty or exceeds the 22 MB limit.' });
    }

    // Post-upload server-side compression & resizing (keeps storage & galleries lean even if client skipped compression)
    const optimized = await optimizeUploadedPhoto(rawBuffer, normalizedMime, sanitizeFileName(fileName));
    const buffer = optimized.buffer;
    const finalMime = optimized.mimeType;
    const safeName = sanitizeFileName(optimized.fileName);

    const fileId = `file_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const gcsPath = `tenants/${album.churchId}/uploads/${fileId}_${safeName}`;
    const bucket = getStorage().bucket();

    const downloadToken = crypto.randomUUID();
    await bucket.file(gcsPath).save(buffer, {
      resumable: false,
      metadata: {
        contentType: finalMime,
        metadata: {
          firebaseStorageDownloadTokens: downloadToken,
          churchId: album.churchId,
          albumId: album.id,
          uploadSource: 'guest',
        },
      },
    });

    const publicUrl = `https://firebasestorage.googleapis.com/v0/b/${bucket.name}/o/${encodeURIComponent(gcsPath)}?alt=media&token=${downloadToken}`;

    let thumbnailUrl: string | undefined;
    let thumbnailGcsPath: string | undefined;
    let thumbBuf: Buffer | null = null;
    if (thumbnailBase64 && typeof thumbnailBase64 === 'string') {
      try {
        const thumbRaw = thumbnailBase64.includes(',') ? thumbnailBase64.split(',')[1] : thumbnailBase64;
        const parsedThumb = Buffer.from(thumbRaw, 'base64');
        if (parsedThumb.length > 0 && parsedThumb.length < 2 * 1024 * 1024) {
          thumbBuf = parsedThumb;
        }
      } catch (thumbErr) {
        console.warn('[PhotoAlbums] Guest thumbnail decode failed (non-fatal):', thumbErr);
      }
    }
    if (!thumbBuf && finalMime !== 'image/gif') {
      thumbBuf = await generatePhotoThumbnail(buffer, finalMime, 640);
    }
    if (thumbBuf && thumbBuf.length > 0) {
      try {
        thumbnailGcsPath = `tenants/${album.churchId}/uploads/thumb_${fileId}.jpg`;
        const thumbToken = crypto.randomUUID();
        await bucket.file(thumbnailGcsPath).save(thumbBuf, {
          resumable: false,
          metadata: {
            contentType: 'image/jpeg',
            metadata: { firebaseStorageDownloadTokens: thumbToken },
          },
        });
        thumbnailUrl = `https://firebasestorage.googleapis.com/v0/b/${bucket.name}/o/${encodeURIComponent(thumbnailGcsPath)}?alt=media&token=${thumbToken}`;
      } catch (thumbErr) {
        console.warn('[PhotoAlbums] Guest thumbnail save failed (non-fatal):', thumbErr);
      }
    }

    const todayStr = new Date().toISOString().split('T')[0];
    const eventDate = album.eventDate || todayStr;
    const weekendKey = album.weekendKey || getCalendarWeekKeyServer(eventDate);
    const approvalStatus = album.requireApproval === false ? 'approved' : 'pending';

    const tenantFile: Record<string, any> = {
      id: fileId,
      churchId: album.churchId,
      uploaderUid: 'guest',
      originalName: safeName,
      mimeType: finalMime,
      sizeBytes: buffer.length,
      publicUrl,
      gcsPath,
      createdAt: Date.now(),
      tags: Array.isArray(album.tags) ? [...album.tags] : [],
      albumId: album.id,
      eventDate,
      weekendKey,
      ...(album.eventId ? { eventId: album.eventId } : {}),
      ...(album.eventName ? { eventName: album.eventName } : {}),
      ...(caption ? { caption: String(caption).trim().slice(0, 300) } : {}),
      ...(thumbnailUrl ? { thumbnailUrl, thumbnailGcsPath } : {}),
      uploadSource: 'guest',
      ...(guestName ? { guestUploaderName: String(guestName).trim().slice(0, 100) } : {}),
      ...(guestEmail ? { guestUploaderEmail: String(guestEmail).trim().slice(0, 150) } : {}),
      approvalStatus,
    };

    const db = getDb();
    const admin = await import('firebase-admin');
    await db.collection('tenantFiles').doc(fileId).set(tenantFile);

    const albumUpdate: Record<string, any> = {
      updatedAt: Date.now(),
    };
    if (approvalStatus === 'pending') {
      albumUpdate.pendingCount = admin.default.firestore.FieldValue.increment(1);
    } else {
      albumUpdate.photoCount = admin.default.firestore.FieldValue.increment(1);
      if (!album.coverUrl) {
        albumUpdate.coverFileId = fileId;
        albumUpdate.coverUrl = thumbnailUrl || publicUrl;
      }
    }
    await db.collection('photoAlbums').doc(album.id).update(albumUpdate);

    return res.json({
      success: true,
      fileId,
      approvalStatus,
      sizeBytes: buffer.length,
      originalSizeBytes: optimized.originalSizeBytes,
      compressed: optimized.compressed,
    });
  } catch (err: any) {
    console.error('[PhotoAlbums] uploadGuestPhoto error:', err);
    return res.status(500).json({ error: 'Failed to upload photo. Please try again.' });
  }
};

/**
 * GET /api/public/gallery/:token
 * Returns church branding, album metadata, and approved photos for a shareable gallery.
 */
export const getPublicGallery = async (req: any, res: any) => {
  try {
    const token = String(req.params.token || '').trim();
    if (!token || token.length < 10) {
      return res.status(404).json({ error: 'Gallery not found.' });
    }

    const album = await findAlbumByGalleryToken(token);
    if (!album) {
      return res.status(404).json({ error: 'This photo gallery is no longer public or does not exist.' });
    }

    const db = getDb();
    const [church, filesSnap] = await Promise.all([
      getChurchBranding(album.churchId),
      db.collection('tenantFiles')
        .where('churchId', '==', album.churchId)
        .where('albumId', '==', album.id)
        .get(),
    ]);

    const photos = filesSnap.docs
      .map(d => d.data())
      .filter((f: any) => {
        const mt = String(f.mimeType || '');
        if (!mt.startsWith('image/') && !mt.startsWith('video/')) return false;
        // Include team uploads (approvalStatus undefined or 'approved') and approved guest uploads
        return !f.approvalStatus || f.approvalStatus === 'approved';
      })
      .sort((a: any, b: any) => (b.createdAt || 0) - (a.createdAt || 0))
      .map((f: any) => ({
        id: f.id,
        originalName: f.originalName,
        mimeType: f.mimeType || 'image/jpeg',
        url: f.publicUrl,
        thumbnailUrl: f.thumbnailUrl || f.publicUrl,
        caption: f.caption || '',
        eventDate: f.eventDate || album.eventDate || '',
        sizeBytes: f.sizeBytes || 0,
        createdAt: f.createdAt || 0,
        guestUploaderName: f.guestUploaderName || undefined,
      }));

    return res.json({
      album: {
        id: album.id,
        title: album.title,
        description: album.description || '',
        eventDate: album.eventDate || '',
        weekendKey: album.weekendKey || '',
        eventName: album.eventName || '',
        allowPublicDownloads: album.allowPublicDownloads !== false,
        photoCount: photos.length,
      },
      churchName: church.name,
      churchLogoUrl: church.logoUrl || null,
      photos,
    });
  } catch (err: any) {
    console.error('[PhotoAlbums] getPublicGallery error:', err);
    return res.status(500).json({ error: 'Failed to load gallery.' });
  }
};

/**
 * GET /api/public/gallery/:token/download/:fileId
 * Downloads a single approved photo with Content-Disposition: attachment.
 */
export const downloadPublicGalleryPhoto = async (req: any, res: any) => {
  try {
    const token = String(req.params.token || '').trim();
    const fileId = String(req.params.fileId || '').trim();

    const album = await findAlbumByGalleryToken(token);
    if (!album || album.allowPublicDownloads === false) {
      return res.status(403).json({ error: 'Downloads are not enabled for this gallery.' });
    }

    const fileSnap = await getDb().collection('tenantFiles').doc(fileId).get();
    if (!fileSnap.exists) {
      return res.status(404).json({ error: 'Photo not found.' });
    }
    const fileData = fileSnap.data()!;
    if (fileData.churchId !== album.churchId || fileData.albumId !== album.id) {
      return res.status(403).json({ error: 'Photo does not belong to this gallery.' });
    }
    if (fileData.approvalStatus && fileData.approvalStatus !== 'approved') {
      return res.status(403).json({ error: 'Photo is not approved for public download.' });
    }

    await trackEgress(album.churchId, fileData.sizeBytes || 0);

    const fileRef = getStorage().bucket().file(fileData.gcsPath);
    const safeName = sanitizeFileName(fileData.originalName);

    try {
      const [signedUrl] = await fileRef.getSignedUrl({
        version: 'v4',
        action: 'read',
        expires: Date.now() + 15 * 60 * 1000,
        responseDisposition: `attachment; filename="${safeName}"`,
        responseType: fileData.mimeType || 'application/octet-stream',
      });
      return res.redirect(302, signedUrl);
    } catch {
      res.setHeader('Content-Type', fileData.mimeType || 'application/octet-stream');
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
      if (fileData.sizeBytes) res.setHeader('Content-Length', String(fileData.sizeBytes));
      return fileRef.createReadStream().pipe(res);
    }
  } catch (err: any) {
    console.error('[PhotoAlbums] downloadPublicGalleryPhoto error:', err);
    return res.status(500).json({ error: 'Failed to download photo.' });
  }
};

/**
 * GET /api/public/gallery/:token/download-all
 * Streams a ZIP archive of all approved photos in the public gallery.
 */
export const downloadPublicGalleryZip = async (req: any, res: any) => {
  try {
    const token = String(req.params.token || '').trim();
    const album = await findAlbumByGalleryToken(token);
    if (!album || album.allowPublicDownloads === false) {
      return res.status(403).json({ error: 'Downloads are not enabled for this gallery.' });
    }

    const filesSnap = await getDb()
      .collection('tenantFiles')
      .where('churchId', '==', album.churchId)
      .where('albumId', '==', album.id)
      .get();

    const photos = filesSnap.docs
      .map(d => d.data())
      .filter((f: any) => String(f.mimeType || '').startsWith('image/') && (!f.approvalStatus || f.approvalStatus === 'approved'))
      .slice(0, 150);

    if (photos.length === 0) {
      return res.status(404).json({ error: 'No photos available to download.' });
    }

    const zip = new JSZip();
    const bucket = getStorage().bucket();
    const usedNames = new Set<string>();
    let totalBytes = 0;

    for (const photo of photos) {
      try {
        const [buf] = await bucket.file(photo.gcsPath).download();
        let baseName = sanitizeFileName(photo.originalName);
        if (usedNames.has(baseName)) {
          const dotIdx = baseName.lastIndexOf('.');
          const stem = dotIdx > 0 ? baseName.slice(0, dotIdx) : baseName;
          const ext = dotIdx > 0 ? baseName.slice(dotIdx) : '';
          let counter = 2;
          while (usedNames.has(`${stem}_${counter}${ext}`)) counter++;
          baseName = `${stem}_${counter}${ext}`;
        }
        usedNames.add(baseName);
        zip.file(baseName, buf, { compression: 'STORE' }); // Images are already compressed
        totalBytes += buf.length;
      } catch (e) {
        console.warn(`[PhotoAlbums] Skipping unreadable file ${photo.id} in ZIP:`, e);
      }
    }

    await trackEgress(album.churchId, totalBytes);

    const zipName = `${slugify(album.title)}.zip`;
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${zipName}"`);

    zip
      .generateNodeStream({ type: 'nodebuffer', streamFiles: true })
      .on('error', (err) => {
        console.error('[PhotoAlbums] ZIP stream error:', err);
        if (!res.headersSent) res.status(500).end('Failed to build ZIP archive.');
      })
      .pipe(res);
  } catch (err: any) {
    console.error('[PhotoAlbums] downloadPublicGalleryZip error:', err);
    if (!res.headersSent) {
      return res.status(500).json({ error: 'Failed to create ZIP archive.' });
    }
  }
};

// ─── Authenticated Team Album CRUD (Admin SDK — works regardless of client rules) ─

async function verifyAlbumWriteRole(uid: string): Promise<{ allowed: boolean; canDelete: boolean }> {
  const userSnap = await getDb().collection('users').doc(uid).get();
  const roles: string[] = Array.isArray(userSnap.data()?.roles) ? userSnap.data()!.roles : [];
  const isAdmin = roles.includes('System Administration') || roles.includes('Church Admin');
  const allowed = isAdmin || roles.includes('Files') || roles.includes('Email') || roles.includes('Messaging');
  const canDelete = isAdmin || roles.includes('Files');
  return { allowed, canDelete };
}

/**
 * GET /api/files/albums?churchId=...
 */
export const listPhotoAlbums = async (req: any, res: any) => {
  try {
    const churchId = String(req.query.churchId || '').trim();
    if (!churchId) return res.status(400).json({ error: 'Missing churchId' });

    const snap = await getDb()
      .collection('photoAlbums')
      .where('churchId', '==', churchId)
      .get();

    const albums = snap.docs
      .map(d => d.data())
      .sort((a: any, b: any) => (b.eventDate || '').localeCompare(a.eventDate || '') || (b.createdAt || 0) - (a.createdAt || 0));

    return res.json({ albums });
  } catch (err: any) {
    console.error('[PhotoAlbums] listPhotoAlbums error:', err);
    return res.status(500).json({ error: err?.message || 'Failed to load albums.' });
  }
};

/**
 * POST /api/files/albums
 * Body: { churchId, album }
 */
export const savePhotoAlbumEndpoint = async (req: any, res: any) => {
  try {
    const { churchId, album } = req.body || {};
    const authUser = req.authUser;
    if (!churchId || !album?.id || !album?.title) {
      return res.status(400).json({ error: 'Missing churchId or album fields.' });
    }
    if (album.churchId && album.churchId !== churchId) {
      return res.status(403).json({ error: 'Album churchId mismatch.' });
    }

    if (authUser?.uid) {
      const { allowed } = await verifyAlbumWriteRole(authUser.uid);
      if (!allowed) {
        return res.status(403).json({ error: 'You do not have permission to create or edit albums.' });
      }
    }

    const clean = JSON.parse(JSON.stringify({ ...album, churchId }));
    await getDb().collection('photoAlbums').doc(clean.id).set(clean, { merge: true });
    return res.json({ success: true, album: clean });
  } catch (err: any) {
    console.error('[PhotoAlbums] savePhotoAlbumEndpoint error:', err);
    return res.status(500).json({ error: err?.message || 'Failed to save album.' });
  }
};

/**
 * DELETE /api/files/albums/:albumId?churchId=...
 */
export const deletePhotoAlbumEndpoint = async (req: any, res: any) => {
  try {
    const albumId = String(req.params.albumId || '').trim();
    const churchId = String(req.query.churchId || req.body?.churchId || '').trim();
    const authUser = req.authUser;
    if (!albumId || !churchId) {
      return res.status(400).json({ error: 'Missing albumId or churchId.' });
    }

    if (authUser?.uid) {
      const { canDelete } = await verifyAlbumWriteRole(authUser.uid);
      if (!canDelete) {
        return res.status(403).json({ error: 'Only admins or Files role users can delete albums.' });
      }
    }

    const ref = getDb().collection('photoAlbums').doc(albumId);
    const snap = await ref.get();
    if (!snap.exists) return res.json({ success: true });
    if (snap.data()?.churchId !== churchId) {
      return res.status(403).json({ error: 'Forbidden: album belongs to another church.' });
    }
    await ref.delete();
    return res.json({ success: true });
  } catch (err: any) {
    console.error('[PhotoAlbums] deletePhotoAlbumEndpoint error:', err);
    return res.status(500).json({ error: err?.message || 'Failed to delete album.' });
  }
};
