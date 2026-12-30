import React, { useEffect, useRef, useState } from 'react';
import { Pause, Play, Video, X } from 'lucide-react';
import type { ParsedBlockVideo } from '../../shared/siteToolHelpers';

interface AmbientVideoProps {
  video: ParsedBlockVideo;
  aboveFold?: boolean;
  className?: string;
  opacityClass?: string;
  showPauseControl?: boolean;
}

/**
 * Full-bleed muted looping background video for Hero banners and ambient Story slots.
 * Honors `prefers-reduced-motion: reduce` and follows lazy-loading rules
 * (eager above the fold, `loading="lazy"` below the fold, explicit width/height).
 */
export const BlockAmbientVideoLayer: React.FC<AmbientVideoProps> = ({
  video,
  aboveFold = false,
  className = '',
  opacityClass = '',
  showPauseControl = false,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = (matches: boolean) => {
      setReducedMotion(matches);
      if (matches && videoRef.current) {
        videoRef.current.pause();
        setPaused(true);
      }
    };
    sync(mq.matches);
    const handler = (e: MediaQueryListEvent) => sync(e.matches);
    mq.addEventListener?.('change', handler);
    return () => mq.removeEventListener?.('change', handler);
  }, []);

  const togglePause = (e: React.MouseEvent) => {
    e.stopPropagation();
    const el = videoRef.current;
    if (!el) return;
    if (el.paused) {
      el.play().catch(() => {});
      setPaused(false);
    } else {
      el.pause();
      setPaused(true);
    }
  };

  if (reducedMotion && video.posterUrl) {
    return (
      <img
        src={video.posterUrl}
        alt=""
        aria-hidden="true"
        fetchPriority={aboveFold ? 'high' : undefined}
        loading={aboveFold ? undefined : 'lazy'}
        className={`absolute inset-0 w-full h-full object-cover ${opacityClass} ${className}`}
      />
    );
  }

  if (video.provider === 'direct' && video.directUrl) {
    return (
      <>
        <video
          ref={videoRef}
          src={video.directUrl}
          poster={video.posterUrl}
          autoPlay={!reducedMotion}
          muted
          loop
          playsInline
          width={aboveFold ? 1280 : 800}
          height={aboveFold ? 720 : 450}
          preload={aboveFold ? 'auto' : 'metadata'}
          {...(aboveFold ? {} : ({ loading: 'lazy' } as any))}
          aria-hidden="true"
          className={`absolute inset-0 w-full h-full object-cover pointer-events-none ${opacityClass} ${className}`}
        />
        {showPauseControl && (
          <button
            type="button"
            onClick={togglePause}
            aria-label={paused ? 'Play background video' : 'Pause background video'}
            title={paused ? 'Play background video' : 'Pause background video'}
            className="absolute bottom-3.5 right-3.5 z-20 w-8 h-8 rounded-full bg-black/55 hover:bg-black/80 text-white backdrop-blur-xs flex items-center justify-center transition"
          >
            {paused ? <Play size={13} fill="currentColor" className="ml-0.5" /> : <Pause size={13} />}
          </button>
        )}
      </>
    );
  }

  const embedUrl = video.embedAmbientUrl;
  if (!embedUrl) return null;

  return (
    <div className={`absolute inset-0 overflow-hidden pointer-events-none ${opacityClass} ${className}`} aria-hidden="true">
      {video.posterUrl && (
        <img
          src={video.posterUrl}
          alt=""
          fetchPriority={aboveFold ? 'high' : undefined}
          loading={aboveFold ? undefined : 'lazy'}
          className="absolute inset-0 w-full h-full object-cover"
        />
      )}
      {!reducedMotion && (
        <iframe
          title="Background video"
          src={embedUrl}
          tabIndex={-1}
          loading={aboveFold ? undefined : 'lazy'}
          allow="autoplay; fullscreen; picture-in-picture"
          className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 border-0 pointer-events-none"
          style={{
            width: 'max(100%, 177.78vh)',
            height: 'max(100%, 56.25vw)',
            minWidth: '100%',
            minHeight: '100%',
          }}
        />
      )}
    </div>
  );
};

interface PlayableVideoProps {
  video: ParsedBlockVideo;
  title?: string;
  aboveFold?: boolean;
  className?: string;
  radiusStyle?: React.CSSProperties;
}

/**
 * Interactive playable video frame (for Welcome / Photo & Video Story and framed Hero layouts).
 * Uses native `<video controls>` for uploaded/direct MP4/WebM, and a fast lite click-to-play
 * facade for YouTube & Vimeo so embeds incur zero page-load overhead until clicked.
 */
export const BlockPlayableVideoPlayer: React.FC<PlayableVideoProps> = ({
  video,
  title = 'Church video',
  aboveFold = false,
  className = '',
  radiusStyle,
}) => {
  const [playing, setPlaying] = useState(false);

  if (video.provider === 'direct' && video.directUrl) {
    return (
      <div
        className={`relative overflow-hidden bg-black aspect-video w-full ${className}`}
        style={radiusStyle}
        onClick={e => e.stopPropagation()}
      >
        <video
          controls
          playsInline
          src={video.directUrl}
          poster={video.posterUrl}
          width={aboveFold ? 1280 : 800}
          height={aboveFold ? 720 : 450}
          preload="metadata"
          {...(aboveFold ? {} : ({ loading: 'lazy' } as any))}
          className="w-full h-full object-cover block"
        />
      </div>
    );
  }

  const embedUrl = video.embedPlayableUrl;
  if (!embedUrl) return null;

  return (
    <div
      className={`relative overflow-hidden bg-slate-950 aspect-video w-full ${className}`}
      style={radiusStyle}
      onClick={e => e.stopPropagation()}
    >
      {playing ? (
        <iframe
          title={title}
          src={embedUrl}
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
          allowFullScreen
          className="w-full h-full border-0 block"
        />
      ) : (
        <button
          type="button"
          onClick={() => setPlaying(true)}
          aria-label={`Play ${title}`}
          className="relative w-full h-full block group cursor-pointer text-left"
        >
          {video.posterUrl ? (
            <img
              src={video.posterUrl}
              alt={title}
              fetchPriority={aboveFold ? 'high' : undefined}
              loading={aboveFold ? undefined : 'lazy'}
              className="w-full h-full object-cover group-hover:scale-[1.03] transition duration-300"
            />
          ) : (
            <div
              className="w-full h-full flex flex-col items-center justify-center gap-2 text-white/85"
              style={{ background: 'linear-gradient(135deg, var(--site-primary), #0f172a)' }}
            >
              <Video size={28} className="opacity-70" />
              <span className="text-xs font-bold uppercase tracking-widest opacity-80">
                {video.provider === 'vimeo' ? 'Vimeo Video' : 'Watch Video'}
              </span>
            </div>
          )}
          <span className="absolute inset-0 bg-black/25 group-hover:bg-black/40 transition flex items-center justify-center">
            <span
              className="w-16 h-16 rounded-full flex items-center justify-center shadow-2xl group-hover:scale-110 transition"
              style={{ background: 'var(--site-primary)', color: 'var(--site-primary-fg)' }}
            >
              <Play size={26} fill="currentColor" className="ml-1" />
            </span>
          </span>
        </button>
      )}
    </div>
  );
};

interface VideoModalProps {
  video: ParsedBlockVideo;
  title?: string;
  onClose: () => void;
}

export const BlockVideoModal: React.FC<VideoModalProps> = ({ video, title = 'Video', onClose }) => (
  <div
    role="dialog"
    aria-modal="true"
    aria-label={title}
    className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4"
    onClick={onClose}
  >
    <div
      className="w-full max-w-4xl bg-black rounded-2xl overflow-hidden shadow-2xl border border-white/15"
      onClick={e => e.stopPropagation()}
    >
      <div className="px-4 py-2.5 bg-slate-900 text-white flex items-center justify-between gap-3">
        <strong className="text-xs sm:text-sm truncate">{title}</strong>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close video"
          className="p-1.5 rounded-lg hover:bg-white/15"
        >
          <X size={16} />
        </button>
      </div>
      <div className="aspect-video w-full bg-black">
        {video.provider === 'direct' && video.directUrl ? (
          <video
            controls
            autoPlay
            playsInline
            src={video.directUrl}
            poster={video.posterUrl}
            width={1280}
            height={720}
            className="w-full h-full object-contain block"
          />
        ) : video.embedPlayableUrl ? (
          <iframe
            title={title}
            src={video.embedPlayableUrl}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            allowFullScreen
            className="w-full h-full border-0 block"
          />
        ) : null}
      </div>
    </div>
  </div>
);
