import React, { useState, useEffect, useRef } from 'react';
import {
  Camera, UploadCloud, CheckCircle2, X, Loader2, Calendar,
  Sparkles, AlertCircle, Image as ImageIcon, ShieldCheck
} from 'lucide-react';
import {
  createImageThumbnail,
  isSupportedImageFile,
  optimizeImageForUpload,
} from '../services/photoUtils';

interface PublicAlbumUploadViewProps {
  token: string;
}

interface AlbumUploadInfo {
  albumId: string;
  title: string;
  description?: string;
  eventDate?: string;
  eventName?: string;
  prompt?: string;
  requireApproval: boolean;
  churchName: string;
  churchLogoUrl?: string | null;
}

interface QueuedPhoto {
  id: string;
  file: File;
  previewUrl: string;
  status: 'queued' | 'uploading' | 'done' | 'error';
  error?: string;
}

function fileToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

export const PublicAlbumUploadView: React.FC<PublicAlbumUploadViewProps> = ({ token }) => {
  const [info, setInfo] = useState<AlbumUploadInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [queue, setQueue] = useState<QueuedPhoto[]>([]);
  const [guestName, setGuestName] = useState('');
  const [caption, setCaption] = useState('');
  const [isUploading, setIsUploading] = useState(false);
  const [submittedCount, setSubmittedCount] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetch(`/api/public/album-upload/${encodeURIComponent(token)}`)
      .then(async res => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Upload link not found.');
        if (!cancelled) setInfo(data);
      })
      .catch(err => {
        if (!cancelled) setLoadError(err.message || 'Unable to open upload page.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  const handleSelectFiles = (fileList: FileList | null) => {
    if (!fileList) return;
    const added: QueuedPhoto[] = [];
    for (const file of Array.from(fileList)) {
      if (!isSupportedImageFile(file)) continue;
      added.push({
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        file,
        previewUrl: URL.createObjectURL(file),
        status: 'queued',
      });
    }
    setQueue(prev => [...prev, ...added]);
    if (inputRef.current) inputRef.current.value = '';
  };

  const removeQueued = (id: string) => {
    setQueue(prev => {
      const target = prev.find(p => p.id === id);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter(p => p.id !== id);
    });
  };

  const handleUploadAll = async () => {
    const toUpload = queue.filter(p => p.status === 'queued' || p.status === 'error');
    if (toUpload.length === 0) return;

    setIsUploading(true);
    let successCount = 0;

    for (const item of toUpload) {
      setQueue(prev => prev.map(p => (p.id === item.id ? { ...p, status: 'uploading', error: undefined } : p)));
      try {
        const optimized = await optimizeImageForUpload(item.file);
        const base64Data = await fileToBase64(optimized.blob);
        const thumbBlob = await createImageThumbnail(optimized.blob, 640, 0.8);
        const thumbnailBase64 = thumbBlob ? await fileToBase64(thumbBlob) : undefined;

        const resp = await fetch(`/api/public/album-upload/${encodeURIComponent(token)}/upload`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fileName: optimized.fileName,
            mimeType: optimized.mimeType,
            base64Data,
            thumbnailBase64,
            guestName: guestName.trim() || undefined,
            caption: caption.trim() || undefined,
          }),
        });

        const data = await resp.json().catch(() => ({}));
        if (!resp.ok) throw new Error(data.error || `Upload failed (${resp.status})`);

        successCount++;
        setQueue(prev => prev.map(p => (p.id === item.id ? { ...p, status: 'done' } : p)));
      } catch (err: any) {
        setQueue(prev =>
          prev.map(p => (p.id === item.id ? { ...p, status: 'error', error: err.message || 'Failed' } : p))
        );
      }
    }

    setSubmittedCount(prev => prev + successCount);
    setIsUploading(false);
  };

  if (loading) {
    return (
      <div className="min-h-dvh bg-slate-50 flex items-center justify-center p-6">
        <div className="flex flex-col items-center gap-3 text-slate-500">
          <Loader2 size={28} className="animate-spin text-indigo-600" />
          <p className="text-sm font-medium">Loading photo uploader...</p>
        </div>
      </div>
    );
  }

  if (loadError || !info) {
    return (
      <div className="min-h-dvh bg-slate-50 flex items-center justify-center p-6">
        <div className="bg-white rounded-3xl shadow-sm border border-slate-200 p-8 max-w-md w-full text-center space-y-3">
          <AlertCircle size={40} className="mx-auto text-red-500" />
          <h1 className="text-xl font-bold text-slate-900">Upload Link Unavailable</h1>
          <p className="text-sm text-slate-500">{loadError || 'This photo upload link is no longer active.'}</p>
        </div>
      </div>
    );
  }

  const allDone = queue.length > 0 && queue.every(p => p.status === 'done');

  return (
    <div className="min-h-dvh bg-gradient-to-b from-indigo-50/70 via-white to-slate-50 py-8 px-4">
      <div className="max-w-lg mx-auto space-y-6">
        {/* Church & Album Header */}
        <div className="text-center space-y-2.5">
          {info.churchLogoUrl && (
            <img
              src={info.churchLogoUrl}
              alt={info.churchName}
              className="h-12 w-auto mx-auto object-contain rounded-xl"
            />
          )}
          <div className="text-xs font-bold uppercase tracking-widest text-indigo-600">{info.churchName}</div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">{info.title}</h1>
          <div className="flex flex-wrap items-center justify-center gap-2 text-xs font-medium text-slate-500">
            {info.eventDate && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white border border-slate-200">
                <Calendar size={12} className="text-indigo-500" /> {info.eventDate}
              </span>
            )}
            {info.eventName && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-purple-50 text-purple-700 border border-purple-100">
                <Sparkles size={12} /> {info.eventName}
              </span>
            )}
          </div>
          <p className="text-sm text-slate-600 max-w-md mx-auto pt-1">
            {info.prompt || 'Share your favorite photos straight from your phone—no app or account needed.'}
          </p>
        </div>

        {/* Main Upload Card */}
        <div className="bg-white rounded-3xl shadow-lg shadow-slate-200/60 border border-slate-200/80 p-5 sm:p-6 space-y-5">
          {allDone ? (
            <div className="py-6 text-center space-y-4">
              <div className="w-16 h-16 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto">
                <CheckCircle2 size={36} />
              </div>
              <div className="space-y-1">
                <h2 className="text-xl font-bold text-slate-900">
                  Thank you! {submittedCount} photo{submittedCount === 1 ? '' : 's'} uploaded.
                </h2>
                <p className="text-sm text-slate-500">
                  {info.requireApproval
                    ? 'Our team will review and approve your photos shortly before they appear in the album.'
                    : 'Your photos have been added to the album!'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  queue.forEach(p => URL.revokeObjectURL(p.previewUrl));
                  setQueue([]);
                  setCaption('');
                }}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold shadow-sm"
              >
                <Camera size={16} /> Upload More Photos
              </button>
            </div>
          ) : (
            <>
              <input
                ref={inputRef}
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={e => handleSelectFiles(e.target.files)}
              />

              <button
                type="button"
                disabled={isUploading}
                onClick={() => inputRef.current?.click()}
                className="w-full py-8 px-4 rounded-2xl border-2 border-dashed border-indigo-300 bg-indigo-50/50 hover:bg-indigo-50 transition flex flex-col items-center justify-center gap-2.5 text-center"
              >
                <div className="w-14 h-14 rounded-2xl bg-indigo-600 text-white flex items-center justify-center shadow-md shadow-indigo-600/20">
                  <Camera size={26} />
                </div>
                <div className="font-bold text-base text-slate-900">Tap to Choose Photos</div>
                <div className="text-xs text-slate-500">Select one or multiple photos from your camera roll</div>
              </button>

              {queue.length > 0 && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between text-xs font-semibold text-slate-600">
                    <span>Selected Photos ({queue.length})</span>
                    {!isUploading && (
                      <button
                        type="button"
                        onClick={() => inputRef.current?.click()}
                        className="text-indigo-600 hover:underline"
                      >
                        + Add more
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-3 gap-2.5">
                    {queue.map(item => (
                      <div
                        key={item.id}
                        className="relative aspect-square rounded-xl overflow-hidden bg-slate-100 border border-slate-200"
                      >
                        <img src={item.previewUrl} alt="" className="w-full h-full object-cover" />
                        {item.status === 'queued' && !isUploading && (
                          <button
                            type="button"
                            onClick={() => removeQueued(item.id)}
                            className="absolute top-1.5 right-1.5 p-1 rounded-full bg-black/60 text-white"
                          >
                            <X size={12} />
                          </button>
                        )}
                        {item.status === 'uploading' && (
                          <div className="absolute inset-0 bg-black/45 flex items-center justify-center">
                            <Loader2 size={22} className="animate-spin text-white" />
                          </div>
                        )}
                        {item.status === 'done' && (
                          <div className="absolute inset-0 bg-emerald-600/35 flex items-center justify-center">
                            <CheckCircle2 size={24} className="text-white drop-shadow" />
                          </div>
                        )}
                        {item.status === 'error' && (
                          <div className="absolute inset-0 bg-red-600/70 flex flex-col items-center justify-center p-1 text-center text-white text-[10px] font-semibold">
                            <AlertCircle size={16} />
                            <span>{item.error || 'Error'}</span>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 pt-1">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Your Name (optional)
                  </label>
                  <input
                    type="text"
                    value={guestName}
                    onChange={e => setGuestName(e.target.value)}
                    placeholder="e.g. Sarah Johnson"
                    disabled={isUploading}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-900 outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Caption or Note (optional)
                  </label>
                  <input
                    type="text"
                    value={caption}
                    onChange={e => setCaption(e.target.value)}
                    placeholder="e.g. Kids choir singing!"
                    disabled={isUploading}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-900 outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>

              <button
                type="button"
                disabled={isUploading || queue.filter(p => p.status !== 'done').length === 0}
                onClick={handleUploadAll}
                className="w-full py-3.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-bold text-sm shadow-lg shadow-indigo-600/20 flex items-center justify-center gap-2 transition"
              >
                {isUploading ? (
                  <>
                    <Loader2 size={18} className="animate-spin" /> Uploading Photos...
                  </>
                ) : (
                  <>
                    <UploadCloud size={18} />
                    Submit {queue.length > 0 ? `${queue.length} ` : ''}Photo{queue.length === 1 ? '' : 's'}
                  </>
                )}
              </button>

              {info.requireApproval && (
                <p className="text-[11px] text-slate-400 text-center flex items-center justify-center gap-1">
                  <ShieldCheck size={13} className="text-emerald-500" />
                  Photos are reviewed by church staff before appearing publicly.
                </p>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
