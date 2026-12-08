import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { Church, User, TenantFile, PhotoAlbum, PcoRegistrationEvent, PhotoSearchResult } from '../types';
import { firestore } from '../services/firestoreService';
import { storage } from '../services/firebase';
import { ref as storageRef, uploadBytesResumable, getDownloadURL, deleteObject } from 'firebase/storage';
import {
  FolderOpen, UploadCloud, Trash2, File as FileIcon,
  Image as ImageIcon, Video, Music, FileText, Loader2, Copy,
  Folder, Plus, Edit2, Tag, X, HardDrive, Calendar, Sparkles,
  Search, QrCode, Share2, Clock, CheckCircle, XCircle, Images, Play, Download
} from 'lucide-react';
import { ToolPage, ToolHeader, ToolButton, ToolEmptyState } from './tool-shell';
import { AlbumFormModal, AlbumGuestUploadModal, AlbumShareModal } from './AlbumModals';
import { PhotoAlbumDetail } from './PhotoAlbumDetail';
import {
  toDateKey,
  getCalendarWeekKey,
  formatCalendarWeekLabel,
  createImageThumbnail,
} from '../services/photoUtils';
import { getAuthJsonHeaders } from '../services/authHeaders';

interface FileManagerProps {
  churchId: string;
  currentUser: User;
  church?: Church;
  files?: TenantFile[];
  setFiles?: React.Dispatch<React.SetStateAction<TenantFile[]>>;
  isLoading?: boolean;
  loadFiles?: () => Promise<void>;
}

type MainTab = 'albums' | 'weeks' | 'pending' | 'files';

export const FileManager: React.FC<FileManagerProps> = ({
  churchId,
  currentUser,
  church,
  files: propFiles,
  setFiles: propSetFiles,
  isLoading: propIsLoading,
  loadFiles: propLoadFiles,
}) => {
  const [localFiles, setLocalFiles] = useState<TenantFile[]>([]);
  const [localIsLoading, setLocalIsLoading] = useState(true);
  const [albums, setAlbums] = useState<PhotoAlbum[]>([]);
  const [events, setEvents] = useState<PcoRegistrationEvent[]>([]);
  const [activeTab, setActiveTab] = useState<MainTab>('albums');
  const [selectedAlbumId, setSelectedAlbumId] = useState<string | null>(null);

  // Filters
  const [selectedWeekFilter, setSelectedWeekFilter] = useState<string>('');
  const [selectedEventFilter, setSelectedEventFilter] = useState<string>('');

  // AI Semantic Search state
  const [searchQuery, setSearchQuery] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<PhotoSearchResult[] | null>(null);
  const [isBackfilling, setIsBackfilling] = useState(false);

  // Modals
  const [showAlbumForm, setShowAlbumForm] = useState(false);
  const [editingAlbum, setEditingAlbum] = useState<PhotoAlbum | null>(null);
  const [guestModalAlbum, setGuestModalAlbum] = useState<PhotoAlbum | null>(null);
  const [shareModalAlbum, setShareModalAlbum] = useState<PhotoAlbum | null>(null);
  const [playingVideo, setPlayingVideo] = useState<TenantFile | null>(null);

  const isVideoFile = (file: Pick<TenantFile, 'mimeType' | 'originalName'>) =>
    (file.mimeType || '').startsWith('video/') ||
    /\.(mp4|mov|webm|m4v|ogg|ogv)$/i.test(file.originalName || '');

  const files = propFiles ?? localFiles;
  const setFiles = propSetFiles ?? setLocalFiles;
  const isLoading = propIsLoading ?? localIsLoading;

  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Legacy folders & file edit modal
  const [currentFolder, setCurrentFolder] = useState<string>('');
  const [editingFile, setEditingFile] = useState<TenantFile | null>(null);
  const [editFolder, setEditFolder] = useState('');
  const [editTags, setEditTags] = useState('');
  const [editEventDate, setEditEventDate] = useState('');
  const [editEventName, setEditEventName] = useState('');
  const [editAlbumId, setEditAlbumId] = useState('');

  const showToast = useCallback((msg: string, type: 'success' | 'error' = 'success') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 4000);
  }, []);

  const loadFiles = useCallback(async () => {
    if (propLoadFiles) {
      await propLoadFiles();
      return;
    }
    setLocalIsLoading(true);
    try {
      const data = await firestore.getTenantFiles(churchId);
      setLocalFiles(data);
    } catch (e) {
      console.error('Failed to load files', e);
      showToast('Failed to load files.', 'error');
    } finally {
      setLocalIsLoading(false);
    }
  }, [churchId, propLoadFiles, showToast]);

  const loadAlbumsAndEvents = useCallback(async () => {
    try {
      const [albumList, eventList] = await Promise.all([
        firestore.getPhotoAlbums(churchId),
        firestore.getRegistrations(churchId).catch(() => []),
      ]);
      setAlbums(albumList as PhotoAlbum[]);
      setEvents(eventList);
    } catch (e) {
      console.error('Failed to load albums/events', e);
    }
  }, [churchId]);

  useEffect(() => {
    if (!propFiles) {
      loadFiles();
    }
    loadAlbumsAndEvents();
  }, [propFiles, loadFiles, loadAlbumsAndEvents]);

  useEffect(() => {
    setCurrentFolder('');
    setEditingFile(null);
    setSelectedAlbumId(null);
    setSearchResults(null);
    setSearchQuery('');
  }, [churchId]);

  const handleSaveAlbum = async (album: PhotoAlbum) => {
    await firestore.savePhotoAlbum(album);
    setAlbums(prev => {
      const exists = prev.some(a => a.id === album.id);
      const next = exists ? prev.map(a => (a.id === album.id ? album : a)) : [album, ...prev];
      return next.sort((a, b) => (b.eventDate || '').localeCompare(a.eventDate || ''));
    });
    if (guestModalAlbum?.id === album.id) setGuestModalAlbum(album);
    if (shareModalAlbum?.id === album.id) setShareModalAlbum(album);
  };

  const handleDeleteAlbum = async (album: PhotoAlbum) => {
    if (!window.confirm(`Delete album "${album.title}"? Photos inside will remain in All Files.`)) return;
    try {
      await firestore.deletePhotoAlbum(album.id, churchId);
      setAlbums(prev => prev.filter(a => a.id !== album.id));
      if (selectedAlbumId === album.id) setSelectedAlbumId(null);
      showToast('Album deleted.');
    } catch {
      showToast('Failed to delete album.', 'error');
    }
  };

  const handleFilesUpload = async (fileList: FileList | File[]) => {
    const incoming = Array.from(fileList);
    if (incoming.length === 0) return;

    const targetAlbum = selectedAlbum;
    const filesToUpload = targetAlbum
      ? incoming.filter(
          f =>
            f.type?.startsWith('image/') ||
            f.type?.startsWith('video/') ||
            /\.(jpe?g|png|gif|webp|heic|heif|avif|bmp|tiff?|mp4|mov|webm|m4v)$/i.test(f.name)
        )
      : incoming;

    if (filesToUpload.length === 0) {
      showToast('Please select image or video files to add to this album.', 'error');
      return;
    }

    setIsUploading(true);
    setUploadProgress(0);

    const uploaded: TenantFile[] = [];
    let completed = 0;
    let failed = 0;
    const CONCURRENCY = 4;

    const uploadOne = async (file: File) => {
      try {
        const fileId = `file_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const gcsPath = `tenants/${churchId}/uploads/${fileId}_${file.name}`;
        const sRef = storageRef(storage, gcsPath);

        const task = uploadBytesResumable(sRef, file);
        await new Promise<void>((resolve, reject) => {
          task.on(
            'state_changed',
            snapshot => {
              if (filesToUpload.length === 1 && snapshot.totalBytes > 0) {
                setUploadProgress((snapshot.bytesTransferred / snapshot.totalBytes) * 100);
              }
            },
            reject,
            () => resolve()
          );
        });

        const publicUrl = await getDownloadURL(sRef);
        const isVideo = file.type?.startsWith('video/');
        const isImage =
          file.type?.startsWith('image/') ||
          /\.(jpe?g|png|gif|webp|heic|heif|avif|bmp|tiff?)$/i.test(file.name);

        let thumbnailUrl: string | undefined;
        let thumbnailGcsPath: string | undefined;
        if (isImage) {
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
        }

        const todayKey = targetAlbum?.eventDate || toDateKey();
        const tenantFile: TenantFile = {
          id: fileId,
          churchId,
          uploaderUid: currentUser.id,
          originalName: file.name,
          mimeType: file.type || (isImage ? 'image/jpeg' : 'application/octet-stream'),
          sizeBytes: file.size,
          publicUrl,
          gcsPath,
          createdAt: Date.now(),
          folder: targetAlbum ? undefined : currentFolder || undefined,
          tags: targetAlbum?.tags ? [...targetAlbum.tags] : [],
          albumId: targetAlbum?.id,
          eventDate: todayKey,
          weekendKey: targetAlbum?.weekendKey || getCalendarWeekKey(todayKey),
          eventId: targetAlbum?.eventId,
          eventName: targetAlbum?.eventName,
          thumbnailUrl,
          thumbnailGcsPath,
          uploadSource: 'team',
          approvalStatus: 'approved',
          processingStatus: isVideo ? 'processing' : undefined,
        };

        await firestore.saveTenantFile(tenantFile);
        uploaded.push(tenantFile);
        setFiles(prev => [tenantFile, ...prev]);

        if (isVideo) {
          fetch('/api/files/process-video', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ fileId, churchId, gcsPath }),
          }).catch(() => {});
        } else if (isImage) {
          getAuthJsonHeaders()
            .then(headers =>
              fetch('/api/files/index-photo', {
                method: 'POST',
                headers,
                body: JSON.stringify({ churchId, fileId }),
              })
            )
            .catch(() => {});
        }
      } catch (e) {
        console.error(`Upload failed for ${file.name}:`, e);
        failed++;
      } finally {
        completed++;
        setUploadProgress(Math.round((completed / filesToUpload.length) * 100));
      }
    };

    try {
      for (let i = 0; i < filesToUpload.length; i += CONCURRENCY) {
        const chunk = filesToUpload.slice(i, i + CONCURRENCY);
        await Promise.all(chunk.map(uploadOne));
      }

      if (targetAlbum && uploaded.length > 0) {
        const existingApproved = files.filter(
          f => f.albumId === targetAlbum.id && (!f.approvalStatus || f.approvalStatus === 'approved')
        ).length;
        await handleSaveAlbum({
          ...targetAlbum,
          photoCount: existingApproved + uploaded.length,
          coverFileId: targetAlbum.coverFileId || uploaded[0].id,
          coverUrl: targetAlbum.coverUrl || uploaded[0].thumbnailUrl || uploaded[0].publicUrl,
          updatedAt: Date.now(),
        });
      }

      if (uploaded.length > 0 && failed === 0) {
        showToast(
          uploaded.length === 1
            ? 'File uploaded successfully!'
            : `Uploaded ${uploaded.length} files successfully!`
        );
      } else if (uploaded.length > 0 && failed > 0) {
        showToast(`Uploaded ${uploaded.length} files (${failed} failed).`, 'error');
      } else {
        showToast('File upload failed.', 'error');
      }
    } finally {
      setIsUploading(false);
      setUploadProgress(0);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleDelete = async (file: TenantFile) => {
    if (!window.confirm(`Are you sure you want to delete "${file.originalName}"?`)) return;

    try {
      const sRef = storageRef(storage, file.gcsPath);
      try {
        await deleteObject(sRef);
        if (file.thumbnailGcsPath) {
          await deleteObject(storageRef(storage, file.thumbnailGcsPath)).catch(() => {});
        }
      } catch (e: any) {
        if (e.code !== 'storage/object-not-found') throw e;
      }

      await firestore.deleteTenantFile(file.id);
      setFiles(prev => prev.filter(f => f.id !== file.id));
      showToast('File deleted successfully.');
    } catch (e: any) {
      console.error('Delete failed', e);
      showToast('Failed to delete file.', 'error');
    }
  };

  const saveEdit = async () => {
    if (!editingFile) return;
    const tagsArray = editTags.split(',').map(t => t.trim()).filter(Boolean);
    const evDate = editEventDate || editingFile.eventDate || toDateKey(editingFile.createdAt);
    const updated: TenantFile = {
      ...editingFile,
      folder: editFolder.trim() || undefined,
      tags: tagsArray,
      eventDate: evDate,
      weekendKey: getCalendarWeekKey(evDate),
      eventName: editEventName.trim() || undefined,
      albumId: editAlbumId || undefined,
    };

    try {
      await firestore.saveTenantFile(updated);
      setFiles(prev => prev.map(f => (f.id === updated.id ? updated : f)));
      setEditingFile(null);
      showToast('File details updated.');
    } catch (e) {
      console.error('Update failed', e);
      showToast('Failed to update file.', 'error');
    }
  };

  const handleAiSearch = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const q = searchQuery.trim();
    if (!q) {
      setSearchResults(null);
      return;
    }
    setIsSearching(true);
    try {
      const headers = await getAuthJsonHeaders();
      const resp = await fetch('/api/files/search', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          churchId,
          query: q,
          weekendKey: selectedWeekFilter || undefined,
        }),
      });
      if (!resp.ok) throw new Error('Search failed');
      const data = await resp.json();
      setSearchResults(data.results || []);
    } catch (err: any) {
      console.error('AI search error:', err);
      showToast('Photo search failed. Please try again.', 'error');
    } finally {
      setIsSearching(false);
    }
  };

  const handleBackfillIndex = async () => {
    setIsBackfilling(true);
    try {
      const headers = await getAuthJsonHeaders();
      const resp = await fetch('/api/files/index-backfill', {
        method: 'POST',
        headers,
        body: JSON.stringify({ churchId, limit: 25 }),
      });
      if (!resp.ok) throw new Error('Indexing failed');
      const data = await resp.json();
      showToast(
        `Indexed ${data.indexed} photo${data.indexed === 1 ? '' : 's'} for AI search${
          data.remaining > 0 ? ` (${data.remaining} remaining)` : ''
        }.`
      );
      await loadFiles();
    } catch {
      showToast('Failed to index existing photos.', 'error');
    } finally {
      setIsBackfilling(false);
    }
  };

  const handleQuickApprovePending = async (photo: TenantFile) => {
    try {
      const updated: TenantFile = {
        ...photo,
        approvalStatus: 'approved',
        reviewedByUid: currentUser.id,
        reviewedAt: Date.now(),
      };
      await firestore.saveTenantFile(updated);
      setFiles(prev => prev.map(f => (f.id === photo.id ? updated : f)));

      if (photo.albumId) {
        const album = albums.find(a => a.id === photo.albumId);
        if (album) {
          await handleSaveAlbum({
            ...album,
            photoCount: (album.photoCount || 0) + 1,
            pendingCount: Math.max(0, (album.pendingCount || 1) - 1),
            coverFileId: album.coverFileId || photo.id,
            coverUrl: album.coverUrl || photo.thumbnailUrl || photo.publicUrl,
            updatedAt: Date.now(),
          });
        }
      }
      getAuthJsonHeaders()
        .then(headers =>
          fetch('/api/files/index-photo', {
            method: 'POST',
            headers,
            body: JSON.stringify({ churchId, fileId: photo.id }),
          })
        )
        .catch(() => {});
      showToast('Photo approved!');
    } catch {
      showToast('Failed to approve photo.', 'error');
    }
  };

  const copyLink = (url: string) => {
    navigator.clipboard
      .writeText(url)
      .then(() => showToast('Link copied to clipboard!'))
      .catch(() => showToast('Failed to copy link.', 'error'));
  };

  const formatSize = (bytes?: number) => {
    if (!bytes || bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
  };

  const getFileIcon = (mimeType: string = '') => {
    const mt = mimeType || '';
    if (mt.startsWith('image/')) return <ImageIcon className="text-emerald-500" size={24} />;
    if (mt.startsWith('video/')) return <Video className="text-purple-500" size={24} />;
    if (mt.startsWith('audio/')) return <Music className="text-pink-500" size={24} />;
    if (mt.includes('pdf') || mt.includes('document') || mt.includes('text/'))
      return <FileText className="text-blue-500" size={24} />;
    return <FileIcon className="text-slate-400" size={24} />;
  };

  // Derived data
  const pendingGuestPhotos = useMemo(
    () => files.filter(f => f.approvalStatus === 'pending'),
    [files]
  );

  const unindexedImageCount = useMemo(
    () =>
      files.filter(
        f =>
          (f.mimeType || '').startsWith('image/') &&
          (!f.approvalStatus || f.approvalStatus === 'approved') &&
          !f.aiIndexedAt
      ).length,
    [files]
  );

  const allWeeks = useMemo(() => {
    const set = new Set<string>();
    albums.forEach(a => a.weekendKey && set.add(a.weekendKey));
    files.forEach(f => {
      const wk = f.weekendKey || getCalendarWeekKey(f.eventDate || f.createdAt);
      if (wk) set.add(wk);
    });
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [albums, files]);

  const allEventNames = useMemo(() => {
    const set = new Set<string>();
    albums.forEach(a => a.eventName && set.add(a.eventName));
    files.forEach(f => f.eventName && set.add(f.eventName));
    return Array.from(set).sort();
  }, [albums, files]);

  const filteredAlbums = useMemo(() => {
    return albums.filter(a => {
      if (selectedWeekFilter && a.weekendKey !== selectedWeekFilter) return false;
      if (selectedEventFilter && a.eventName !== selectedEventFilter) return false;
      return true;
    });
  }, [albums, selectedWeekFilter, selectedEventFilter]);

  const selectedAlbum = useMemo(
    () => albums.find(a => a.id === selectedAlbumId) || null,
    [albums, selectedAlbumId]
  );

  const allFolders = Array.from(new Set(files.map(f => f.folder).filter(Boolean))) as string[];
  allFolders.sort();

  const filteredFiles = files.filter(f => {
    if (f.approvalStatus === 'pending') return false;
    if (currentFolder !== '' && f.folder !== currentFolder) return false;
    if (selectedWeekFilter) {
      const wk = f.weekendKey || getCalendarWeekKey(f.eventDate || f.createdAt);
      if (wk !== selectedWeekFilter) return false;
    }
    if (selectedEventFilter && f.eventName !== selectedEventFilter) return false;
    return true;
  });

  // Group albums + loose files by calendar week for the "By Week" view
  const weeklyGroups = useMemo(() => {
    const map = new Map<string, { weekKey: string; albums: PhotoAlbum[]; looseFiles: TenantFile[] }>();
    const ensure = (wk: string) => {
      if (!map.has(wk)) map.set(wk, { weekKey: wk, albums: [], looseFiles: [] });
      return map.get(wk)!;
    };

    filteredAlbums.forEach(a => {
      const wk = a.weekendKey || getCalendarWeekKey(a.eventDate || a.createdAt);
      ensure(wk).albums.push(a);
    });

    files
      .filter(f => !f.albumId && f.approvalStatus !== 'pending')
      .forEach(f => {
        if (selectedEventFilter && f.eventName !== selectedEventFilter) return;
        const wk = f.weekendKey || getCalendarWeekKey(f.eventDate || f.createdAt);
        if (selectedWeekFilter && wk !== selectedWeekFilter) return;
        ensure(wk).looseFiles.push(f);
      });

    return Array.from(map.values()).sort((a, b) => b.weekKey.localeCompare(a.weekKey));
  }, [filteredAlbums, files, selectedWeekFilter, selectedEventFilter]);

  const albumPhotoStats = useCallback(
    (albumId: string) => {
      const inAlbum = files.filter(f => f.albumId === albumId);
      const approved = inAlbum.filter(f => !f.approvalStatus || f.approvalStatus === 'approved');
      const pending = inAlbum.filter(f => f.approvalStatus === 'pending');
      return {
        approvedCount: approved.length,
        pendingCount: pending.length,
        fallbackCover: approved[0]?.thumbnailUrl || approved[0]?.publicUrl,
      };
    },
    [files]
  );

  return (
    <div className="h-full overflow-y-auto bg-slate-50 dark:bg-slate-950 relative">
      <ToolPage className="flex flex-col min-h-full">
        {toast && (
          <div
            className={`fixed top-4 left-1/2 -translate-x-1/2 z-[100] px-5 py-3 rounded-2xl shadow-xl text-sm font-semibold text-white transition-all ${
              toast.type === 'success' ? 'bg-emerald-600' : 'bg-red-600'
            }`}
          >
            {toast.msg}
          </div>
        )}

        {/* Modals */}
        {showAlbumForm && (
          <AlbumFormModal
            churchId={churchId}
            currentUser={currentUser}
            existingAlbum={editingAlbum}
            events={events}
            onClose={() => {
              setShowAlbumForm(false);
              setEditingAlbum(null);
            }}
            onSave={handleSaveAlbum}
          />
        )}

        {guestModalAlbum && (
          <AlbumGuestUploadModal
            album={guestModalAlbum}
            churchName={church?.name}
            onClose={() => setGuestModalAlbum(null)}
            onUpdateAlbum={handleSaveAlbum}
            showToast={showToast}
          />
        )}

        {shareModalAlbum && (
          <AlbumShareModal
            album={shareModalAlbum}
            onClose={() => setShareModalAlbum(null)}
            onUpdateAlbum={handleSaveAlbum}
            showToast={showToast}
          />
        )}

        {/* Inline Video Player Modal */}
        {playingVideo && (
          <div
            className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-sm flex items-center justify-center p-4"
            onClick={() => setPlayingVideo(null)}
          >
            <div
              className="bg-slate-900 rounded-2xl border border-slate-800 shadow-2xl w-full max-w-4xl overflow-hidden flex flex-col max-h-[90vh]"
              onClick={e => e.stopPropagation()}
            >
              <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Video size={18} className="text-purple-400 shrink-0" />
                  <h3 className="font-bold text-sm text-white truncate">{playingVideo.originalName}</h3>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <a
                    href={playingVideo.publicUrl || `/f/${playingVideo.id}`}
                    download={playingVideo.originalName}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold"
                  >
                    <Download size={13} /> Download
                  </a>
                  <button
                    onClick={() => setPlayingVideo(null)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
                  >
                    <X size={18} />
                  </button>
                </div>
              </div>
              <div className="bg-black flex items-center justify-center flex-1 min-h-[260px]">
                <video
                  key={playingVideo.id}
                  src={playingVideo.publicUrl || `/f/${playingVideo.id}`}
                  controls
                  autoPlay
                  playsInline
                  className="max-w-full max-h-[75vh] w-full"
                />
              </div>
            </div>
          </div>
        )}

        {/* Edit File Modal */}
        {editingFile && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4">
            <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-md overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
                <h3 className="font-bold text-lg text-slate-900 dark:text-white">Edit File Details</h3>
                <button
                  onClick={() => setEditingFile(null)}
                  className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                >
                  <X size={20} />
                </button>
              </div>
              <div className="p-6 space-y-4">
                <div>
                  <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1 flex items-center gap-2">
                    <Images size={14} className="text-indigo-500" /> Photo Album
                  </label>
                  <select
                    value={editAlbumId}
                    onChange={e => setEditAlbumId(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-sm text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    <option value="">-- No Album --</option>
                    {albums.map(a => (
                      <option key={a.id} value={a.id}>
                        {a.title} ({a.eventDate})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1 flex items-center gap-1.5">
                      <Calendar size={14} className="text-indigo-500" /> Date
                    </label>
                    <input
                      type="date"
                      value={editEventDate}
                      onChange={e => setEditEventDate(e.target.value)}
                      className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-sm text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1 flex items-center gap-1.5">
                      <Sparkles size={14} className="text-purple-500" /> Event
                    </label>
                    <input
                      type="text"
                      value={editEventName}
                      onChange={e => setEditEventName(e.target.value)}
                      placeholder="e.g. Easter"
                      className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-sm text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1 flex items-center gap-2">
                    <Folder size={14} className="text-indigo-500" /> Folder Path
                  </label>
                  <input
                    type="text"
                    value={editFolder}
                    onChange={e => setEditFolder(e.target.value)}
                    placeholder="e.g. Marketing, Documents/Policies"
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:ring-2 focus:ring-indigo-500 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1 flex items-center gap-2">
                    <Tag size={14} className="text-pink-500" /> Tags
                  </label>
                  <input
                    type="text"
                    value={editTags}
                    onChange={e => setEditTags(e.target.value)}
                    placeholder="Comma separated tags (e.g. baptism, worship, kids)"
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:ring-2 focus:ring-indigo-500 outline-none"
                  />
                </div>
              </div>
              <div className="px-6 py-4 bg-slate-50 dark:bg-slate-800/50 flex justify-end gap-3">
                <button
                  onClick={() => setEditingFile(null)}
                  className="px-4 py-2 text-sm font-semibold text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl transition"
                >
                  Cancel
                </button>
                <button
                  onClick={saveEdit}
                  className="px-4 py-2 text-sm font-semibold bg-indigo-600 text-white hover:bg-indigo-700 rounded-xl transition shadow-lg shadow-indigo-600/20"
                >
                  Save Changes
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Header */}
        <input
          type="file"
          ref={fileInputRef}
          multiple
          accept={selectedAlbum ? 'image/*,video/*' : undefined}
          className="hidden"
          onChange={e => {
            if (e.target.files && e.target.files.length > 0) {
              const picked = Array.from(e.target.files) as File[];
              e.target.value = '';
              handleFilesUpload(picked);
            }
          }}
        />
        <ToolHeader
          tool="files"
          description="Photo albums by week & event, guest QR uploads, shareable galleries, and AI visual search."
          actions={
            <div className="flex items-center gap-2">
              <ToolButton
                variant="secondary"
                onClick={() => {
                  setEditingAlbum(null);
                  setShowAlbumForm(true);
                }}
              >
                <Plus size={16} aria-hidden="true" />
                New Album
              </ToolButton>
              <ToolButton
                variant="primary"
                onClick={() => fileInputRef.current?.click()}
                disabled={isUploading}
              >
                {isUploading ? (
                  <Loader2 size={16} className="animate-spin" aria-hidden="true" />
                ) : (
                  <UploadCloud size={16} aria-hidden="true" />
                )}
                {isUploading
                  ? `Uploading... ${Math.round(uploadProgress)}%`
                  : selectedAlbum
                    ? 'Upload Photos'
                    : 'Upload Files'}
              </ToolButton>
            </div>
          }
        />

        {/* If an album is open, render the dedicated Album Detail view */}
        {selectedAlbum ? (
          <PhotoAlbumDetail
            churchId={churchId}
            currentUser={currentUser}
            album={selectedAlbum}
            photos={files.filter(f => f.albumId === selectedAlbum.id)}
            onBack={() => setSelectedAlbumId(null)}
            onUpdateAlbum={handleSaveAlbum}
            onAddFiles={newFiles => setFiles(prev => [...newFiles, ...prev])}
            onUpdateFile={updated => setFiles(prev => prev.map(f => (f.id === updated.id ? updated : f)))}
            onDeleteFile={handleDelete}
            onOpenEditAlbum={() => {
              setEditingAlbum(selectedAlbum);
              setShowAlbumForm(true);
            }}
            onOpenGuestUpload={() => setGuestModalAlbum(selectedAlbum)}
            onOpenShareGallery={() => setShareModalAlbum(selectedAlbum)}
            showToast={showToast}
          />
        ) : (
          <>
            {/* AI Visual Search Bar */}
            <form
              onSubmit={handleAiSearch}
              className="mb-5 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-3 shadow-sm flex flex-col md:flex-row items-stretch md:items-center gap-2.5"
            >
              <div className="relative flex-1 flex items-center">
                <Sparkles size={17} className="absolute left-3.5 text-indigo-500 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={e => {
                    setSearchQuery(e.target.value);
                    if (!e.target.value.trim()) setSearchResults(null);
                  }}
                  placeholder='Search across every album by what is in the photo (e.g. "baptism", "worship night", "kids outdoors")...'
                  className="w-full pl-10 pr-9 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 outline-none focus:ring-2 focus:ring-indigo-500"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setSearchResults(null);
                    }}
                    className="absolute right-3 text-slate-400 hover:text-slate-600"
                  >
                    <X size={15} />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  disabled={isSearching || !searchQuery.trim()}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold shadow-sm shrink-0"
                >
                  {isSearching ? <Loader2 size={14} className="animate-spin" /> : <Search size={14} />}
                  AI Search
                </button>
                {unindexedImageCount > 0 && (
                  <button
                    type="button"
                    onClick={handleBackfillIndex}
                    disabled={isBackfilling}
                    title="Analyze existing photos with Gemini so they can be found with natural-language search"
                    className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 text-xs font-semibold hover:bg-indigo-100 shrink-0"
                  >
                    {isBackfilling ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}
                    Index {unindexedImageCount} Photo{unindexedImageCount === 1 ? '' : 's'}
                  </button>
                )}
              </div>
            </form>

            {/* AI Search Results Panel */}
            {searchResults !== null && (
              <div className="mb-6 bg-white dark:bg-slate-900 rounded-2xl border border-indigo-200 dark:border-indigo-900/70 p-5 shadow-sm space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Sparkles size={18} className="text-indigo-500" />
                    <h3 className="font-bold text-slate-900 dark:text-white text-sm">
                      Search results for &ldquo;{searchQuery}&rdquo; ({searchResults.length})
                    </h3>
                  </div>
                  <button
                    onClick={() => {
                      setSearchResults(null);
                      setSearchQuery('');
                    }}
                    className="text-xs font-semibold text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
                  >
                    Clear search
                  </button>
                </div>

                {searchResults.length === 0 ? (
                  <p className="text-sm text-slate-500 dark:text-slate-400 py-4 text-center">
                    No matching photos found. Try indexing older photos or describing another detail.
                  </p>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6 gap-3">
                    {searchResults.map(({ file, matchReason, albumTitle }) => (
                      <div
                        key={file.id}
                        className="group rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden bg-slate-50 dark:bg-slate-800/50 flex flex-col"
                      >
                        <a
                          href={file.publicUrl || `/f/${file.id}`}
                          target="_blank"
                          rel="noreferrer"
                          className="aspect-square block bg-slate-200 dark:bg-slate-800 overflow-hidden"
                        >
                          <img
                            src={file.thumbnailUrl || file.publicUrl}
                            alt={file.originalName}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                          />
                        </a>
                        <div className="p-2 space-y-1 flex-1 flex flex-col justify-between">
                          <div>
                            {albumTitle && (
                              <button
                                onClick={() => file.albumId && setSelectedAlbumId(file.albumId)}
                                className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline truncate block max-w-full text-left"
                              >
                                {albumTitle}
                              </button>
                            )}
                            {matchReason && (
                              <p className="text-[10px] text-slate-500 dark:text-slate-400 line-clamp-2">
                                {matchReason}
                              </p>
                            )}
                          </div>
                          {file.publicUrl && (
                            <button
                              onClick={() => copyLink(file.publicUrl!)}
                              className="text-[10px] font-semibold text-slate-600 dark:text-slate-300 hover:text-indigo-600 inline-flex items-center gap-1 pt-1"
                            >
                              <Copy size={10} /> Copy URL
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Navigation Tabs + Calendar Week & Event Filters */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 mb-5">
              <div className="inline-flex flex-wrap rounded-xl bg-slate-200/70 dark:bg-slate-800 p-1 self-start">
                {(
                  [
                    { id: 'albums', label: `Photo Albums (${albums.length})`, icon: Images },
                    { id: 'weeks', label: 'By Week', icon: Calendar },
                    { id: 'pending', label: 'Approvals', icon: Clock, badge: pendingGuestPhotos.length },
                    { id: 'files', label: `All Files (${files.filter(f => f.approvalStatus !== 'pending').length})`, icon: FolderOpen },
                  ] as const
                ).map(tab => {
                  const Icon = tab.icon;
                  const active = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      onClick={() => setActiveTab(tab.id)}
                      className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-all inline-flex items-center gap-1.5 ${
                        active
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      <Icon size={14} />
                      {tab.label}
                      {'badge' in tab && tab.badge > 0 && (
                        <span className="px-1.5 py-0.5 rounded-full bg-amber-500 text-white text-[10px] font-bold">
                          {tab.badge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={selectedWeekFilter}
                  onChange={e => setSelectedWeekFilter(e.target.value)}
                  className="px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  <option value="">All Calendar Weeks</option>
                  {allWeeks.map(wk => {
                    const lbl = formatCalendarWeekLabel(wk);
                    return (
                      <option key={wk} value={wk}>
                        {lbl.title} ({lbl.range})
                      </option>
                    );
                  })}
                </select>

                {allEventNames.length > 0 && (
                  <select
                    value={selectedEventFilter}
                    onChange={e => setSelectedEventFilter(e.target.value)}
                    className="px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    <option value="">All Events</option>
                    {allEventNames.map(ev => (
                      <option key={ev} value={ev}>
                        {ev}
                      </option>
                    ))}
                  </select>
                )}

                {(selectedWeekFilter || selectedEventFilter) && (
                  <button
                    onClick={() => {
                      setSelectedWeekFilter('');
                      setSelectedEventFilter('');
                    }}
                    className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline px-2"
                  >
                    Reset
                  </button>
                )}
              </div>
            </div>

            {/* TAB 1: PHOTO ALBUMS */}
            {activeTab === 'albums' && (
              <>
                {filteredAlbums.length === 0 ? (
                  <ToolEmptyState
                    icon={Images}
                    className="flex-1 justify-center"
                    title="No photo albums yet"
                    description="Create a photo album for a weekend or church event to let your team upload photos, collect guest photos via QR code, and share a public gallery."
                    action={
                      <ToolButton
                        variant="primary"
                        size="sm"
                        onClick={() => {
                          setEditingAlbum(null);
                          setShowAlbumForm(true);
                        }}
                      >
                        <Plus size={15} /> Create First Album
                      </ToolButton>
                    }
                  />
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5 pb-6">
                    {filteredAlbums.map(album => {
                      const stats = albumPhotoStats(album.id);
                      const cover = album.coverUrl || stats.fallbackCover;
                      const wk = formatCalendarWeekLabel(album.weekendKey || getCalendarWeekKey(album.eventDate));
                      return (
                        <div
                          key={album.id}
                          className="group bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-sm hover:shadow-lg transition-all flex flex-col"
                        >
                          <div
                            onClick={() => setSelectedAlbumId(album.id)}
                            className="relative aspect-[16/10] bg-slate-100 dark:bg-slate-800 cursor-pointer overflow-hidden"
                          >
                            {cover ? (
                              <img
                                src={cover}
                                alt={album.title}
                                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                              />
                            ) : (
                              <div className="w-full h-full flex flex-col items-center justify-center text-slate-400">
                                <Images size={34} className="mb-1 opacity-50" />
                                <span className="text-xs font-medium">No photos yet</span>
                              </div>
                            )}
                            <div className="absolute top-2.5 left-2.5 flex flex-wrap gap-1.5">
                              {album.publicGalleryEnabled && (
                                <span className="px-2 py-0.5 rounded-full bg-emerald-600/90 text-white text-[10px] font-bold flex items-center gap-1 shadow-sm">
                                  <Share2 size={10} /> Public
                                </span>
                              )}
                              {album.guestUploadEnabled && (
                                <span className="px-2 py-0.5 rounded-full bg-indigo-600/90 text-white text-[10px] font-bold flex items-center gap-1 shadow-sm">
                                  <QrCode size={10} /> Guest QR
                                </span>
                              )}
                            </div>
                            {stats.pendingCount > 0 && (
                              <span className="absolute top-2.5 right-2.5 px-2 py-0.5 rounded-full bg-amber-500 text-white text-[10px] font-bold shadow-sm">
                                {stats.pendingCount} pending
                              </span>
                            )}
                          </div>

                          <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                            <div onClick={() => setSelectedAlbumId(album.id)} className="cursor-pointer space-y-1">
                              <h3 className="font-bold text-slate-900 dark:text-white text-base line-clamp-1 group-hover:text-indigo-600 dark:group-hover:text-indigo-400">
                                {album.title}
                              </h3>
                              <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                                <span className="inline-flex items-center gap-1">
                                  <Calendar size={12} className="text-indigo-500" /> {wk.range}
                                </span>
                                <span>•</span>
                                <span>{stats.approvedCount} photo{stats.approvedCount === 1 ? '' : 's'}</span>
                              </div>
                              {album.eventName && (
                                <div className="pt-1">
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-purple-50 dark:bg-purple-950/50 text-purple-700 dark:text-purple-300 text-[11px] font-semibold">
                                    <Sparkles size={10} /> {album.eventName}
                                  </span>
                                </div>
                              )}
                            </div>

                            <div className="flex items-center justify-between pt-2.5 border-t border-slate-100 dark:border-slate-800">
                              <div className="flex items-center gap-1">
                                <button
                                  onClick={() => setGuestModalAlbum(album)}
                                  className="p-1.5 rounded-lg text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-950/40"
                                  title="Guest Upload QR Code"
                                >
                                  <QrCode size={15} />
                                </button>
                                <button
                                  onClick={() => setShareModalAlbum(album)}
                                  className="p-1.5 rounded-lg text-slate-500 hover:text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
                                  title="Shareable Public Gallery"
                                >
                                  <Share2 size={15} />
                                </button>
                                <button
                                  onClick={() => {
                                    setEditingAlbum(album);
                                    setShowAlbumForm(true);
                                  }}
                                  className="p-1.5 rounded-lg text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-950/40"
                                  title="Edit Album"
                                >
                                  <Edit2 size={15} />
                                </button>
                              </div>
                              <button
                                onClick={() => handleDeleteAlbum(album)}
                                className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                                title="Delete Album"
                              >
                                <Trash2 size={15} />
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}

            {/* TAB 2: BY CALENDAR WEEK */}
            {activeTab === 'weeks' && (
              <div className="space-y-6 pb-8">
                {weeklyGroups.length === 0 ? (
                  <ToolEmptyState
                    icon={Calendar}
                    title="No dated files or albums yet"
                    description="Create an album or upload a file to see your church media organized by calendar week."
                  />
                ) : (
                  weeklyGroups.map(group => {
                    const wk = formatCalendarWeekLabel(group.weekKey);
                    return (
                      <div
                        key={group.weekKey}
                        className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-sm space-y-4"
                      >
                        <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
                          <div className="flex items-center gap-2.5">
                            <div className="w-9 h-9 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
                              <Calendar size={18} />
                            </div>
                            <div>
                              <h3 className="font-bold text-slate-900 dark:text-white text-base">{wk.title}</h3>
                              <p className="text-xs text-slate-500 dark:text-slate-400">
                                {wk.range} • {group.albums.length} album{group.albums.length === 1 ? '' : 's'},{' '}
                                {group.looseFiles.length} standalone file{group.looseFiles.length === 1 ? '' : 's'}
                              </p>
                            </div>
                          </div>
                        </div>

                        {group.albums.length > 0 && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                            {group.albums.map(album => {
                              const stats = albumPhotoStats(album.id);
                              return (
                                <button
                                  key={album.id}
                                  onClick={() => setSelectedAlbumId(album.id)}
                                  className="text-left group rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden hover:border-indigo-400 transition-all"
                                >
                                  <div className="aspect-[16/10] bg-slate-100 dark:bg-slate-800 overflow-hidden">
                                    {album.coverUrl || stats.fallbackCover ? (
                                      <img
                                        src={album.coverUrl || stats.fallbackCover}
                                        alt={album.title}
                                        className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                                      />
                                    ) : (
                                      <div className="w-full h-full flex items-center justify-center text-slate-400">
                                        <Images size={24} />
                                      </div>
                                    )}
                                  </div>
                                  <div className="p-2.5">
                                    <div className="font-bold text-xs text-slate-900 dark:text-white truncate">
                                      {album.title}
                                    </div>
                                    <div className="text-[11px] text-slate-500 mt-0.5">
                                      {stats.approvedCount} photos {album.eventName ? `• ${album.eventName}` : ''}
                                    </div>
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        )}

                        {group.looseFiles.length > 0 && (
                          <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-2.5">
                            {group.looseFiles.map(file => {
                              const isVid = isVideoFile(file);
                              if (isVid) {
                                return (
                                  <button
                                    key={file.id}
                                    type="button"
                                    onClick={() => setPlayingVideo(file)}
                                    className="text-left group rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden bg-slate-900 hover:border-purple-400 transition"
                                  >
                                    <div className="relative aspect-square flex items-center justify-center overflow-hidden bg-slate-950">
                                      <video
                                        src={file.publicUrl || `/f/${file.id}`}
                                        muted
                                        preload="metadata"
                                        className="w-full h-full object-cover opacity-80 group-hover:opacity-100 transition"
                                      />
                                      <div className="absolute inset-0 flex items-center justify-center">
                                        <div className="w-10 h-10 rounded-full bg-black/65 text-white flex items-center justify-center shadow-lg group-hover:scale-110 transition-transform">
                                          <Play size={18} fill="currentColor" className="ml-0.5" />
                                        </div>
                                      </div>
                                    </div>
                                    <div className="p-2 text-[11px] font-medium text-slate-200 truncate">
                                      {file.originalName}
                                    </div>
                                  </button>
                                );
                              }
                              return (
                                <a
                                  key={file.id}
                                  href={file.publicUrl || `/f/${file.id}`}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden bg-slate-50 dark:bg-slate-800/50 hover:border-indigo-400 transition"
                                >
                                  <div className="aspect-square flex items-center justify-center overflow-hidden">
                                    {(file.mimeType || '').startsWith('image/') && file.publicUrl ? (
                                      <img
                                        src={file.thumbnailUrl || file.publicUrl}
                                        alt={file.originalName}
                                        className="w-full h-full object-cover"
                                      />
                                    ) : (
                                      getFileIcon(file.mimeType)
                                    )}
                                  </div>
                                  <div className="p-2 text-[11px] font-medium text-slate-700 dark:text-slate-300 truncate">
                                    {file.originalName}
                                  </div>
                                </a>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            )}

            {/* TAB 3: PENDING GUEST APPROVALS */}
            {activeTab === 'pending' && (
              <div className="pb-8">
                {pendingGuestPhotos.length === 0 ? (
                  <ToolEmptyState
                    icon={CheckCircle}
                    title="All caught up!"
                    description="There are no guest-uploaded photos waiting for review right now."
                  />
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-4">
                    {pendingGuestPhotos.map(photo => {
                      const album = albums.find(a => a.id === photo.albumId);
                      return (
                        <div
                          key={photo.id}
                          className="bg-white dark:bg-slate-900 rounded-2xl border border-amber-200 dark:border-amber-900/60 overflow-hidden shadow-sm flex flex-col"
                        >
                          <a
                            href={photo.publicUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="aspect-square bg-slate-100 dark:bg-slate-800 block overflow-hidden"
                          >
                            <img
                              src={photo.thumbnailUrl || photo.publicUrl}
                              alt={photo.originalName}
                              className="w-full h-full object-cover"
                            />
                          </a>
                          <div className="p-3 space-y-2 flex-1 flex flex-col justify-between">
                            <div>
                              {album && (
                                <button
                                  onClick={() => setSelectedAlbumId(album.id)}
                                  className="text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline truncate block"
                                >
                                  {album.title}
                                </button>
                              )}
                              <div className="text-[11px] text-amber-700 dark:text-amber-400 font-semibold">
                                {photo.guestUploaderName ? `From ${photo.guestUploaderName}` : 'Guest Upload'}
                              </div>
                              {photo.caption && (
                                <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2 mt-0.5">
                                  {photo.caption}
                                </p>
                              )}
                            </div>
                            <div className="flex items-center gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                              <button
                                onClick={() => handleQuickApprovePending(photo)}
                                className="flex-1 inline-flex items-center justify-center gap-1 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                              >
                                <CheckCircle size={13} /> Approve
                              </button>
                              <button
                                onClick={() => handleDelete(photo)}
                                className="p-1.5 rounded-lg bg-red-50 dark:bg-red-950/40 text-red-600 hover:bg-red-100"
                                title="Reject & Delete"
                              >
                                <XCircle size={15} />
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* TAB 4: ALL FILES (Original File Manager Experience + Date/Event badges) */}
            {activeTab === 'files' && (
              <>
                {/* Storage Statistics Cards */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-5">
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex items-center gap-4">
                    <div className="w-11 h-11 rounded-xl bg-indigo-50 dark:bg-indigo-900/20 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                      <FileIcon size={20} />
                    </div>
                    <div>
                      <div className="text-xl font-black text-slate-900 dark:text-white leading-tight">
                        {files.length}
                      </div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400 font-extrabold uppercase tracking-wider mt-0.5">
                        Files Stored
                      </div>
                    </div>
                  </div>
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex items-center gap-4">
                    <div className="w-11 h-11 rounded-xl bg-emerald-50 dark:bg-emerald-900/20 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                      <HardDrive size={20} />
                    </div>
                    <div>
                      <div className="text-xl font-black text-slate-900 dark:text-white leading-tight">
                        {formatSize(files.reduce((acc, f) => acc + (f.sizeBytes || 0), 0))}
                      </div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400 font-extrabold uppercase tracking-wider mt-0.5">
                        Storage Space Used
                      </div>
                    </div>
                  </div>
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex items-center gap-4">
                    <div className="w-11 h-11 rounded-xl bg-pink-50 dark:bg-pink-900/20 text-pink-600 dark:text-pink-400 flex items-center justify-center shrink-0">
                      <FolderOpen size={20} />
                    </div>
                    <div>
                      <div className="text-xl font-black text-slate-900 dark:text-white leading-tight">
                        {albums.length}
                      </div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400 font-extrabold uppercase tracking-wider mt-0.5">
                        Photo Albums
                      </div>
                    </div>
                  </div>
                </div>

                {/* Folders Navigation */}
                <div className="flex items-center gap-2 mb-4 overflow-x-auto pb-2 scrollbar-hide">
                  <button
                    onClick={() => setCurrentFolder('')}
                    className={`shrink-0 px-4 py-2 rounded-full text-sm font-semibold transition flex items-center gap-2 ${
                      currentFolder === ''
                        ? 'bg-indigo-600 text-white shadow-sm'
                        : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 hover:bg-slate-50 dark:text-slate-400'
                    }`}
                  >
                    All Files
                  </button>
                  {allFolders.map(folder => (
                    <button
                      key={folder}
                      onClick={() => setCurrentFolder(folder)}
                      className={`shrink-0 px-4 py-2 rounded-full text-sm font-semibold transition flex items-center gap-2 ${
                        currentFolder === folder
                          ? 'bg-indigo-600 text-white shadow-sm'
                          : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 hover:bg-slate-50 dark:text-slate-400'
                      }`}
                    >
                      <Folder size={14} className={currentFolder === folder ? 'opacity-80' : 'text-indigo-500'} />
                      {folder}
                    </button>
                  ))}
                  <button
                    onClick={() => {
                      const newFolder = window.prompt('Enter new folder name:');
                      if (newFolder && newFolder.trim()) {
                        setCurrentFolder(newFolder.trim());
                      }
                    }}
                    className="shrink-0 px-4 py-2 rounded-full text-sm font-semibold bg-indigo-50 text-indigo-700 hover:bg-indigo-100 dark:bg-indigo-500/10 dark:text-indigo-400 transition flex items-center gap-1.5 border border-dashed border-indigo-300 dark:border-indigo-500/30"
                  >
                    <Plus size={14} /> New Folder
                  </button>
                </div>

                {!isLoading && filteredFiles.length === 0 ? (
                  <ToolEmptyState
                    icon={FolderOpen}
                    className="flex-1 justify-center"
                    title={currentFolder ? 'Folder is empty' : 'No files uploaded yet'}
                    description={
                      currentFolder
                        ? `Upload a file into "${currentFolder}" to get started.`
                        : 'Click "Upload File" to add your first asset to the system.'
                    }
                    action={
                      currentFolder ? (
                        <ToolButton variant="secondary" size="sm" onClick={() => setCurrentFolder('')}>
                          Back to All Files
                        </ToolButton>
                      ) : undefined
                    }
                  />
                ) : (
                  <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden flex-1 flex flex-col">
                    {isLoading ? (
                      <div className="flex-1 flex flex-col items-center justify-center text-slate-400">
                        <Loader2 size={32} className="animate-spin mb-4" />
                        <p>Loading files...</p>
                      </div>
                    ) : (
                      <div className="overflow-auto flex-1 p-2">
                        <table className="w-full text-left border-collapse min-w-[700px]">
                          <thead>
                            <tr className="border-b border-slate-100 dark:border-slate-800">
                              <th className="px-4 py-3 text-xs font-bold text-slate-400 uppercase tracking-wider">
                                File Name
                              </th>
                              <th className="px-4 py-3 text-xs font-bold text-slate-400 uppercase tracking-wider">
                                Organization
                              </th>
                              <th className="px-4 py-3 text-xs font-bold text-slate-400 uppercase tracking-wider">
                                Size
                              </th>
                              <th className="px-4 py-3 text-xs font-bold text-slate-400 uppercase tracking-wider">
                                Date
                              </th>
                              <th className="px-4 py-3 text-xs font-bold text-slate-400 uppercase tracking-wider text-right">
                                Actions
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {filteredFiles.map(file => {
                              const linkedAlbum = file.albumId ? albums.find(a => a.id === file.albumId) : null;
                              return (
                                <tr
                                  key={file.id}
                                  className="border-b border-slate-50 dark:border-slate-800/50 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition group"
                                >
                                  <td className="px-4 py-4">
                                    <div className="flex items-center gap-3">
                                      <div className="w-10 h-10 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0 overflow-hidden">
                                        {(file.mimeType || '').startsWith('image/') && file.publicUrl ? (
                                          <img
                                            src={file.thumbnailUrl || file.publicUrl}
                                            alt={file.originalName}
                                            className="w-full h-full object-cover"
                                          />
                                        ) : (
                                          getFileIcon(file.mimeType)
                                        )}
                                      </div>
                                      <div className="flex-1 min-w-0">
                                        <div className="flex items-center gap-2">
                                          {isVideoFile(file) ? (
                                            <button
                                              type="button"
                                              onClick={() => setPlayingVideo(file)}
                                              className="font-bold text-sm text-slate-800 dark:text-slate-200 hover:text-purple-600 dark:hover:text-purple-400 truncate block text-left"
                                            >
                                              {file.originalName}
                                            </button>
                                          ) : (
                                            <a
                                              href={`/f/${file.id}`}
                                              target="_blank"
                                              rel="noopener noreferrer"
                                              className="font-bold text-sm text-slate-800 dark:text-slate-200 hover:text-indigo-600 dark:hover:text-indigo-400 truncate block"
                                            >
                                              {file.originalName}
                                            </a>
                                          )}
                                          {file.processingStatus === 'processing' && (
                                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-700 uppercase">
                                              <Loader2 size={10} className="animate-spin" /> Processing
                                            </span>
                                          )}
                                        </div>
                                        <div className="text-[11px] text-slate-400 uppercase tracking-wide mt-0.5">
                                          {file.mimeType}
                                        </div>
                                      </div>
                                    </div>
                                  </td>
                                  <td className="px-4 py-4">
                                    <div className="flex flex-col gap-1 items-start">
                                      <div className="flex flex-wrap gap-1">
                                        {linkedAlbum && (
                                          <button
                                            onClick={() => setSelectedAlbumId(linkedAlbum.id)}
                                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 hover:underline"
                                          >
                                            <Images size={10} /> {linkedAlbum.title}
                                          </button>
                                        )}
                                        {file.eventName && (
                                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium bg-purple-50 text-purple-700 dark:bg-purple-950/60 dark:text-purple-300">
                                            <Sparkles size={10} /> {file.eventName}
                                          </span>
                                        )}
                                        {file.folder && (
                                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                                            <Folder size={10} /> {file.folder}
                                          </span>
                                        )}
                                      </div>
                                      {file.tags && file.tags.length > 0 && (
                                        <div className="flex flex-wrap gap-1 mt-0.5">
                                          {file.tags.map(t => (
                                            <span
                                              key={t}
                                              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-medium bg-indigo-50 text-indigo-600 dark:bg-indigo-500/10 dark:text-indigo-400 border border-indigo-100 dark:border-indigo-500/20"
                                            >
                                              <Tag size={8} /> {t}
                                            </span>
                                          ))}
                                        </div>
                                      )}
                                    </div>
                                  </td>
                                  <td className="px-4 py-4 text-sm font-medium text-slate-600 dark:text-slate-400 whitespace-nowrap">
                                    {formatSize(file.sizeBytes)}
                                  </td>
                                  <td className="px-4 py-4 text-sm font-medium text-slate-600 dark:text-slate-400 whitespace-nowrap">
                                    {file.eventDate || new Date(file.createdAt).toLocaleDateString()}
                                  </td>
                                  <td className="px-4 py-4 text-right">
                                    <div className="flex items-center justify-end gap-1">
                                      {isVideoFile(file) && (
                                        <button
                                          onClick={() => setPlayingVideo(file)}
                                          title="Play Video"
                                          className="p-2 rounded-lg text-purple-500 hover:text-purple-700 hover:bg-purple-50 dark:hover:bg-purple-900/30 transition"
                                        >
                                          <Play size={16} fill="currentColor" />
                                        </button>
                                      )}
                                      <button
                                        onClick={() => {
                                          setEditingFile(file);
                                          setEditFolder(file.folder || '');
                                          setEditTags((file.tags || []).join(', '));
                                          setEditEventDate(file.eventDate || toDateKey(file.createdAt));
                                          setEditEventName(file.eventName || '');
                                          setEditAlbumId(file.albumId || '');
                                        }}
                                        title="Edit Details"
                                        className="p-2 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-900/30 transition"
                                      >
                                        <Edit2 size={16} />
                                      </button>
                                      <button
                                        onClick={() => copyLink(`${window.location.origin}/f/${file.id}`)}
                                        title="Copy Link"
                                        className="p-2 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-900/30 transition"
                                      >
                                        <Copy size={16} />
                                      </button>
                                      <button
                                        onClick={() => handleDelete(file)}
                                        title="Delete File"
                                        className="p-2 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/30 transition"
                                      >
                                        <Trash2 size={16} />
                                      </button>
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </>
        )}
      </ToolPage>
    </div>
  );
};
