/**
 * Shared Victory-inspired card image widgets and modern Ministries layouts for Website Studio:
 * - AccentMinistryCardsView: Colored top-bar cards + matching age pills + interactive audience filter chips
 * - PortraitTilesView: Tall 3:4 full-bleed photo overlay tiles + circular icon badges + optional 3:1 wide banner
 * - FlipCarouselView: Horizontal snap-scrolling 2:3 flip-tile carousel with looping Prev/Next controls
 * - BentoMosaicView: Asymmetric 2-column staggered mosaic mixing tall/short photo cards & tinted/clean accent cards
 * - NumberedPhotoStepsView: 50/50 split with giant translucent numerals overlapping rounded photo thumbnails
 * - CommunityPhotoStripView: Horizontal scrolling strip of mixed-aspect rounded community photos
 */
import React, { useId, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Clock,
  ExternalLink,
  Image as ImageIcon,
  Move,
  RotateCw,
} from 'lucide-react';
import {
  getImageFocusCssStyle,
  resolveItemAccentColor,
  resolvePhotoCardBentoStyle,
  SITE_BADGE_ICON_MAP,
} from '../../shared/siteToolHelpers';
import { CanvasPhotoDragOverlay } from './ImagePositionEditor';
import type { SiteBadgeIconKey, SiteImageFocus } from '../../types/siteBuilder';

export interface UnifiedCardItem {
  id: string;
  title: string;
  eyebrow?: string;
  subtitle?: string;
  description?: string;
  ageGroup?: string;
  schedule?: string;
  category?: string;
  imageUrl?: string;
  imageFocus?: SiteImageFocus;
  ctaLabel?: string;
  ctaHref?: string;
  openInNewTab?: boolean;
  accentColor?: string;
  icon?: SiteBadgeIconKey;
  cardStyle?: 'auto' | 'tall_photo' | 'short_photo' | 'tinted_card' | 'clean_card';
}

export const SiteBadgeIcon: React.FC<{
  icon?: SiteBadgeIconKey | string;
  size?: number;
  className?: string;
}> = ({ icon, size = 18, className = '' }) => {
  const def = icon ? SITE_BADGE_ICON_MAP[icon as SiteBadgeIconKey] : undefined;
  if (!def) return null;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
      dangerouslySetInnerHTML={{ __html: def.svgInner }}
    />
  );
};

function getBadgeTextContrast(hex: string): string {
  const m = /^#([0-9a-fA-F]{6})$/.exec(hex.trim());
  if (!m) return '#ffffff';
  const n = parseInt(m[1], 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  const yiq = (r * 299 + g * 587 + b * 114) / 1000;
  return yiq >= 175 ? '#0f172a' : '#ffffff';
}

function renderLinkProps(
  href: string | undefined,
  openInNewTab: boolean | undefined,
  editable: boolean,
  onNavigate: (e: React.MouseEvent, href: string) => void
) {
  const cleanHref = typeof href === 'string' ? href.trim() : '';
  const isExternal = Boolean(cleanHref && (/^https?:\/\//i.test(cleanHref) || openInNewTab));
  return {
    href: cleanHref || '#',
    target: isExternal && !editable ? '_blank' : undefined,
    rel: isExternal && !editable ? 'noopener noreferrer' : undefined,
    onClick: (e: React.MouseEvent) => {
      if (!cleanHref) {
        e.preventDefault();
        return;
      }
      if (isExternal) {
        if (editable) e.preventDefault();
      } else {
        onNavigate(e, cleanHref);
      }
    },
    isExternal,
    hasLink: Boolean(cleanHref),
  };
}

interface MediaControlsProps {
  editable: boolean;
  imageUrl?: string;
  imageFocus?: SiteImageFocus;
  moveKey: string;
  repositioningKey: string | null;
  setRepositioningKey: (key: string | null) => void;
  onSwapPhoto?: () => void;
  onUpdateFocus?: (focus: SiteImageFocus) => void;
  compact?: boolean;
}

const EditableMediaOverlay: React.FC<MediaControlsProps> = ({
  editable,
  imageUrl,
  imageFocus,
  moveKey,
  repositioningKey,
  setRepositioningKey,
  onSwapPhoto,
  onUpdateFocus,
  compact = false,
}) => {
  if (!editable) return null;
  const isMoving = repositioningKey === moveKey;
  if (isMoving && imageUrl && onUpdateFocus) {
    return (
      <CanvasPhotoDragOverlay
        focus={imageFocus}
        compact={compact}
        onChange={onUpdateFocus}
        onDone={() => setRepositioningKey(null)}
      />
    );
  }
  if (!onSwapPhoto && !onUpdateFocus) return null;
  return (
    <div
      className={`absolute top-2.5 right-2.5 z-20 flex items-center gap-1.5 opacity-0 group-hover/card:opacity-100 focus-within:opacity-100 transition`}
      onClick={e => e.stopPropagation()}
    >
      {imageUrl && onUpdateFocus && (
        <button
          type="button"
          onClick={e => {
            e.stopPropagation();
            setRepositioningKey(moveKey);
          }}
          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-indigo-600/95 hover:bg-indigo-500 text-white text-[11px] font-bold shadow"
          title="Reposition photo focal point"
        >
          <Move size={11} aria-hidden="true" />
          {!compact && <span>Move</span>}
        </button>
      )}
      {onSwapPhoto && (
        <button
          type="button"
          onClick={e => {
            e.stopPropagation();
            onSwapPhoto();
          }}
          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-900/85 hover:bg-slate-900 text-white text-[11px] font-bold shadow"
          title={imageUrl ? 'Swap photo' : 'Add photo'}
        >
          <ImageIcon size={11} aria-hidden="true" />
          <span>{imageUrl ? (compact ? 'Swap' : 'Swap Photo') : 'Add Photo'}</span>
        </button>
      )}
    </div>
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// 1. ACCENT MINISTRY CARDS + INTERACTIVE AUDIENCE FILTER CHIPS
// ─────────────────────────────────────────────────────────────────────────────
export const AccentMinistryCardsView: React.FC<{
  items: UnifiedCardItem[];
  columnsPref: string;
  showImages: boolean;
  ratioCss: string;
  scaledPhotoHeight?: number | null;
  showFilterChips: boolean;
  filterPrompt?: string;
  editable: boolean;
  headingStyle: React.CSSProperties;
  cardStyle: React.CSSProperties;
  cardMutedColor: string;
  repositioningKey: string | null;
  setRepositioningKey: (key: string | null) => void;
  onNavigate: (e: React.MouseEvent, href: string) => void;
  onRequestItemPhoto?: (idx: number) => void;
  onUpdateItemFocus?: (idx: number, focus: SiteImageFocus) => void;
}> = ({
  items,
  columnsPref,
  showImages,
  ratioCss,
  scaledPhotoHeight,
  showFilterChips,
  filterPrompt,
  editable,
  headingStyle,
  cardStyle,
  cardMutedColor,
  repositioningKey,
  setRepositioningKey,
  onNavigate,
  onRequestItemPhoto,
  onUpdateItemFocus,
}) => {
  const [activeFilter, setActiveFilter] = useState<string>('all');

  const categories = useMemo(() => {
    const seen = new Map<string, string>();
    for (const item of items) {
      const label = (item.category || item.ageGroup || '').trim();
      if (!label) continue;
      const key = label.toLowerCase();
      if (!seen.has(key)) seen.set(key, label);
    }
    return Array.from(seen.values());
  }, [items]);

  const effectiveFilter =
    activeFilter !== 'all' && !categories.some(c => c.toLowerCase() === activeFilter.toLowerCase())
      ? 'all'
      : activeFilter;

  const visibleEntries = useMemo(
    () =>
      items
        .map((item, idx) => ({ item, idx }))
        .filter(({ item }) => {
          if (!showFilterChips || effectiveFilter === 'all') return true;
          const cat = (item.category || item.ageGroup || '').trim().toLowerCase();
          return cat === effectiveFilter.toLowerCase();
        }),
    [items, showFilterChips, effectiveFilter]
  );

  const gridColsClass =
    columnsPref === '4'
      ? 'grid @site-sm/site:grid-cols-2 @site-lg/site:grid-cols-4 gap-6'
      : columnsPref === '3'
      ? 'grid @site-sm/site:grid-cols-2 @site-lg/site:grid-cols-3 gap-6'
      : 'grid @site-md/site:grid-cols-2 gap-7';

  return (
    <div className="space-y-8">
      {showFilterChips && categories.length > 1 && (
        <div
          className="p-5 @site-sm/site:p-6 rounded-2xl border text-center space-y-3.5"
          style={{
            background: 'var(--site-surface-alt)',
            borderColor: 'var(--site-border)',
          }}
        >
          <p className="text-base @site-sm/site:text-lg font-bold" style={headingStyle}>
            {filterPrompt || 'Who are you looking for a place for?'}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            {['All', ...categories].map(label => {
              const value = label === 'All' ? 'all' : label;
              const isActive = effectiveFilter.toLowerCase() === value.toLowerCase();
              return (
                <button
                  key={label}
                  type="button"
                  aria-pressed={isActive}
                  onClick={() => setActiveFilter(value)}
                  className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs @site-sm/site:text-sm font-bold border transition shadow-xs focus-visible:outline-2 focus-visible:outline-offset-2 ${
                    isActive ? 'scale-[1.02]' : 'hover:opacity-90'
                  }`}
                  style={
                    isActive
                      ? {
                          background: 'var(--site-primary)',
                          color: 'var(--site-primary-fg)',
                          borderColor: 'var(--site-primary)',
                        }
                      : {
                          background: 'var(--site-surface)',
                          color: 'var(--site-text)',
                          borderColor: 'var(--site-border)',
                        }
                  }
                >
                  {isActive && <Check size={13} aria-hidden="true" />}
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
          <p role="status" aria-live="polite" className="text-xs font-medium" style={{ color: 'var(--site-muted)' }}>
            Showing {visibleEntries.length} of {items.length}{' '}
            {items.length === 1 ? 'ministry' : 'ministries'}
            {effectiveFilter !== 'all' ? ` for ${effectiveFilter}` : ''}
          </p>
        </div>
      )}

      <div className={gridColsClass}>
        {visibleEntries.map(({ item, idx }) => {
          const accent = resolveItemAccentColor(item.accentColor, idx);
          const badgeFg = getBadgeTextContrast(accent);
          const badgeLabel = item.ageGroup || item.category;
          const showMedia = showImages && (Boolean(item.imageUrl) || editable);
          const link = renderLinkProps(item.ctaHref, item.openInNewTab, editable, onNavigate);

          return (
            <article
              key={item.id || idx}
              className="group/card relative overflow-hidden border flex flex-col shadow-sm hover:shadow-md transition"
              style={{
                ...cardStyle,
                borderTop: `4px solid ${accent}`,
              }}
            >
              {showMedia && (
                <div
                  className="relative w-full overflow-hidden shrink-0"
                  style={{
                    background: `linear-gradient(135deg, ${accent}, #0f172a)`,
                    ...(scaledPhotoHeight
                      ? { height: `${scaledPhotoHeight}px` }
                      : { aspectRatio: ratioCss === '1:1' ? '1 / 1' : ratioCss === '16:9' ? '16 / 9' : '16 / 10' }),
                  }}
                >
                  {item.imageUrl ? (
                    <img
                      src={item.imageUrl}
                      alt={item.title || 'Ministry photo'}
                      loading="lazy"
                      className="site-card-media-zoom absolute inset-0 w-full h-full object-cover"
                      style={getImageFocusCssStyle(item.imageFocus)}
                    />
                  ) : (
                    <div className="absolute inset-0 flex items-center justify-center p-4 text-white/90 font-bold text-base">
                      {editable ? (
                        <span className="inline-flex items-center gap-1.5 text-xs uppercase tracking-wider px-3 py-1.5 rounded-full bg-black/30">
                          <ImageIcon size={13} /> Add Photo
                        </span>
                      ) : (
                        item.title
                      )}
                    </div>
                  )}
                  <EditableMediaOverlay
                    editable={editable}
                    imageUrl={item.imageUrl}
                    imageFocus={item.imageFocus}
                    moveKey={`accent_${idx}`}
                    repositioningKey={repositioningKey}
                    setRepositioningKey={setRepositioningKey}
                    onSwapPhoto={onRequestItemPhoto ? () => onRequestItemPhoto(idx) : undefined}
                    onUpdateFocus={onUpdateItemFocus ? f => onUpdateItemFocus(idx, f) : undefined}
                  />
                </div>
              )}

              <div className="p-6 @site-sm/site:p-7 flex-1 flex flex-col">
                <div className="flex flex-wrap items-center gap-2 mb-3">
                  {badgeLabel && (
                    <span
                      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold tracking-wide"
                      style={{ background: accent, color: badgeFg }}
                    >
                      {item.icon && <SiteBadgeIcon icon={item.icon} size={12} />}
                      {badgeLabel}
                    </span>
                  )}
                  {item.schedule && (
                    <span
                      className="text-xs font-semibold inline-flex items-center gap-1"
                      style={{ color: cardMutedColor }}
                    >
                      <Clock size={12} aria-hidden="true" />
                      {item.schedule}
                    </span>
                  )}
                </div>

                <h3 className="text-xl @site-sm/site:text-2xl font-bold leading-snug mb-2" style={headingStyle}>
                  {item.title}
                </h3>

                {item.description && (
                  <p
                    className="text-sm @site-sm/site:text-[15px] leading-relaxed whitespace-pre-line flex-1"
                    style={{ color: cardMutedColor }}
                  >
                    {item.description}
                  </p>
                )}

                {link.hasLink && (
                  <div className="pt-4 mt-auto">
                    <a
                      href={link.href}
                      target={link.target}
                      rel={link.rel}
                      onClick={link.onClick}
                      className="inline-flex items-center gap-1.5 text-sm font-bold hover:opacity-80 transition group/link"
                      style={{ color: accent }}
                    >
                      <span>{item.ctaLabel || 'Learn More'}</span>
                      {link.isExternal ? (
                        <ExternalLink size={14} aria-hidden="true" />
                      ) : (
                        <ArrowRight
                          size={14}
                          aria-hidden="true"
                          className="transition-transform group-hover/link:translate-x-0.5"
                        />
                      )}
                    </a>
                  </div>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// 2. PORTRAIT OVERLAY TILES (3:4) + OPTIONAL WIDE 3:1 BANNER TILE
// ─────────────────────────────────────────────────────────────────────────────
export const PortraitTilesView: React.FC<{
  items: UnifiedCardItem[];
  columnsPref: string;
  showBannerTile?: boolean;
  bannerTitle?: string;
  bannerSubtitle?: string;
  bannerHref?: string;
  bannerImageUrl?: string;
  bannerImageFocus?: SiteImageFocus;
  editable: boolean;
  headingStyle: React.CSSProperties;
  repositioningKey: string | null;
  setRepositioningKey: (key: string | null) => void;
  onNavigate: (e: React.MouseEvent, href: string) => void;
  onRequestItemPhoto?: (idx: number) => void;
  onUpdateItemFocus?: (idx: number, focus: SiteImageFocus) => void;
  onRequestBannerPhoto?: () => void;
  onUpdateBannerFocus?: (focus: SiteImageFocus) => void;
}> = ({
  items,
  columnsPref,
  showBannerTile,
  bannerTitle,
  bannerSubtitle,
  bannerHref,
  bannerImageUrl,
  bannerImageFocus,
  editable,
  headingStyle,
  repositioningKey,
  setRepositioningKey,
  onNavigate,
  onRequestItemPhoto,
  onUpdateItemFocus,
  onRequestBannerPhoto,
  onUpdateBannerFocus,
}) => {
  const gridColsClass =
    columnsPref === '2'
      ? 'grid @site-sm/site:grid-cols-2 gap-6'
      : columnsPref === '4'
      ? 'grid @site-sm/site:grid-cols-2 @site-lg/site:grid-cols-4 gap-5'
      : 'grid @site-sm/site:grid-cols-2 @site-lg/site:grid-cols-3 gap-6';

  const bannerLink = renderLinkProps(bannerHref || '/ministries', false, editable, onNavigate);

  return (
    <div className="space-y-6">
      <div className={gridColsClass}>
        {items.map((item, idx) => {
          const accent = resolveItemAccentColor(item.accentColor, idx);
          const iconFg = getBadgeTextContrast(accent);
          const link = renderLinkProps(item.ctaHref, item.openInNewTab, editable, onNavigate);
          const metaLine = [item.ageGroup, item.schedule].filter(Boolean).join(' · ') || item.subtitle || item.description;

          const tileBody = (
            <>
              {item.imageUrl ? (
                <img
                  src={item.imageUrl}
                  alt={item.title || 'Card photo'}
                  loading="lazy"
                  className="site-card-media-zoom absolute inset-0 w-full h-full object-cover"
                  style={getImageFocusCssStyle(item.imageFocus)}
                />
              ) : (
                <div
                  className="absolute inset-0"
                  style={{
                    background: `linear-gradient(155deg, ${accent} 0%, #1e293b 85%)`,
                  }}
                />
              )}
              <div
                className="absolute inset-0"
                style={{
                  background:
                    'linear-gradient(180deg, rgba(15,23,42,0.06) 18%, rgba(15,23,42,0.42) 58%, rgba(15,23,42,0.88) 100%)',
                }}
              />
              <div className="relative z-10 mt-auto p-6 text-white space-y-2">
                {item.icon && (
                  <span
                    className="w-10 h-10 rounded-full inline-flex items-center justify-center shadow-md mb-1"
                    style={{ background: accent, color: iconFg }}
                  >
                    <SiteBadgeIcon icon={item.icon} size={18} />
                  </span>
                )}
                {item.eyebrow && (
                  <div className="text-[11px] font-bold uppercase tracking-[0.16em] text-white/80">
                    {item.eyebrow}
                  </div>
                )}
                <h3 className="text-2xl font-bold leading-tight text-white" style={headingStyle}>
                  {item.title}
                </h3>
                {metaLine && (
                  <p className="text-sm text-white/85 leading-snug line-clamp-2">{metaLine}</p>
                )}
                <div className="pt-1.5 inline-flex items-center gap-1.5 text-sm font-bold text-white">
                  {item.ctaLabel && <span>{item.ctaLabel}</span>}
                  {link.isExternal ? (
                    <ExternalLink size={15} aria-hidden="true" />
                  ) : (
                    <ArrowRight
                      size={17}
                      aria-hidden="true"
                      className="transition-transform group-hover/card:translate-x-1"
                    />
                  )}
                </div>
              </div>
              <EditableMediaOverlay
                editable={editable}
                imageUrl={item.imageUrl}
                imageFocus={item.imageFocus}
                moveKey={`portrait_${idx}`}
                repositioningKey={repositioningKey}
                setRepositioningKey={setRepositioningKey}
                onSwapPhoto={onRequestItemPhoto ? () => onRequestItemPhoto(idx) : undefined}
                onUpdateFocus={onUpdateItemFocus ? f => onUpdateItemFocus(idx, f) : undefined}
              />
            </>
          );

          const sharedClass =
            'group/card relative flex flex-col justify-end aspect-[3/4] overflow-hidden shadow-md hover:shadow-xl transition text-left';
          const sharedStyle: React.CSSProperties = {
            borderRadius: 'var(--site-radius-card, 16px)',
          };

          if (link.hasLink && !editable) {
            return (
              <a
                key={item.id || idx}
                href={link.href}
                target={link.target}
                rel={link.rel}
                onClick={link.onClick}
                className={sharedClass}
                style={sharedStyle}
              >
                {tileBody}
              </a>
            );
          }

          return (
            <article key={item.id || idx} className={sharedClass} style={sharedStyle}>
              {tileBody}
            </article>
          );
        })}
      </div>

      {showBannerTile && (
        <div
          className="group/card relative flex flex-col justify-end min-h-[220px] @site-md/site:aspect-[3/1] overflow-hidden shadow-md hover:shadow-xl transition"
          style={{ borderRadius: 'var(--site-radius-card, 16px)' }}
        >
          {bannerImageUrl ? (
            <img
              src={bannerImageUrl}
              alt={bannerTitle || 'Featured banner'}
              loading="lazy"
              className="site-card-media-zoom absolute inset-0 w-full h-full object-cover"
              style={getImageFocusCssStyle(bannerImageFocus)}
            />
          ) : (
            <div
              className="absolute inset-0"
              style={{
                background: 'linear-gradient(125deg, var(--site-primary) 0%, #0f172a 100%)',
              }}
            />
          )}
          <div
            className="absolute inset-0"
            style={{
              background:
                'linear-gradient(90deg, rgba(15,23,42,0.84) 0%, rgba(15,23,42,0.45) 55%, rgba(15,23,42,0.18) 100%)',
            }}
          />
          <a
            href={bannerLink.href}
            target={bannerLink.target}
            rel={bannerLink.rel}
            onClick={bannerLink.onClick}
            className="relative z-10 p-7 @site-md/site:p-10 text-white max-w-xl space-y-1.5"
          >
            <h3 className="text-2xl @site-sm/site:text-3xl font-bold text-white" style={headingStyle}>
              {bannerTitle || 'All Ministries'}
            </h3>
            <p className="text-sm @site-sm/site:text-base text-white/85">
              {bannerSubtitle || 'Every age and stage — find where you belong.'}
            </p>
            <span className="inline-flex items-center gap-1.5 pt-2 text-sm font-bold text-white">
              Explore <ArrowRight size={17} aria-hidden="true" className="transition-transform group-hover/card:translate-x-1" />
            </span>
          </a>
          <EditableMediaOverlay
            editable={editable}
            imageUrl={bannerImageUrl}
            imageFocus={bannerImageFocus}
            moveKey="portrait_banner"
            repositioningKey={repositioningKey}
            setRepositioningKey={setRepositioningKey}
            onSwapPhoto={onRequestBannerPhoto}
            onUpdateFocus={onUpdateBannerFocus}
          />
        </div>
      )}
    </div>
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// 3. HORIZONTAL FLIP-TILE CAROUSEL (2:3 PORTRAIT CARDS + LOOPING ARROWS)
// ─────────────────────────────────────────────────────────────────────────────
export const FlipCarouselView: React.FC<{
  items: UnifiedCardItem[];
  carouselLabel: string;
  editable: boolean;
  headingStyle: React.CSSProperties;
  repositioningKey: string | null;
  setRepositioningKey: (key: string | null) => void;
  onNavigate: (e: React.MouseEvent, href: string) => void;
  onRequestItemPhoto?: (idx: number) => void;
  onUpdateItemFocus?: (idx: number, focus: SiteImageFocus) => void;
}> = ({
  items,
  carouselLabel,
  editable,
  headingStyle,
  repositioningKey,
  setRepositioningKey,
  onNavigate,
  onRequestItemPhoto,
  onUpdateItemFocus,
}) => {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [flippedIds, setFlippedIds] = useState<Record<string, boolean>>({});
  const [statusMsg, setStatusMsg] = useState('');
  const slideCount = items.length;

  const scrollStep = (dir: -1 | 1) => {
    const track = trackRef.current;
    if (!track || slideCount === 0) return;
    const firstSlide = track.firstElementChild as HTMLElement | null;
    const stepPx = (firstSlide?.offsetWidth || 300) + 20;
    const maxScroll = Math.max(0, track.scrollWidth - track.clientWidth);
    const nextLeft = track.scrollLeft + dir * stepPx;

    if (slideCount >= 3) {
      if (dir > 0 && track.scrollLeft >= maxScroll - 8) {
        track.scrollTo({ left: 0 });
        setStatusMsg(`Slide 1 of ${slideCount}`);
        return;
      }
      if (dir < 0 && track.scrollLeft <= 8) {
        track.scrollTo({ left: maxScroll });
        setStatusMsg(`Slide ${slideCount} of ${slideCount}`);
        return;
      }
    }

    const clamped = Math.max(0, Math.min(maxScroll, nextLeft));
    track.scrollTo({ left: clamped });
    const approxIdx = Math.min(slideCount, Math.max(1, Math.round(clamped / stepPx) + 1));
    setStatusMsg(`Slide ${approxIdx} of ${slideCount}`);
  };

  const toggleFlip = (key: string) => {
    setFlippedIds(prev => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <section
      aria-roledescription="carousel"
      aria-label={carouselLabel}
      className="space-y-4"
    >
      <div
        ref={trackRef}
        tabIndex={0}
        role="group"
        aria-label="Cards"
        className="site-carousel-track gap-5 pb-2 focus-visible:outline-2 focus-visible:outline-offset-2"
      >
        {items.map((item, idx) => {
          const key = item.id || String(idx);
          const isFlipped = Boolean(flippedIds[key]);
          const accent = resolveItemAccentColor(item.accentColor, idx);
          const accentFg = getBadgeTextContrast(accent);
          const link = renderLinkProps(item.ctaHref, item.openInNewTab, editable, onNavigate);
          const backText = item.description || item.subtitle || [item.ageGroup, item.schedule].filter(Boolean).join(' · ');

          return (
            <div
              key={key}
              role="group"
              aria-roledescription="slide"
              aria-label={`${idx + 1} of ${slideCount}`}
              data-editable={editable ? 'true' : 'false'}
              className={`site-fliptile group/card shrink-0 w-[268px] @site-sm/site:w-[300px] aspect-[2/3] ${
                isFlipped ? 'is-flipped' : ''
              }`}
              style={{ scrollSnapAlign: 'start' }}
            >
              <div className="site-fliptile-inner w-full h-full">
                {/* Front Face */}
                <div
                  className="site-fliptile-face site-fliptile-front shadow-md flex flex-col justify-between p-6 text-white"
                  style={{
                    borderRadius: 'var(--site-radius-card, 18px)',
                    background: `linear-gradient(155deg, ${accent} 0%, #0f172a 95%)`,
                  }}
                >
                  {item.imageUrl && (
                    <img
                      src={item.imageUrl}
                      alt={item.title || 'Card photo'}
                      loading="lazy"
                      className="absolute inset-0 w-full h-full object-cover"
                      style={getImageFocusCssStyle(item.imageFocus)}
                    />
                  )}
                  <div
                    className="absolute inset-0"
                    style={{
                      background: item.imageUrl
                        ? 'linear-gradient(180deg, rgba(15,23,42,0.18) 0%, rgba(15,23,42,0.34) 45%, rgba(15,23,42,0.86) 100%)'
                        : 'linear-gradient(180deg, rgba(255,255,255,0.08) 0%, rgba(15,23,42,0.45) 100%)',
                    }}
                  />

                  {/* Top Row */}
                  <div className="relative z-10 flex items-start justify-between gap-2">
                    {item.icon ? (
                      <span
                        className="w-10 h-10 rounded-full inline-flex items-center justify-center shadow"
                        style={{ background: accent, color: accentFg }}
                      >
                        <SiteBadgeIcon icon={item.icon} size={18} />
                      </span>
                    ) : (
                      <span />
                    )}
                    {(item.eyebrow || item.ageGroup) && (
                      <span className="px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider bg-black/40 text-white backdrop-blur-xs">
                        {item.eyebrow || item.ageGroup}
                      </span>
                    )}
                  </div>

                  {/* Bottom Title + Flip Trigger */}
                  <div className="relative z-10 space-y-2.5">
                    <h3 className="text-2xl @site-sm/site:text-[26px] font-extrabold leading-tight tracking-tight text-white" style={headingStyle}>
                      {item.title}
                    </h3>
                    {(item.subtitle || item.schedule) && (
                      <p className="text-xs text-white/85 leading-snug line-clamp-2">
                        {item.subtitle || item.schedule}
                      </p>
                    )}
                    <button
                      type="button"
                      aria-expanded={isFlipped}
                      onClick={e => {
                        e.stopPropagation();
                        toggleFlip(key);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/20 hover:bg-white/30 text-white text-[11px] font-bold backdrop-blur-xs transition"
                    >
                      <RotateCw size={12} aria-hidden="true" />
                      <span>{editable ? 'Preview Flip' : 'Details'}</span>
                    </button>
                  </div>

                  <EditableMediaOverlay
                    editable={editable}
                    imageUrl={item.imageUrl}
                    imageFocus={item.imageFocus}
                    moveKey={`flip_${idx}`}
                    repositioningKey={repositioningKey}
                    setRepositioningKey={setRepositioningKey}
                    onSwapPhoto={onRequestItemPhoto ? () => onRequestItemPhoto(idx) : undefined}
                    onUpdateFocus={onUpdateItemFocus ? f => onUpdateItemFocus(idx, f) : undefined}
                    compact
                  />
                </div>

                {/* Back Face */}
                <div
                  className="site-fliptile-face site-fliptile-back shadow-lg flex flex-col justify-between p-6"
                  style={{
                    borderRadius: 'var(--site-radius-card, 18px)',
                    background: `linear-gradient(160deg, color-mix(in srgb, ${accent} 86%, #0f172a) 0%, #0f172a 100%)`,
                    color: '#ffffff',
                  }}
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold uppercase tracking-[0.15em] text-white/75">
                        {item.eyebrow || item.ageGroup || item.category || 'Explore'}
                      </span>
                      <button
                        type="button"
                        onClick={e => {
                          e.stopPropagation();
                          toggleFlip(key);
                        }}
                        aria-label={`Flip ${item.title} back to photo`}
                        className="w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 text-white inline-flex items-center justify-center transition"
                      >
                        <RotateCw size={13} aria-hidden="true" />
                      </button>
                    </div>
                    <h3 className="text-2xl font-bold leading-tight text-white" style={headingStyle}>
                      {item.title}
                    </h3>
                    {item.schedule && (
                      <p className="text-xs font-semibold text-white/85 inline-flex items-center gap-1.5">
                        <Clock size={12} aria-hidden="true" />
                        {item.schedule}
                      </p>
                    )}
                    {backText && (
                      <p className="text-sm leading-relaxed text-white/90 line-clamp-6">
                        {backText}
                      </p>
                    )}
                  </div>

                  {link.hasLink && (
                    <a
                      href={link.href}
                      target={link.target}
                      rel={link.rel}
                      onClick={link.onClick}
                      className="inline-flex items-center justify-center gap-1.5 w-full py-2.5 px-4 rounded-full bg-white text-slate-900 font-bold text-xs shadow hover:bg-white/90 transition"
                    >
                      <span>{item.ctaLabel || 'Learn More'}</span>
                      {link.isExternal ? (
                        <ExternalLink size={13} aria-hidden="true" />
                      ) : (
                        <ArrowRight size={13} aria-hidden="true" />
                      )}
                    </a>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Bottom-Right Circular Prev/Next Controls */}
      {slideCount > 1 && (
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => scrollStep(-1)}
            aria-label="Previous tile"
            className="w-11 h-11 rounded-full border inline-flex items-center justify-center transition hover:opacity-80 active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2"
            style={{
              background: 'var(--site-surface)',
              borderColor: 'var(--site-border)',
              color: 'var(--site-text)',
            }}
          >
            <ArrowLeft size={17} aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => scrollStep(1)}
            aria-label="Next tile"
            className="w-11 h-11 rounded-full border inline-flex items-center justify-center transition hover:opacity-80 active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2"
            style={{
              background: 'var(--site-surface)',
              borderColor: 'var(--site-border)',
              color: 'var(--site-text)',
            }}
          >
            <ArrowRight size={17} aria-hidden="true" />
          </button>
        </div>
      )}

      <p className="sr-only" role="status" aria-live="polite">
        {statusMsg}
      </p>
    </section>
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// 4. ASYMMETRIC 2-COLUMN BENTO PHOTO MOSAIC
// ─────────────────────────────────────────────────────────────────────────────
export const BentoMosaicView: React.FC<{
  items: UnifiedCardItem[];
  editable: boolean;
  headingStyle: React.CSSProperties;
  cardStyle: React.CSSProperties;
  cardMutedColor: string;
  repositioningKey: string | null;
  setRepositioningKey: (key: string | null) => void;
  onNavigate: (e: React.MouseEvent, href: string) => void;
  onRequestItemPhoto?: (idx: number) => void;
  onUpdateItemFocus?: (idx: number, focus: SiteImageFocus) => void;
}> = ({
  items,
  editable,
  headingStyle,
  cardStyle,
  cardMutedColor,
  repositioningKey,
  setRepositioningKey,
  onNavigate,
  onRequestItemPhoto,
  onUpdateItemFocus,
}) => {
  return (
    <div className="grid grid-cols-1 @site-md/site:grid-cols-2 gap-5 @site-md/site:auto-rows-[215px] [grid-auto-flow:dense]">
      {items.map((item, idx) => {
        const resolvedStyle = resolvePhotoCardBentoStyle(item.cardStyle, idx, Boolean(item.imageUrl));
        const isPhotoCard = resolvedStyle === 'tall_photo' || resolvedStyle === 'short_photo';
        const isTall = resolvedStyle === 'tall_photo';
        const isTinted = resolvedStyle === 'tinted_card';
        const accent = item.accentColor || 'var(--site-primary)';
        const link = renderLinkProps(item.ctaHref, item.openInNewTab, editable, onNavigate);
        const subText = item.subtitle || item.description;

        if (isPhotoCard) {
          const content = (
            <>
              {item.imageUrl ? (
                <img
                  src={item.imageUrl}
                  alt={item.title || 'Card photo'}
                  loading="lazy"
                  className="site-card-media-zoom absolute inset-0 w-full h-full object-cover"
                  style={getImageFocusCssStyle(item.imageFocus)}
                />
              ) : (
                <div
                  className="absolute inset-0"
                  style={{
                    background: `linear-gradient(155deg, ${accent} 0%, #0f172a 100%)`,
                  }}
                />
              )}
              <div
                className="absolute inset-0"
                style={{
                  background:
                    'linear-gradient(180deg, rgba(15,23,42,0.06) 25%, rgba(15,23,42,0.45) 62%, rgba(15,23,42,0.88) 100%)',
                }}
              />
              <div className="relative z-10 mt-auto p-6 @site-sm/site:p-7 flex items-end justify-between gap-4 text-white">
                <div className="min-w-0 space-y-1">
                  {item.eyebrow && (
                    <div className="text-[11px] font-bold uppercase tracking-[0.16em] text-white/80">
                      {item.eyebrow}
                    </div>
                  )}
                  <h3 className="text-2xl @site-sm/site:text-[26px] font-bold leading-tight text-white" style={headingStyle}>
                    {item.title}
                  </h3>
                  {subText && (
                    <p className="text-sm text-white/85 leading-snug line-clamp-2">{subText}</p>
                  )}
                </div>
                <span
                  className="w-10 h-10 rounded-full bg-white shadow-md inline-flex items-center justify-center shrink-0 transition-transform group-hover/card:translate-x-0.5"
                  style={{ color: accent }}
                  aria-hidden="true"
                >
                  {link.isExternal ? <ExternalLink size={16} /> : <ArrowRight size={17} />}
                </span>
              </div>
              <EditableMediaOverlay
                editable={editable}
                imageUrl={item.imageUrl}
                imageFocus={item.imageFocus}
                moveKey={`bento_${idx}`}
                repositioningKey={repositioningKey}
                setRepositioningKey={setRepositioningKey}
                onSwapPhoto={onRequestItemPhoto ? () => onRequestItemPhoto(idx) : undefined}
                onUpdateFocus={onUpdateItemFocus ? f => onUpdateItemFocus(idx, f) : undefined}
              />
            </>
          );

          const cls = `group/card relative flex flex-col justify-end overflow-hidden shadow-md hover:shadow-xl transition text-left ${
            isTall ? '@site-md/site:row-span-2 min-h-[340px] @site-md/site:min-h-0' : 'min-h-[215px] @site-md/site:min-h-0'
          }`;
          const sty: React.CSSProperties = { borderRadius: 'var(--site-radius-card, 16px)' };

          if (link.hasLink && !editable) {
            return (
              <a
                key={item.id || idx}
                href={link.href}
                target={link.target}
                rel={link.rel}
                onClick={link.onClick}
                className={cls}
                style={sty}
              >
                {content}
              </a>
            );
          }
          return (
            <article key={item.id || idx} className={cls} style={sty}>
              {content}
            </article>
          );
        }

        // Tinted Highlight Card or Clean Editorial Card
        const cardSurfaceStyle: React.CSSProperties = isTinted
          ? {
              borderRadius: 'var(--site-radius-card, 16px)',
              background: `color-mix(in srgb, ${accent} 10%, var(--site-surface))`,
              borderColor: `color-mix(in srgb, ${accent} 22%, var(--site-border))`,
            }
          : {
              ...cardStyle,
              borderRadius: 'var(--site-radius-card, 16px)',
            };

        const cardInner = (
          <div className="p-6 @site-sm/site:p-7 h-full flex flex-col justify-between gap-4">
            <div className="space-y-2.5">
              <div
                className="w-8 h-[3px] rounded-full"
                style={{ background: accent }}
                aria-hidden="true"
              />
              {item.eyebrow && (
                <div className="text-[11px] font-bold uppercase tracking-[0.14em]" style={{ color: accent }}>
                  {item.eyebrow}
                </div>
              )}
              <h3 className="text-2xl @site-sm/site:text-[26px] font-bold leading-tight" style={headingStyle}>
                {item.title}
              </h3>
              {subText && (
                <p
                  className="text-sm leading-relaxed line-clamp-2"
                  style={{ color: isTinted ? accent : cardMutedColor }}
                >
                  {subText}
                </p>
              )}
            </div>
            <div className="flex items-center justify-between gap-2 pt-1">
              <span
                className="inline-flex items-center gap-1.5 text-sm font-bold"
                style={{ color: accent }}
              >
                {item.ctaLabel && <span>{item.ctaLabel}</span>}
                {link.isExternal ? (
                  <ExternalLink size={15} aria-hidden="true" />
                ) : (
                  <ArrowRight
                    size={17}
                    aria-hidden="true"
                    className="transition-transform group-hover/card:translate-x-1"
                  />
                )}
              </span>
              {editable && onRequestItemPhoto && (
                <button
                  type="button"
                  onClick={e => {
                    e.stopPropagation();
                    onRequestItemPhoto(idx);
                  }}
                  className="opacity-0 group-hover/card:opacity-100 focus-visible:opacity-100 inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-900/80 text-white text-[10px] font-bold transition"
                >
                  <ImageIcon size={11} aria-hidden="true" /> Add Photo
                </button>
              )}
            </div>
          </div>
        );

        const textCardCls =
          'group/card relative border shadow-xs hover:shadow-md transition min-h-[200px] @site-md/site:min-h-0 flex flex-col';

        if (link.hasLink && !editable) {
          return (
            <a
              key={item.id || idx}
              href={link.href}
              target={link.target}
              rel={link.rel}
              onClick={link.onClick}
              className={textCardCls}
              style={cardSurfaceStyle}
            >
              {cardInner}
            </a>
          );
        }

        return (
          <article key={item.id || idx} className={textCardCls} style={cardSurfaceStyle}>
            {cardInner}
          </article>
        );
      })}
    </div>
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// 5. NUMBERED PHOTO STEPS 50/50 SPLIT ("First Sunday" Layout)
// ─────────────────────────────────────────────────────────────────────────────
export const NumberedPhotoStepsView: React.FC<{
  header: React.ReactNode;
  items: UnifiedCardItem[];
  featureImageUrl?: string;
  featureImageFocus?: SiteImageFocus;
  reverseColumns?: boolean;
  primaryCta?: { label?: string; href?: string; openInNewTab?: boolean };
  editable: boolean;
  headingStyle: React.CSSProperties;
  primaryBtnStyle: React.CSSProperties;
  mutedColor: string;
  repositioningKey: string | null;
  setRepositioningKey: (key: string | null) => void;
  onNavigate: (e: React.MouseEvent, href: string) => void;
  onRequestItemPhoto?: (idx: number) => void;
  onUpdateItemFocus?: (idx: number, focus: SiteImageFocus) => void;
  onRequestFeaturePhoto?: () => void;
  onUpdateFeatureFocus?: (focus: SiteImageFocus) => void;
}> = ({
  header,
  items,
  featureImageUrl,
  featureImageFocus,
  reverseColumns,
  primaryCta,
  editable,
  headingStyle,
  primaryBtnStyle,
  mutedColor,
  repositioningKey,
  setRepositioningKey,
  onNavigate,
  onRequestItemPhoto,
  onUpdateItemFocus,
  onRequestFeaturePhoto,
  onUpdateFeatureFocus,
}) => {
  const ctaLink = renderLinkProps(
    primaryCta?.href,
    primaryCta?.openInNewTab,
    editable,
    onNavigate
  );

  const stepsCol = (
    <div className="space-y-7">
      {header}
      <ol className="space-y-6">
        {items.map((item, idx) => {
          const numeral = String(idx + 1);
          const link = renderLinkProps(item.ctaHref, item.openInNewTab, editable, onNavigate);
          const bodyText = item.description || item.subtitle;

          return (
            <li key={item.id || idx} className="group/card flex items-start gap-5">
              {/* Overlapping Giant Translucent Numeral + Square Rounded Photo Chip */}
              <div className="relative shrink-0 pt-3 pl-4">
                <span
                  aria-hidden="true"
                  className="absolute top-0 left-0 text-6xl font-black leading-none select-none pointer-events-none"
                  style={{
                    fontFamily: 'var(--site-font-heading)',
                    color: 'color-mix(in srgb, var(--site-primary) 18%, transparent)',
                  }}
                >
                  {numeral}
                </span>
                <div
                  className="relative z-10 w-20 h-20 rounded-xl overflow-hidden shadow-md border"
                  style={{
                    borderColor: 'var(--site-border)',
                    background: 'color-mix(in srgb, var(--site-primary) 12%, var(--site-surface))',
                  }}
                >
                  {item.imageUrl ? (
                    <img
                      src={item.imageUrl}
                      alt={item.title || `Step ${numeral}`}
                      loading="lazy"
                      className="w-full h-full object-cover"
                      style={getImageFocusCssStyle(item.imageFocus)}
                    />
                  ) : (
                    <div
                      className="w-full h-full flex items-center justify-center font-extrabold text-xl"
                      style={{ color: 'var(--site-primary)', fontFamily: 'var(--site-font-heading)' }}
                    >
                      {numeral}
                    </div>
                  )}
                  <EditableMediaOverlay
                    editable={editable}
                    imageUrl={item.imageUrl}
                    imageFocus={item.imageFocus}
                    moveKey={`stepchip_${idx}`}
                    repositioningKey={repositioningKey}
                    setRepositioningKey={setRepositioningKey}
                    onSwapPhoto={onRequestItemPhoto ? () => onRequestItemPhoto(idx) : undefined}
                    onUpdateFocus={onUpdateItemFocus ? f => onUpdateItemFocus(idx, f) : undefined}
                    compact
                  />
                </div>
              </div>

              {/* Step Copy */}
              <div className="min-w-0 pt-2 space-y-1">
                <h3 className="text-lg @site-sm/site:text-xl font-bold leading-snug" style={headingStyle}>
                  {item.title}
                </h3>
                {bodyText && (
                  <p className="text-sm leading-relaxed" style={{ color: mutedColor }}>
                    {bodyText}
                  </p>
                )}
                {link.hasLink && item.ctaLabel && (
                  <a
                    href={link.href}
                    target={link.target}
                    rel={link.rel}
                    onClick={link.onClick}
                    className="inline-flex items-center gap-1 pt-1 text-xs font-bold hover:opacity-80 transition"
                    style={{ color: 'var(--site-primary)' }}
                  >
                    <span>{item.ctaLabel}</span>
                    {link.isExternal ? (
                      <ExternalLink size={12} aria-hidden="true" />
                    ) : (
                      <ArrowRight size={12} aria-hidden="true" />
                    )}
                  </a>
                )}
              </div>
            </li>
          );
        })}
      </ol>

      {primaryCta?.label && ctaLink.hasLink && (
        <div className="pt-2">
          <a
            href={ctaLink.href}
            target={ctaLink.target}
            rel={ctaLink.rel}
            onClick={ctaLink.onClick}
            className="inline-flex items-center gap-2 px-6 py-3 text-sm font-bold shadow-sm hover:opacity-90 transition"
            style={primaryBtnStyle}
          >
            <span>{primaryCta.label}</span>
            {ctaLink.isExternal ? (
              <ExternalLink size={15} aria-hidden="true" />
            ) : (
              <ArrowRight size={15} aria-hidden="true" />
            )}
          </a>
        </div>
      )}
    </div>
  );

  const mediaCol = (
    <div
      className="group/card relative w-full aspect-[4/5] @site-lg/site:min-h-[480px] overflow-hidden shadow-lg"
      style={{
        borderRadius: 'var(--site-radius-card, 20px)',
        background: 'linear-gradient(145deg, var(--site-primary), #0f172a)',
      }}
    >
      {featureImageUrl ? (
        <img
          src={featureImageUrl}
          alt="First Sunday welcome"
          loading="lazy"
          className="absolute inset-0 w-full h-full object-cover"
          style={getImageFocusCssStyle(featureImageFocus)}
        />
      ) : (
        <div className="absolute inset-0 flex flex-col items-center justify-center p-8 text-center text-white/90 gap-2">
          <ImageIcon size={28} aria-hidden="true" className="opacity-70" />
          <span className="text-sm font-bold">
            {editable ? 'Hover to add a welcoming Sunday photo' : 'Welcome Home'}
          </span>
        </div>
      )}
      <EditableMediaOverlay
        editable={editable}
        imageUrl={featureImageUrl}
        imageFocus={featureImageFocus}
        moveKey="numbered_split_feature"
        repositioningKey={repositioningKey}
        setRepositioningKey={setRepositioningKey}
        onSwapPhoto={onRequestFeaturePhoto}
        onUpdateFocus={onUpdateFeatureFocus}
      />
    </div>
  );

  return (
    <div className="grid grid-cols-1 @site-lg/site:grid-cols-2 gap-10 @site-lg/site:gap-12 items-center">
      {reverseColumns ? (
        <>
          {mediaCol}
          {stepsCol}
        </>
      ) : (
        <>
          {stepsCol}
          {mediaCol}
        </>
      )}
    </div>
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// 6. HORIZONTAL COMMUNITY PHOTO STRIP
// ─────────────────────────────────────────────────────────────────────────────
export const CommunityPhotoStripView: React.FC<{
  items: UnifiedCardItem[];
  stripLabel: string;
  editable: boolean;
  repositioningKey: string | null;
  setRepositioningKey: (key: string | null) => void;
  onNavigate: (e: React.MouseEvent, href: string) => void;
  onRequestItemPhoto?: (idx: number) => void;
  onUpdateItemFocus?: (idx: number, focus: SiteImageFocus) => void;
}> = ({
  items,
  stripLabel,
  editable,
  repositioningKey,
  setRepositioningKey,
  onNavigate,
  onRequestItemPhoto,
  onUpdateItemFocus,
}) => {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [statusMsg, setStatusMsg] = useState('');
  const slideCount = items.length;

  const scrollStep = (dir: -1 | 1) => {
    const track = trackRef.current;
    if (!track || slideCount === 0) return;
    const stepPx = 340;
    const maxScroll = Math.max(0, track.scrollWidth - track.clientWidth);
    if (slideCount >= 3) {
      if (dir > 0 && track.scrollLeft >= maxScroll - 8) {
        track.scrollTo({ left: 0 });
        setStatusMsg(`Photo 1 of ${slideCount}`);
        return;
      }
      if (dir < 0 && track.scrollLeft <= 8) {
        track.scrollTo({ left: maxScroll });
        setStatusMsg(`Photo ${slideCount} of ${slideCount}`);
        return;
      }
    }
    const clamped = Math.max(0, Math.min(maxScroll, track.scrollLeft + dir * stepPx));
    track.scrollTo({ left: clamped });
    const approxIdx = Math.min(slideCount, Math.max(1, Math.round(clamped / stepPx) + 1));
    setStatusMsg(`Photo ${approxIdx} of ${slideCount}`);
  };

  return (
    <section
      aria-roledescription="carousel"
      aria-label={stripLabel}
      className="space-y-4"
    >
      <div
        ref={trackRef}
        tabIndex={0}
        role="group"
        aria-label="Community photos"
        className="site-carousel-track gap-4 items-stretch pb-2 focus-visible:outline-2 focus-visible:outline-offset-2"
      >
        {items.map((item, idx) => {
          const isLandscape = idx % 2 === 0;
          const accent = resolveItemAccentColor(item.accentColor, idx);
          const link = renderLinkProps(item.ctaHref, item.openInNewTab, editable, onNavigate);

          const frameContent = (
            <>
              {item.imageUrl ? (
                <img
                  src={item.imageUrl}
                  alt={item.title || `Community moment ${idx + 1}`}
                  loading="lazy"
                  className="site-card-media-zoom absolute inset-0 w-full h-full object-cover"
                  style={getImageFocusCssStyle(item.imageFocus)}
                />
              ) : (
                <div
                  className="absolute inset-0 flex flex-col items-center justify-center p-4 text-center text-white/90 gap-1.5"
                  style={{ background: `linear-gradient(145deg, ${accent}, #0f172a)` }}
                >
                  <ImageIcon size={22} aria-hidden="true" className="opacity-80" />
                  <span className="text-xs font-bold">{item.title || `Photo ${idx + 1}`}</span>
                </div>
              )}
              {(item.title || item.subtitle) && (
                <div
                  className="absolute inset-x-0 bottom-0 p-4 text-white"
                  style={{
                    background:
                      'linear-gradient(180deg, rgba(15,23,42,0) 0%, rgba(15,23,42,0.78) 100%)',
                  }}
                >
                  {item.title && <div className="text-sm font-bold leading-snug">{item.title}</div>}
                  {item.subtitle && <div className="text-xs text-white/80 line-clamp-1">{item.subtitle}</div>}
                </div>
              )}
              <EditableMediaOverlay
                editable={editable}
                imageUrl={item.imageUrl}
                imageFocus={item.imageFocus}
                moveKey={`strip_${idx}`}
                repositioningKey={repositioningKey}
                setRepositioningKey={setRepositioningKey}
                onSwapPhoto={onRequestItemPhoto ? () => onRequestItemPhoto(idx) : undefined}
                onUpdateFocus={onUpdateItemFocus ? f => onUpdateItemFocus(idx, f) : undefined}
                compact
              />
            </>
          );

          const sharedCls = `group/card relative shrink-0 overflow-hidden shadow-md h-[260px] @site-sm/site:h-[300px] ${
            isLandscape ? 'w-[320px] @site-sm/site:w-[390px]' : 'w-[220px] @site-sm/site:w-[250px]'
          }`;
          const sharedStyle: React.CSSProperties = {
            borderRadius: 'var(--site-radius-card, 16px)',
            scrollSnapAlign: 'start',
          };

          if (link.hasLink && !editable) {
            return (
              <a
                key={item.id || idx}
                role="group"
                aria-roledescription="slide"
                aria-label={`${idx + 1} of ${slideCount}`}
                href={link.href}
                target={link.target}
                rel={link.rel}
                onClick={link.onClick}
                className={sharedCls}
                style={sharedStyle}
              >
                {frameContent}
              </a>
            );
          }

          return (
            <figure
              key={item.id || idx}
              role="group"
              aria-roledescription="slide"
              aria-label={`${idx + 1} of ${slideCount}`}
              className={sharedCls}
              style={sharedStyle}
            >
              {frameContent}
            </figure>
          );
        })}
      </div>

      {slideCount > 1 && (
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => scrollStep(-1)}
            aria-label="Previous photo"
            className="w-11 h-11 rounded-full border inline-flex items-center justify-center transition hover:opacity-80 active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2"
            style={{
              background: 'var(--site-surface)',
              borderColor: 'var(--site-border)',
              color: 'var(--site-text)',
            }}
          >
            <ArrowLeft size={17} aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => scrollStep(1)}
            aria-label="Next photo"
            className="w-11 h-11 rounded-full border inline-flex items-center justify-center transition hover:opacity-80 active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2"
            style={{
              background: 'var(--site-surface)',
              borderColor: 'var(--site-border)',
              color: 'var(--site-text)',
            }}
          >
            <ArrowRight size={17} aria-hidden="true" />
          </button>
        </div>
      )}

      <p className="sr-only" role="status" aria-live="polite">
        {statusMsg}
      </p>
    </section>
  );
};
