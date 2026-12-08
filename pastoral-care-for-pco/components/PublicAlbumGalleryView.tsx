import React, { useState, useEffect, useCallback } from 'react';
import {
  Download, X, ChevronLeft, ChevronRight, Calendar, Sparkles,
  Loader2, AlertCircle, Image as ImageIcon, Archive, Play
} from 'lucide-react';

interface PublicAlbumGalleryViewProps {
  token: string;
}

interface GalleryPhoto {
  id: string;
  originalName: string;
  mimeType?: string;
  url: string;
  thumbnailUrl: string;
  caption?: string;
  eventDate?: string;
  sizeBytes?: number;
  guestUploaderName?: string;
}

interface GalleryPayload {
  album: {
    id: string;
    title: string;
    description?: string;
    eventDate?: string;
    weekendKey?: string;
    eventName?: string;
    allowPublicDownloads: boolean;
    photoCount: number;
  };
  churchName: string;
  churchLogoUrl?: string | null;
  photos: GalleryPhoto[];
}

export const PublicAlbumGalleryView: React.FC<PublicAlbumGalleryViewProps> = ({ token }) => {
  const [data, setData] = useState<GalleryPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetch(`/api/public/gallery/${encodeURIComponent(token)}`)
      .then(async res => {
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || 'Gallery not found.');
        if (!cancelled) setData(json);
      })
      .catch(err => {
        if (!cancelled) setError(err.message || 'Unable to load gallery.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (lightboxIdx === null || !data) return;
      if (e.key === 'Escape') setLightboxIdx(null);
      if (e.key === 'ArrowLeft' && lightboxIdx > 0) setLightboxIdx(lightboxIdx - 1);
      if (e.key === 'ArrowRight' && lightboxIdx < data.photos.length - 1) setLightboxIdx(lightboxIdx + 1);
    },
    [lightboxIdx, data]
  );

  useEffect(() => {
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleKeyDown]);

  if (loading) {
    return (
      <div className="min-h-dvh bg-slate-50 flex items-center justify-center p-6">
        <div className="flex flex-col items-center gap-3 text-slate-500">
          <Loader2 size={28} className="animate-spin text-indigo-600" />
          <p className="text-sm font-medium">Loading photo gallery...</p>
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="min-h-dvh bg-slate-50 flex items-center justify-center p-6">
        <div className="bg-white rounded-3xl shadow-sm border border-slate-200 p-8 max-w-md w-full text-center space-y-3">
          <AlertCircle size={40} className="mx-auto text-slate-400" />
          <h1 className="text-xl font-bold text-slate-900">Gallery Unavailable</h1>
          <p className="text-sm text-slate-500">{error || 'This gallery is no longer public.'}</p>
        </div>
      </div>
    );
  }

  const { album, churchName, churchLogoUrl, photos } = data;
  const activePhoto = lightboxIdx !== null ? photos[lightboxIdx] : null;

  return (
    <div className="min-h-dvh bg-slate-50 text-slate-900">
      {/* Clean Hero Header */}
      <header className="bg-white border-b border-slate-200/80 sticky top-0 z-30 backdrop-blur-md bg-white/90">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            {churchLogoUrl && (
              <img
                src={churchLogoUrl}
                alt={churchName}
                className="h-11 w-11 rounded-xl object-contain bg-slate-50 border border-slate-100 p-1 shrink-0"
              />
            )}
            <div className="min-w-0">
              <div className="text-[11px] font-bold uppercase tracking-widest text-indigo-600 truncate">
                {churchName}
              </div>
              <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 truncate">{album.title}</h1>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mt-0.5">
                {album.eventDate && (
                  <span className="inline-flex items-center gap-1">
                    <Calendar size={12} className="text-indigo-500" /> {album.eventDate}
                  </span>
                )}
                {album.eventName && (
                  <span className="inline-flex items-center gap-1 text-purple-700 font-medium">
                    <Sparkles size={12} /> {album.eventName}
                  </span>
                )}
                <span>• {photos.length} photo{photos.length === 1 ? '' : 's'}</span>
              </div>
            </div>
          </div>

          {album.allowPublicDownloads && photos.length > 0 && (
            <a
              href={`/api/public/gallery/${encodeURIComponent(token)}/download-all`}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs sm:text-sm font-semibold shadow-sm shrink-0 transition"
            >
              <Archive size={16} /> Download All (.zip)
            </a>
          )}
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8">
        {album.description && (
          <p className="text-sm sm:text-base text-slate-600 max-w-2xl mb-6">{album.description}</p>
        )}

        {photos.length === 0 ? (
          <div className="bg-white rounded-3xl border border-slate-200 p-16 text-center">
            <ImageIcon size={40} className="mx-auto text-slate-300 mb-3" />
            <h2 className="font-bold text-slate-800 text-lg">No photos yet</h2>
            <p className="text-sm text-slate-500 mt-1">Check back soon as photos are added to this album.</p>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3 sm:gap-4">
            {photos.map((photo, idx) => {
              const isVideo = (photo.mimeType || '').startsWith('video/') || /\.(mp4|mov|webm|m4v)$/i.test(photo.originalName);
              return (
              <div
                key={photo.id}
                className="group relative aspect-square rounded-2xl overflow-hidden bg-slate-200 shadow-sm hover:shadow-lg transition-all cursor-pointer"
                onClick={() => setLightboxIdx(idx)}
              >
                {isVideo ? (
                  <div className="relative w-full h-full bg-slate-950">
                    <video
                      src={photo.url}
                      muted
                      preload="metadata"
                      className="w-full h-full object-cover opacity-85 group-hover:opacity-100 transition"
                    />
                    <div className="absolute inset-0 flex items-center justify-center">
                      <div className="w-12 h-12 rounded-full bg-black/65 text-white flex items-center justify-center shadow-lg">
                        <Play size={20} fill="currentColor" className="ml-0.5" />
                      </div>
                    </div>
                  </div>
                ) : (
                  <img
                    src={photo.thumbnailUrl || photo.url}
                    alt={photo.caption || photo.originalName}
                    loading="lazy"
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                  />
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex flex-col justify-end p-3">
                  {photo.caption && (
                    <p className="text-white text-xs font-medium line-clamp-2 mb-1">{photo.caption}</p>
                  )}
                  {album.allowPublicDownloads && (
                    <a
                      href={`/api/public/gallery/${encodeURIComponent(token)}/download/${encodeURIComponent(photo.id)}`}
                      onClick={e => e.stopPropagation()}
                      className="self-end p-2 rounded-full bg-white/90 hover:bg-white text-slate-900 shadow-md"
                      title="Download photo"
                    >
                      <Download size={14} />
                    </a>
                  )}
                </div>
              </div>
              );
            })}
          </div>
        )}
      </main>

      {/* Lightbox */}
      {activePhoto && lightboxIdx !== null && (
        <div
          className="fixed inset-0 z-50 bg-black/95 backdrop-blur-sm flex flex-col items-center justify-between p-4"
          onClick={() => setLightboxIdx(null)}
        >
          <div className="w-full max-w-6xl flex items-center justify-between text-white" onClick={e => e.stopPropagation()}>
            <span className="text-xs font-semibold text-white/70">
              {lightboxIdx + 1} / {photos.length}
            </span>
            <div className="flex items-center gap-2">
              {album.allowPublicDownloads && (
                <a
                  href={`/api/public/gallery/${encodeURIComponent(token)}/download/${encodeURIComponent(activePhoto.id)}`}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-semibold transition"
                >
                  <Download size={15} /> Download
                </a>
              )}
              <button
                onClick={() => setLightboxIdx(null)}
                className="p-2 rounded-full bg-white/10 hover:bg-white/20 text-white"
              >
                <X size={20} />
              </button>
            </div>
          </div>

          <div
            className="relative flex-1 w-full flex items-center justify-center my-3 min-h-0"
            onClick={e => e.stopPropagation()}
          >
            {lightboxIdx > 0 && (
              <button
                onClick={() => setLightboxIdx(lightboxIdx - 1)}
                className="absolute left-2 sm:left-6 p-3 rounded-full bg-white/10 hover:bg-white/20 text-white"
              >
                <ChevronLeft size={26} />
              </button>
            )}

            {(activePhoto.mimeType || '').startsWith('video/') || /\.(mp4|mov|webm|m4v)$/i.test(activePhoto.originalName) ? (
              <video
                key={activePhoto.id}
                src={activePhoto.url}
                controls
                autoPlay
                playsInline
                className="max-w-full max-h-[78vh] rounded-lg shadow-2xl"
              />
            ) : (
              <img
                src={activePhoto.url}
                alt={activePhoto.caption || activePhoto.originalName}
                className="max-w-full max-h-[78vh] object-contain rounded-lg shadow-2xl"
              />
            )}

            {lightboxIdx < photos.length - 1 && (
              <button
                onClick={() => setLightboxIdx(lightboxIdx + 1)}
                className="absolute right-2 sm:right-6 p-3 rounded-full bg-white/10 hover:bg-white/20 text-white"
              >
                <ChevronRight size={26} />
              </button>
            )}
          </div>

          <div className="text-center text-white/80 text-sm max-w-xl" onClick={e => e.stopPropagation()}>
            {activePhoto.caption && <p className="font-medium">{activePhoto.caption}</p>}
            {activePhoto.guestUploaderName && (
              <p className="text-xs text-white/50 mt-0.5">Photo by {activePhoto.guestUploaderName}</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
