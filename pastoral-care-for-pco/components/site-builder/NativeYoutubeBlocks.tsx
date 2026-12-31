/**
 * Theme-native YouTube blocks for Barnabas Website Studio & Public Preview:
 * - NativeSermonsBlock (`tool_sermons`): latest_single, featured_grid, recent_strip, archive
 * - NativeYoutubeFeaturedBlock (`tool_youtube_featured`): split_spotlight, cinema_banner, centered_card
 * - NativeYoutubeShortsBlock (`tool_youtube_shorts`): 9:16 horizontal_rail & portrait_grid + vertical modal
 * - NativeYoutubePlaylistsBlock (`tool_youtube_playlists`): series_grid, tabbed_browser, stacked_rows, single_playlist
 *
 * Uses privacy-enhanced lite YouTube facades (`youtube-nocookie.com`) mounted only on play,
 * native `<dialog closedby="any">` modals with Safari backdrop fallback, and accessible ARIA tabs.
 */
import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  Play,
  Search,
  ArrowRight,
  X,
  ChevronLeft,
  ChevronRight,
  ListVideo,
  Film,
  Sparkles,
  ExternalLink,
  Clock,
  Radio,
  MessageSquare,
  Users,
  RefreshCw,
  Calendar,
} from 'lucide-react';
import {
  buildYoutubeLiveChatUrl,
  buildYoutubeLiveEmbedUrl,
  computeNextServiceOccurrence,
  formatCountdownParts,
  normalizeYoutubeLiveBlockData,
  sanitizeYoutubeChannelInput,
} from '../../shared/siteToolHelpers';
import type {
  SiteBlock,
  SiteChurchInfo,
  SiteSermon,
  SiteYoutubeLiveStatus,
  SiteYoutubePlaylist,
  SiteYoutubeSettings,
} from '../../types/siteBuilder';

export interface YoutubeBlockProps {
  churchId: string;
  block: SiteBlock;
  churchInfo: SiteChurchInfo;
  sermons: SiteSermon[];
  youtubePlaylists?: SiteYoutubePlaylist[];
  youtubeSettings?: SiteYoutubeSettings;
  apiBaseUrl?: string;
  onNavigate?: (href: string) => void;
  editable?: boolean;
  onSectionHiddenChange?: (hidden: boolean) => void;
}

const sectionTitleStyle: React.CSSProperties = {
  fontFamily: 'var(--site-font-heading)',
  textTransform: 'var(--site-heading-transform)' as any,
  letterSpacing: 'var(--site-heading-tracking)',
  color: 'var(--site-section-fg, var(--site-text))',
};

const cardStyle: React.CSSProperties = {
  background: 'var(--site-surface)',
  borderColor: 'var(--site-border)',
  borderRadius: 'var(--site-radius-card)',
  color: 'var(--site-text)',
  '--site-section-fg': 'var(--site-text)',
  '--site-section-muted': 'var(--site-muted)',
  '--site-section-eyebrow': 'var(--site-primary)',
} as React.CSSProperties;

const primaryBtnStyle: React.CSSProperties = {
  background: 'var(--site-primary)',
  color: 'var(--site-primary-fg)',
  borderRadius: 'var(--site-radius-btn)',
};

export function formatVideoDuration(sec?: number): string {
  if (!sec || !Number.isFinite(sec) || sec <= 0) return '';
  const total = Math.floor(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function formatDate(raw?: string, style: 'long' | 'short' = 'short'): string {
  if (!raw) return '';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-US', {
    month: style === 'long' ? 'long' : 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function buildEmbedUrl(videoId: string, autoplay = true): string {
  return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(videoId)}?${
    autoplay ? 'autoplay=1&' : ''
  }rel=0&modestbranding=1`;
}

const SectionHeading: React.FC<{
  block: SiteBlock;
  viewAllHref?: string;
  viewAllLabel?: string;
  onNavigate?: (href: string) => void;
  editable?: boolean;
}> = ({ block, viewAllHref, viewAllLabel = 'View all', onNavigate, editable }) => (
  <div className="flex flex-col @site-sm/site:flex-row @site-sm/site:items-end justify-between gap-4 mb-8">
    <div className="max-w-2xl">
      {block.eyebrow && (
        <p
          className="text-xs font-bold uppercase tracking-[0.16em] mb-2"
          style={{ color: 'var(--site-section-eyebrow, var(--site-primary))' }}
        >
          {block.eyebrow}
        </p>
      )}
      {block.heading && (
        <h2 className="text-3xl @site-sm/site:text-4xl font-bold leading-tight" style={sectionTitleStyle}>
          {block.heading}
        </h2>
      )}
      {block.subheading && (
        <p className="mt-2.5 text-base leading-relaxed" style={{ color: 'var(--site-section-muted, var(--site-muted))' }}>
          {block.subheading}
        </p>
      )}
    </div>
    {viewAllHref && (
      <a
        href={viewAllHref}
        onClick={e => {
          if (editable) {
            e.preventDefault();
            return;
          }
          if (onNavigate && viewAllHref.startsWith('/')) {
            e.preventDefault();
            onNavigate(viewAllHref);
          }
        }}
        className="inline-flex items-center gap-1.5 text-sm font-semibold hover:opacity-80 transition shrink-0"
        style={{ color: 'var(--site-primary)' }}
      >
        {viewAllLabel} <ArrowRight size={15} />
      </a>
    )}
  </div>
);

/**
 * Native `<dialog closedby="any">` YouTube Video / Shorts Player Modal
 * with Safari backdrop-click fallback and optional Prev/Next navigation.
 */
const YoutubePlayerDialog: React.FC<{
  video: SiteSermon | null;
  vertical?: boolean;
  counterLabel?: string;
  onPrev?: () => void;
  onNext?: () => void;
  onClose: () => void;
}> = ({ video, vertical = false, counterLabel, onPrev, onNext, onClose }) => {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (video) {
      if (!dialog.open) {
        try {
          dialog.showModal();
        } catch {
          // Fallback if already open
        }
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [video]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleNativeClose = () => onClose();
    dialog.addEventListener('close', handleNativeClose);

    // Safari fallback for `closedby="any"` light-dismiss backdrop clicks
    const supportsClosedBy = typeof HTMLDialogElement !== 'undefined' && 'closedBy' in HTMLDialogElement.prototype;
    const handleBackdropClick = (event: MouseEvent) => {
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      const inside =
        rect.top <= event.clientY &&
        event.clientY <= rect.top + rect.height &&
        rect.left <= event.clientX &&
        event.clientX <= rect.left + rect.width;
      if (!inside) dialog.close();
    };

    if (!supportsClosedBy) {
      dialog.addEventListener('click', handleBackdropClick);
    }

    return () => {
      dialog.removeEventListener('close', handleNativeClose);
      if (!supportsClosedBy) dialog.removeEventListener('click', handleBackdropClick);
    };
  }, [onClose]);

  if (!video) return null;

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: 'any' } as any)}
      aria-labelledby={titleId}
      className="p-0 bg-transparent border-0 max-w-none max-h-none m-auto backdrop:bg-black/80 backdrop:backdrop-blur-xs overflow-visible"
    >
      <div
        className={`overflow-hidden shadow-2xl border mx-auto ${
          vertical ? 'w-[min(92vw,390px)]' : 'w-[min(94vw,920px)]'
        }`}
        style={cardStyle}
      >
        <div
          className="flex items-center justify-between px-4 py-3 border-b gap-3"
          style={{ borderColor: 'var(--site-border)' }}
        >
          <div className="min-w-0 flex-1">
            <h3 id={titleId} className="font-bold text-sm sm:text-base truncate">
              {video.title}
            </h3>
            <p className="text-xs truncate" style={{ color: 'var(--site-muted)' }}>
              {[counterLabel, video.speaker, formatDate(video.publishedAt), video.scripture]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {onPrev && (
              <button
                type="button"
                onClick={onPrev}
                aria-label="Previous video"
                className="min-w-10 min-h-10 inline-flex items-center justify-center rounded-lg hover:bg-black/10 transition"
              >
                <ChevronLeft size={18} />
              </button>
            )}
            {onNext && (
              <button
                type="button"
                onClick={onNext}
                aria-label="Next video"
                className="min-w-10 min-h-10 inline-flex items-center justify-center rounded-lg hover:bg-black/10 transition"
              >
                <ChevronRight size={18} />
              </button>
            )}
            <a
              href={video.youtubeUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Open on YouTube"
              className="min-w-10 min-h-10 inline-flex items-center justify-center rounded-lg hover:bg-black/10 transition"
              title="Open on YouTube"
            >
              <ExternalLink size={16} />
            </a>
            <button
              type="button"
              onClick={() => dialogRef.current?.close()}
              aria-label="Close video player"
              className="min-w-10 min-h-10 inline-flex items-center justify-center rounded-lg hover:bg-black/10 transition"
            >
              <X size={20} />
            </button>
          </div>
        </div>
        <div className={vertical ? 'aspect-[9/16] max-h-[78dvh] bg-black mx-auto' : 'aspect-video bg-black'}>
          <iframe
            key={video.videoId}
            src={buildEmbedUrl(video.videoId, true)}
            title={video.title}
            className="w-full h-full border-0"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            allowFullScreen
          />
        </div>
      </div>
    </dialog>
  );
};

// ── 1. YouTube Recent Sermons & Archive (`tool_sermons`) ─────────────────────
export const NativeSermonsBlock: React.FC<YoutubeBlockProps> = ({
  block,
  sermons,
  youtubePlaylists = [],
  onNavigate,
  editable,
}) => {
  const [activeVideo, setActiveVideo] = useState<SiteSermon | null>(null);
  const [playingInlineId, setPlayingInlineId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [selectedPlaylistFilter, setSelectedPlaylistFilter] = useState<string>('');

  const excludeShorts = block.data?.excludeShorts !== false;
  const sourcePlaylistId = String(block.data?.playlistId || '').trim();
  const layout = (block.data?.layout || 'featured_grid') as
    | 'latest_single'
    | 'featured_grid'
    | 'recent_strip'
    | 'archive';
  const maxItems = layout === 'latest_single' ? 1 : Number(block.data?.maxItems || (layout === 'recent_strip' ? 3 : 4));

  const sourcePlaylistObj = useMemo(
    () => (sourcePlaylistId ? youtubePlaylists.find(p => p.playlistId === sourcePlaylistId) : undefined),
    [sourcePlaylistId, youtubePlaylists]
  );

  const basePool = useMemo(() => {
    let list = sermons.filter(s => !excludeShorts || !s.isShort);
    if (sourcePlaylistId) {
      const idSet = new Set(sourcePlaylistObj?.videoIds || []);
      list = list.filter(s => idSet.has(s.videoId) || (s.playlistIds || []).includes(sourcePlaylistId));
    }
    return list;
  }, [sermons, excludeShorts, sourcePlaylistId, sourcePlaylistObj]);

  const filterablePlaylists = useMemo(() => {
    if (layout !== 'archive' || block.data?.showSeriesFilter === false) return [];
    return youtubePlaylists.filter(p => !p.hidden && (p.videoIds || []).length > 0).slice(0, 10);
  }, [layout, block.data?.showSeriesFilter, youtubePlaylists]);

  const visibleSermons = useMemo(() => {
    return basePool
      .filter(s => {
        if (selectedPlaylistFilter) {
          const pl = youtubePlaylists.find(p => p.playlistId === selectedPlaylistFilter);
          const inList =
            (pl?.videoIds || []).includes(s.videoId) || (s.playlistIds || []).includes(selectedPlaylistFilter);
          if (!inList) return false;
        }
        if (!query.trim()) return true;
        const hay = `${s.title} ${s.speaker || ''} ${s.scripture || ''} ${s.series || ''}`.toLowerCase();
        return hay.includes(query.toLowerCase());
      })
      .slice(0, maxItems);
  }, [basePool, selectedPlaylistFilter, youtubePlaylists, query, maxItems]);

  const featured = visibleSermons[0];
  const rest = layout === 'featured_grid' ? visibleSermons.slice(1) : visibleSermons;

  return (
    <div id={layout === 'latest_single' ? 'latest-sermon' : undefined}>
      <SectionHeading
        block={block}
        viewAllHref={block.data?.viewAllHref}
        viewAllLabel={block.data?.viewAllLabel || 'More messages'}
        onNavigate={onNavigate}
        editable={editable}
      />

      {layout === 'archive' && (basePool.length > 3 || filterablePlaylists.length > 0) && (
        <div className="space-y-3 mb-6">
          {basePool.length > 3 && (
            <div className="relative max-w-md">
              <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 opacity-50" />
              <input
                type="search"
                value={query}
                onChange={e => setQuery(e.target.value)}
                placeholder="Search messages by title, speaker, or scripture..."
                className="w-full pl-10 pr-4 py-2.5 text-base @site-sm/site:text-sm border outline-none"
                style={cardStyle}
              />
            </div>
          )}
          {filterablePlaylists.length > 0 && (
            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              <button
                type="button"
                onClick={() => setSelectedPlaylistFilter('')}
                className="px-3.5 py-1.5 text-xs font-bold rounded-full border shrink-0 transition"
                style={
                  selectedPlaylistFilter === ''
                    ? primaryBtnStyle
                    : {
                        background: 'var(--site-surface)',
                        borderColor: 'var(--site-border)',
                        color: 'var(--site-text)',
                      }
                }
              >
                All Messages
              </button>
              {filterablePlaylists.map(pl => (
                <button
                  key={pl.playlistId}
                  type="button"
                  onClick={() => setSelectedPlaylistFilter(pl.playlistId)}
                  className="px-3.5 py-1.5 text-xs font-bold rounded-full border shrink-0 transition"
                  style={
                    selectedPlaylistFilter === pl.playlistId
                      ? primaryBtnStyle
                      : {
                          background: 'var(--site-surface)',
                          borderColor: 'var(--site-border)',
                          color: 'var(--site-text)',
                        }
                  }
                >
                  {pl.title}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {visibleSermons.length === 0 ? (
        <div className="p-8 border text-center" style={cardStyle}>
          <Play className="mx-auto mb-3 opacity-50" size={28} />
          <p className="font-semibold">
            {basePool.length > 0
              ? 'No sermons match your filter'
              : 'Connect your YouTube channel to auto-import sermons'}
          </p>
          <p className="text-sm mt-1" style={{ color: 'var(--site-muted)' }}>
            {basePool.length > 0
              ? 'Try clearing your search or choosing another series.'
              : 'New sermons appear here automatically when you sync your YouTube channel.'}
          </p>
        </div>
      ) : layout === 'latest_single' && featured ? (
        /* Minimal Single Latest Sermon Spotlight (ideal for clean Homepages) */
        <div className="grid @site-lg/site:grid-cols-12 overflow-hidden border shadow-sm" style={cardStyle}>
          <div className="@site-lg/site:col-span-7 relative aspect-video bg-black overflow-hidden">
            {playingInlineId === featured.videoId ? (
              <iframe
                src={buildEmbedUrl(featured.videoId, true)}
                title={featured.title}
                className="w-full h-full border-0"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
              />
            ) : (
              <button
                type="button"
                onClick={() => setPlayingInlineId(featured.videoId)}
                aria-label={`Play ${featured.title}`}
                className="w-full h-full relative group text-left block"
              >
                <img
                  src={featured.thumbnailUrl}
                  alt={featured.title}
                  className="w-full h-full object-cover group-hover:scale-105 transition duration-500"
                />
                <div className="absolute inset-0 bg-black/30 group-hover:bg-black/40 transition flex items-center justify-center">
                  <span
                    className="w-16 h-16 rounded-full flex items-center justify-center shadow-xl group-hover:scale-110 transition"
                    style={primaryBtnStyle}
                  >
                    <Play size={26} fill="currentColor" className="ml-1" />
                  </span>
                </div>
                {formatVideoDuration(featured.durationSec) && (
                  <span className="absolute bottom-3 right-3 px-2 py-0.5 rounded-md bg-black/80 text-white text-xs font-semibold">
                    {formatVideoDuration(featured.durationSec)}
                  </span>
                )}
              </button>
            )}
          </div>
          <div className="@site-lg/site:col-span-5 p-6 @site-sm/site:p-8 flex flex-col justify-center">
            <span
              className="text-xs font-bold uppercase tracking-wider mb-2"
              style={{ color: 'var(--site-primary)' }}
            >
              {featured.series || 'Most Recent Sermon'}
            </span>
            <h3 className="text-2xl @site-sm/site:text-3xl font-bold leading-snug mb-3" style={sectionTitleStyle}>
              {featured.title}
            </h3>
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs mb-4" style={{ color: 'var(--site-muted)' }}>
              {featured.speaker && <span>{featured.speaker}</span>}
              {featured.publishedAt && <span>{formatDate(featured.publishedAt, 'long')}</span>}
              {featured.scripture && <span className="font-semibold">{featured.scripture}</span>}
            </div>
            {featured.description && (
              <p className="text-sm line-clamp-3 mb-6 leading-relaxed" style={{ color: 'var(--site-muted)' }}>
                {featured.description}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => setPlayingInlineId(featured.videoId)}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold hover:opacity-90 transition"
                style={primaryBtnStyle}
              >
                <Play size={15} fill="currentColor" /> Watch Sermon
              </button>
              {block.data?.viewAllHref && (
                <a
                  href={block.data.viewAllHref}
                  onClick={e => {
                    if (editable) {
                      e.preventDefault();
                      return;
                    }
                    if (onNavigate && String(block.data.viewAllHref).startsWith('/')) {
                      e.preventDefault();
                      onNavigate(block.data.viewAllHref);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-semibold border hover:opacity-80 transition"
                  style={{ borderColor: 'var(--site-border)', borderRadius: 'var(--site-radius-btn)' }}
                >
                  {block.data?.viewAllLabel || 'More Sermons'} <ArrowRight size={14} />
                </a>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Featured Latest Sermon Banner (for featured_grid) */}
          {layout === 'featured_grid' && featured && (
            <div
              className="grid @site-lg/site:grid-cols-12 overflow-hidden border shadow-sm cursor-pointer group"
              style={cardStyle}
              onClick={() => setActiveVideo(featured)}
            >
              <div className="@site-lg/site:col-span-7 relative aspect-video bg-black overflow-hidden">
                <img
                  src={featured.thumbnailUrl}
                  alt={featured.title}
                  className="w-full h-full object-cover group-hover:scale-105 transition duration-500"
                />
                <div className="absolute inset-0 bg-black/30 flex items-center justify-center">
                  <span
                    className="w-16 h-16 rounded-full flex items-center justify-center shadow-lg group-hover:scale-110 transition"
                    style={primaryBtnStyle}
                  >
                    <Play size={26} fill="currentColor" className="ml-1" />
                  </span>
                </div>
                {formatVideoDuration(featured.durationSec) && (
                  <span className="absolute bottom-3 right-3 px-2 py-0.5 rounded-md bg-black/80 text-white text-xs font-semibold">
                    {formatVideoDuration(featured.durationSec)}
                  </span>
                )}
              </div>
              <div className="@site-lg/site:col-span-5 p-6 @site-sm/site:p-8 flex flex-col justify-center">
                <span className="text-xs font-bold uppercase tracking-wider mb-2" style={{ color: 'var(--site-primary)' }}>
                  {featured.series || 'Latest Message'}
                </span>
                <h3 className="text-2xl font-bold leading-snug mb-3" style={sectionTitleStyle}>
                  {featured.title}
                </h3>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs mb-4" style={{ color: 'var(--site-muted)' }}>
                  {featured.speaker && <span>{featured.speaker}</span>}
                  {featured.publishedAt && <span>{formatDate(featured.publishedAt, 'long')}</span>}
                  {featured.scripture && <span className="font-semibold">{featured.scripture}</span>}
                </div>
                {featured.description && (
                  <p className="text-sm line-clamp-3 mb-5" style={{ color: 'var(--site-muted)' }}>
                    {featured.description}
                  </p>
                )}
                <button
                  type="button"
                  onClick={e => {
                    e.stopPropagation();
                    setActiveVideo(featured);
                  }}
                  className="self-start inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold hover:opacity-90 transition"
                  style={primaryBtnStyle}
                >
                  <Play size={15} fill="currentColor" /> Watch Sermon
                </button>
              </div>
            </div>
          )}

          {/* Sermon Cards Grid */}
          {rest.length > 0 && (
            <div className="grid @site-sm/site:grid-cols-2 @site-lg/site:grid-cols-3 gap-6">
              {rest.map(sermon => (
                <article
                  key={sermon.id}
                  className="overflow-hidden border group hover:shadow-md transition flex flex-col"
                  style={cardStyle}
                >
                  <button
                    type="button"
                    onClick={() => setActiveVideo(sermon)}
                    className="relative aspect-video bg-black overflow-hidden text-left block w-full"
                    aria-label={`Play ${sermon.title}`}
                  >
                    <img
                      src={sermon.thumbnailUrl}
                      alt={sermon.title}
                      loading="lazy"
                      className="w-full h-full object-cover group-hover:scale-105 transition duration-300"
                    />
                    <div className="absolute inset-0 bg-black/20 group-hover:bg-black/35 transition flex items-center justify-center">
                      <span
                        className="w-11 h-11 rounded-full flex items-center justify-center shadow"
                        style={primaryBtnStyle}
                      >
                        <Play size={18} fill="currentColor" className="ml-0.5" />
                      </span>
                    </div>
                    {formatVideoDuration(sermon.durationSec) && (
                      <span className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded bg-black/80 text-white text-[11px] font-semibold">
                        {formatVideoDuration(sermon.durationSec)}
                      </span>
                    )}
                  </button>
                  <div className="p-4 flex-1 flex flex-col">
                    {sermon.series && (
                      <span
                        className="text-[10px] font-bold uppercase tracking-wider mb-1 truncate"
                        style={{ color: 'var(--site-primary)' }}
                      >
                        {sermon.series}
                      </span>
                    )}
                    <h4 className="font-bold text-base leading-snug line-clamp-2 mb-1.5">
                      <button
                        type="button"
                        onClick={() => setActiveVideo(sermon)}
                        className="text-left hover:opacity-80 transition"
                      >
                        {sermon.title}
                      </button>
                    </h4>
                    <div className="mt-auto text-xs flex flex-wrap gap-x-3 gap-y-1" style={{ color: 'var(--site-muted)' }}>
                      {sermon.speaker && <span>{sermon.speaker}</span>}
                      {sermon.publishedAt && <span>{formatDate(sermon.publishedAt)}</span>}
                      {sermon.scripture && <span className="font-medium">{sermon.scripture}</span>}
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      <YoutubePlayerDialog video={activeVideo} onClose={() => setActiveVideo(null)} />
    </div>
  );
};

// ── 2. YouTube Highlighted / Pinned Sermon (`tool_youtube_featured`) ─────────
export const NativeYoutubeFeaturedBlock: React.FC<YoutubeBlockProps> = ({
  block,
  sermons,
  youtubeSettings,
  onNavigate,
  editable,
}) => {
  const [playingInline, setPlayingInline] = useState(false);

  const requestedId = String(block.data?.videoId || youtubeSettings?.highlightedVideoId || '').trim();
  const resolvedVideo: SiteSermon | null = useMemo(() => {
    if (requestedId) {
      const found = sermons.find(s => s.videoId === requestedId);
      if (found) return found;
      return {
        id: requestedId,
        videoId: requestedId,
        title: block.heading || 'Highlighted Message',
        slug: requestedId,
        thumbnailUrl: `https://i.ytimg.com/vi/${requestedId}/hqdefault.jpg`,
        publishedAt: '',
        youtubeUrl: `https://www.youtube.com/watch?v=${requestedId}`,
      };
    }
    return sermons.find(s => !s.isShort) || sermons[0] || null;
  }, [requestedId, sermons, block.heading]);

  // Reset inline player when editor switches pinned video
  useEffect(() => {
    setPlayingInline(false);
  }, [requestedId]);

  const layout = (block.data?.layout || 'split_spotlight') as
    | 'split_spotlight'
    | 'cinema_banner'
    | 'centered_card';
  const badgeLabel = block.data?.badgeLabel || 'Highlighted Sermon';
  const customNote = String(block.data?.note || '').trim();
  const ctaLabel = String(block.data?.ctaLabel || '').trim();
  const ctaHref = String(block.data?.ctaHref || '').trim();

  if (!resolvedVideo) {
    return (
      <div>
        <SectionHeading block={block} />
        <div className="p-8 border text-center" style={cardStyle}>
          <Sparkles className="mx-auto mb-3 opacity-50" size={28} />
          <p className="font-semibold">Pick a sermon or paste any YouTube URL to highlight</p>
          <p className="text-sm mt-1" style={{ color: 'var(--site-muted)' }}>
            Select this section to choose a featured message, Easter service, or welcome video.
          </p>
        </div>
      </div>
    );
  }

  const renderVideoBox = () => (
    <div className="relative aspect-video bg-black overflow-hidden w-full">
      {playingInline ? (
        <iframe
          src={buildEmbedUrl(resolvedVideo.videoId, true)}
          title={resolvedVideo.title}
          className="w-full h-full border-0"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
          allowFullScreen
        />
      ) : (
        <button
          type="button"
          onClick={() => setPlayingInline(true)}
          aria-label={`Play ${resolvedVideo.title}`}
          className="w-full h-full relative group block"
        >
          <img
            src={resolvedVideo.thumbnailUrl}
            alt={resolvedVideo.title}
            className="w-full h-full object-cover group-hover:scale-105 transition duration-500"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-black/20 to-transparent flex items-center justify-center">
            <span
              className="w-18 h-18 rounded-full flex items-center justify-center shadow-2xl group-hover:scale-110 transition"
              style={primaryBtnStyle}
            >
              <Play size={28} fill="currentColor" className="ml-1" />
            </span>
          </div>
          {formatVideoDuration(resolvedVideo.durationSec) && (
            <span className="absolute bottom-3 right-3 px-2.5 py-1 rounded-md bg-black/80 text-white text-xs font-semibold">
              {formatVideoDuration(resolvedVideo.durationSec)}
            </span>
          )}
        </button>
      )}
    </div>
  );

  const renderCtaRow = () => (
    <div className="flex flex-wrap items-center gap-3 mt-5">
      {!playingInline && (
        <button
          type="button"
          onClick={() => setPlayingInline(true)}
          className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold hover:opacity-90 transition"
          style={primaryBtnStyle}
        >
          <Play size={15} fill="currentColor" /> Watch Now
        </button>
      )}
      {ctaLabel && ctaHref && (
        <a
          href={ctaHref}
          target={ctaHref.startsWith('http') ? '_blank' : undefined}
          rel={ctaHref.startsWith('http') ? 'noopener noreferrer' : undefined}
          onClick={e => {
            if (editable) {
              e.preventDefault();
              return;
            }
            if (onNavigate && ctaHref.startsWith('/')) {
              e.preventDefault();
              onNavigate(ctaHref);
            }
          }}
          className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-semibold border hover:opacity-80 transition"
          style={{ borderColor: 'var(--site-border)', borderRadius: 'var(--site-radius-btn)' }}
        >
          {ctaLabel} <ArrowRight size={14} />
        </a>
      )}
    </div>
  );

  if (layout === 'cinema_banner') {
    return (
      <div>
        <SectionHeading block={block} />
        <div className="overflow-hidden border shadow-md" style={cardStyle}>
          {renderVideoBox()}
          <div className="p-6 @site-sm/site:p-8 flex flex-col @site-md/site:flex-row @site-md/site:items-center justify-between gap-6">
            <div className="max-w-2xl">
              <span
                className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-full mb-2.5"
                style={{ background: 'var(--site-surface-alt)', color: 'var(--site-primary)' }}
              >
                <Sparkles size={12} /> {badgeLabel}
              </span>
              <h3 className="text-2xl font-bold leading-snug mb-2" style={sectionTitleStyle}>
                {resolvedVideo.title}
              </h3>
              <p className="text-xs mb-2" style={{ color: 'var(--site-muted)' }}>
                {[resolvedVideo.speaker, formatDate(resolvedVideo.publishedAt, 'long'), resolvedVideo.scripture]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
              {(customNote || resolvedVideo.description) && (
                <p className="text-sm line-clamp-2" style={{ color: 'var(--site-muted)' }}>
                  {customNote || resolvedVideo.description}
                </p>
              )}
            </div>
            <div className="shrink-0">{renderCtaRow()}</div>
          </div>
        </div>
      </div>
    );
  }

  if (layout === 'centered_card') {
    return (
      <div className="max-w-3xl mx-auto">
        <SectionHeading block={block} />
        <div className="overflow-hidden border shadow-sm" style={cardStyle}>
          {renderVideoBox()}
          <div className="p-6 text-center">
            <span
              className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full mb-2"
              style={{ background: 'var(--site-surface-alt)', color: 'var(--site-primary)' }}
            >
              <Sparkles size={11} /> {badgeLabel}
            </span>
            <h3 className="text-2xl font-bold mb-2" style={sectionTitleStyle}>
              {resolvedVideo.title}
            </h3>
            {(customNote || resolvedVideo.description) && (
              <p className="text-sm max-w-xl mx-auto line-clamp-3" style={{ color: 'var(--site-muted)' }}>
                {customNote || resolvedVideo.description}
              </p>
            )}
            <div className="flex justify-center">{renderCtaRow()}</div>
          </div>
        </div>
      </div>
    );
  }

  // Default: split_spotlight
  return (
    <div>
      <SectionHeading block={block} />
      <div className="grid @site-lg/site:grid-cols-12 overflow-hidden border shadow-sm" style={cardStyle}>
        <div className="@site-lg/site:col-span-7">{renderVideoBox()}</div>
        <div className="@site-lg/site:col-span-5 p-6 @site-sm/site:p-8 flex flex-col justify-center">
          <span
            className="self-start inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-full mb-3"
            style={{ background: 'var(--site-surface-alt)', color: 'var(--site-primary)' }}
          >
            <Sparkles size={12} /> {badgeLabel}
          </span>
          <h3 className="text-2xl font-bold leading-snug mb-2.5" style={sectionTitleStyle}>
            {resolvedVideo.title}
          </h3>
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs mb-4" style={{ color: 'var(--site-muted)' }}>
            {resolvedVideo.speaker && <span>{resolvedVideo.speaker}</span>}
            {resolvedVideo.publishedAt && <span>{formatDate(resolvedVideo.publishedAt, 'long')}</span>}
            {resolvedVideo.scripture && <span className="font-semibold">{resolvedVideo.scripture}</span>}
          </div>
          {(customNote || resolvedVideo.description) && (
            <p className="text-sm leading-relaxed line-clamp-4" style={{ color: 'var(--site-muted)' }}>
              {customNote || resolvedVideo.description}
            </p>
          )}
          {renderCtaRow()}
        </div>
      </div>
    </div>
  );
};

// ── 3. YouTube Shorts Shelf & Portrait Grid (`tool_youtube_shorts`) ──────────
export const NativeYoutubeShortsBlock: React.FC<YoutubeBlockProps> = ({
  block,
  sermons,
  youtubePlaylists = [],
  onNavigate,
  editable,
}) => {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const railRef = useRef<HTMLDivElement | null>(null);

  const layout = (block.data?.layout || 'horizontal_rail') as 'horizontal_rail' | 'portrait_grid';
  const maxItems = Number(block.data?.maxItems || (layout === 'portrait_grid' ? 12 : 8));
  const playlistId = String(block.data?.playlistId || '').trim();

  const shorts = useMemo(() => {
    let pool = sermons.filter(s => s.isShort);
    if (playlistId) {
      const pl = youtubePlaylists.find(p => p.playlistId === playlistId);
      const idSet = new Set(pl?.videoIds || []);
      pool = pool.filter(s => idSet.has(s.videoId) || (s.playlistIds || []).includes(playlistId));
    }
    return pool.slice(0, maxItems);
  }, [sermons, playlistId, youtubePlaylists, maxItems]);

  const scrollRail = (dir: -1 | 1) => {
    const el = railRef.current;
    if (!el) return;
    const step = Math.max(240, Math.floor(el.clientWidth * 0.72));
    el.scrollBy({ left: dir * step, behavior: 'smooth' });
  };

  const renderShortCard = (short: SiteSermon, idx: number, isRail: boolean) => (
    <button
      key={short.id}
      type="button"
      onClick={() => setActiveIndex(idx)}
      aria-label={`Play Short: ${short.title}`}
      className={`relative aspect-[9/16] overflow-hidden border text-left group shadow-sm hover:shadow-md transition ${
        isRail ? 'w-[185px] @site-sm/site:w-[215px] shrink-0 snap-start' : 'w-full'
      }`}
      style={{
        borderRadius: 'var(--site-radius-card)',
        borderColor: 'var(--site-border)',
        background: '#0f172a',
      }}
    >
      <img
        src={short.thumbnailUrl}
        alt={short.title}
        loading="lazy"
        className="w-full h-full object-cover group-hover:scale-105 transition duration-500"
      />
      <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/15 to-black/15" />
      <span className="absolute top-3 left-3 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-black/65 backdrop-blur-xs text-white text-[10px] font-bold uppercase tracking-wider">
        <Film size={10} /> Short
      </span>
      {formatVideoDuration(short.durationSec) && (
        <span className="absolute top-3 right-3 px-1.5 py-0.5 rounded bg-black/65 text-white text-[10px] font-semibold">
          {formatVideoDuration(short.durationSec)}
        </span>
      )}
      <div className="absolute inset-0 flex items-center justify-center">
        <span
          className="w-12 h-12 rounded-full flex items-center justify-center shadow-lg opacity-90 group-hover:scale-110 transition"
          style={primaryBtnStyle}
        >
          <Play size={20} fill="currentColor" className="ml-0.5" />
        </span>
      </div>
      <div className="absolute bottom-0 inset-x-0 p-3.5 text-white">
        <h3 className="font-bold text-sm leading-snug line-clamp-2 drop-shadow-xs">{short.title}</h3>
        {short.publishedAt && (
          <p className="text-[11px] text-white/75 mt-1">{formatDate(short.publishedAt)}</p>
        )}
      </div>
    </button>
  );

  const activeShort = activeIndex !== null ? shorts[activeIndex] || null : null;

  return (
    <div>
      <div className="flex flex-col @site-sm/site:flex-row @site-sm/site:items-end justify-between gap-4 mb-6">
        <div className="max-w-2xl">
          {block.eyebrow && (
            <p className="text-xs font-bold uppercase tracking-[0.16em] mb-2" style={{ color: 'var(--site-primary)' }}>
              {block.eyebrow}
            </p>
          )}
          {block.heading && (
            <h2 className="text-3xl @site-sm/site:text-4xl font-bold leading-tight" style={sectionTitleStyle}>
              {block.heading}
            </h2>
          )}
          {block.subheading && (
            <p className="mt-2 text-base leading-relaxed" style={{ color: 'var(--site-muted)' }}>
              {block.subheading}
            </p>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {layout === 'horizontal_rail' && shorts.length > 2 && (
            <div className="hidden @site-sm/site:flex items-center gap-1.5 mr-1">
              <button
                type="button"
                onClick={() => scrollRail(-1)}
                aria-label="Scroll Shorts left"
                className="p-2 rounded-full border hover:opacity-80 transition touch-manipulation"
                style={{ borderColor: 'var(--site-border)', background: 'var(--site-surface)' }}
              >
                <ChevronLeft size={16} />
              </button>
              <button
                type="button"
                onClick={() => scrollRail(1)}
                aria-label="Scroll Shorts right"
                className="p-2 rounded-full border hover:opacity-80 transition touch-manipulation"
                style={{ borderColor: 'var(--site-border)', background: 'var(--site-surface)' }}
              >
                <ChevronRight size={16} />
              </button>
            </div>
          )}
          {block.data?.viewAllHref && (
            <a
              href={block.data.viewAllHref}
              onClick={e => {
                if (editable) {
                  e.preventDefault();
                  return;
                }
                if (onNavigate && String(block.data.viewAllHref).startsWith('/')) {
                  e.preventDefault();
                  onNavigate(block.data.viewAllHref);
                }
              }}
              className="inline-flex items-center gap-1.5 text-sm font-semibold hover:opacity-80 transition"
              style={{ color: 'var(--site-primary)' }}
            >
              All Shorts <ArrowRight size={15} />
            </a>
          )}
        </div>
      </div>

      {shorts.length === 0 ? (
        <div className="p-8 border text-center" style={cardStyle}>
          <Film className="mx-auto mb-3 opacity-50" size={28} />
          <p className="font-semibold">No YouTube Shorts synced yet</p>
          <p className="text-sm mt-1" style={{ color: 'var(--site-muted)' }}>
            Click &ldquo;Sync YouTube Now&rdquo; to pull vertical Shorts from your connected channel.
          </p>
        </div>
      ) : layout === 'portrait_grid' ? (
        <div className="grid grid-cols-2 @site-sm/site:grid-cols-3 @site-lg/site:grid-cols-4 gap-4 @site-sm/site:gap-5">
          {shorts.map((s, idx) => renderShortCard(s, idx, false))}
        </div>
      ) : (
        <div
          ref={railRef}
          className="flex gap-4 overflow-x-auto pb-2 snap-x snap-proximity overscroll-x-contain touch-manipulation"
          style={{ scrollbarWidth: 'thin' }}
        >
          {shorts.map((s, idx) => renderShortCard(s, idx, true))}
        </div>
      )}

      <YoutubePlayerDialog
        video={activeShort}
        vertical
        counterLabel={activeIndex !== null ? `Short ${activeIndex + 1} of ${shorts.length}` : undefined}
        onPrev={
          activeIndex !== null && shorts.length > 1
            ? () => setActiveIndex(i => (i === null ? 0 : (i - 1 + shorts.length) % shorts.length))
            : undefined
        }
        onNext={
          activeIndex !== null && shorts.length > 1
            ? () => setActiveIndex(i => (i === null ? 0 : (i + 1) % shorts.length))
            : undefined
        }
        onClose={() => setActiveIndex(null)}
      />
    </div>
  );
};

// ── 4. YouTube Playlists & Series Showcase (`tool_youtube_playlists`) ────────
export const NativeYoutubePlaylistsBlock: React.FC<YoutubeBlockProps> = ({
  block,
  sermons,
  youtubePlaylists = [],
  onNavigate,
  editable,
}) => {
  const displayMode = (block.data?.displayMode || 'series_grid') as
    | 'series_grid'
    | 'tabbed_browser'
    | 'stacked_rows'
    | 'single_playlist';
  const maxVideosPerPlaylist = Number(block.data?.maxVideosPerPlaylist || 8);
  const showVideoCount = block.data?.showVideoCount !== false;
  const showDescription = block.data?.showDescription !== false;
  const tabBaseId = useId();

  const videoById = useMemo(() => {
    const map = new Map<string, SiteSermon>();
    for (const s of sermons) map.set(s.videoId, s);
    return map;
  }, [sermons]);

  const playlists = useMemo(() => {
    const nonHidden = youtubePlaylists.filter(p => !p.hidden);
    if (displayMode === 'single_playlist') {
      const targetId = String(block.data?.playlistId || '').trim();
      const found = targetId ? nonHidden.find(p => p.playlistId === targetId) : nonHidden[0];
      return found ? [found] : [];
    }
    const chosenIds: string[] = Array.isArray(block.data?.playlistIds)
      ? block.data.playlistIds.filter(Boolean)
      : [];
    if (chosenIds.length > 0) {
      const set = new Set(chosenIds);
      return nonHidden.filter(p => set.has(p.playlistId));
    }
    return nonHidden;
  }, [youtubePlaylists, displayMode, block.data?.playlistId, block.data?.playlistIds]);

  const getVideosForPlaylist = (pl: SiteYoutubePlaylist): SiteSermon[] => {
    const fromIds = (pl.videoIds || []).map(id => videoById.get(id)).filter(Boolean) as SiteSermon[];
    if (fromIds.length > 0) return fromIds.slice(0, maxVideosPerPlaylist);
    return sermons
      .filter(s => (s.playlistIds || []).includes(pl.playlistId))
      .slice(0, maxVideosPerPlaylist);
  };

  // Interactive states
  const [activeTabId, setActiveTabId] = useState<string>('');
  const [activeVideo, setActiveVideo] = useState<SiteSermon | null>(null);
  const [modalPlaylist, setModalPlaylist] = useState<SiteYoutubePlaylist | null>(null);
  const [singlePlayingVideoId, setSinglePlayingVideoId] = useState<string>('');
  const [singleAutoplay, setSingleAutoplay] = useState<boolean>(false);

  const effectiveTabId =
    playlists.some(p => p.playlistId === activeTabId) ? activeTabId : playlists[0]?.playlistId || '';

  const tabListRef = useRef<HTMLDivElement | null>(null);
  const playlistModalRef = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    const dlg = playlistModalRef.current;
    if (!dlg) return;
    if (modalPlaylist) {
      if (!dlg.open) {
        try {
          dlg.showModal();
        } catch {
          // ignore
        }
      }
    } else if (dlg.open) {
      dlg.close();
    }
  }, [modalPlaylist]);

  useEffect(() => {
    const dlg = playlistModalRef.current;
    if (!dlg) return;
    const onClose = () => setModalPlaylist(null);
    dlg.addEventListener('close', onClose);
    const supportsClosedBy = typeof HTMLDialogElement !== 'undefined' && 'closedBy' in HTMLDialogElement.prototype;
    const onBackdrop = (ev: MouseEvent) => {
      if (ev.target !== dlg) return;
      const r = dlg.getBoundingClientRect();
      if (ev.clientY < r.top || ev.clientY > r.bottom || ev.clientX < r.left || ev.clientX > r.right) {
        dlg.close();
      }
    };
    if (!supportsClosedBy) dlg.addEventListener('click', onBackdrop);
    return () => {
      dlg.removeEventListener('close', onClose);
      if (!supportsClosedBy) dlg.removeEventListener('click', onBackdrop);
    };
  }, []);

  const openPlaylist = (pl: SiteYoutubePlaylist) => {
    if (pl.pageEnabled && onNavigate && !editable) {
      onNavigate(`/playlists/${pl.slug}`);
      return;
    }
    setModalPlaylist(pl);
  };

  if (playlists.length === 0) {
    return (
      <div>
        <SectionHeading block={block} />
        <div className="p-8 border text-center" style={cardStyle}>
          <ListVideo className="mx-auto mb-3 opacity-50" size={28} />
          <p className="font-semibold">No YouTube playlists synced yet</p>
          <p className="text-sm mt-1" style={{ color: 'var(--site-muted)' }}>
            Sync your YouTube channel or paste a playlist URL under Pages &rarr; YouTube &amp; Playlist Pages.
          </p>
        </div>
      </div>
    );
  }

  // ── Mode 4: Single Playlist Theater + Episode Queue ────────────────────────
  if (displayMode === 'single_playlist') {
    const pl = playlists[0];
    const videos = getVideosForPlaylist(pl);
    const activeEp = videos.find(v => v.videoId === singlePlayingVideoId) || videos[0] || null;

    return (
      <div>
        <SectionHeading block={block} />
        {!activeEp ? (
          <div className="p-8 border text-center" style={cardStyle}>
            <p className="text-sm" style={{ color: 'var(--site-muted)' }}>
              No videos imported for &ldquo;{pl.title}&rdquo; yet. Click Sync YouTube to refresh.
            </p>
          </div>
        ) : (
          <div className="grid @site-lg/site:grid-cols-12 gap-6 items-start">
            {/* Main Player Column */}
            <div className="@site-lg/site:col-span-8 overflow-hidden border shadow-sm" style={cardStyle}>
              <div className="relative aspect-video bg-black">
                {singleAutoplay ? (
                  <iframe
                    key={activeEp.videoId}
                    src={buildEmbedUrl(activeEp.videoId, true)}
                    title={activeEp.title}
                    className="w-full h-full border-0"
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    allowFullScreen
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setSinglePlayingVideoId(activeEp.videoId);
                      setSingleAutoplay(true);
                    }}
                    className="w-full h-full relative group block"
                    aria-label={`Play ${activeEp.title}`}
                  >
                    <img
                      src={activeEp.thumbnailUrl}
                      alt={activeEp.title}
                      className="w-full h-full object-cover group-hover:scale-105 transition duration-500"
                    />
                    <div className="absolute inset-0 bg-black/30 flex items-center justify-center">
                      <span
                        className="w-16 h-16 rounded-full flex items-center justify-center shadow-xl group-hover:scale-110 transition"
                        style={primaryBtnStyle}
                      >
                        <Play size={26} fill="currentColor" className="ml-1" />
                      </span>
                    </div>
                  </button>
                )}
              </div>
              <div className="p-5 @site-sm/site:p-6">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <span className="text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--site-primary)' }}>
                    {pl.title}
                  </span>
                  <a
                    href={pl.youtubeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-semibold hover:opacity-80"
                    style={{ color: 'var(--site-muted)' }}
                  >
                    Open playlist on YouTube <ExternalLink size={12} />
                  </a>
                </div>
                <h3 className="text-xl @site-sm/site:text-2xl font-bold mb-1.5" style={sectionTitleStyle}>
                  {activeEp.title}
                </h3>
                <p className="text-xs mb-3" style={{ color: 'var(--site-muted)' }}>
                  {[activeEp.speaker, formatDate(activeEp.publishedAt, 'long'), activeEp.scripture]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
                {activeEp.description && (
                  <p className="text-sm leading-relaxed line-clamp-3" style={{ color: 'var(--site-muted)' }}>
                    {activeEp.description}
                  </p>
                )}
              </div>
            </div>

            {/* Up Next Episode Queue */}
            <div className="@site-lg/site:col-span-4 border overflow-hidden shadow-sm flex flex-col max-h-[560px]" style={cardStyle}>
              <div
                className="px-4 py-3.5 border-b flex items-center justify-between"
                style={{ borderColor: 'var(--site-border)', background: 'var(--site-surface-alt)' }}
              >
                <div className="font-bold text-sm flex items-center gap-2">
                  <ListVideo size={16} style={{ color: 'var(--site-primary)' }} />
                  <span>Playlist Episodes</span>
                </div>
                {showVideoCount && (
                  <span className="text-xs font-semibold" style={{ color: 'var(--site-muted)' }}>
                    {videos.length} videos
                  </span>
                )}
              </div>
              <div className="overflow-y-auto divide-y" style={{ borderColor: 'var(--site-border)' }}>
                {videos.map((v, idx) => {
                  const isCurrent = v.videoId === activeEp.videoId;
                  return (
                    <button
                      key={v.videoId}
                      type="button"
                      onClick={() => {
                        setSinglePlayingVideoId(v.videoId);
                        setSingleAutoplay(true);
                      }}
                      className="w-full p-3 flex items-start gap-3 text-left transition hover:opacity-90"
                      style={{
                        background: isCurrent ? 'var(--site-surface-alt)' : 'transparent',
                        borderColor: 'var(--site-border)',
                      }}
                    >
                      <div className="relative w-28 aspect-video rounded-lg overflow-hidden bg-black shrink-0">
                        <img src={v.thumbnailUrl} alt="" loading="lazy" className="w-full h-full object-cover" />
                        {formatVideoDuration(v.durationSec) && (
                          <span className="absolute bottom-1 right-1 px-1 py-0.5 rounded bg-black/80 text-white text-[9px] font-semibold">
                            {formatVideoDuration(v.durationSec)}
                          </span>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider mb-0.5">
                          <span style={{ color: isCurrent ? 'var(--site-primary)' : 'var(--site-muted)' }}>
                            {isCurrent ? 'Now Playing' : `Part ${idx + 1}`}
                          </span>
                        </div>
                        <div className="text-xs font-bold leading-snug line-clamp-2">{v.title}</div>
                        {v.publishedAt && (
                          <div className="text-[11px] mt-0.5" style={{ color: 'var(--site-muted)' }}>
                            {formatDate(v.publishedAt)}
                          </div>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ── Mode 2: Interactive Tabbed Playlist Browser ────────────────────────────
  if (displayMode === 'tabbed_browser') {
    const activePl = playlists.find(p => p.playlistId === effectiveTabId) || playlists[0];
    const activeVideos = activePl ? getVideosForPlaylist(activePl) : [];

    const handleTabKeyDown = (e: React.KeyboardEvent, idx: number) => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft' && e.key !== 'Home' && e.key !== 'End') return;
      e.preventDefault();
      let nextIdx = idx;
      if (e.key === 'ArrowRight') nextIdx = (idx + 1) % playlists.length;
      if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + playlists.length) % playlists.length;
      if (e.key === 'Home') nextIdx = 0;
      if (e.key === 'End') nextIdx = playlists.length - 1;
      const targetPl = playlists[nextIdx];
      if (!targetPl) return;
      setActiveTabId(targetPl.playlistId);
      const btn = tabListRef.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[nextIdx];
      btn?.focus();
      btn?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    };

    return (
      <div>
        <SectionHeading block={block} />

        {/* Single-row scrollable ARIA tablist with non-color-only active bottom bar */}
        <div
          ref={tabListRef}
          role="tablist"
          aria-label={block.heading || 'YouTube Playlists'}
          className="flex flex-nowrap items-center gap-1 overflow-x-auto border-b mb-6 snap-x snap-proximity"
          style={{ borderColor: 'var(--site-border)' }}
        >
          {playlists.map((pl, idx) => {
            const isSelected = pl.playlistId === activePl?.playlistId;
            return (
              <button
                key={pl.playlistId}
                id={`${tabBaseId}-tab-${pl.playlistId}`}
                type="button"
                role="tab"
                aria-selected={isSelected}
                tabIndex={isSelected ? 0 : -1}
                onKeyDown={e => handleTabKeyDown(e, idx)}
                onClick={e => {
                  setActiveTabId(pl.playlistId);
                  e.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' });
                }}
                className="relative px-4 py-3 text-sm font-semibold whitespace-nowrap shrink-0 snap-start transition hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-[-2px]"
                style={{
                  color: isSelected ? 'var(--site-primary)' : 'var(--site-muted)',
                }}
              >
                <span>{pl.title}</span>
                {showVideoCount && (
                  <span className="ml-1.5 text-xs opacity-70">({pl.itemCount || pl.videoIds.length})</span>
                )}
                {isSelected && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 bottom-0"
                    style={{ borderBottom: '3px solid var(--site-primary)' }}
                  />
                )}
              </button>
            );
          })}
        </div>

        {activePl && (
          <div role="tabpanel" aria-labelledby={`${tabBaseId}-tab-${activePl.playlistId}`}>
            {(showDescription && activePl.description) || activePl.pageEnabled ? (
              <div className="flex flex-col @site-sm/site:flex-row @site-sm/site:items-center justify-between gap-3 mb-5">
                {showDescription && activePl.description ? (
                  <p className="text-sm max-w-2xl" style={{ color: 'var(--site-muted)' }}>
                    {activePl.description}
                  </p>
                ) : (
                  <div />
                )}
                {activePl.pageEnabled && (
                  <a
                    href={`/playlists/${activePl.slug}`}
                    onClick={e => {
                      if (editable) {
                        e.preventDefault();
                        return;
                      }
                      if (onNavigate) {
                        e.preventDefault();
                        onNavigate(`/playlists/${activePl.slug}`);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 text-xs font-bold shrink-0"
                    style={{ color: 'var(--site-primary)' }}
                  >
                    Full series page <ArrowRight size={14} />
                  </a>
                )}
              </div>
            ) : null}

            <div className="grid @site-sm/site:grid-cols-2 @site-lg/site:grid-cols-3 gap-6">
              {activeVideos.map(v => (
                <article
                  key={v.videoId}
                  className="overflow-hidden border group hover:shadow-md transition flex flex-col"
                  style={cardStyle}
                >
                  <button
                    type="button"
                    onClick={() => setActiveVideo(v)}
                    className="relative aspect-video bg-black overflow-hidden block w-full"
                    aria-label={`Play ${v.title}`}
                  >
                    <img
                      src={v.thumbnailUrl}
                      alt={v.title}
                      loading="lazy"
                      className="w-full h-full object-cover group-hover:scale-105 transition duration-300"
                    />
                    <div className="absolute inset-0 bg-black/20 group-hover:bg-black/35 flex items-center justify-center transition">
                      <span
                        className="w-11 h-11 rounded-full flex items-center justify-center shadow"
                        style={primaryBtnStyle}
                      >
                        <Play size={18} fill="currentColor" className="ml-0.5" />
                      </span>
                    </div>
                    {formatVideoDuration(v.durationSec) && (
                      <span className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded bg-black/80 text-white text-[11px] font-semibold">
                        {formatVideoDuration(v.durationSec)}
                      </span>
                    )}
                  </button>
                  <div className="p-4 flex-1 flex flex-col">
                    <h4 className="font-bold text-base leading-snug line-clamp-2 mb-1.5">{v.title}</h4>
                    <div className="mt-auto text-xs flex flex-wrap gap-x-3" style={{ color: 'var(--site-muted)' }}>
                      {v.speaker && <span>{v.speaker}</span>}
                      {v.publishedAt && <span>{formatDate(v.publishedAt)}</span>}
                    </div>
                  </div>
                </article>
              ))}
            </div>
          </div>
        )}

        <YoutubePlayerDialog video={activeVideo} onClose={() => setActiveVideo(null)} />
      </div>
    );
  }

  // ── Mode 3: Netflix-Style Stacked Playlist Rows ────────────────────────────
  if (displayMode === 'stacked_rows') {
    return (
      <div>
        <SectionHeading block={block} />
        <div className="space-y-10">
          {playlists.map(pl => {
            const videos = getVideosForPlaylist(pl);
            if (videos.length === 0) return null;
            return (
              <div key={pl.playlistId}>
                <div className="flex items-end justify-between gap-4 mb-4">
                  <div>
                    <div className="flex items-center gap-2.5">
                      <h3 className="text-xl @site-sm/site:text-2xl font-bold" style={sectionTitleStyle}>
                        {pl.title}
                      </h3>
                      {showVideoCount && (
                        <span
                          className="text-[11px] font-bold px-2.5 py-0.5 rounded-full"
                          style={{ background: 'var(--site-surface-alt)', color: 'var(--site-primary)' }}
                        >
                          {pl.itemCount || videos.length} videos
                        </span>
                      )}
                    </div>
                    {showDescription && pl.description && (
                      <p className="text-sm mt-1 line-clamp-1" style={{ color: 'var(--site-muted)' }}>
                        {pl.description}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => openPlaylist(pl)}
                    className="inline-flex items-center gap-1 text-xs font-bold shrink-0 hover:opacity-80"
                    style={{ color: 'var(--site-primary)' }}
                  >
                    See all <ArrowRight size={14} />
                  </button>
                </div>

                <div className="flex gap-4 overflow-x-auto pb-2 snap-x snap-proximity overscroll-x-contain touch-manipulation">
                  {videos.map(v => (
                    <article
                      key={v.videoId}
                      className="w-[275px] @site-sm/site:w-[300px] shrink-0 snap-start overflow-hidden border group hover:shadow-md transition flex flex-col"
                      style={cardStyle}
                    >
                      <button
                        type="button"
                        onClick={() => setActiveVideo(v)}
                        className="relative aspect-video bg-black overflow-hidden block w-full"
                        aria-label={`Play ${v.title}`}
                      >
                        <img
                          src={v.thumbnailUrl}
                          alt={v.title}
                          loading="lazy"
                          className="w-full h-full object-cover group-hover:scale-105 transition duration-300"
                        />
                        <div className="absolute inset-0 bg-black/20 group-hover:bg-black/35 flex items-center justify-center transition">
                          <span
                            className="w-10 h-10 rounded-full flex items-center justify-center shadow"
                            style={primaryBtnStyle}
                          >
                            <Play size={16} fill="currentColor" className="ml-0.5" />
                          </span>
                        </div>
                        {formatVideoDuration(v.durationSec) && (
                          <span className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded bg-black/80 text-white text-[10px] font-semibold">
                            {formatVideoDuration(v.durationSec)}
                          </span>
                        )}
                      </button>
                      <div className="p-3.5 flex-1 flex flex-col">
                        <h4 className="font-bold text-sm leading-snug line-clamp-2 mb-1">{v.title}</h4>
                        <div className="mt-auto text-[11px]" style={{ color: 'var(--site-muted)' }}>
                          {formatDate(v.publishedAt)}
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              </div>
            );
          })}
        </div>

        <YoutubePlayerDialog video={activeVideo} onClose={() => setActiveVideo(null)} />
        {renderPlaylistModal(modalPlaylist, playlistModalRef, getVideosForPlaylist, v => {
          setModalPlaylist(null);
          setActiveVideo(v);
        })}
      </div>
    );
  }

  // ── Mode 1 (Default): Series / Playlist Cover Cards Grid ───────────────────
  return (
    <div>
      <SectionHeading block={block} />
      <div className="grid @site-sm/site:grid-cols-2 @site-lg/site:grid-cols-3 gap-6">
        {playlists.map(pl => {
          const videos = getVideosForPlaylist(pl);
          const cover = pl.thumbnailUrl || videos[0]?.thumbnailUrl;
          return (
            <article
              key={pl.playlistId}
              className="overflow-hidden border group hover:shadow-md transition flex flex-col"
              style={cardStyle}
            >
              <button
                type="button"
                onClick={() => openPlaylist(pl)}
                className="relative aspect-video bg-slate-900 overflow-hidden block w-full text-left"
                aria-label={`Open playlist ${pl.title}`}
              >
                {cover ? (
                  <img
                    src={cover}
                    alt={pl.title}
                    loading="lazy"
                    className="w-full h-full object-cover group-hover:scale-105 transition duration-500"
                  />
                ) : (
                  <div
                    className="w-full h-full flex items-center justify-center text-white/70"
                    style={{ background: 'linear-gradient(135deg, var(--site-primary), #0f172a)' }}
                  >
                    <ListVideo size={36} />
                  </div>
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-black/65 via-black/15 to-transparent" />
                {showVideoCount && (
                  <span className="absolute bottom-3 right-3 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-black/80 text-white text-xs font-bold">
                    <ListVideo size={13} /> {pl.itemCount || videos.length} videos
                  </span>
                )}
              </button>
              <div className="p-5 flex-1 flex flex-col">
                <h3 className="font-bold text-lg leading-snug mb-1.5">{pl.title}</h3>
                {showDescription && pl.description && (
                  <p className="text-sm line-clamp-2 mb-4" style={{ color: 'var(--site-muted)' }}>
                    {pl.description}
                  </p>
                )}
                <div className="mt-auto pt-2 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => openPlaylist(pl)}
                    className="inline-flex items-center gap-1.5 text-sm font-bold hover:opacity-80 transition"
                    style={{ color: 'var(--site-primary)' }}
                  >
                    {pl.pageEnabled ? 'View Series' : 'Watch Playlist'} <ArrowRight size={15} />
                  </button>
                  <a
                    href={pl.youtubeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs inline-flex items-center gap-1 opacity-70 hover:opacity-100"
                    style={{ color: 'var(--site-muted)' }}
                  >
                    YouTube <ExternalLink size={11} />
                  </a>
                </div>
              </div>
            </article>
          );
        })}
      </div>

      <YoutubePlayerDialog video={activeVideo} onClose={() => setActiveVideo(null)} />
      {renderPlaylistModal(modalPlaylist, playlistModalRef, getVideosForPlaylist, v => {
        setModalPlaylist(null);
        setActiveVideo(v);
      })}
    </div>
  );
};

function renderPlaylistModal(
  playlist: SiteYoutubePlaylist | null,
  dialogRef: React.RefObject<HTMLDialogElement | null>,
  getVideos: (pl: SiteYoutubePlaylist) => SiteSermon[],
  onPickVideo: (v: SiteSermon) => void
) {
  if (!playlist) return null;
  const videos = getVideos(playlist);
  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: 'any' } as any)}
      aria-label={playlist.title}
      className="p-0 bg-transparent border-0 max-w-none max-h-none m-auto backdrop:bg-black/75 backdrop:backdrop-blur-xs"
    >
      <div className="w-[min(94vw,760px)] max-h-[82dvh] flex flex-col overflow-hidden border shadow-2xl" style={cardStyle}>
        <div
          className="px-5 py-4 border-b flex items-center justify-between gap-3 shrink-0"
          style={{ borderColor: 'var(--site-border)' }}
        >
          <div className="min-w-0">
            <div className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--site-primary)' }}>
              YouTube Playlist · {playlist.itemCount || videos.length} videos
            </div>
            <h3 className="font-bold text-lg truncate">{playlist.title}</h3>
          </div>
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            aria-label="Close playlist viewer"
            className="min-w-10 min-h-10 inline-flex items-center justify-center rounded-lg hover:bg-black/10 transition shrink-0"
          >
            <X size={20} />
          </button>
        </div>
        <div className="overflow-y-auto p-4 space-y-2.5">
          {videos.length === 0 ? (
            <p className="text-sm text-center py-8" style={{ color: 'var(--site-muted)' }}>
              No videos cached for this playlist yet.
            </p>
          ) : (
            videos.map((v, idx) => (
              <button
                key={v.videoId}
                type="button"
                onClick={() => onPickVideo(v)}
                className="w-full p-2.5 rounded-xl border flex items-center gap-3.5 text-left hover:opacity-90 transition"
                style={{ borderColor: 'var(--site-border)', background: 'var(--site-surface-alt)' }}
              >
                <div className="relative w-32 aspect-video rounded-lg overflow-hidden bg-black shrink-0">
                  <img src={v.thumbnailUrl} alt="" loading="lazy" className="w-full h-full object-cover" />
                  <div className="absolute inset-0 bg-black/25 flex items-center justify-center">
                    <Play size={16} fill="#ffffff" className="text-white ml-0.5" />
                  </div>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-bold mb-0.5" style={{ color: 'var(--site-primary)' }}>
                    #{idx + 1}
                  </div>
                  <div className="font-bold text-sm line-clamp-2">{v.title}</div>
                  <div className="text-xs mt-1 flex items-center gap-2" style={{ color: 'var(--site-muted)' }}>
                    {formatDate(v.publishedAt) && <span>{formatDate(v.publishedAt)}</span>}
                    {formatVideoDuration(v.durationSec) && (
                      <span className="inline-flex items-center gap-1">
                        <Clock size={11} /> {formatVideoDuration(v.durationSec)}
                      </span>
                    )}
                  </div>
                </div>
              </button>
            ))
          )}
        </div>
      </div>
    </dialog>
  );
};

// ── 5. Automatic YouTube Live Player (`tool_youtube_live`) ───────────────────
function formatScheduledDateTime(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export const NativeYoutubeLiveBlock: React.FC<YoutubeBlockProps> = ({
  churchId,
  block,
  churchInfo,
  sermons,
  apiBaseUrl = '',
  onNavigate,
  editable,
  onSectionHiddenChange,
}) => {
  const cfg = useMemo(() => normalizeYoutubeLiveBlockData(block.data), [block.data]);
  const [liveStatus, setLiveStatus] = useState<SiteYoutubeLiveStatus | null>(null);
  const [checking, setChecking] = useState(false);
  const [userStartedPlay, setUserStartedPlay] = useState(false);
  const [chatExpandedMobile, setChatExpandedMobile] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [liveAnnouncement, setLiveAnnouncement] = useState('');
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);
  const wasLiveRef = useRef(false);
  const lastFetchedMsRef = useRef(0);

  const safeChannelOverride = useMemo(
    () => sanitizeYoutubeChannelInput(cfg.channelUrl),
    [cfg.channelUrl]
  );

  // Respect prefers-reduced-motion for pulsing badges & automatic video playback
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setPrefersReducedMotion(mq.matches);
    sync();
    mq.addEventListener?.('change', sync);
    return () => mq.removeEventListener?.('change', sync);
  }, []);

  const fetchLiveStatus = async (forceRefresh = false) => {
    if (!churchId) return;
    setChecking(true);
    try {
      const qs = new URLSearchParams();
      if (safeChannelOverride) qs.set('channel', safeChannelOverride);
      if (forceRefresh) qs.set('refresh', '1');
      const queryStr = qs.toString();
      const url = `${apiBaseUrl}/api/public/site/${encodeURIComponent(churchId)}/live-status${
        queryStr ? `?${queryStr}` : ''
      }`;
      const resp = await fetch(url);
      if (resp.ok) {
        const data: SiteYoutubeLiveStatus = await resp.json();
        lastFetchedMsRef.current = Date.now();
        setLiveStatus(data);
        if (data.isLive && !wasLiveRef.current) {
          setLiveAnnouncement(`Live broadcast has started: ${data.liveTitle || 'Live Worship Service'}`);
        }
        wasLiveRef.current = Boolean(data.isLive);
      }
    } catch {
      // Non-fatal; keep previous status
    } finally {
      setChecking(false);
    }
  };

  // Initial fetch + visibility-aware auto-polling so visitors see the stream automatically when going live
  useEffect(() => {
    let cancelled = false;
    const run = async (force = false) => {
      if (cancelled) return;
      await fetchLiveStatus(force);
    };
    run(false);

    const intervalMs = cfg.pollIntervalSec * 1000;
    const timer = setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        run(false);
      }
    }, intervalMs);

    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastFetchedMsRef.current > 20_000) {
        run(false);
      }
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibility);
    }

    return () => {
      cancelled = true;
      clearInterval(timer);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibility);
      }
    };
  }, [churchId, apiBaseUrl, safeChannelOverride, cfg.pollIntervalSec]);

  // Reset inline click-to-play state when active video changes
  useEffect(() => {
    setUserStartedPlay(false);
  }, [liveStatus?.liveVideoId, liveStatus?.upcomingVideoId]);

  const isReallyLive = Boolean(liveStatus?.isLive && liveStatus?.liveVideoId);
  const isEditorSimulatedLive = Boolean(editable && block.data?.previewForceLive && !isReallyLive);
  const showLiveState = isReallyLive || isEditorSimulatedLive;
  const showUpcomingState = Boolean(
    !showLiveState && cfg.showUpcoming && liveStatus?.isUpcoming && liveStatus?.upcomingVideoId
  );

  // Only tick per-second countdown when a countdown is actually visible
  const needsCountdownTick =
    showUpcomingState || (!showLiveState && cfg.offlineBehavior === 'countdown');
  useEffect(() => {
    if (!needsCountdownTick) return;
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [needsCountdownTick]);

  // Notify parent section wrapper when auto-hidden on public pages
  const shouldHideSection = Boolean(
    !editable && !showLiveState && !showUpcomingState && cfg.offlineBehavior === 'hide'
  );
  useEffect(() => {
    onSectionHiddenChange?.(shouldHideSection);
  }, [shouldHideSection, onSectionHiddenChange]);

  const latestSermon = useMemo(
    () => sermons.find(s => !s.isShort) || sermons[0] || null,
    [sermons]
  );

  const nextService = useMemo(
    () => computeNextServiceOccurrence(churchInfo?.serviceTimes, new Date(nowMs)),
    [churchInfo?.serviceTimes, Math.floor(nowMs / 60000)]
  );

  const handleLinkClick = (e: React.MouseEvent<HTMLAnchorElement>, href: string) => {
    if (editable) {
      e.preventDefault();
      return;
    }
    if (onNavigate && href.startsWith('/')) {
      e.preventDefault();
      onNavigate(href);
    }
  };

  if (shouldHideSection) {
    return (
      <span className="sr-only" aria-live="polite">
        {liveAnnouncement}
      </span>
    );
  }

  // ── 1. LIVE NOW STATE (real YouTube live stream OR Studio editor preview) ──
  if (showLiveState) {
    const activeVideoId = isReallyLive
      ? liveStatus!.liveVideoId!
      : latestSermon?.videoId || '';
    const activeTitle = isReallyLive
      ? liveStatus?.liveTitle || block.heading || 'Live Worship Service'
      : block.heading || 'Sunday Worship Service (Live Preview)';
    const activeThumb = isReallyLive
      ? liveStatus?.liveThumbnailUrl || `https://i.ytimg.com/vi/${activeVideoId}/hqdefault.jpg`
      : latestSermon?.thumbnailUrl || '';
    const watchUrl = isReallyLive
      ? liveStatus?.watchUrl || `https://www.youtube.com/watch?v=${activeVideoId}`
      : churchInfo?.youtubeChannelUrl || 'https://www.youtube.com';
    const liveChatPopoutUrl = activeVideoId
      ? `https://www.youtube.com/live_chat?is_popout=1&v=${encodeURIComponent(activeVideoId)}`
      : watchUrl;
    const embedHost =
      typeof window !== 'undefined' &&
      window.location.hostname &&
      window.location.hostname !== 'localhost' &&
      window.location.hostname !== '127.0.0.1'
        ? window.location.hostname
        : '';
    const liveChatEmbedUrl =
      isReallyLive && cfg.layout === 'player_with_chat' && activeVideoId && embedHost
        ? buildYoutubeLiveChatUrl(activeVideoId, embedHost)
        : '';
    const viewers =
      isReallyLive && cfg.showViewerCount && typeof liveStatus?.concurrentViewers === 'number' && liveStatus.concurrentViewers > 0
        ? liveStatus.concurrentViewers
        : null;

    const shouldMountIframe =
      isReallyLive &&
      Boolean(activeVideoId) &&
      (userStartedPlay || (cfg.autoplayMuted && !prefersReducedMotion && !editable));

    const iframeSrc = activeVideoId
      ? buildYoutubeLiveEmbedUrl(activeVideoId, {
          autoplay: true,
          muted: !userStartedPlay && cfg.autoplayMuted,
          useStandardDomain: cfg.layout === 'player_with_chat',
        })
      : '';

    const renderLivePill = () => (
      <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-red-600 text-white text-[11px] font-extrabold uppercase tracking-[0.14em] shrink-0">
        <span className="relative flex h-2 w-2" aria-hidden="true">
          {!prefersReducedMotion && (
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-white opacity-75" />
          )}
          <span className="relative inline-flex rounded-full h-2 w-2 bg-white" />
        </span>
        {cfg.liveBadgeLabel}
      </span>
    );

    const renderLivePlayerSurface = () => (
      <div className="relative aspect-video bg-slate-950 overflow-hidden w-full">
        {shouldMountIframe && iframeSrc ? (
          <iframe
            key={activeVideoId}
            src={iframeSrc}
            title={`Live video: ${activeTitle}`}
            className="w-full h-full border-0"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            allowFullScreen
          />
        ) : (
          <button
            type="button"
            onClick={() => {
              if (isReallyLive && activeVideoId) setUserStartedPlay(true);
            }}
            aria-label={isReallyLive ? `Play live stream: ${activeTitle}` : 'Live player preview'}
            className="w-full h-full relative group block text-left"
          >
            {activeThumb ? (
              <img
                src={activeThumb}
                alt={activeTitle}
                className="w-full h-full object-cover opacity-90 group-hover:scale-[1.02] transition duration-500"
              />
            ) : (
              <div className="w-full h-full bg-gradient-to-br from-slate-900 via-slate-800 to-slate-950 flex flex-col items-center justify-center text-white/80 p-6">
                <Radio size={40} className="mb-3 text-red-500" aria-hidden="true" />
                <p className="font-bold text-base">YouTube Live Video Stream</p>
                <p className="text-xs text-white/60 mt-1">
                  Your active YouTube broadcast embeds here automatically in 16:9 HD
                </p>
              </div>
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/25 to-black/15 flex items-center justify-center">
              <span className="w-16 h-16 @site-sm/site:w-20 @site-sm/site:h-20 rounded-full bg-red-600 text-white flex items-center justify-center shadow-2xl group-hover:scale-110 transition">
                <Play size={30} fill="currentColor" className="ml-1" aria-hidden="true" />
              </span>
            </div>
            <div className="absolute top-3.5 left-3.5 flex items-center gap-2">
              {renderLivePill()}
              {viewers !== null && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/75 text-white text-xs font-semibold backdrop-blur-xs">
                  <Users size={12} aria-hidden="true" /> {viewers.toLocaleString()} watching
                </span>
              )}
            </div>
          </button>
        )}
      </div>
    );

    const renderActionLinks = () => (
      <div className="flex flex-wrap items-center gap-2.5">
        {cfg.actionCtaLabel && cfg.actionCtaHref && (
          <a
            href={cfg.actionCtaHref}
            onClick={e => handleLinkClick(e, cfg.actionCtaHref)}
            target={cfg.actionCtaHref.startsWith('http') ? '_blank' : undefined}
            rel={cfg.actionCtaHref.startsWith('http') ? 'noopener noreferrer' : undefined}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs @site-sm/site:text-sm font-bold hover:opacity-90 transition min-h-[36px]"
            style={primaryBtnStyle}
          >
            {cfg.actionCtaLabel} <ArrowRight size={14} aria-hidden="true" />
          </a>
        )}
        {cfg.showLiveChatButton && cfg.layout !== 'player_with_chat' && (
          <a
            href={liveChatPopoutUrl}
            onClick={e => {
              if (editable) e.preventDefault();
            }}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs @site-sm/site:text-sm font-semibold border hover:opacity-80 transition min-h-[36px]"
            style={{ borderColor: 'var(--site-border)', borderRadius: 'var(--site-radius-btn)' }}
          >
            <MessageSquare size={14} aria-hidden="true" /> Live Chat
          </a>
        )}
        {cfg.showLiveChatButton && (
          <a
            href={watchUrl}
            onClick={e => {
              if (editable) e.preventDefault();
            }}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs @site-sm/site:text-sm font-semibold border hover:opacity-80 transition min-h-[36px]"
            style={{ borderColor: 'var(--site-border)', borderRadius: 'var(--site-radius-btn)' }}
          >
            Watch on YouTube <ExternalLink size={13} aria-hidden="true" />
          </a>
        )}
      </div>
    );

    return (
      <div>
        <span className="sr-only" aria-live="polite">
          {liveAnnouncement}
        </span>

        {isEditorSimulatedLive && (
          <div className="mb-4 px-3.5 py-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-semibold flex items-center justify-between gap-3">
            <span>
              Studio Live Preview Mode — shows how this block looks when streaming. Published visitors only see this when your channel is actually live.
            </span>
          </div>
        )}

        {cfg.layout === 'split_live' ? (
          <div className="grid @site-lg/site:grid-cols-12 overflow-hidden border shadow-md" style={cardStyle}>
            <div className="@site-lg/site:col-span-7 bg-black">{renderLivePlayerSurface()}</div>
            <div className="@site-lg/site:col-span-5 p-6 @site-sm/site:p-8 flex flex-col justify-center gap-4">
              <div className="flex flex-wrap items-center gap-2.5">
                {renderLivePill()}
                {viewers !== null && (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold" style={{ color: 'var(--site-muted)' }}>
                    <Users size={13} aria-hidden="true" /> {viewers.toLocaleString()} watching
                  </span>
                )}
              </div>
              <h2 className="text-2xl @site-sm/site:text-3xl font-bold leading-tight" style={sectionTitleStyle}>
                {activeTitle}
              </h2>
              {block.subheading && (
                <p className="text-sm leading-relaxed" style={{ color: 'var(--site-muted)' }}>
                  {block.subheading}
                </p>
              )}
              <div className="pt-1">{renderActionLinks()}</div>
            </div>
          </div>
        ) : cfg.layout === 'player_with_chat' ? (
          <div className="overflow-hidden border shadow-md" style={cardStyle}>
            <div
              className="px-5 py-4 border-b flex flex-wrap items-center justify-between gap-3"
              style={{ borderColor: 'var(--site-border)' }}
            >
              <div className="flex flex-wrap items-center gap-3 min-w-0">
                {renderLivePill()}
                <h2 className="text-lg @site-sm/site:text-xl font-bold truncate" style={sectionTitleStyle}>
                  {activeTitle}
                </h2>
                {viewers !== null && (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold" style={{ color: 'var(--site-muted)' }}>
                    <Users size={13} aria-hidden="true" /> {viewers.toLocaleString()}
                  </span>
                )}
              </div>
              {renderActionLinks()}
            </div>
            <div className="grid @site-lg/site:grid-cols-12">
              <div className="@site-lg/site:col-span-8 bg-black">{renderLivePlayerSurface()}</div>
              <div
                className="@site-lg/site:col-span-4 border-t @site-lg/site:border-t-0 @site-lg/site:border-l flex flex-col"
                style={{ borderColor: 'var(--site-border)' }}
              >
                <div
                  className="px-4 py-2.5 border-b flex items-center justify-between text-xs font-bold uppercase tracking-wider"
                  style={{ borderColor: 'var(--site-border)', color: 'var(--site-muted)' }}
                >
                  <span className="inline-flex items-center gap-1.5">
                    <MessageSquare size={13} aria-hidden="true" /> Live Chat
                  </span>
                  <button
                    type="button"
                    onClick={() => setChatExpandedMobile(v => !v)}
                    aria-expanded={chatExpandedMobile}
                    className="@site-lg/site:hidden underline text-[11px] font-semibold"
                    style={{ color: 'var(--site-primary)' }}
                  >
                    {chatExpandedMobile ? 'Hide Chat' : 'Show Chat'}
                  </button>
                </div>
                <div className={`${chatExpandedMobile ? 'block' : 'hidden'} @site-lg/site:block flex-1 min-h-[360px] @site-lg/site:min-h-0`}>
                  {liveChatEmbedUrl ? (
                    <iframe
                      src={liveChatEmbedUrl}
                      title="YouTube Live Chat"
                      className="w-full h-full min-h-[360px] border-0"
                    />
                  ) : (
                    <div className="h-full min-h-[240px] p-6 flex flex-col items-center justify-center text-center gap-3">
                      <MessageSquare size={26} className="opacity-45" aria-hidden="true" />
                      <p className="text-sm font-semibold">YouTube Live Chat</p>
                      <p className="text-xs leading-relaxed max-w-xs" style={{ color: 'var(--site-muted)' }}>
                        Live chat embeds automatically on your published domain when your YouTube livestream is active.
                      </p>
                      <a
                        href={liveChatPopoutUrl}
                        onClick={e => {
                          if (editable) e.preventDefault();
                        }}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold border hover:opacity-80 transition"
                        style={{ borderColor: 'var(--site-border)', borderRadius: 'var(--site-radius-btn)' }}
                      >
                        Open Live Chat on YouTube <ExternalLink size={12} aria-hidden="true" />
                      </a>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        ) : (
          /* Default: cinema_player */
          <div className="overflow-hidden border shadow-md" style={cardStyle}>
            <div
              className="px-5 @site-sm/site:px-6 py-4 border-b flex flex-wrap items-center justify-between gap-3"
              style={{ borderColor: 'var(--site-border)' }}
            >
              <div className="flex flex-wrap items-center gap-3 min-w-0">
                {renderLivePill()}
                <div className="min-w-0">
                  <h2 className="text-lg @site-sm/site:text-2xl font-bold leading-snug truncate" style={sectionTitleStyle}>
                    {activeTitle}
                  </h2>
                  {block.subheading && (
                    <p className="text-xs @site-sm/site:text-sm truncate" style={{ color: 'var(--site-muted)' }}>
                      {block.subheading}
                    </p>
                  )}
                </div>
              </div>
              {viewers !== null && (
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold" style={{ background: 'var(--site-surface-alt)' }}>
                  <Users size={13} aria-hidden="true" /> {viewers.toLocaleString()} watching
                </span>
              )}
            </div>
            {renderLivePlayerSurface()}
            {(cfg.showLiveChatButton || (cfg.actionCtaLabel && cfg.actionCtaHref)) && (
              <div
                className="px-5 @site-sm/site:px-6 py-3.5 border-t flex flex-wrap items-center justify-between gap-3"
                style={{ borderColor: 'var(--site-border)', background: 'var(--site-surface-alt)' }}
              >
                <span className="text-xs font-semibold" style={{ color: 'var(--site-muted)' }}>
                  Streaming live from YouTube
                </span>
                {renderActionLinks()}
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  // ── 2. UPCOMING / SCHEDULED YOUTUBE BROADCAST STATE ───────────────────────
  if (showUpcomingState && liveStatus?.upcomingVideoId) {
    const upVid = liveStatus.upcomingVideoId;
    const upTitle = liveStatus.upcomingTitle || block.heading || 'Upcoming Live Broadcast';
    const upThumb = liveStatus.upcomingThumbnailUrl || `https://i.ytimg.com/vi/${upVid}/hqdefault.jpg`;
    const schedMs = liveStatus.scheduledStartTime ? Date.parse(liveStatus.scheduledStartTime) : Number.NaN;
    const upCountdown =
      Number.isFinite(schedMs) && schedMs > nowMs ? formatCountdownParts(schedMs, nowMs) : null;
    const upWatchUrl = liveStatus.watchUrl || `https://www.youtube.com/watch?v=${upVid}`;

    return (
      <div>
        <SectionHeading block={block} />
        <div className="grid @site-lg/site:grid-cols-12 overflow-hidden border shadow-sm" style={cardStyle}>
          <div className="@site-lg/site:col-span-7 relative aspect-video bg-black overflow-hidden">
            {userStartedPlay ? (
              <iframe
                src={buildYoutubeLiveEmbedUrl(upVid, { autoplay: false })}
                title={`Upcoming stream: ${upTitle}`}
                className="w-full h-full border-0"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
              />
            ) : (
              <button
                type="button"
                onClick={() => setUserStartedPlay(true)}
                aria-label={`Preview upcoming live broadcast: ${upTitle}`}
                className="w-full h-full relative group block text-left"
              >
                <img
                  src={upThumb}
                  alt={upTitle}
                  loading="lazy"
                  className="w-full h-full object-cover group-hover:scale-105 transition duration-500"
                />
                <div className="absolute inset-0 bg-black/35 flex items-center justify-center">
                  <span
                    className="w-16 h-16 rounded-full flex items-center justify-center shadow-xl group-hover:scale-110 transition"
                    style={primaryBtnStyle}
                  >
                    <Play size={26} fill="currentColor" className="ml-1" aria-hidden="true" />
                  </span>
                </div>
                <span className="absolute top-3.5 left-3.5 inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-900/85 text-white text-[11px] font-bold uppercase tracking-wider">
                  <Calendar size={12} aria-hidden="true" /> Upcoming Live
                </span>
              </button>
            )}
          </div>
          <div className="@site-lg/site:col-span-5 p-6 @site-sm/site:p-8 flex flex-col justify-center gap-3.5">
            <span className="text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--site-primary)' }}>
              Scheduled Broadcast
            </span>
            <h3 className="text-2xl font-bold leading-snug" style={sectionTitleStyle}>
              {upTitle}
            </h3>
            {liveStatus.scheduledStartTime && (
              <p className="text-xs font-semibold flex items-center gap-1.5" style={{ color: 'var(--site-muted)' }}>
                <Clock size={13} aria-hidden="true" /> Starts {formatScheduledDateTime(liveStatus.scheduledStartTime)}
              </p>
            )}
            {upCountdown && (
              <div className="grid grid-cols-4 gap-2 pt-1 max-w-xs">
                {[
                  { label: 'Days', val: upCountdown.days },
                  { label: 'Hrs', val: upCountdown.hours },
                  { label: 'Min', val: upCountdown.mins },
                  { label: 'Sec', val: upCountdown.secs },
                ].map(u => (
                  <div
                    key={u.label}
                    className="px-2 py-2 rounded-xl text-center border"
                    style={{ background: 'var(--site-surface-alt)', borderColor: 'var(--site-border)' }}
                  >
                    <div className="text-lg font-extrabold tabular-nums leading-none">
                      {String(u.val).padStart(2, '0')}
                    </div>
                    <div className="text-[10px] font-bold uppercase opacity-70 mt-1">{u.label}</div>
                  </div>
                ))}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2.5 pt-2">
              <a
                href={upWatchUrl}
                onClick={e => {
                  if (editable) e.preventDefault();
                }}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-bold hover:opacity-90 transition"
                style={primaryBtnStyle}
              >
                Notify Me on YouTube <ExternalLink size={14} aria-hidden="true" />
              </a>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ── 3. OFFLINE STATES ─────────────────────────────────────────────────────
  // 3a. Studio Editor placeholder when configured to auto-hide while offline
  if (editable && cfg.offlineBehavior === 'hide') {
    const hasChannel = Boolean(
      safeChannelOverride || churchInfo?.youtubeChannelId || churchInfo?.youtubeChannelUrl || liveStatus?.channelId
    );
    return (
      <div
        className="p-6 @site-sm/site:p-8 border-2 border-dashed flex flex-col @site-sm/site:flex-row @site-sm/site:items-center justify-between gap-5"
        style={{
          borderColor: 'var(--site-border)',
          background: 'var(--site-surface)',
          borderRadius: 'var(--site-radius-card)',
          color: 'var(--site-text)',
        }}
      >
        <div className="flex items-start gap-4 max-w-2xl">
          <div
            className="w-12 h-12 rounded-2xl flex items-center justify-center shrink-0"
            style={{ background: 'rgba(220,38,38,0.1)', color: '#dc2626' }}
          >
            <Radio size={22} aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-extrabold uppercase tracking-wider text-red-600">
                YouTube Live Player
              </span>
              <span
                className="text-[11px] font-semibold px-2 py-0.5 rounded-full"
                style={{ background: 'var(--site-surface-alt)', color: 'var(--site-muted)' }}
              >
                Auto-Hidden Until Live
              </span>
              {!hasChannel && (
                <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                  No YouTube Channel Connected
                </span>
              )}
            </div>
            <h3 className="text-lg font-bold leading-snug" style={sectionTitleStyle}>
              {block.heading || 'Live Worship Service'}
            </h3>
            <p className="text-xs @site-sm/site:text-sm leading-relaxed" style={{ color: 'var(--site-muted)' }}>
              {hasChannel
                ? 'Your channel is currently offline, so this section is hidden from public visitors. The moment you go live on YouTube, the live video player appears here automatically.'
                : 'Connect your church YouTube channel in Site Settings (or enter a channel URL in the Inspector) so this widget automatically detects when you go live.'}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={checking}
            onClick={e => {
              e.stopPropagation();
              fetchLiveStatus(true);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold border hover:opacity-80 transition disabled:opacity-50"
            style={{ borderColor: 'var(--site-border)', borderRadius: 'var(--site-radius-btn)' }}
          >
            <RefreshCw size={13} className={checking ? 'animate-spin' : ''} aria-hidden="true" />
            {checking ? 'Checking…' : 'Check Live Now'}
          </button>
        </div>
      </div>
    );
  }

  // 3b. Offline -> Latest Sermon Fallback
  if (cfg.offlineBehavior === 'latest_sermon' && latestSermon) {
    return (
      <div>
        <SectionHeading
          block={block}
          viewAllHref={cfg.offlineCtaHref}
          viewAllLabel={cfg.offlineCtaLabel}
          onNavigate={onNavigate}
          editable={editable}
        />
        <div className="grid @site-lg/site:grid-cols-12 overflow-hidden border shadow-sm" style={cardStyle}>
          <div className="@site-lg/site:col-span-7 relative aspect-video bg-black overflow-hidden">
            {userStartedPlay ? (
              <iframe
                src={buildYoutubeLiveEmbedUrl(latestSermon.videoId, { autoplay: true, muted: false })}
                title={latestSermon.title}
                className="w-full h-full border-0"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
              />
            ) : (
              <button
                type="button"
                onClick={() => setUserStartedPlay(true)}
                aria-label={`Play recent sermon: ${latestSermon.title}`}
                className="w-full h-full relative group block text-left"
              >
                <img
                  src={latestSermon.thumbnailUrl}
                  alt={latestSermon.title}
                  loading="lazy"
                  className="w-full h-full object-cover group-hover:scale-105 transition duration-500"
                />
                <div className="absolute inset-0 bg-black/30 group-hover:bg-black/40 transition flex items-center justify-center">
                  <span
                    className="w-16 h-16 rounded-full flex items-center justify-center shadow-xl group-hover:scale-110 transition"
                    style={primaryBtnStyle}
                  >
                    <Play size={26} fill="currentColor" className="ml-1" aria-hidden="true" />
                  </span>
                </div>
              </button>
            )}
          </div>
          <div className="@site-lg/site:col-span-5 p-6 @site-sm/site:p-8 flex flex-col justify-center">
            <span
              className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider mb-2"
              style={{ color: 'var(--site-primary)' }}
            >
              <Radio size={12} aria-hidden="true" /> Latest Replay · Flips Live Automatically
            </span>
            <h3 className="text-2xl font-bold leading-snug mb-2" style={sectionTitleStyle}>
              {latestSermon.title}
            </h3>
            <p className="text-xs mb-4" style={{ color: 'var(--site-muted)' }}>
              {[latestSermon.speaker, formatDate(latestSermon.publishedAt, 'long'), latestSermon.scripture]
                .filter(Boolean)
                .join(' · ')}
            </p>
            {latestSermon.description && (
              <p className="text-sm line-clamp-3 mb-5 leading-relaxed" style={{ color: 'var(--site-muted)' }}>
                {latestSermon.description}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => setUserStartedPlay(true)}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold hover:opacity-90 transition"
                style={primaryBtnStyle}
              >
                <Play size={15} fill="currentColor" aria-hidden="true" /> Watch Latest Message
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 3c. Offline -> Countdown or Offline Message Card
  const offlineCountdown =
    cfg.offlineBehavior === 'countdown' && nextService
      ? formatCountdownParts(nextService.targetDate.getTime(), nowMs)
      : null;

  return (
    <div>
      <div className="p-7 @site-sm/site:p-10 border shadow-sm flex flex-col @site-lg/site:flex-row @site-lg/site:items-center justify-between gap-6" style={cardStyle}>
        <div className="space-y-2 max-w-2xl">
          <div
            className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-[0.16em]"
            style={{ color: 'var(--site-primary)' }}
          >
            <Radio size={14} aria-hidden="true" /> {block.eyebrow || 'Watch Live'}
          </div>
          <h2 className="text-2xl @site-sm/site:text-3xl font-bold leading-tight" style={sectionTitleStyle}>
            {cfg.offlineHeading}
          </h2>
          {cfg.offlineMessage && (
            <p className="text-sm @site-sm/site:text-base leading-relaxed" style={{ color: 'var(--site-muted)' }}>
              {cfg.offlineMessage}
            </p>
          )}
          {cfg.offlineBehavior === 'countdown' && nextService && (
            <p className="text-xs font-bold pt-1" style={{ color: 'var(--site-primary)' }}>
              Next Gathering: {nextService.day} at {nextService.timeText} — {nextService.label}
            </p>
          )}
        </div>
        <div className="flex flex-col @site-sm/site:flex-row @site-lg/site:flex-col items-start @site-sm/site:items-center @site-lg/site:items-end gap-4 shrink-0">
          {offlineCountdown && (
            <div className="grid grid-cols-4 gap-2">
              {[
                { label: 'Days', val: offlineCountdown.days },
                { label: 'Hrs', val: offlineCountdown.hours },
                { label: 'Min', val: offlineCountdown.mins },
                { label: 'Sec', val: offlineCountdown.secs },
              ].map(u => (
                <div
                  key={u.label}
                  className="px-3 py-2 rounded-xl border text-center min-w-[58px]"
                  style={{ background: 'var(--site-surface-alt)', borderColor: 'var(--site-border)' }}
                >
                  <div className="text-xl font-extrabold tabular-nums leading-none">
                    {String(u.val).padStart(2, '0')}
                  </div>
                  <div className="text-[10px] font-bold uppercase tracking-wider opacity-75 mt-1">
                    {u.label}
                  </div>
                </div>
              ))}
            </div>
          )}
          {cfg.offlineCtaLabel && cfg.offlineCtaHref && (
            <a
              href={cfg.offlineCtaHref}
              onClick={e => handleLinkClick(e, cfg.offlineCtaHref)}
              target={cfg.offlineCtaHref.startsWith('http') ? '_blank' : undefined}
              rel={cfg.offlineCtaHref.startsWith('http') ? 'noopener noreferrer' : undefined}
              className="inline-flex items-center gap-2 px-6 py-3 text-sm font-bold hover:opacity-90 transition"
              style={primaryBtnStyle}
            >
              <Play size={15} aria-hidden="true" /> {cfg.offlineCtaLabel}
            </a>
          )}
        </div>
      </div>
    </div>
  );
};
