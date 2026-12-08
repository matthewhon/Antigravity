import React, { useState, useRef } from 'react';
import {
  ArrowLeft, UploadCloud, QrCode, Share2, Edit2, Tag, Trash2,
  CheckCircle, XCircle, Sparkles, Star, Calendar, Copy, X,
  ChevronLeft, ChevronRight, Download, Loader2, Plus, Image as ImageIcon, Clock, Play
} from 'lucide-react';
import { PhotoAlbum, TenantFile, User } from '../types';
import { firestore } from '../services/firestoreService';
import { storage } from '../services/firebase';
import { ref as storageRef, uploadBytesResumable, getDownloadURL, deleteObject } from 'firebase/storage';
import { createImageThumbnail, formatCalendarWeekLabel } from '../services/photoUtils';
import { getAuthJsonHeaders } from '../services/authHeaders';
import { canUploadToAlbum } from '../services/permissionService';

interface PhotoAlbumDetailProps {
  churchId: string;
  currentUser: User;
  album: PhotoAlbum;
  photos: TenantFile[];
  onBack: () => void;
  onUpdateAlbum: (updated: PhotoAlbum) => Promise<void>;
  onAddFiles: (newFiles: TenantFile[]) => void;
  onUpdateFile: (updated: TenantFile) => void;
  onDeleteFile: (file: TenantFile) => Promise<void>;
  onOpenEditAlbum: () => void;
  onOpenGuestUpload: () => void;
  onOpenShareGallery: () => void;
  showToast: (msg: string, type?: 'success' | 'error') => void;
}

export const PhotoAlbumDetail: React.FC<PhotoAlbumDetailProps> = ({
  churchId,
  currentUser,
  album,
  photos,
  onBack,
  onUpdateAlbum,
  onAddFiles,
  onUpdateFile,
  onDeleteFile,
  onOpenEditAlbum,
  onOpenGuestUpload,
  onOpenShareGallery,
  showToast,
}) => {
  const [subTab, setSubTab] = useState<'approved' | 'pending'>('approved');
  const [batchTagsInput, setBatchTagsInput] = useState((album.tags || []).join(', '));
  const [isDragging, setIsDragging] = useState(false);
  const [uploadState, setUploadState] = useState<{ active: boolean; current: number; total: number; fileName: string }>({
    active: false,
    current: 0,
    total: 0,
    fileName: '',
  });
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);
  const [quickTagInput, setQuickTagInput] = useState('');
  const [captionDraft, setCaptionDraft] = useState('');
  const [approvingId, setApprovingId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const canUpload = canUploadToAlbum(currentUser, album);
  const approvedPhotos = photos.filter(p => !p.approvalStatus || p.approvalStatus === 'approved');
  const pendingPhotos = photos.filter(p => p.approvalStatus === 'pending');
  const activeList = subTab === 'pending' ? pendingPhotos : approvedPhotos;

  const weekLabel = formatCalendarWeekLabel(album.weekendKey);

  const triggerAiIndex = async (fileId: string) => {
    try {
      const headers = await getAuthJsonHeaders();
      const resp = await fetch('/api/files/index-photo', {
        method: 'POST',
        headers,
        body: JSON.stringify({ churchId, fileId }),
      });
      if (resp.ok) {
        const data = await resp.json();
        const existing = photos.find(p => p.id === fileId);
        if (existing) {
          onUpdateFile({
            ...existing,
            aiDescription: data.aiDescription,
            aiTags: data.aiTags,
            aiIndexedAt: Date.now(),
          });
        }
      }
    } catch {
      // Non-blocking background indexing
    }
  };

  const isVideoFile = (file: Pick<TenantFile, 'mimeType' | 'originalName'>) =>
    (file.mimeType || '').startsWith('video/') ||
    /\.(mp4|mov|webm|m4v|ogg|ogv)$/i.test(file.originalName || '');

  const handleBatchUpload = async (fileList: FileList | File[]) => {
    const incoming = Array.from(fileList).filter(
      f =>
        f.type?.startsWith('image/') ||
        f.type?.startsWith('video/') ||
        /\.(jpe?g|png|gif|webp|heic|heif|avif|bmp|tiff?|mp4|mov|webm|m4v)$/i.test(f.name)
    );
    if (incoming.length === 0) {
      showToast('Please select image or video files (JPG, PNG, WebP, MP4, MOV, etc.).', 'error');
      return;
    }

    const batchTags: string[] = Array.from(
      new Set<string>(
        batchTagsInput
          .split(',')
          .map(t => t.trim())
          .filter(Boolean)
      )
    );

    setUploadState({ active: true, current: 0, total: incoming.length, fileName: incoming[0].name });
    const uploaded: TenantFile[] = [];
    let completed = 0;
    let failed = 0;
    const CONCURRENCY = 4;

    const uploadOne = async (file: File) => {
      try {
        const fileId = `file_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const gcsPath = `tenants/${churchId}/uploads/${fileId}_${file.name}`;
        const sRef = storageRef(storage, gcsPath);
        await uploadBytesResumable(sRef, file);
        const publicUrl = await getDownloadURL(sRef);

        // Generate & upload lightweight thumbnail
        let thumbnailUrl: string | undefined;
        let thumbnailGcsPath: string | undefined;
        const thumbBlob = await createImageThumbnail(file, 640, 0.8);
        if (thumbBlob) {
          try {
            thumbnailGcsPath = `tenants/${churchId}/uploads/thumb_${fileId}.jpg`;
            const tRef = storageRef(storage, thumbnailGcsPath);
            await uploadBytesResumable(tRef, thumbBlob, { contentType: 'image/jpeg' });
            thumbnailUrl = await getDownloadURL(tRef);
          } catch {
            // non-fatal
          }
        }

        const tenantFile: TenantFile = {
          id: fileId,
          churchId,
          uploaderUid: currentUser.id,
          originalName: file.name,
          mimeType: file.type || 'image/jpeg',
          sizeBytes: file.size,
          publicUrl,
          gcsPath,
          createdAt: Date.now(),
          tags: batchTags,
          albumId: album.id,
          eventDate: album.eventDate,
          weekendKey: album.weekendKey,
          eventId: album.eventId,
          eventName: album.eventName,
          thumbnailUrl,
          thumbnailGcsPath,
          uploadSource: 'team',
          approvalStatus: 'approved',
        };

        await firestore.saveTenantFile(tenantFile);
        uploaded.push(tenantFile);
        onAddFiles([tenantFile]);

        // Fire-and-forget AI visual indexing (images only)
        if (!isVideoFile(tenantFile)) {
          triggerAiIndex(fileId);
        }
      } catch (err) {
        console.error(`Failed to upload ${file.name}:`, err);
        failed++;
      } finally {
        completed++;
        setUploadState({
          active: true,
          current: completed,
          total: incoming.length,
          fileName: file.name,
        });
      }
    };

    try {
      for (let i = 0; i < incoming.length; i += CONCURRENCY) {
        const chunk = incoming.slice(i, i + CONCURRENCY);
        await Promise.all(chunk.map(uploadOne));
      }

      if (uploaded.length > 0) {
        const updatedAlbum: PhotoAlbum = {
          ...album,
          photoCount: approvedPhotos.length + uploaded.length,
          coverFileId: album.coverFileId || uploaded[0].id,
          coverUrl: album.coverUrl || uploaded[0].thumbnailUrl || uploaded[0].publicUrl,
          updatedAt: Date.now(),
        };
        await onUpdateAlbum(updatedAlbum);
        showToast(
          failed > 0
            ? `Uploaded ${uploaded.length} photo${uploaded.length > 1 ? 's' : ''} (${failed} failed).`
            : `Uploaded ${uploaded.length} photo${uploaded.length > 1 ? 's' : ''}!`,
          failed > 0 ? 'error' : 'success'
        );
      } else {
        showToast('Failed to upload selected photos.', 'error');
      }
    } finally {
      setUploadState({ active: false, current: 0, total: 0, fileName: '' });
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleApprovePhoto = async (photo: TenantFile) => {
    setApprovingId(photo.id);
    try {
      const updated: TenantFile = {
        ...photo,
        approvalStatus: 'approved',
        reviewedByUid: currentUser.id,
        reviewedAt: Date.now(),
      };
      await firestore.saveTenantFile(updated);
      onUpdateFile(updated);

      await onUpdateAlbum({
        ...album,
        photoCount: approvedPhotos.length + 1,
        pendingCount: Math.max(0, pendingPhotos.length - 1),
        coverFileId: album.coverFileId || photo.id,
        coverUrl: album.coverUrl || photo.thumbnailUrl || photo.publicUrl,
        updatedAt: Date.now(),
      });

      triggerAiIndex(photo.id);
      showToast('Photo approved and added to album!');
    } catch {
      showToast('Failed to approve photo.', 'error');
    } finally {
      setApprovingId(null);
    }
  };

  const handleApproveAll = async () => {
    if (pendingPhotos.length === 0) return;
    setApprovingId('ALL');
    try {
      const now = Date.now();
      for (const photo of pendingPhotos) {
        const updated: TenantFile = {
          ...photo,
          approvalStatus: 'approved',
          reviewedByUid: currentUser.id,
          reviewedAt: now,
        };
        await firestore.saveTenantFile(updated);
        onUpdateFile(updated);
        triggerAiIndex(photo.id);
      }
      await onUpdateAlbum({
        ...album,
        photoCount: approvedPhotos.length + pendingPhotos.length,
        pendingCount: 0,
        coverFileId: album.coverFileId || pendingPhotos[0].id,
        coverUrl: album.coverUrl || pendingPhotos[0].thumbnailUrl || pendingPhotos[0].publicUrl,
        updatedAt: now,
      });
      setSubTab('approved');
      showToast(`Approved all ${pendingPhotos.length} guest photos!`);
    } catch {
      showToast('Failed to approve all photos.', 'error');
    } finally {
      setApprovingId(null);
    }
  };

  const handleRejectPhoto = async (photo: TenantFile) => {
    setApprovingId(photo.id);
    try {
      try {
        await deleteObject(storageRef(storage, photo.gcsPath));
        if (photo.thumbnailGcsPath) {
          await deleteObject(storageRef(storage, photo.thumbnailGcsPath)).catch(() => {});
        }
      } catch {
        // ignore missing object
      }
      await onDeleteFile(photo);
      await onUpdateAlbum({
        ...album,
        pendingCount: Math.max(0, pendingPhotos.length - 1),
        updatedAt: Date.now(),
      });
    } finally {
      setApprovingId(null);
    }
  };

  const handleSetCover = async (photo: TenantFile) => {
    try {
      await onUpdateAlbum({
        ...album,
        coverFileId: photo.id,
        coverUrl: photo.thumbnailUrl || photo.publicUrl,
        updatedAt: Date.now(),
      });
      showToast('Album cover updated!');
    } catch {
      showToast('Failed to update album cover.', 'error');
    }
  };

  const handleAddTagToPhoto = async (photo: TenantFile, rawTag: string) => {
    const clean = rawTag.trim();
    if (!clean) return;
    const nextTags = Array.from(new Set([...(photo.tags || []), clean]));
    const updated: TenantFile = { ...photo, tags: nextTags };
    await firestore.saveTenantFile(updated);
    onUpdateFile(updated);
    setQuickTagInput('');
  };

  const handleRemoveTagFromPhoto = async (photo: TenantFile, tagToRemove: string) => {
    const nextTags = (photo.tags || []).filter(t => t !== tagToRemove);
    const updated: TenantFile = { ...photo, tags: nextTags };
    await firestore.saveTenantFile(updated);
    onUpdateFile(updated);
  };

  const handleSaveCaption = async (photo: TenantFile) => {
    const updated: TenantFile = { ...photo, caption: captionDraft.trim() || undefined };
    await firestore.saveTenantFile(updated);
    onUpdateFile(updated);
    showToast('Caption saved.');
  };

  const activePhoto = lightboxIdx !== null ? activeList[lightboxIdx] : null;

  return (
    <div className="space-y-5">
      {/* Album Header */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-sm">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <button
              onClick={onBack}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline mb-1"
            >
              <ArrowLeft size={14} /> Back to Albums
            </button>
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-2xl font-bold text-slate-900 dark:text-white">{album.title}</h2>
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-xs font-semibold">
                <Calendar size={12} /> {weekLabel.title}
              </span>
              {album.eventName && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 text-xs font-semibold">
                  <Sparkles size={12} /> {album.eventName}
                </span>
              )}
            </div>
            {album.description && (
              <p className="text-sm text-slate-500 dark:text-slate-400">{album.description}</p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={onOpenGuestUpload}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors ${
                album.guestUploadEnabled
                  ? 'bg-indigo-50 dark:bg-indigo-950/50 border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300'
                  : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50'
              }`}
            >
              <QrCode size={15} />
              {album.guestUploadEnabled ? 'Guest QR Active' : 'Guest Upload QR'}
            </button>

            <button
              onClick={onOpenShareGallery}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors ${
                album.publicGalleryEnabled
                  ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                  : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50'
              }`}
            >
              <Share2 size={15} />
              {album.publicGalleryEnabled ? 'Gallery Public' : 'Share Gallery'}
            </button>

            <button
              onClick={onOpenEditAlbum}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50"
            >
              <Edit2 size={14} /> Edit
            </button>
          </div>
        </div>
      </div>

      {/* Team Batch Upload & Tag-As-You-Go Bar */}
      {canUpload && (
        <div
          onDragOver={e => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={e => {
            e.preventDefault();
            setIsDragging(false);
            if (e.dataTransfer.files?.length) handleBatchUpload(e.dataTransfer.files);
          }}
          className={`rounded-2xl border-2 border-dashed p-5 transition-colors ${
            isDragging
              ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/40'
              : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900'
          }`}
        >
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-xl bg-indigo-50 dark:bg-indigo-950/70 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                {uploadState.active ? <Loader2 size={22} className="animate-spin" /> : <UploadCloud size={22} />}
              </div>
              <div>
                <div className="font-semibold text-sm text-slate-900 dark:text-white">
                  {uploadState.active
                    ? `Uploading ${uploadState.current} of ${uploadState.total}: ${uploadState.fileName}`
                    : 'Drag & drop photos here or browse to upload'}
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Photos are auto-indexed for AI search and tagged with the tags below as you go.
                </p>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
              <div className="relative">
                <Tag size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={batchTagsInput}
                  onChange={e => setBatchTagsInput(e.target.value)}
                  placeholder="Tag batch (e.g. baptism, stage)"
                  className="pl-8 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-800 dark:text-slate-200 w-full sm:w-56 outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*,video/*"
                multiple
                className="hidden"
                onChange={e => {
                  if (e.target.files && e.target.files.length > 0) {
                    const picked = Array.from(e.target.files) as File[];
                    e.target.value = '';
                    handleBatchUpload(picked);
                  }
                }}
              />
              <button
                type="button"
                disabled={uploadState.active}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold shadow-sm"
              >
                <Plus size={15} /> Add Photos
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Sub-tabs: Approved vs Pending Guest Uploads */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl bg-slate-200/70 dark:bg-slate-800 p-1">
          <button
            onClick={() => setSubTab('approved')}
            className={`px-4 py-1.5 rounded-lg text-xs font-semibold transition-all ${
              subTab === 'approved'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Album Photos ({approvedPhotos.length})
          </button>
          <button
            onClick={() => setSubTab('pending')}
            className={`px-4 py-1.5 rounded-lg text-xs font-semibold transition-all inline-flex items-center gap-1.5 ${
              subTab === 'pending'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <Clock size={13} />
            Pending Guest Review
            {pendingPhotos.length > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-amber-500 text-white text-[10px] font-bold">
                {pendingPhotos.length}
              </span>
            )}
          </button>
        </div>

        {subTab === 'pending' && pendingPhotos.length > 0 && (
          <button
            onClick={handleApproveAll}
            disabled={approvingId !== null}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-sm"
          >
            <CheckCircle size={14} /> Approve All ({pendingPhotos.length})
          </button>
        )}
      </div>

      {/* Photo Grid */}
      {activeList.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-12 text-center">
          <ImageIcon size={36} className="mx-auto text-slate-300 dark:text-slate-700 mb-3" />
          <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
            {subTab === 'pending' ? 'No guest photos waiting for review' : 'No photos in this album yet'}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {subTab === 'pending'
              ? 'Turn on Guest Uploads to generate a QR code for your church.'
              : 'Drop photos above or turn on Guest Uploads to collect photos from your church.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-3.5">
          {activeList.map((photo, idx) => (
            <div
              key={photo.id}
              className="group bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-sm hover:shadow-md transition-all flex flex-col"
            >
              <div
                onClick={() => {
                  setLightboxIdx(idx);
                  setCaptionDraft(photo.caption || '');
                }}
                className="relative aspect-square bg-slate-100 dark:bg-slate-800 cursor-pointer overflow-hidden"
              >
                {isVideoFile(photo) ? (
                  <div className="relative w-full h-full bg-slate-950">
                    <video
                      src={photo.publicUrl || `/f/${photo.id}`}
                      muted
                      preload="metadata"
                      className="w-full h-full object-cover opacity-85 group-hover:opacity-100 transition"
                    />
                    <div className="absolute inset-0 flex items-center justify-center">
                      <div className="w-12 h-12 rounded-full bg-black/65 text-white flex items-center justify-center shadow-lg group-hover:scale-110 transition-transform">
                        <Play size={20} fill="currentColor" className="ml-0.5" />
                      </div>
                    </div>
                  </div>
                ) : (
                  <img
                    src={photo.thumbnailUrl || photo.publicUrl}
                    alt={photo.caption || photo.originalName}
                    loading="lazy"
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                  />
                )}
                {album.coverFileId === photo.id && (
                  <span className="absolute top-2 left-2 px-2 py-0.5 rounded-full bg-indigo-600/90 text-white text-[10px] font-bold flex items-center gap-1">
                    <Star size={10} fill="currentColor" /> Cover
                  </span>
                )}
                {photo.uploadSource === 'guest' && (
                  <span className="absolute top-2 right-2 px-2 py-0.5 rounded-full bg-amber-500/90 text-white text-[10px] font-bold">
                    Guest
                  </span>
                )}
                {photo.aiIndexedAt && (
                  <span
                    title={photo.aiDescription || 'AI Search Indexed'}
                    className="absolute bottom-2 right-2 p-1 rounded-full bg-black/50 text-indigo-300"
                  >
                    <Sparkles size={11} />
                  </span>
                )}
              </div>

              <div className="p-2.5 flex-1 flex flex-col justify-between gap-2">
                <div>
                  {photo.guestUploaderName && (
                    <div className="text-[11px] font-semibold text-amber-700 dark:text-amber-400 truncate">
                      From {photo.guestUploaderName}
                    </div>
                  )}
                  {photo.caption && (
                    <p className="text-xs text-slate-700 dark:text-slate-300 line-clamp-1">{photo.caption}</p>
                  )}
                  <div className="flex flex-wrap gap-1 mt-1">
                    {(photo.tags || []).slice(0, 3).map(t => (
                      <span
                        key={t}
                        className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-medium text-slate-600 dark:text-slate-300"
                      >
                        #{t}
                      </span>
                    ))}
                    {(photo.tags?.length || 0) > 3 && (
                      <span className="text-[10px] text-slate-400">+{(photo.tags?.length || 0) - 3}</span>
                    )}
                  </div>
                </div>

                {subTab === 'pending' ? (
                  <div className="flex items-center gap-1.5 pt-1 border-t border-slate-100 dark:border-slate-800">
                    <button
                      onClick={() => handleApprovePhoto(photo)}
                      disabled={approvingId === photo.id}
                      className="flex-1 inline-flex items-center justify-center gap-1 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold"
                    >
                      <CheckCircle size={12} /> Approve
                    </button>
                    <button
                      onClick={() => handleRejectPhoto(photo)}
                      disabled={approvingId === photo.id}
                      className="p-1.5 rounded-lg bg-red-50 dark:bg-red-950/40 text-red-600 hover:bg-red-100"
                      title="Reject & Delete"
                    >
                      <XCircle size={14} />
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center justify-between pt-1 border-t border-slate-100 dark:border-slate-800">
                    <button
                      onClick={() => handleSetCover(photo)}
                      className="text-[11px] text-slate-500 hover:text-indigo-600 dark:hover:text-indigo-400 inline-flex items-center gap-1"
                      title="Set as album cover"
                    >
                      <Star size={12} /> Cover
                    </button>
                    <div className="flex items-center gap-1">
                      {photo.publicUrl && (
                        <button
                          onClick={() => {
                            navigator.clipboard.writeText(photo.publicUrl!);
                            showToast('Image URL copied!');
                          }}
                          className="p-1 text-slate-400 hover:text-indigo-500"
                          title="Copy image URL"
                        >
                          <Copy size={13} />
                        </button>
                      )}
                      <button
                        onClick={() => onDeleteFile(photo)}
                        className="p-1 text-slate-400 hover:text-red-500"
                        title="Delete photo"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Lightbox with Inline Tag-As-You-Go */}
      {activePhoto && lightboxIdx !== null && (
        <div className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-sm flex items-center justify-center p-4">
          <button
            onClick={() => setLightboxIdx(null)}
            className="absolute top-4 right-4 p-2 rounded-full bg-white/10 hover:bg-white/20 text-white"
          >
            <X size={22} />
          </button>

          {lightboxIdx > 0 && (
            <button
              onClick={() => {
                const next = lightboxIdx - 1;
                setLightboxIdx(next);
                setCaptionDraft(activeList[next].caption || '');
              }}
              className="absolute left-4 top-1/2 -translate-y-1/2 p-2.5 rounded-full bg-white/10 hover:bg-white/20 text-white"
            >
              <ChevronLeft size={24} />
            </button>
          )}
          {lightboxIdx < activeList.length - 1 && (
            <button
              onClick={() => {
                const next = lightboxIdx + 1;
                setLightboxIdx(next);
                setCaptionDraft(activeList[next].caption || '');
              }}
              className="absolute right-4 top-1/2 -translate-y-1/2 p-2.5 rounded-full bg-white/10 hover:bg-white/20 text-white"
            >
              <ChevronRight size={24} />
            </button>
          )}

          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-5xl w-full max-h-[88vh] overflow-hidden grid grid-cols-1 lg:grid-cols-3 shadow-2xl">
            <div className="lg:col-span-2 bg-black flex items-center justify-center min-h-[300px] max-h-[60vh] lg:max-h-[88vh]">
              {isVideoFile(activePhoto) ? (
                <video
                  key={activePhoto.id}
                  src={activePhoto.publicUrl || `/f/${activePhoto.id}`}
                  controls
                  autoPlay
                  playsInline
                  className="max-w-full max-h-full w-full"
                />
              ) : (
                <img
                  src={activePhoto.publicUrl}
                  alt={activePhoto.originalName}
                  className="max-w-full max-h-full object-contain"
                />
              )}
            </div>

            <div className="p-5 flex flex-col justify-between gap-4 overflow-y-auto">
              <div className="space-y-4">
                <div>
                  <div className="text-xs text-slate-400 font-mono truncate">{activePhoto.originalName}</div>
                  {activePhoto.guestUploaderName && (
                    <div className="text-xs font-semibold text-amber-600 dark:text-amber-400 mt-1">
                      Submitted by {activePhoto.guestUploaderName}
                    </div>
                  )}
                </div>

                {/* Inline Tag-as-you-go */}
                <div>
                  <label className="text-xs font-bold uppercase tracking-wide text-slate-500 flex items-center gap-1.5 mb-2">
                    <Tag size={12} /> Tags (Tag as you go)
                  </label>
                  <div className="flex flex-wrap gap-1.5 mb-2">
                    {(activePhoto.tags || []).map(tag => (
                      <span
                        key={tag}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-xs font-medium"
                      >
                        #{tag}
                        <button
                          onClick={() => handleRemoveTagFromPhoto(activePhoto, tag)}
                          className="hover:text-red-500"
                        >
                          <X size={11} />
                        </button>
                      </span>
                    ))}
                  </div>
                  <form
                    onSubmit={e => {
                      e.preventDefault();
                      handleAddTagToPhoto(activePhoto, quickTagInput);
                    }}
                    className="flex gap-1.5"
                  >
                    <input
                      type="text"
                      value={quickTagInput}
                      onChange={e => setQuickTagInput(e.target.value)}
                      placeholder="Add tag & press Enter..."
                      className="flex-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                    <button
                      type="submit"
                      className="px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-semibold"
                    >
                      Add
                    </button>
                  </form>
                </div>

                {/* Caption */}
                <div>
                  <label className="text-xs font-bold uppercase tracking-wide text-slate-500 mb-1.5 block">
                    Caption
                  </label>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={captionDraft}
                      onChange={e => setCaptionDraft(e.target.value)}
                      placeholder="Add a caption..."
                      className="flex-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                    <button
                      onClick={() => handleSaveCaption(activePhoto)}
                      className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold hover:bg-slate-200"
                    >
                      Save
                    </button>
                  </div>
                </div>

                {/* AI Visual Description */}
                {activePhoto.aiDescription && (
                  <div className="p-3 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/40 border border-indigo-100 dark:border-indigo-900/60 space-y-1.5">
                    <div className="text-[11px] font-bold text-indigo-700 dark:text-indigo-300 flex items-center gap-1">
                      <Sparkles size={12} /> AI Visual Index
                    </div>
                    <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                      {activePhoto.aiDescription}
                    </p>
                    {activePhoto.aiTags && activePhoto.aiTags.length > 0 && (
                      <div className="flex flex-wrap gap-1 pt-1">
                        {activePhoto.aiTags.slice(0, 8).map(t => (
                          <span key={t} className="text-[10px] px-1.5 py-0.5 rounded bg-white/80 dark:bg-slate-900 text-indigo-600 dark:text-indigo-300">
                            {t}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                {activePhoto.publicUrl && (
                  <a
                    href={activePhoto.publicUrl}
                    download={activePhoto.originalName}
                    target="_blank"
                    rel="noreferrer"
                    className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold"
                  >
                    <Download size={14} /> Download Original
                  </a>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
