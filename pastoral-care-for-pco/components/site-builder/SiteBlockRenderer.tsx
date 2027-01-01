/**
 * Renders every Content Block and Native Barnabas Tool Block in either
 * public read-only mode OR live click-to-edit WYSIWYG Studio mode.
 *
 * Implements all 15 distinct architectural Hero compositions and card/section
 * variants across Beacon, Cornerstone, Cathedral, Revival, Table, Editorial,
 * Bento, Meadow, Stillwater, Monolith, Northshore, Citylight, Foothills,
 * Parish, and Commons.
 */
import React, { useEffect, useId, useRef, useState } from 'react';
import {
  MapPin,
  Clock,
  Phone,
  ArrowRight,
  ChevronDown,
  Image as ImageIcon,
  ExternalLink,
  Play,
  Calendar,
  Move,
  Mail,
} from 'lucide-react';
import { getSiteTheme } from '../../constants/siteThemes';
import { sanitizeHtml } from '../../services/sanitizeHtml';
import {
  extractTimelineYoutubeId,
  getBlockBackgroundConfig,
  getBlockImageFocus,
  getBlockSectionCta,
  getBlockVideoConfig,
  getImageFocusCssStyle,
  getMinistriesAspectRatioCss,
  getStaffAspectRatioCss,
  groupTimelineItemsByYear,
  normalizeButtonLinksBlockData,
  normalizeWidgetPhotoSize,
  resolveChurchSocialLinks,
  resolveHeroPills,
  resolveRatioScaledPhotoHeight,
  resolveSocialLinksBlockItems,
  SOCIAL_PLATFORM_CATALOG,
  sortTimelineItems,
} from '../../shared/siteToolHelpers';
import { SocialBrandIcon } from './SocialBrandIcons';
import { BlockBackgroundLayers } from './BlockBackgroundLayers';
import { BlockAmbientVideoLayer, BlockPlayableVideoPlayer, BlockVideoModal } from './BlockVideoMedia';
import { CanvasPhotoDragOverlay } from './ImagePositionEditor';
import {
  AccentMinistryCardsView,
  BentoMosaicView,
  CommunityPhotoStripView,
  FlipCarouselView,
  NumberedPhotoStepsView,
  PortraitTilesView,
  type UnifiedCardItem,
} from './VictoryCardWidgets';
import type {
  SiteBlock,
  SiteChurchInfo,
  SiteImageFocus,
  SiteSermon,
  SiteThemeId,
  SiteYoutubePlaylist,
  SiteYoutubeSettings,
} from '../../types/siteBuilder';
import {
  NativeAssessmentBlock,
  NativeBulletinBlock,
  NativeCustomHtmlBlock,
  NativeEventsBlock,
  NativeFeaturedEventBlock,
  NativeFormBlock,
  NativeFormsDirectoryBlock,
  NativeGivingBlock,
  NativeGroupsBlock,
  NativeLivestreamBannerBlock,
  NativeNewsletterBlock,
  NativePhotoGalleryBlock,
  NativePhotoUploadBlock,
  NativePledgeBlock,
  NativePodcastBlock,
  NativePollBlock,
  NativePrayerRequestBlock,
  NativeSermonNotesBlock,
  NativeSermonsBlock,
  NativeYoutubeLiveBlock,
  NativeYoutubeFeaturedBlock,
  NativeYoutubePlaylistsBlock,
  NativeYoutubeShortsBlock,
} from './NativeToolBlocks';

export interface SiteBlockRendererProps {
  churchId: string;
  block: SiteBlock;
  themeId: SiteThemeId;
  churchInfo: SiteChurchInfo;
  sermons: SiteSermon[];
  youtubePlaylists?: SiteYoutubePlaylist[];
  youtubeSettings?: SiteYoutubeSettings;
  apiBaseUrl?: string;
  onNavigate?: (href: string) => void;
  editable?: boolean;
  onSectionHiddenChange?: (hidden: boolean) => void;
  onInlineTextChange?: (blockId: string, field: 'eyebrow' | 'heading' | 'subheading' | 'body', value: string) => void;
  onUpdateBlockData?: (blockId: string, patch: Record<string, any>) => void;
  onRequestImagePicker?: (blockId: string, targetPath: string) => void;
  onUpdateImageFocus?: (
    blockId: string,
    target: { kind: 'image' | 'item' | 'background'; key: string; index?: number },
    focus: SiteImageFocus
  ) => void;
}

const EditableText: React.FC<{
  editable?: boolean;
  value?: string;
  placeholder?: string;
  as?: 'p' | 'h1' | 'h2' | 'h3' | 'span';
  className?: string;
  style?: React.CSSProperties;
  onCommit?: (val: string) => void;
}> = ({ editable, value = '', placeholder, as = 'p', className, style, onCommit }) => {
  const Tag = as;
  if (!editable) {
    if (!value) return null;
    return (
      <Tag className={className} style={style}>
        {value}
      </Tag>
    );
  }
  return (
    <Tag
      contentEditable
      suppressContentEditableWarning
      onKeyDown={e => {
        if (as === 'span' && e.key === 'Enter') {
          e.preventDefault();
          e.currentTarget.blur();
        }
      }}
      onBlur={e => {
        const next = e.currentTarget.textContent || '';
        if (next !== value && !(!value && placeholder && next === placeholder) && onCommit) {
          onCommit(next);
        }
      }}
      data-placeholder={placeholder}
      className={`${className || ''} outline-none rounded-md transition hover:ring-2 hover:ring-indigo-400/60 focus:ring-2 focus:ring-indigo-500 px-1 -mx-1 cursor-text`}
      style={style}
    >
      {value || placeholder}
    </Tag>
  );
};

function formatFullAddress(info: SiteChurchInfo): string {
  const a = info.address;
  const cityState = [a?.city, a?.state].filter(Boolean).join(', ');
  return [a?.street, cityState, a?.zip].filter(Boolean).join(' · ');
}

function getInitials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(w => w[0]?.toUpperCase() || '')
    .join('');
}

function getMinistriesGridColsClass(count: number, columnsPref: string): string {
  if (columnsPref === '2') return 'grid @site-sm/site:grid-cols-2 gap-6';
  if (columnsPref === '3') return 'grid @site-sm/site:grid-cols-2 @site-lg/site:grid-cols-3 gap-6';
  if (columnsPref === '4') return 'grid @site-sm/site:grid-cols-2 @site-lg/site:grid-cols-4 gap-6';
  if (count <= 1) return 'grid grid-cols-1 max-w-2xl gap-6';
  if (count === 2) return 'grid @site-sm/site:grid-cols-2 gap-6';
  if (count === 4) return 'grid @site-sm/site:grid-cols-2 @site-lg/site:grid-cols-4 gap-6';
  return 'grid @site-sm/site:grid-cols-2 @site-lg/site:grid-cols-3 gap-6';
}

function getMinistriesRatioClass(ratio: string): string {
  if (ratio === '16:9') return 'aspect-video';
  if (ratio === '1:1') return 'aspect-square';
  return 'aspect-[4/3]';
}

interface MinistriesTabbedShowcaseProps {
  items: any[];
  label: string;
  showImages: boolean;
  ratioClass: string;
  headingStyle: React.CSSProperties;
  cardStyle: React.CSSProperties;
  primaryBtn: React.CSSProperties;
  accentColor: string;
  mutedColor: string;
  isDarkCardSurface: boolean;
  editable?: boolean;
  renderMedia: (item: any, idx: number, ratioCls: string, keyPrefix: string) => React.ReactNode;
  handleLinkClick: (e: React.MouseEvent, href?: string) => void;
}

const MinistriesTabbedShowcase: React.FC<MinistriesTabbedShowcaseProps> = ({
  items,
  label,
  showImages,
  ratioClass,
  headingStyle,
  cardStyle,
  primaryBtn,
  accentColor,
  mutedColor,
  isDarkCardSurface,
  editable,
  renderMedia,
  handleLinkClick,
}) => {
  const baseId = useId();
  const [selectedIdx, setSelectedIdx] = useState(0);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const panelRefs = useRef<Array<HTMLDivElement | null>>([]);

  const safeIdx = items.length > 0 ? Math.min(selectedIdx, items.length - 1) : 0;

  // Sync active tab when browser Find-in-Page reveals a hidden="until-found" panel
  useEffect(() => {
    const cleanups: Array<() => void> = [];
    panelRefs.current.forEach((panel, idx) => {
      if (!panel) return;
      const onBeforeMatch = () => {
        setSelectedIdx(idx);
        tabRefs.current[idx]?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      };
      panel.addEventListener('beforematch', onBeforeMatch);
      cleanups.push(() => panel.removeEventListener('beforematch', onBeforeMatch));
    });
    return () => cleanups.forEach(fn => fn());
  }, [items.length]);

  const selectTab = (nextIdx: number, moveFocus: boolean) => {
    if (items.length === 0) return;
    const bounded = ((nextIdx % items.length) + items.length) % items.length;
    setSelectedIdx(bounded);
    const btn = tabRefs.current[bounded];
    if (btn) {
      if (moveFocus) btn.focus();
      btn.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  };

  if (items.length === 0) return null;

  return (
    <div>
      {/* Single-row scrollable accessible tablist with non-color underline indicator */}
      <div
        role="tablist"
        aria-label={label}
        className="flex flex-nowrap gap-1 overflow-x-auto border-b mb-6"
        style={{
          borderColor: 'var(--site-border)',
          scrollSnapType: 'inline proximity',
        }}
      >
        {items.map((item, idx) => {
          const isSelected = idx === safeIdx;
          return (
            <button
              key={item.id || idx}
              ref={el => {
                tabRefs.current[idx] = el;
              }}
              type="button"
              role="tab"
              id={`${baseId}-tab-${idx}`}
              aria-selected={isSelected}
              tabIndex={isSelected ? 0 : -1}
              onClick={() => selectTab(idx, false)}
              onKeyDown={e => {
                if (e.key === 'ArrowRight') {
                  e.preventDefault();
                  selectTab(idx + 1, true);
                } else if (e.key === 'ArrowLeft') {
                  e.preventDefault();
                  selectTab(idx - 1, true);
                } else if (e.key === 'Home') {
                  e.preventDefault();
                  selectTab(0, true);
                } else if (e.key === 'End') {
                  e.preventDefault();
                  selectTab(items.length - 1, true);
                }
              }}
              className="relative flex-none px-4 py-3 text-sm font-semibold whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px]"
              style={{
                color: isSelected ? accentColor : 'var(--site-section-muted, var(--site-muted))',
                scrollSnapAlign: 'start',
              }}
            >
              <span>{item.name || `Item ${idx + 1}`}</span>
              {isSelected && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 bottom-0"
                  style={{ borderBottom: `3px solid ${accentColor}` }}
                />
              )}
            </button>
          );
        })}
      </div>

      {/* Tab panels: never style the hidden="until-found" element itself; pad/border an inner wrapper */}
      <div>
        {items.map((item, idx) => {
          const isSelected = idx === safeIdx;
          const hasMedia = showImages && (Boolean(item.imageUrl) || Boolean(editable));
          const ctaHref = item.ctaHref;
          const ctaLabel = item.ctaLabel || (ctaHref ? 'Learn More' : '');
          const isExternal = Boolean(ctaHref && /^https?:\/\//i.test(ctaHref));
          return (
            <div
              key={item.id || idx}
              ref={el => {
                panelRefs.current[idx] = el;
              }}
              role="tabpanel"
              aria-labelledby={`${baseId}-tab-${idx}`}
              tabIndex={isSelected ? 0 : undefined}
              hidden={isSelected ? undefined : ('until-found' as any)}
            >
              <article
                className="overflow-hidden border shadow-sm"
                style={cardStyle}
              >
                <div className={hasMedia ? 'grid @site-lg/site:grid-cols-12 items-stretch' : 'p-6 @site-sm/site:p-10'}>
                  {hasMedia && (
                    <div
                      className="@site-lg/site:col-span-6 p-4 @site-sm/site:p-6 flex items-center"
                      style={{ background: 'var(--site-surface-alt)' }}
                    >
                      {renderMedia(item, idx, `${ratioClass} shadow-xs`, 'tab')}
                    </div>
                  )}
                  <div className={`${hasMedia ? '@site-lg/site:col-span-6 p-6 @site-sm/site:p-10' : ''} flex flex-col justify-center`}>
                    <div className="flex flex-wrap items-center gap-2 mb-3">
                      <span
                        className="text-[11px] font-bold uppercase tracking-widest tabular-nums opacity-70"
                        style={{ color: accentColor }}
                      >
                        {String(idx + 1).padStart(2, '0')} / {String(items.length).padStart(2, '0')}
                      </span>
                      {item.ageGroup && (
                        <span
                          className="text-[11px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full"
                          style={{
                            background: isDarkCardSurface ? 'rgba(255,255,255,0.1)' : 'var(--site-surface-alt)',
                            color: accentColor,
                          }}
                        >
                          {item.ageGroup}
                        </span>
                      )}
                    </div>
                    <h3 className="text-2xl @site-sm/site:text-3xl font-bold mb-2" style={headingStyle}>
                      {item.name}
                    </h3>
                    {item.schedule && (
                      <p className="text-xs font-semibold mb-3 inline-flex items-center gap-1.5" style={{ color: accentColor }}>
                        <Clock size={13} /> {item.schedule}
                      </p>
                    )}
                    <p className="text-base leading-relaxed whitespace-pre-line" style={{ color: mutedColor }}>
                      {item.description}
                    </p>
                    {ctaHref && ctaLabel && (
                      <div className="mt-6">
                        <a
                          href={ctaHref}
                          target={isExternal ? '_blank' : undefined}
                          rel={isExternal ? 'noopener noreferrer' : undefined}
                          onClick={e => {
                            if (isExternal) {
                              if (editable) e.preventDefault();
                            } else {
                              handleLinkClick(e, ctaHref);
                            }
                          }}
                          className="inline-flex items-center gap-2 px-6 py-2.5 text-sm font-bold shadow-xs hover:opacity-90 transition"
                          style={primaryBtn}
                        >
                          {ctaLabel} {isExternal ? <ExternalLink size={14} /> : <ArrowRight size={14} />}
                        </a>
                      </div>
                    )}
                  </div>
                </div>
              </article>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export const SiteBlockRenderer: React.FC<SiteBlockRendererProps> = ({
  churchId,
  block,
  themeId,
  churchInfo,
  sermons,
  youtubePlaylists = [],
  youtubeSettings,
  apiBaseUrl = '',
  onNavigate,
  editable,
  onSectionHiddenChange,
  onInlineTextChange,
  onUpdateBlockData,
  onRequestImagePicker,
  onUpdateImageFocus,
}) => {
  const theme = getSiteTheme(themeId);
  const hv = theme.layout.heroVariant;
  const cv = theme.layout.cardVariant;
  const [heroIdx, setHeroIdx] = useState(0);
  const [heroVideoModalOpen, setHeroVideoModalOpen] = useState(false);
  const [repositioningKey, setRepositioningKey] = useState<string | null>(null);

  const heroImages: string[] = Array.isArray(block.data?.images) ? block.data.images.filter(Boolean) : [];
  useEffect(() => {
    if (block.type !== 'hero' || heroImages.length <= 1 || repositioningKey) return;
    const id = setInterval(() => setHeroIdx(i => (i + 1) % heroImages.length), 6000);
    return () => clearInterval(id);
  }, [block.type, heroImages.length, repositioningKey]);

  const handleLinkClick = (e: React.MouseEvent, href?: string) => {
    if (!href) return;
    if (editable) {
      e.preventDefault();
      return;
    }
    if (onNavigate && href.startsWith('/')) {
      e.preventDefault();
      onNavigate(href);
    }
  };

  const headingStyle: React.CSSProperties = {
    fontFamily: 'var(--site-font-heading)',
    textTransform: 'var(--site-heading-transform)' as any,
    letterSpacing: 'var(--site-heading-tracking)',
  };

  const isDarkCardSurface = cv === 'contrast_dark';
  const cardStyle: React.CSSProperties = {
    background: 'var(--site-surface)',
    borderColor: 'var(--site-border)',
    borderRadius: 'var(--site-radius-card)',
    color: 'var(--site-text)',
    '--site-section-fg': 'var(--site-text)',
    '--site-section-muted': 'var(--site-muted)',
    '--site-section-eyebrow': isDarkCardSurface ? 'var(--site-accent)' : 'var(--site-primary)',
  } as React.CSSProperties;

  const cardMutedColor = 'var(--site-muted)';

  const primaryBtn: React.CSSProperties = {
    background: 'var(--site-primary)',
    color: 'var(--site-primary-fg)',
    borderRadius: 'var(--site-radius-btn)',
  };

  const sectionCta = getBlockSectionCta(block);
  const renderSectionCta = (): React.ReactNode => {
    if (!sectionCta) return null;
    const sectionBg = getBlockBackgroundConfig(block);
    const hasDarkSectionSurface = Boolean(
      (sectionBg && sectionBg.placement === 'section' && !sectionBg.isLightOverlay) ||
        block.variant === 'dark' ||
        (theme.layout.darkSermonBand &&
          !(sectionBg && sectionBg.placement === 'section') &&
          (block.type === 'tool_sermons' || block.type === 'tool_youtube_featured') &&
          (!block.variant || block.variant === 'default'))
    );
    const openNewTab = Boolean(sectionCta.openInNewTab);
    const isExternalHref = /^https?:\/\//i.test(sectionCta.href);
    const alignCls =
      sectionCta.align === 'left'
        ? 'justify-start'
        : sectionCta.align === 'right'
        ? 'justify-end'
        : 'justify-center';
    const widthCls =
      block.type === 'rich_text'
        ? 'max-w-3xl mx-auto'
        : block.type === 'beliefs_accordion'
        ? 'max-w-4xl mx-auto'
        : '';
    const ctaStyleMode = sectionCta.style || 'primary';
    const linkIcon = openNewTab || isExternalHref ? <ExternalLink size={15} /> : <ArrowRight size={15} />;

    return (
      <div className={`mt-8 flex flex-wrap ${alignCls} ${widthCls}`}>
        <a
          href={sectionCta.href}
          target={openNewTab ? '_blank' : undefined}
          rel={openNewTab ? 'noopener noreferrer' : undefined}
          onClick={e => {
            if (editable) {
              e.preventDefault();
              return;
            }
            if (!openNewTab) {
              handleLinkClick(e, sectionCta.href);
            }
          }}
          className={
            ctaStyleMode === 'link'
              ? 'inline-flex items-center gap-1.5 text-sm font-bold hover:opacity-80 transition'
              : ctaStyleMode === 'outline'
              ? 'inline-flex items-center gap-2 px-7 py-3 text-sm font-bold border-2 hover:opacity-85 transition'
              : 'inline-flex items-center gap-2 px-7 py-3 text-sm font-bold shadow-xs hover:opacity-90 transition'
          }
          style={
            ctaStyleMode === 'link'
              ? { color: 'var(--site-section-eyebrow, var(--site-primary))' }
              : ctaStyleMode === 'outline'
              ? hasDarkSectionSurface
                ? {
                    borderColor: 'rgba(255,255,255,0.85)',
                    color: '#ffffff',
                    background: 'transparent',
                    borderRadius: 'var(--site-radius-btn)',
                  }
                : {
                    borderColor: 'var(--site-primary)',
                    color: 'var(--site-primary)',
                    background: 'transparent',
                    borderRadius: 'var(--site-radius-btn)',
                  }
              : primaryBtn
          }
        >
          {sectionCta.label} {linkIcon}
        </a>
      </div>
    );
  };

  const renderBlockBody = (): React.ReactNode => {
  // Delegate Native Barnabas Website Tool Blocks (passing themeId + YouTube playlists/settings!)
  if (block.type.startsWith('tool_')) {
    const toolProps = {
      churchId,
      block,
      themeId,
      churchInfo,
      sermons,
      youtubePlaylists,
      youtubeSettings,
      apiBaseUrl,
      onNavigate,
      editable,
      onSectionHiddenChange,
      onRequestImagePicker,
      onUpdateImageFocus,
    };
    switch (block.type) {
      case 'tool_events':
      case 'tool_registrations':
        return <NativeEventsBlock {...toolProps} />;
      case 'tool_featured_event':
        return <NativeFeaturedEventBlock {...toolProps} />;
      case 'tool_groups':
        return <NativeGroupsBlock {...toolProps} />;
      case 'tool_sermons':
        return <NativeSermonsBlock {...toolProps} />;
      case 'tool_youtube_live':
        return <NativeYoutubeLiveBlock {...toolProps} />;
      case 'tool_youtube_featured':
        return <NativeYoutubeFeaturedBlock {...toolProps} />;
      case 'tool_youtube_shorts':
        return <NativeYoutubeShortsBlock {...toolProps} />;
      case 'tool_youtube_playlists':
        return <NativeYoutubePlaylistsBlock {...toolProps} />;
      case 'tool_livestream_banner':
        return <NativeLivestreamBannerBlock {...toolProps} />;
      case 'tool_podcast':
        return <NativePodcastBlock {...toolProps} />;
      case 'tool_bulletin':
        return <NativeBulletinBlock {...toolProps} />;
      case 'tool_poll':
        return <NativePollBlock {...toolProps} />;
      case 'tool_assessment':
        return <NativeAssessmentBlock {...toolProps} />;
      case 'tool_sermon_notes':
        return <NativeSermonNotesBlock {...toolProps} />;
      case 'tool_prayer_request':
        return <NativePrayerRequestBlock {...toolProps} />;
      case 'tool_form':
        return <NativeFormBlock {...toolProps} />;
      case 'tool_forms_directory':
        return <NativeFormsDirectoryBlock {...toolProps} />;
      case 'tool_pledge_campaign':
        return <NativePledgeBlock {...toolProps} />;
      case 'tool_newsletter':
        return <NativeNewsletterBlock {...toolProps} />;
      case 'tool_photo_gallery':
        return <NativePhotoGalleryBlock {...toolProps} />;
      case 'tool_photo_upload':
        return <NativePhotoUploadBlock {...toolProps} />;
      case 'tool_giving':
        return <NativeGivingBlock {...toolProps} />;
      case 'tool_custom_html':
        return <NativeCustomHtmlBlock {...toolProps} />;
    }
  }

  switch (block.type) {
    // ═══════════════════════════════════════════════════════════════════
    // 15 DISTINCT ARCHITECTURAL HERO COMPOSITIONS
    // ═══════════════════════════════════════════════════════════════════
    case 'hero': {
      const safeHeroIdx = heroIdx % Math.max(1, heroImages.length);
      const currentImg = heroImages[safeHeroIdx];
      const currentImgFocus = getBlockImageFocus(block.data, currentImg, safeHeroIdx);
      const heroVideo = getBlockVideoConfig(block);
      const cityState = [churchInfo?.address?.city, churchInfo?.address?.state].filter(Boolean).join(', ');
      const serviceTimes = churchInfo?.serviceTimes || [];
      const latestSermon = sermons.find(s => !s.isShort) || sermons[0];
      const heroPills = resolveHeroPills({
        heroVariant: hv,
        blockData: block.data,
        serviceTimes,
        cityState,
      });
      const showEyebrowPill = block.data?.showPills !== false;
      const commitHeroPillAt = (idx: number, rawVal: string) => {
        if (!onUpdateBlockData) return;
        const trimmed = rawVal.trim().slice(0, 100);
        const next = [...heroPills.pills];
        if (trimmed) {
          next[idx] = trimmed;
          onUpdateBlockData(block.id, { showPills: true, pills: next.filter(Boolean) });
        } else {
          next.splice(idx, 1);
          onUpdateBlockData(
            block.id,
            next.length > 0 ? { showPills: true, pills: next } : { showPills: false, pills: [] }
          );
        }
      };
      const swapBtnTopClass = theme.layout.overlayHeader ? 'top-24' : 'top-3.5';
      const isHeroRepositioning = Boolean(editable && !heroVideo && currentImg && repositioningKey === 'hero');

      const swapHeroBtn = editable && (onRequestImagePicker || onUpdateImageFocus) && !isHeroRepositioning ? (
        <div className={`absolute ${swapBtnTopClass} right-3.5 z-20 flex items-center gap-1.5`}>
          {!heroVideo && currentImg && onUpdateImageFocus && (
            <button
              type="button"
              onClick={e => {
                e.stopPropagation();
                setRepositioningKey('hero');
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600/90 hover:bg-indigo-500 text-white text-xs font-semibold backdrop-blur-sm shadow transition"
              title="Drag & zoom photo position"
            >
              <Move size={13} /> Move Photo
            </button>
          )}
          {onRequestImagePicker && (
            <button
              type="button"
              onClick={e => {
                e.stopPropagation();
                onRequestImagePicker(block.id, heroVideo ? 'videoPosterUrl' : 'images.0');
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-black/70 hover:bg-black/85 text-white text-xs font-semibold backdrop-blur-sm transition"
            >
              <ImageIcon size={13} /> {heroVideo ? 'Poster Photo' : 'Swap Hero Photo'}
            </button>
          )}
        </div>
      ) : null;

      const heroDragOverlay =
        isHeroRepositioning && currentImg && onUpdateImageFocus ? (
          <CanvasPhotoDragOverlay
            focus={currentImgFocus}
            onChange={next =>
              onUpdateImageFocus(block.id, { kind: 'image', key: currentImg, index: safeHeroIdx }, next)
            }
            onDone={() => setRepositioningKey(null)}
          />
        ) : null;

      const watchHeroVideoBtn =
        heroVideo && heroVideo.mode === 'playable' ? (
          <button
            type="button"
            onClick={e => {
              e.stopPropagation();
              setHeroVideoModalOpen(true);
            }}
            className="inline-flex items-center gap-2 px-6 py-3 text-sm font-bold bg-white/95 hover:bg-white text-slate-900 shadow-lg transition"
            style={{ borderRadius: 'var(--site-radius-btn)' }}
          >
            <Play size={14} fill="currentColor" /> Watch Video
          </button>
        ) : null;

      const renderHeroBackdrop = (opacityClass = '') =>
        heroVideo ? (
          <BlockAmbientVideoLayer
            video={heroVideo}
            aboveFold
            opacityClass={opacityClass}
            showPauseControl={heroVideo.mode === 'ambient'}
          />
        ) : currentImg ? (
          <>
            <img
              src={currentImg}
              alt={block.heading || 'Hero'}
              fetchPriority="high"
              className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-700 ${opacityClass}`}
              style={getImageFocusCssStyle(currentImgFocus)}
            />
            {heroDragOverlay}
          </>
        ) : null;

      const wrapHero = (content: React.ReactNode) => (
        <>
          {content}
          {heroVideoModalOpen && heroVideo && (
            <BlockVideoModal
              video={heroVideo}
              title={block.heading || 'Hero Video'}
              onClose={() => setHeroVideoModalOpen(false)}
            />
          )}
        </>
      );

      // 11. NORTHSHORE — Light Editorial Script Eyebrow + Bold Sans + Rounded Photo Stage + 3-Card Quick-Action Strip
      if (hv === 'editorial_card_stage') {
        const svcLine =
          serviceTimes
            .slice(0, 2)
            .map(s => `${s.day} · ${s.time}`)
            .join('  •  ') || 'Sundays at 9:00 & 11:00 AM';
        const quickCards = [
          {
            eyebrow: 'NEW HERE',
            title: "I'm New",
            sub: 'Plan your visit & what to expect',
            href: block.data?.primaryCta?.href || '/visit',
            img: heroImages[1] || heroImages[0],
          },
          {
            eyebrow: 'SERMONS',
            title: 'Watch a Message',
            sub: 'Catch up on recent Sunday teaching',
            href: block.data?.secondaryCta?.href || '/sermons',
            img: latestSermon?.thumbnailUrl || heroImages[2] || heroImages[0],
          },
          {
            eyebrow: 'GENEROSITY',
            title: churchInfo?.givingUrl ? 'Give Online' : 'Get Connected',
            sub: churchInfo?.givingUrl
              ? 'Partner with our local & global mission'
              : 'Find a small group or ministry team',
            href: churchInfo?.givingUrl || '/groups',
            isExternal: Boolean(churchInfo?.givingUrl),
            img: heroImages[3] || heroImages[0],
          },
        ];

        return wrapHero(
          <div className="space-y-8 pt-4 @site-sm/site:pt-8">
            <div className="max-w-3xl space-y-4">
              <EditableText
                editable={editable}
                value={block.eyebrow || 'Welcome home'}
                placeholder="Welcome home"
                as="p"
                className="text-2xl @site-sm/site:text-3xl font-bold leading-none"
                style={{ fontFamily: 'var(--site-font-accent)', color: 'var(--site-primary)' }}
                onCommit={v => onInlineTextChange?.(block.id, 'eyebrow', v)}
              />
              <EditableText
                editable={editable}
                value={block.heading}
                placeholder="A safe place to explore your faith"
                as="h1"
                className="text-4xl @site-sm/site:text-6xl font-extrabold leading-[1.06] tracking-tight"
                style={headingStyle}
                onCommit={v => onInlineTextChange?.(block.id, 'heading', v)}
              />
              <EditableText
                editable={editable}
                value={block.subheading}
                placeholder="Join a welcoming church family this Sunday."
                as="p"
                className="text-base @site-sm/site:text-lg leading-relaxed max-w-2xl"
                style={{ color: 'var(--site-muted)' }}
                onCommit={v => onInlineTextChange?.(block.id, 'subheading', v)}
              />
              <div className="flex flex-wrap items-center gap-3 pt-2">
                {block.data?.primaryCta?.label && (
                  <a
                    href={block.data.primaryCta.href || '/visit'}
                    onClick={e => handleLinkClick(e, block.data.primaryCta.href)}
                    className="inline-flex items-center gap-2 px-7 py-3.5 text-sm font-bold shadow-md hover:opacity-90 transition"
                    style={primaryBtn}
                  >
                    {block.data.primaryCta.label} <ArrowRight size={15} />
                  </a>
                )}
                {block.data?.secondaryCta?.label && (
                  <a
                    href={block.data.secondaryCta.href || '/sermons'}
                    onClick={e => handleLinkClick(e, block.data.secondaryCta.href)}
                    className="inline-flex items-center gap-2 px-6 py-3.5 text-sm font-bold border-2 transition hover:bg-black/5"
                    style={{
                      borderColor: 'var(--site-text)',
                      color: 'var(--site-text)',
                      borderRadius: 'var(--site-radius-btn)',
                    }}
                  >
                    <Play size={13} fill="currentColor" /> {block.data.secondaryCta.label}
                  </a>
                )}
                {watchHeroVideoBtn}
              </div>
            </div>

            {/* Rounded Community Photo / Video Stage with Floating Times Pill & Circular Stamp */}
            {heroVideo && heroVideo.mode === 'playable' ? (
              <div
                className="relative overflow-hidden shadow-xl border"
                style={{ borderRadius: '26px', borderColor: 'var(--site-border)' }}
              >
                <BlockPlayableVideoPlayer video={heroVideo} title={block.heading || 'Hero Video'} aboveFold />
                {swapHeroBtn}
              </div>
            ) : (
              <div
                className="relative overflow-hidden min-h-[340px] @site-sm/site:min-h-[450px] flex items-end justify-between p-5 @site-sm/site:p-8 shadow-xl"
                style={{
                  borderRadius: '26px',
                  background: currentImg || heroVideo ? 'var(--site-footer-bg)' : 'linear-gradient(135deg, var(--site-footer-bg), color-mix(in srgb, var(--site-footer-bg) 75%, #ffffff))',
                }}
              >
                {renderHeroBackdrop()}
                <div
                  className="absolute inset-0"
                  style={{
                    background: 'linear-gradient(to top, color-mix(in srgb, var(--site-footer-bg) 78%, transparent), color-mix(in srgb, var(--site-footer-bg) 15%, transparent), transparent)',
                  }}
                />
                {swapHeroBtn}

                <div className="relative z-10 w-full flex flex-wrap items-end justify-between gap-4">
                  {heroPills.visible && (
                    <div className="inline-flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-3 rounded-full bg-white/95 backdrop-blur-md text-slate-900 shadow-lg text-xs @site-sm/site:text-sm font-bold">
                      <span className="inline-flex items-center gap-1.5" style={{ color: 'var(--site-primary)' }}>
                        <Clock size={14} />
                        <EditableText
                          editable={editable && Boolean(onUpdateBlockData)}
                          value={heroPills.pills[0] || `${svcLine}${cityState ? ` · ${cityState}` : ''}`}
                          placeholder="Sundays at 9:00 & 11:00 AM"
                          as="span"
                          onCommit={v => commitHeroPillAt(0, v)}
                        />
                      </span>
                    </div>
                  )}

                  <a
                    href={block.data?.primaryCta?.href || '/visit'}
                    onClick={e => handleLinkClick(e, block.data?.primaryCta?.href || '/visit')}
                    className="hidden @site-sm/site:flex w-24 h-24 rounded-full flex-col items-center justify-center text-center p-2 shadow-xl hover:scale-105 transition text-[10px] font-extrabold uppercase tracking-[0.14em] leading-tight"
                    style={{ background: 'var(--site-primary)', color: 'var(--site-primary-fg)' }}
                  >
                    <span>Get</span>
                    <span>Connected</span>
                    <ArrowRight size={13} className="mt-1" />
                  </a>
                </div>
              </div>
            )}

            {/* 3-Card Photo Quick-Action Strip */}
            <div className="grid @site-md/site:grid-cols-3 gap-4">
              {quickCards.map((card, cIdx) => (
                <a
                  key={cIdx}
                  href={card.href}
                  target={card.isExternal ? '_blank' : undefined}
                  rel={card.isExternal ? 'noopener noreferrer' : undefined}
                  onClick={e => {
                    if (!card.isExternal) handleLinkClick(e, card.href);
                    else if (editable) e.preventDefault();
                  }}
                  className="group relative overflow-hidden min-h-[168px] p-6 flex flex-col justify-end text-white shadow-sm hover:shadow-lg transition"
                  style={{
                    borderRadius: 'var(--site-radius-card)',
                    background: 'var(--site-footer-bg)',
                  }}
                >
                  {card.img && (
                    <img
                      src={card.img}
                      alt={card.title}
                      loading="lazy"
                      className="absolute inset-0 w-full h-full object-cover opacity-55 group-hover:scale-105 transition duration-500"
                      style={getImageFocusCssStyle(getBlockImageFocus(block.data, card.img))}
                    />
                  )}
                  <div
                    className="absolute inset-0"
                    style={{
                      background: 'linear-gradient(to top, color-mix(in srgb, var(--site-footer-bg) 92%, transparent), color-mix(in srgb, var(--site-footer-bg) 55%, transparent), color-mix(in srgb, var(--site-footer-bg) 20%, transparent))',
                    }}
                  />
                  <div className="relative z-10">
                    <span
                      className="text-[10px] font-extrabold uppercase tracking-[0.18em]"
                      style={{ color: 'color-mix(in srgb, var(--site-primary) 52%, #ffffff)' }}
                    >
                      {card.eyebrow}
                    </span>
                    <div className="flex items-center justify-between gap-2 mt-1">
                      <h3 className="text-xl font-extrabold">{card.title}</h3>
                      <ArrowRight size={16} className="shrink-0 group-hover:translate-x-1 transition" />
                    </div>
                    <p className="text-xs text-white/80 mt-0.5">{card.sub}</p>
                  </div>
                </a>
              ))}
            </div>
          </div>
        );
      }

      // 12. CITYLIGHT — Warm Cream Split (Sans + Italic Serif Accent & Amber Underline | Arched Photo + Polaroid) + Full-Width Dark 3-Column Info Bar
      if (hv === 'arched_split_bar') {
        const rawHeading = (block.heading || 'See you Sunday.').trim();
        const headingWords = rawHeading.split(/\s+/);
        const leadWords = headingWords.length > 1 ? headingWords.slice(0, -1).join(' ') : '';
        const accentWord = headingWords[headingWords.length - 1] || rawHeading;
        const insetImg = heroImages[1] || heroImages[0];
        const mapQuery = encodeURIComponent(
          [churchInfo?.address?.street, churchInfo?.address?.city, churchInfo?.address?.state, churchInfo?.address?.zip]
            .filter(Boolean)
            .join(', ')
        );

        return wrapHero(
          <div className="w-full">
            <div className="max-w-6xl mx-auto px-4 @site-sm/site:px-6 pt-10 pb-14 @site-sm/site:pt-14 @site-sm/site:pb-16 grid @site-lg/site:grid-cols-12 gap-10 @site-lg/site:gap-12 items-center">
              <div className="@site-lg/site:col-span-6 space-y-5">
                <EditableText
                  editable={editable}
                  value={block.eyebrow || cityState || 'JOIN US THIS WEEKEND'}
                  placeholder="JOIN US THIS WEEKEND"
                  as="p"
                  className="text-xs font-extrabold uppercase tracking-[0.18em]"
                  style={{ color: 'color-mix(in srgb, var(--site-accent) 72%, var(--site-text))' }}
                  onCommit={v => onInlineTextChange?.(block.id, 'eyebrow', v)}
                />

                {editable ? (
                  <div>
                    <EditableText
                      editable={editable}
                      value={block.heading}
                      placeholder="See you Sunday."
                      as="h1"
                      className="text-4xl @site-sm/site:text-6xl font-extrabold leading-[1.05] tracking-tight"
                      style={headingStyle}
                      onCommit={v => onInlineTextChange?.(block.id, 'heading', v)}
                    />
                    <svg viewBox="0 0 220 14" className="w-44 h-3.5 mt-1" aria-hidden="true">
                      <path
                        d="M3 10.5C58 3.5 152 2.5 217 8.5"
                        fill="none"
                        stroke="var(--site-accent)"
                        strokeWidth="4.5"
                        strokeLinecap="round"
                      />
                    </svg>
                  </div>
                ) : (
                  <h1
                    className="text-4xl @site-sm/site:text-6xl font-extrabold leading-[1.06] tracking-tight"
                    style={headingStyle}
                  >
                    {leadWords ? `${leadWords} ` : ''}
                    <span className="relative inline-block">
                      <span
                        className="italic font-normal text-[1.12em]"
                        style={{ fontFamily: 'var(--site-font-accent)' }}
                      >
                        {accentWord}
                      </span>
                      <svg
                        viewBox="0 0 200 14"
                        className="absolute left-0 -bottom-2 w-full h-3 pointer-events-none"
                        preserveAspectRatio="none"
                        aria-hidden="true"
                      >
                        <path
                          d="M3 10.5C52 3.5 142 2.5 197 8.5"
                          fill="none"
                          stroke="var(--site-accent)"
                          strokeWidth="4.5"
                          strokeLinecap="round"
                        />
                      </svg>
                    </span>
                  </h1>
                )}

                <EditableText
                  editable={editable}
                  value={block.subheading}
                  placeholder="Warm, welcoming worship and community for every generation."
                  as="p"
                  className="text-base @site-sm/site:text-lg leading-relaxed max-w-xl pt-1"
                  style={{ color: 'var(--site-muted)' }}
                  onCommit={v => onInlineTextChange?.(block.id, 'subheading', v)}
                />

                <div className="flex flex-wrap items-center gap-3 pt-2">
                  {block.data?.primaryCta?.label && (
                    <a
                      href={block.data.primaryCta.href || '/visit'}
                      onClick={e => handleLinkClick(e, block.data.primaryCta.href)}
                      className="inline-flex items-center gap-2 px-7 py-3.5 text-sm font-bold shadow-md hover:opacity-90 transition"
                      style={primaryBtn}
                    >
                      {block.data.primaryCta.label} <ArrowRight size={15} />
                    </a>
                  )}
                  {block.data?.secondaryCta?.label && (
                    <a
                      href={block.data.secondaryCta.href || '/sermons'}
                      onClick={e => handleLinkClick(e, block.data.secondaryCta.href)}
                      className="inline-flex items-center gap-2 px-6 py-3.5 text-sm font-bold border transition hover:bg-black/5"
                      style={{
                        borderColor: 'var(--site-border)',
                        background: 'var(--site-surface)',
                        color: 'var(--site-text)',
                        borderRadius: 'var(--site-radius-btn)',
                      }}
                    >
                      <Play size={13} fill="currentColor" /> {block.data.secondaryCta.label}
                    </a>
                  )}
                  {watchHeroVideoBtn}
                </div>
              </div>

              {/* Right Column: Arched Photo Stage + Golden Accent Badge + Tilted Polaroid Inset */}
              <div className="@site-lg/site:col-span-6 relative flex items-center justify-center">
                {heroVideo ? (
                  <div
                    className="relative w-full overflow-hidden shadow-xl border"
                    style={{ borderRadius: '26px', borderColor: 'var(--site-border)', background: 'var(--site-footer-bg)' }}
                  >
                    {swapHeroBtn}
                    {heroVideo.mode === 'playable' ? (
                      <BlockPlayableVideoPlayer video={heroVideo} title={block.heading || 'Hero Video'} aboveFold />
                    ) : (
                      <div className="relative aspect-[4/3] min-h-[340px]">
                        <BlockAmbientVideoLayer video={heroVideo} aboveFold showPauseControl />
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="relative w-full max-w-md mx-auto pb-8 @site-sm/site:pl-6">
                    <div
                      className="relative overflow-hidden aspect-[4/5] max-h-[460px] w-full shadow-2xl border-4 border-white"
                      style={{
                        borderRadius: '999px 999px 28px 28px',
                        background: currentImg
                          ? 'var(--site-footer-bg)'
                          : 'linear-gradient(160deg, var(--site-footer-bg), color-mix(in srgb, var(--site-footer-bg) 72%, #ffffff))',
                      }}
                    >
                      {currentImg && (
                        <img
                          src={currentImg}
                          alt={block.heading || 'Church family'}
                          fetchPriority="high"
                          className="w-full h-full object-cover"
                          style={getImageFocusCssStyle(currentImgFocus)}
                        />
                      )}
                      {heroDragOverlay}
                      {swapHeroBtn}
                    </div>

                    {/* Accent Sun Seal */}
                    <div
                      aria-hidden="true"
                      className="hidden @site-sm/site:flex absolute -top-2 right-3 w-14 h-14 rounded-full items-center justify-center shadow-lg font-black text-xl"
                      style={{ background: 'var(--site-accent)', color: 'var(--site-accent-fg)' }}
                    >
                      ✦
                    </div>

                    {/* Taped Polaroid Inset */}
                    {insetImg && (
                      <div
                        className={`absolute left-0 bottom-0 w-40 @site-sm/site:w-44 bg-white p-2 pb-4 shadow-2xl border border-black/5 transition-transform ${
                          repositioningKey === 'cl_inset' ? 'rotate-0 z-30' : '-rotate-3 group/pol'
                        }`}
                      >
                        <div className="relative aspect-[4/3] overflow-hidden bg-slate-100">
                          <img
                            src={insetImg}
                            alt="Our church family"
                            loading="lazy"
                            className="w-full h-full object-cover"
                            style={getImageFocusCssStyle(getBlockImageFocus(block.data, insetImg, 1))}
                          />
                          {editable && repositioningKey !== 'cl_inset' && onUpdateImageFocus && (
                            <button
                              type="button"
                              onClick={e => {
                                e.stopPropagation();
                                setRepositioningKey('cl_inset');
                              }}
                              className="absolute bottom-1.5 right-1.5 z-20 inline-flex items-center gap-1 px-2 py-1 rounded bg-indigo-600/90 hover:bg-indigo-500 text-white text-[10px] font-bold opacity-0 group-hover/pol:opacity-100 transition shadow"
                            >
                              <Move size={10} /> Move
                            </button>
                          )}
                          {editable && repositioningKey === 'cl_inset' && onUpdateImageFocus && (
                            <CanvasPhotoDragOverlay
                              focus={getBlockImageFocus(block.data, insetImg, 1)}
                              compact
                              onChange={next =>
                                onUpdateImageFocus(block.id, { kind: 'image', key: insetImg, index: 1 }, next)
                              }
                              onDone={() => setRepositioningKey(null)}
                            />
                          )}
                        </div>
                        <p
                          className="text-center text-sm italic mt-1.5 text-slate-900"
                          style={{ fontFamily: 'var(--site-font-accent)' }}
                        >
                          Our church family
                        </p>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Anchored Full-Width Dark 3-Column Sunday Info Bar */}
            <div style={{ background: 'var(--site-footer-bg)', color: 'var(--site-footer-fg)' }}>
              <div className="max-w-6xl mx-auto px-4 @site-sm/site:px-6 py-7 grid @site-md/site:grid-cols-3 gap-6 @site-md/site:divide-x divide-white/15">
                <div className="flex items-start gap-3.5">
                  <Clock size={18} className="mt-0.5 shrink-0" style={{ color: 'var(--site-accent)' }} />
                  <div>
                    <div className="text-[11px] font-extrabold uppercase tracking-[0.16em]" style={{ color: 'var(--site-accent)' }}>
                      Service Time
                    </div>
                    <div className="text-sm font-bold mt-1">
                      {serviceTimes
                        .slice(0, 2)
                        .map(s => `${s.day} · ${s.time}`)
                        .join(' | ') || 'Sundays at 9:00 & 11:00 AM'}
                    </div>
                  </div>
                </div>

                <div className="flex items-start gap-3.5 @site-md/site:pl-6">
                  <MapPin size={18} className="mt-0.5 shrink-0" style={{ color: 'var(--site-accent)' }} />
                  <div>
                    <div className="text-[11px] font-extrabold uppercase tracking-[0.16em]" style={{ color: 'var(--site-accent)' }}>
                      Get Directions
                    </div>
                    <div className="text-sm font-bold mt-1">
                      {formatFullAddress(churchInfo) || 'Visit us this Sunday'}
                    </div>
                    {mapQuery && (
                      <a
                        href={`https://www.google.com/maps/search/?api=1&query=${mapQuery}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-semibold underline underline-offset-4 mt-1 opacity-85 hover:opacity-100"
                      >
                        Open in Maps <ExternalLink size={11} />
                      </a>
                    )}
                  </div>
                </div>

                <div className="flex items-start justify-between gap-3.5 @site-md/site:pl-6">
                  <div>
                    <div className="text-[11px] font-extrabold uppercase tracking-[0.16em]" style={{ color: 'var(--site-accent)' }}>
                      Kids &amp; First-Time Guests
                    </div>
                    <div className="text-sm font-semibold mt-1 opacity-90">
                      {churchInfo?.nurseryNote || 'Safe, welcoming kids classes every Sunday.'}
                    </div>
                    <a
                      href="/visit"
                      onClick={e => handleLinkClick(e, '/visit')}
                      className="inline-flex items-center gap-1 text-xs font-bold mt-1.5"
                      style={{ color: 'var(--site-accent)' }}
                    >
                      Plan your visit <ArrowRight size={12} />
                    </a>
                  </div>
                </div>
              </div>
            </div>
          </div>
        );
      }

      // 13. FOOTHILLS — Edge-to-Edge Full-Bleed Heritage Scenic Hero Under Transparent Header
      if (hv === 'fullbleed_heritage') {
        const sundayLine =
          serviceTimes
            .slice(0, 2)
            .map(s => `${s.day} AT ${s.time}`)
            .join(' · ') || 'SUNDAYS AT 10:00 AM';

        return wrapHero(
          <div
            className="relative w-full min-h-[460px] @site-sm/site:min-h-[660px] flex items-center justify-center overflow-hidden text-white"
            style={{ background: 'var(--site-footer-bg)' }}
          >
            {renderHeroBackdrop()}
            <div
              className="absolute inset-0"
              style={{
                background: 'linear-gradient(to bottom, color-mix(in srgb, var(--site-footer-bg) 72%, transparent), color-mix(in srgb, var(--site-footer-bg) 48%, transparent), color-mix(in srgb, var(--site-footer-bg) 78%, transparent))',
              }}
            />
            {swapHeroBtn}

            <div className="relative z-10 max-w-3xl mx-auto px-6 pt-28 @site-sm/site:pt-32 pb-20 text-center space-y-6">
              {/* Ornamental Diamond-and-Rule Divider */}
              <div className="flex items-center justify-center gap-4 text-white/80" aria-hidden="true">
                <span className="h-px w-12 @site-sm/site:w-16 bg-white/55" />
                <span className="text-xs">◆</span>
                <span className="h-px w-12 @site-sm/site:w-16 bg-white/55" />
              </div>

              <EditableText
                editable={editable}
                value={block.heading}
                placeholder="Welcome Home"
                as="h1"
                className="text-4xl @site-sm/site:text-7xl font-semibold leading-[1.04] tracking-tight"
                style={headingStyle}
                onCommit={v => onInlineTextChange?.(block.id, 'heading', v)}
              />

              <EditableText
                editable={editable}
                value={block.subheading}
                placeholder="A family of faith rooted in Scripture and love for our community."
                as="p"
                className="text-xl @site-sm/site:text-2xl italic text-white/90 max-w-2xl mx-auto leading-relaxed"
                style={{ fontFamily: 'var(--site-font-heading)' }}
                onCommit={v => onInlineTextChange?.(block.id, 'subheading', v)}
              />

              {showEyebrowPill && (
                <div className="pt-1">
                  <EditableText
                    editable={editable}
                    value={block.eyebrow || sundayLine}
                    placeholder={sundayLine}
                    as="span"
                    className="inline-block px-5 py-2 border border-white/60 bg-black/20 backdrop-blur-xs text-[11px] font-bold uppercase tracking-[0.22em]"
                    onCommit={v => onInlineTextChange?.(block.id, 'eyebrow', v)}
                  />
                </div>
              )}

              <div className="flex flex-wrap items-center justify-center gap-3.5 pt-2">
                {block.data?.primaryCta?.label && (
                  <a
                    href={block.data.primaryCta.href || '/visit'}
                    onClick={e => handleLinkClick(e, block.data.primaryCta.href)}
                    className="inline-flex items-center gap-2 px-8 py-3.5 text-xs font-bold uppercase tracking-[0.16em] shadow-lg hover:opacity-90 transition"
                    style={primaryBtn}
                  >
                    {block.data.primaryCta.label} <ArrowRight size={14} />
                  </a>
                )}
                {block.data?.secondaryCta?.label && (
                  <a
                    href={block.data.secondaryCta.href || '/about'}
                    onClick={e => handleLinkClick(e, block.data.secondaryCta.href)}
                    className="inline-flex items-center gap-2 px-8 py-3.5 text-xs font-bold uppercase tracking-[0.16em] border border-white/80 text-white hover:bg-white hover:text-[#243028] transition"
                    style={{ borderRadius: 'var(--site-radius-btn)' }}
                  >
                    {block.data.secondaryCta.label}
                  </a>
                )}
                {watchHeroVideoBtn}
              </div>
            </div>
          </div>
        );
      }

      // 14. PARISH — Edge-to-Edge Daylight Steeple Hero Flush Below Cream Header, Left-Aligned Bold Sans
      if (hv === 'fullbleed_steeple') {
        const timesSummary =
          serviceTimes
            .slice(0, 2)
            .map(s => `${s.day} at ${s.time}`)
            .join(' · ') || 'Sundays at 9:00 & 11:00 AM';

        return wrapHero(
          <div
            className="relative w-full min-h-[440px] @site-sm/site:min-h-[600px] flex items-center overflow-hidden text-white"
            style={{ background: 'var(--site-footer-bg)' }}
          >
            {renderHeroBackdrop()}
            <div
              className="absolute inset-0"
              style={{
                background: 'linear-gradient(to right, color-mix(in srgb, var(--site-footer-bg) 90%, transparent), color-mix(in srgb, var(--site-footer-bg) 60%, transparent), color-mix(in srgb, var(--site-footer-bg) 22%, transparent))',
              }}
            />
            {swapHeroBtn}

            <div className="relative z-10 w-full max-w-6xl mx-auto px-4 @site-sm/site:px-6 py-20 @site-sm/site:py-24">
              <div className="max-w-2xl space-y-5">
                <EditableText
                  editable={editable}
                  value={block.eyebrow || cityState || 'WELCOME HOME'}
                  placeholder="WELCOME HOME"
                  as="p"
                  className="text-xs font-extrabold uppercase tracking-[0.2em]"
                  style={{ color: 'color-mix(in srgb, var(--site-primary) 42%, #ffffff)' }}
                  onCommit={v => onInlineTextChange?.(block.id, 'eyebrow', v)}
                />
                <EditableText
                  editable={editable}
                  value={block.heading}
                  placeholder="There's a place here for everyone"
                  as="h1"
                  className="text-4xl @site-sm/site:text-6xl font-extrabold leading-[1.06] tracking-tight"
                  style={headingStyle}
                  onCommit={v => onInlineTextChange?.(block.id, 'heading', v)}
                />
                <EditableText
                  editable={editable}
                  value={block.subheading}
                  placeholder="A praying, worshipping church family ready to welcome you this Sunday."
                  as="p"
                  className="text-base @site-sm/site:text-lg text-white/90 leading-relaxed max-w-xl"
                  onCommit={v => onInlineTextChange?.(block.id, 'subheading', v)}
                />

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs @site-sm/site:text-sm font-semibold text-white/85 pt-1">
                  <span className="inline-flex items-center gap-1.5">
                    <Clock size={14} style={{ color: 'color-mix(in srgb, var(--site-primary) 42%, #ffffff)' }} /> {timesSummary}
                  </span>
                  {cityState && (
                    <span className="inline-flex items-center gap-1.5">
                      <MapPin size={14} style={{ color: 'color-mix(in srgb, var(--site-primary) 42%, #ffffff)' }} /> {cityState}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-3.5 pt-2">
                  {block.data?.primaryCta?.label && (
                    <a
                      href={block.data.primaryCta.href || '/visit'}
                      onClick={e => handleLinkClick(e, block.data.primaryCta.href)}
                      className="inline-flex items-center gap-2 px-7 py-3.5 text-sm font-bold shadow-lg hover:opacity-90 transition"
                      style={primaryBtn}
                    >
                      {block.data.primaryCta.label} <ArrowRight size={15} />
                    </a>
                  )}
                  {block.data?.secondaryCta?.label && (
                    <a
                      href={block.data.secondaryCta.href || '/sermons'}
                      onClick={e => handleLinkClick(e, block.data.secondaryCta.href)}
                      className="inline-flex items-center gap-2 px-6 py-3.5 text-sm font-bold bg-white/15 hover:bg-white/25 text-white border border-white/35 backdrop-blur-sm transition"
                      style={{ borderRadius: 'var(--site-radius-btn)' }}
                    >
                      <Play size={13} fill="currentColor" /> {block.data.secondaryCta.label}
                    </a>
                  )}
                  {watchHeroVideoBtn}
                </div>
              </div>
            </div>
          </div>
        );
      }

      // 16. MERIDIAN — Framed 6% / 88% / 6% Hero on Crisp White with Vertical Left Social Rail & Right Vertical SCROLL Cue
      if (hv === 'framed_social_rail') {
        const heroSocials = resolveChurchSocialLinks(churchInfo).slice(0, 5);
        const showDemoSocials = heroSocials.length === 0 && editable;
        const railSocials = showDemoSocials
          ? SOCIAL_PLATFORM_CATALOG.slice(0, 3).map(m => ({
              id: `hero_demo_${m.key}`,
              platform: m.key,
              label: `${m.label} (set URL in Info → Social Media Links)`,
              url: '#',
            }))
          : heroSocials;

        return wrapHero(
          <div
            className="w-full pb-4 @site-md/site:pb-8"
            style={{ background: 'var(--site-bg)' }}
          >
            <div className="w-full grid grid-cols-1 @site-md/site:grid-cols-[minmax(52px,6%)_1fr_minmax(52px,6%)] items-stretch">
              {/* Left 6% White Gutter: Bottom-Aligned Vertical Social Icons Rail */}
              <div
                className={`hidden @site-md/site:flex flex-col items-center justify-end pb-4 gap-1 ${
                  showDemoSocials ? 'opacity-45' : ''
                }`}
                aria-label="Social media links"
              >
                {railSocials.map(item => (
                  <a
                    key={item.id}
                    href={item.url}
                    target={showDemoSocials ? undefined : '_blank'}
                    rel={showDemoSocials ? undefined : 'noopener noreferrer'}
                    title={item.label}
                    aria-label={item.label}
                    onClick={e => {
                      if (editable || showDemoSocials) e.preventDefault();
                    }}
                    className="w-11 h-11 inline-flex items-center justify-center transition-colors hover:opacity-100"
                    style={{ color: 'var(--site-text)' }}
                    onMouseEnter={e => {
                      e.currentTarget.style.color = 'var(--site-primary)';
                    }}
                    onMouseLeave={e => {
                      e.currentTarget.style.color = 'var(--site-text)';
                    }}
                  >
                    <SocialBrandIcon platform={item.platform} size={20} />
                  </a>
                ))}
              </div>

              {/* Center 88% Sharp-Cornered Framed Photo / Video Hero */}
              <div
                className="relative w-full min-h-[340px] @site-sm/site:min-h-[480px] @site-lg/site:min-h-[580px] flex items-center justify-center overflow-hidden text-white"
                style={{ background: 'var(--site-footer-bg)', borderRadius: '0px' }}
              >
                {renderHeroBackdrop()}
                <div
                  className="absolute inset-0 pointer-events-none"
                  style={{
                    background:
                      'linear-gradient(to bottom, rgba(15,23,42,0.28) 0%, rgba(15,23,42,0.42) 55%, rgba(15,23,42,0.52) 100%)',
                  }}
                />
                {swapHeroBtn}

                <div className="relative z-10 max-w-4xl mx-auto px-6 py-16 @site-sm/site:py-24 text-center space-y-4">
                  <EditableText
                    editable={editable}
                    value={block.eyebrow || `WELCOME TO ${churchInfo?.address?.city ? churchInfo.address.city.toUpperCase() : 'OUR CHURCH'}`}
                    placeholder="WELCOME TO OUR CHURCH"
                    as="p"
                    className="text-sm @site-sm/site:text-lg font-bold uppercase tracking-[0.16em] text-white/95 drop-shadow-xs"
                    onCommit={v => onInlineTextChange?.(block.id, 'eyebrow', v)}
                  />

                  <EditableText
                    editable={editable}
                    value={block.heading}
                    placeholder="YOU BELONG HERE."
                    as="h1"
                    className="text-5xl @site-sm/site:text-7xl @site-lg/site:text-[88px] font-extrabold uppercase leading-[0.95] tracking-[-0.02em] drop-shadow-sm"
                    style={headingStyle}
                    onCommit={v => onInlineTextChange?.(block.id, 'heading', v)}
                  />

                  {(editable || block.subheading) && (
                    <EditableText
                      editable={editable}
                      value={block.subheading}
                      placeholder="A warm, Scripture-centered church family."
                      as="p"
                      className="text-sm @site-sm/site:text-lg text-white/90 max-w-xl mx-auto leading-relaxed"
                      onCommit={v => onInlineTextChange?.(block.id, 'subheading', v)}
                    />
                  )}

                  <div className="flex flex-wrap items-center justify-center gap-3.5 pt-3">
                    {block.data?.primaryCta?.label && (
                      <a
                        href={block.data.primaryCta.href || '/visit'}
                        onClick={e => handleLinkClick(e, block.data.primaryCta.href)}
                        className="inline-flex items-center gap-2 px-8 py-3 text-sm font-bold uppercase tracking-[0.12em] shadow-md hover:opacity-90 transition"
                        style={{
                          background: 'linear-gradient(220deg, #68BC5A 0%, var(--site-accent) 100%)',
                          color: '#ffffff',
                          borderRadius: '0px',
                        }}
                      >
                        {block.data.primaryCta.label}
                      </a>
                    )}
                    {block.data?.secondaryCta?.label && (
                      <a
                        href={block.data.secondaryCta.href || '/sermons'}
                        onClick={e => handleLinkClick(e, block.data.secondaryCta.href)}
                        className="inline-flex items-center gap-2 px-7 py-3 text-sm font-bold uppercase tracking-[0.1em] border-2 border-white/85 text-white hover:bg-white hover:text-slate-900 transition"
                        style={{ borderRadius: '0px' }}
                      >
                        {block.data.secondaryCta.label}
                      </a>
                    )}
                    {watchHeroVideoBtn}
                  </div>
                </div>
              </div>

              {/* Right 6% White Gutter: Bottom-Aligned Vertical SCROLL Cue */}
              <div className="hidden @site-md/site:flex flex-col items-center justify-end pb-4">
                <button
                  type="button"
                  onClick={e => {
                    const sec = (e.currentTarget as HTMLElement).closest('section, div[data-block-wrapper]');
                    const next = sec?.nextElementSibling as HTMLElement | null;
                    if (next) next.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    else window.scrollBy({ top: 560, behavior: 'smooth' });
                  }}
                  aria-label="Scroll to next section"
                  className="group inline-flex flex-col items-center gap-2.5 py-1 opacity-85 hover:opacity-100 transition cursor-pointer"
                  style={{ color: 'var(--site-text)' }}
                >
                  <span
                    className="text-[11px] font-bold uppercase tracking-[0.22em] select-none"
                    style={{
                      writingMode: 'vertical-rl',
                      transform: 'rotate(180deg)',
                      fontFamily: 'var(--site-font-heading)',
                    }}
                  >
                    SCROLL
                  </span>
                  <svg
                    width="14"
                    height="46"
                    viewBox="0 0 14 46"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                    className="transition-transform duration-300 group-hover:translate-y-1.5"
                  >
                    <line x1="7" y1="0" x2="7" y2="43" />
                    <polyline points="2 38 7 44 12 38" />
                  </svg>
                </button>
              </div>
            </div>
          </div>
        );
      }

      // 15. COMMONS — Edge-to-Edge Daylight Arrival/Worship Hero Under Frosted Pill Nav + Ribbon Welcome Badge
      if (hv === 'fullbleed_community') {
        return wrapHero(
          <div
            className="relative w-full min-h-[460px] @site-sm/site:min-h-[640px] flex items-center justify-center overflow-hidden text-white"
            style={{ background: 'var(--site-footer-bg)' }}
          >
            {renderHeroBackdrop()}
            <div
              className="absolute inset-0"
              style={{
                background: 'linear-gradient(to bottom, color-mix(in srgb, var(--site-footer-bg) 68%, transparent), color-mix(in srgb, var(--site-footer-bg) 45%, transparent), color-mix(in srgb, var(--site-footer-bg) 75%, transparent))',
              }}
            />
            {swapHeroBtn}

            <div className="relative z-10 max-w-4xl mx-auto px-6 pt-28 @site-sm/site:pt-32 pb-20 text-center space-y-5">
              <div>
                <EditableText
                  editable={editable}
                  value={block.eyebrow || 'WELCOME HOME!'}
                  placeholder="WELCOME HOME!"
                  as="span"
                  className="inline-block px-4 py-1.5 bg-white text-slate-900 text-xs font-extrabold uppercase tracking-[0.18em] shadow-md -rotate-1"
                  onCommit={v => onInlineTextChange?.(block.id, 'eyebrow', v)}
                />
              </div>

              <EditableText
                editable={editable}
                value={block.heading}
                placeholder="Love God, Love People"
                as="h1"
                className="text-4xl @site-sm/site:text-6xl font-extrabold leading-[1.06] tracking-tight drop-shadow-sm"
                style={headingStyle}
                onCommit={v => onInlineTextChange?.(block.id, 'heading', v)}
              />

              <EditableText
                editable={editable}
                value={block.subheading}
                placeholder="A vibrant church community gathering every week in worship and outreach."
                as="p"
                className="text-base @site-sm/site:text-xl text-white/90 max-w-2xl mx-auto leading-relaxed"
                onCommit={v => onInlineTextChange?.(block.id, 'subheading', v)}
              />

              {heroPills.visible && (
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  {heroPills.pills.map((pillText, pIdx) => {
                    const isCityOnly = !heroPills.isCustom && cityState && pillText === cityState;
                    return (
                      <span
                        key={`cm_pill_${pIdx}`}
                        className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-white/15 backdrop-blur-md border border-white/25 text-xs font-semibold"
                      >
                        {isCityOnly ? (
                          <MapPin size={12} style={{ color: 'color-mix(in srgb, var(--site-primary) 45%, #ffffff)' }} />
                        ) : (
                          <Clock size={12} style={{ color: 'color-mix(in srgb, var(--site-primary) 45%, #ffffff)' }} />
                        )}
                        <EditableText
                          editable={editable && Boolean(onUpdateBlockData)}
                          value={pillText}
                          placeholder="Sundays · 9:00 AM"
                          as="span"
                          onCommit={v => commitHeroPillAt(pIdx, v)}
                        />
                      </span>
                    );
                  })}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-center gap-3.5 pt-3">
                {block.data?.primaryCta?.label && (
                  <a
                    href={block.data.primaryCta.href || '/visit'}
                    onClick={e => handleLinkClick(e, block.data.primaryCta.href)}
                    className="inline-flex items-center gap-2 px-8 py-3.5 text-sm font-bold shadow-lg hover:scale-[1.02] transition"
                    style={primaryBtn}
                  >
                    {block.data.primaryCta.label} <ArrowRight size={15} />
                  </a>
                )}
                {block.data?.secondaryCta?.label && (
                  <a
                    href={block.data.secondaryCta.href || '/sermons'}
                    onClick={e => handleLinkClick(e, block.data.secondaryCta.href)}
                    className="inline-flex items-center gap-2 px-7 py-3.5 text-sm font-bold bg-white/15 hover:bg-white/25 text-white border border-white/40 backdrop-blur-sm transition"
                    style={{ borderRadius: 'var(--site-radius-btn)' }}
                  >
                    <Play size={13} fill="currentColor" /> {block.data.secondaryCta.label}
                  </a>
                )}
                {watchHeroVideoBtn}
              </div>
            </div>
          </div>
        );
      }

      // 1. CATHEDRAL — Typographic-First Editorial Split Hero ABOVE the Photo / Video
      if (hv === 'editorial_above') {
        return wrapHero(
          <div className="space-y-8 pt-4">
            <div className="grid @site-lg/site:grid-cols-12 gap-8 pb-8 border-b" style={{ borderColor: 'var(--site-border)' }}>
              <div className="@site-lg/site:col-span-4 @site-lg/site:border-r @site-lg/site:pr-6 space-y-3" style={{ borderColor: 'var(--site-border)' }}>
                <p className="text-sm italic font-medium" style={{ fontFamily: 'var(--site-font-heading)', color: 'var(--site-primary)' }}>
                  Service Times
                </p>
                <div className="space-y-2 text-sm">
                  {serviceTimes.slice(0, 3).map(s => (
                    <div key={s.id}>
                      <div className="font-semibold">{s.day} · {s.time}</div>
                      <div className="text-xs" style={{ color: 'var(--site-muted)' }}>{s.label}</div>
                    </div>
                  ))}
                </div>
                {formatFullAddress(churchInfo) && (
                  <p className="text-xs pt-2" style={{ color: 'var(--site-muted)' }}>
                    {formatFullAddress(churchInfo)}
                  </p>
                )}
              </div>

              <div className="@site-lg/site:col-span-8 space-y-4">
                <EditableText
                  editable={editable}
                  value={block.eyebrow || cityState}
                  placeholder="WELCOME"
                  as="p"
                  className="text-sm italic"
                  style={{ fontFamily: 'var(--site-font-heading)', color: 'var(--site-primary)' }}
                  onCommit={v => onInlineTextChange?.(block.id, 'eyebrow', v)}
                />
                <EditableText
                  editable={editable}
                  value={block.heading}
                  placeholder="An old church with an open door."
                  as="h1"
                  className="text-4xl @site-sm/site:text-6xl font-semibold leading-[1.08]"
                  style={headingStyle}
                  onCommit={v => onInlineTextChange?.(block.id, 'heading', v)}
                />
                <EditableText
                  editable={editable}
                  value={block.subheading}
                  placeholder="Welcome prose..."
                  as="p"
                  className="text-base @site-sm/site:text-lg max-w-2xl leading-relaxed"
                  style={{ color: 'var(--site-muted)' }}
                  onCommit={v => onInlineTextChange?.(block.id, 'subheading', v)}
                />
                <div className="flex flex-wrap gap-3 pt-2">
                  {block.data?.primaryCta?.label && (
                    <a href={block.data.primaryCta.href || '/visit'} onClick={e => handleLinkClick(e, block.data.primaryCta.href)} className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold transition hover:opacity-90" style={primaryBtn}>
                      {block.data.primaryCta.label} <ArrowRight size={15} />
                    </a>
                  )}
                  {block.data?.secondaryCta?.label && (
                    <a href={block.data.secondaryCta.href || '/sermons'} onClick={e => handleLinkClick(e, block.data.secondaryCta.href)} className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold border transition hover:opacity-80" style={{ borderColor: 'var(--site-border)', borderRadius: 'var(--site-radius-btn)' }}>
                      {block.data.secondaryCta.label}
                    </a>
                  )}
                </div>
              </div>
            </div>

            {heroVideo && heroVideo.mode === 'playable' ? (
              <div className="relative border overflow-hidden" style={{ borderColor: 'var(--site-border)' }}>
                <BlockPlayableVideoPlayer video={heroVideo} title={block.heading || 'Hero Video'} aboveFold />
                {swapHeroBtn}
              </div>
            ) : (
              <div className="relative aspect-[21/9] min-h-[260px] overflow-hidden border" style={{ borderColor: 'var(--site-border)', background: '#192921' }}>
                {heroVideo ? (
                  <BlockAmbientVideoLayer video={heroVideo} aboveFold showPauseControl />
                ) : (
                  currentImg && (
                    <>
                      <img
                        src={currentImg}
                        alt={block.heading || 'Sanctuary'}
                        fetchPriority="high"
                        className="w-full h-full object-cover"
                        style={getImageFocusCssStyle(currentImgFocus)}
                      />
                      {heroDragOverlay}
                    </>
                  )
                )}
                {swapHeroBtn}
              </div>
            )}
          </div>
        );
      }

      // 2. TABLE — 50/50 Split Hero with 3 Tilted Overlapping Polaroid Photos (or Hero Video)
      if (hv === 'split_polaroid') {
        const pImgs = [heroImages[0], heroImages[1] || heroImages[0], heroImages[2] || heroImages[0]].filter(Boolean);
        return wrapHero(
          <div className="grid @site-lg/site:grid-cols-12 gap-10 items-center py-6">
            <div className="@site-lg/site:col-span-6 space-y-5">
              <EditableText
                editable={editable}
                value={block.eyebrow || cityState}
                placeholder="SUNDAYS"
                as="p"
                className="text-xs font-bold uppercase tracking-[0.16em]"
                style={{ color: 'var(--site-primary)' }}
                onCommit={v => onInlineTextChange?.(block.id, 'eyebrow', v)}
              />
              <EditableText
                editable={editable}
                value={block.heading}
                placeholder="There's always room at the table."
                as="h1"
                className="text-4xl @site-sm/site:text-6xl font-semibold italic leading-[1.08]"
                style={headingStyle}
                onCommit={v => onInlineTextChange?.(block.id, 'heading', v)}
              />
              <EditableText
                editable={editable}
                value={block.subheading}
                placeholder="Warm church welcome..."
                as="p"
                className="text-base leading-relaxed max-w-lg"
                style={{ color: 'var(--site-muted)' }}
                onCommit={v => onInlineTextChange?.(block.id, 'subheading', v)}
              />
              <div className="flex flex-wrap gap-3 pt-1">
                {block.data?.primaryCta?.label && (
                  <a href={block.data.primaryCta.href || '/visit'} onClick={e => handleLinkClick(e, block.data.primaryCta.href)} className="inline-flex items-center gap-2 px-7 py-3.5 text-sm font-bold shadow hover:opacity-90 transition" style={primaryBtn}>
                    {block.data.primaryCta.label} <ArrowRight size={15} />
                  </a>
                )}
              </div>
              {serviceTimes.length > 0 && (
                <div className="pt-4 border-t text-xs flex flex-wrap gap-x-5 gap-y-1" style={{ borderColor: 'var(--site-border)', color: 'var(--site-muted)' }}>
                  <span className="font-bold" style={{ color: 'var(--site-text)' }}>Join us:</span>
                  {serviceTimes.slice(0, 2).map(s => (
                    <span key={s.id}>{s.day} {s.time}</span>
                  ))}
                </div>
              )}
            </div>

            <div className={`@site-lg/site:col-span-6 relative overflow-hidden ${heroVideo ? 'min-h-[320px]' : 'p-6 @site-sm/site:p-10 min-h-[380px] flex items-center justify-center'}`} style={{ background: 'var(--site-primary)', borderRadius: 'var(--site-radius-card)' }}>
              {swapHeroBtn}
              {heroVideo ? (
                heroVideo.mode === 'playable' ? (
                  <BlockPlayableVideoPlayer video={heroVideo} title={block.heading || 'Hero Video'} aboveFold />
                ) : (
                  <div className="relative w-full aspect-video min-h-[340px]">
                    <BlockAmbientVideoLayer video={heroVideo} aboveFold showPauseControl />
                  </div>
                )
              ) : pImgs.length > 0 ? (
                <div className="relative w-full max-w-md h-72 @site-sm/site:h-80">
                  {[
                    {
                      src: pImgs[0],
                      alt: 'Church family',
                      idx: 0,
                      key: 'pol_0',
                      posClass: 'left-0 top-4 w-[62%] -rotate-6 shadow-xl',
                      eager: true,
                    },
                    ...(pImgs[1]
                      ? [
                          {
                            src: pImgs[1],
                            alt: 'Worship',
                            idx: 1,
                            key: 'pol_1',
                            posClass: 'right-0 top-0 w-[56%] rotate-6 shadow-xl',
                            eager: false,
                          },
                        ]
                      : []),
                    ...(pImgs[2]
                      ? [
                          {
                            src: pImgs[2],
                            alt: 'Community',
                            idx: 2,
                            key: 'pol_2',
                            posClass: 'left-[18%] bottom-0 w-[58%] -rotate-2 z-10 shadow-2xl',
                            eager: false,
                          },
                        ]
                      : []),
                  ].map(pol => {
                    const isMoving =
                      editable &&
                      Boolean(onUpdateImageFocus) &&
                      (repositioningKey === pol.key || (pol.idx === 0 && repositioningKey === 'hero'));
                    const polFocus = getBlockImageFocus(block.data, pol.src, pol.idx);
                    return (
                      <div
                        key={pol.key}
                        className={`group/pol absolute aspect-[4/3] bg-white p-2 pb-7 transition overflow-hidden ${
                          isMoving ? 'rotate-0 z-30 w-[72%] left-[14%] top-[8%] shadow-2xl' : `${pol.posClass} hover:rotate-0 hover:z-20`
                        }`}
                      >
                        <div className="relative w-full h-full overflow-hidden">
                          <img
                            src={pol.src}
                            alt={pol.alt}
                            fetchPriority={pol.eager ? 'high' : undefined}
                            className="w-full h-full object-cover"
                            style={getImageFocusCssStyle(polFocus)}
                          />
                          {editable && !isMoving && onUpdateImageFocus && (
                            <button
                              type="button"
                              onClick={e => {
                                e.stopPropagation();
                                setRepositioningKey(pol.key);
                              }}
                              className="absolute bottom-1.5 right-1.5 z-20 inline-flex items-center gap-1 px-2 py-1 rounded bg-indigo-600/90 hover:bg-indigo-500 text-white text-[10px] font-bold opacity-0 group-hover/pol:opacity-100 transition shadow"
                            >
                              <Move size={10} /> Move
                            </button>
                          )}
                          {isMoving && onUpdateImageFocus && (
                            <CanvasPhotoDragOverlay
                              focus={polFocus}
                              compact
                              onChange={next =>
                                onUpdateImageFocus(block.id, { kind: 'image', key: pol.src, index: pol.idx }, next)
                              }
                              onDone={() => setRepositioningKey(null)}
                            />
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="text-white/80 text-xs font-semibold">Add church photos or a video to populate this stage</div>
              )}
            </div>
          </div>
        );
      }

      // 3. BENTO — Asymmetric Bento Box Hub Hero (Photo / Video Left + 3 Live Utility Tiles Right)
      if (hv === 'bento_hub') {
        return wrapHero(
          <div className="grid @site-lg/site:grid-cols-12 gap-4">
            <div
              className="@site-lg/site:col-span-7 relative overflow-hidden min-h-[430px] flex items-end p-7 @site-sm/site:p-10 shadow-sm"
              style={{
                borderRadius: 'var(--site-radius-card)',
                background: currentImg || heroVideo ? '#0f172a' : 'linear-gradient(135deg, var(--site-primary), #0f172a)',
              }}
            >
              {renderHeroBackdrop()}
              <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/35 to-black/15" />
              {swapHeroBtn}
              <div className="relative z-10 text-white max-w-xl space-y-3">
                {showEyebrowPill && (
                  <EditableText
                    editable={editable}
                    value={block.eyebrow}
                    placeholder="WELCOME HOME"
                    as="p"
                    className="inline-block px-3 py-1 rounded-full bg-white/15 backdrop-blur-sm text-[11px] font-bold uppercase tracking-widest"
                    onCommit={v => onInlineTextChange?.(block.id, 'eyebrow', v)}
                  />
                )}
                <EditableText
                  editable={editable}
                  value={block.heading}
                  placeholder="Find What You're Looking For"
                  as="h1"
                  className="text-3xl @site-sm/site:text-5xl font-extrabold leading-[1.08]"
                  style={headingStyle}
                  onCommit={v => onInlineTextChange?.(block.id, 'heading', v)}
                />
                <EditableText
                  editable={editable}
                  value={block.subheading}
                  placeholder="Subheadline..."
                  as="p"
                  className="text-sm @site-sm/site:text-base text-white/85 leading-relaxed"
                  onCommit={v => onInlineTextChange?.(block.id, 'subheading', v)}
                />
                <div className="flex flex-wrap gap-2.5 pt-2">
                  {block.data?.primaryCta?.label && (
                    <a href={block.data.primaryCta.href || '/visit'} onClick={e => handleLinkClick(e, block.data.primaryCta.href)} className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-bold shadow" style={primaryBtn}>
                      {block.data.primaryCta.label} <ArrowRight size={14} />
                    </a>
                  )}
                  {block.data?.secondaryCta?.label && (
                    <a href={block.data.secondaryCta.href || '/sermons'} onClick={e => handleLinkClick(e, block.data.secondaryCta.href)} className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-bold bg-white/15 hover:bg-white/25 text-white backdrop-blur-sm" style={{ borderRadius: 'var(--site-radius-btn)' }}>
                      {block.data.secondaryCta.label}
                    </a>
                  )}
                  {watchHeroVideoBtn}
                </div>
              </div>
            </div>

            <div className="@site-lg/site:col-span-5 grid grid-rows-3 gap-4">
              {/* Tile 1: This Sunday Service Times */}
              <div className="p-5 border flex flex-col justify-between shadow-xs" style={cardStyle}>
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-extrabold uppercase tracking-wider" style={{ color: 'var(--site-primary)' }}>
                    This Sunday
                  </span>
                  <Clock size={15} style={{ color: 'var(--site-primary)' }} />
                </div>
                <div className="my-2 space-y-1">
                  {serviceTimes.slice(0, 2).map(s => (
                    <div key={s.id} className="text-sm font-bold flex items-center justify-between gap-2">
                      <span>{s.day}</span>
                      <span style={{ color: 'var(--site-primary)' }}>{s.time}</span>
                    </div>
                  ))}
                </div>
                <p className="text-xs truncate" style={{ color: 'var(--site-muted)' }}>
                  {formatFullAddress(churchInfo) || 'Directions & kids check-in info'}
                </p>
              </div>

              {/* Tile 2: Latest Sermon Quick-Play */}
              <a
                href="/sermons"
                onClick={e => handleLinkClick(e, '/sermons')}
                className="p-4 border flex items-center gap-4 hover:shadow-md transition group"
                style={cardStyle}
              >
                <div className="w-28 aspect-video rounded-xl overflow-hidden bg-slate-900 relative shrink-0">
                  {latestSermon?.thumbnailUrl ? (
                    <img src={latestSermon.thumbnailUrl} alt={latestSermon.title} className="w-full h-full object-cover" />
                  ) : null}
                  <div className="absolute inset-0 bg-black/30 flex items-center justify-center">
                    <span className="w-8 h-8 rounded-full flex items-center justify-center" style={primaryBtn}>
                      <Play size={13} fill="currentColor" className="ml-0.5" />
                    </span>
                  </div>
                </div>
                <div className="min-w-0">
                  <span className="text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--site-primary)' }}>
                    Latest Message
                  </span>
                  <div className="font-bold text-sm line-clamp-2 leading-snug mt-0.5">
                    {latestSermon?.title || 'Watch Recent Sunday Messages'}
                  </div>
                </div>
              </a>

              {/* Tile 3: Quick Action Hub Card */}
              <div
                className="p-5 flex items-center justify-between gap-4 shadow-xs"
                style={{ background: 'var(--site-primary)', color: 'var(--site-primary-fg)', borderRadius: 'var(--site-radius-card)' }}
              >
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-widest opacity-80">New Here?</span>
                  <h3 className="text-lg font-bold leading-snug mt-0.5">Events, Groups &amp; Plan a Visit</h3>
                  <div className="flex items-center gap-3 mt-2.5 text-xs font-bold">
                    <a href="/events" onClick={e => handleLinkClick(e, '/events')} className="inline-flex items-center gap-1 underline underline-offset-4">
                      <Calendar size={12} /> Events
                    </a>
                    <a href="/groups" onClick={e => handleLinkClick(e, '/groups')} className="underline underline-offset-4">
                      Groups
                    </a>
                    <a href="/visit" onClick={e => handleLinkClick(e, '/visit')} className="underline underline-offset-4">
                      Visit &rarr;
                    </a>
                  </div>
                </div>
              </div>
            </div>
          </div>
        );
      }

      // 4. MONOLITH — Pure White Swiss Poster Hero + 1px Ruled Split Times/Photo-or-Video
      if (hv === 'swiss_poster') {
        return wrapHero(
          <div className="space-y-8 pt-6">
            <div className="space-y-5 max-w-4xl">
              <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-[0.16em]" style={{ color: 'var(--site-primary)' }}>
                <span>◆</span>
                <EditableText
                  editable={editable}
                  value={block.eyebrow || cityState}
                  placeholder="SUNDAYS AT 10 AM"
                  as="span"
                  onCommit={v => onInlineTextChange?.(block.id, 'eyebrow', v)}
                />
              </div>
              <EditableText
                editable={editable}
                value={block.heading}
                placeholder="SLOW DOWN. BE STILL."
                as="h1"
                className="text-4xl @site-sm/site:text-7xl font-bold leading-[0.98] tracking-tight"
                style={headingStyle}
                onCommit={v => onInlineTextChange?.(block.id, 'heading', v)}
              />
              <EditableText
                editable={editable}
                value={block.subheading}
                placeholder="Short statement..."
                as="p"
                className="text-base @site-sm/site:text-lg max-w-xl"
                style={{ color: 'var(--site-muted)' }}
                onCommit={v => onInlineTextChange?.(block.id, 'subheading', v)}
              />
              <div className="flex flex-wrap gap-3 pt-1">
                {block.data?.primaryCta?.label && (
                  <a href={block.data.primaryCta.href || '/visit'} onClick={e => handleLinkClick(e, block.data.primaryCta.href)} className="inline-flex items-center gap-2 px-7 py-3.5 text-xs font-extrabold uppercase tracking-[0.12em] bg-black text-white hover:opacity-85 transition">
                    {block.data.primaryCta.label} <ArrowRight size={14} />
                  </a>
                )}
                {block.data?.secondaryCta?.label && (
                  <a href={block.data.secondaryCta.href || '/sermons'} onClick={e => handleLinkClick(e, block.data.secondaryCta.href)} className="inline-flex items-center gap-2 px-7 py-3.5 text-xs font-extrabold uppercase tracking-[0.12em] border border-black hover:bg-black hover:text-white transition">
                    {block.data.secondaryCta.label}
                  </a>
                )}
              </div>
            </div>

            <div className="grid @site-lg/site:grid-cols-12 border-t border-b" style={{ borderColor: 'var(--site-border)' }}>
              <div className="@site-lg/site:col-span-5 py-8 @site-lg/site:pr-8 @site-lg/site:border-r flex flex-col justify-between gap-6" style={{ borderColor: 'var(--site-border)' }}>
                <div className="space-y-4">
                  <div className="text-[11px] font-bold uppercase tracking-[0.16em]" style={{ color: 'var(--site-primary)' }}>
                    Gathering Times
                  </div>
                  {serviceTimes.slice(0, 3).map(s => (
                    <div key={s.id} className="pb-3 border-b border-black/15">
                      <div className="text-xl font-bold">{s.day} · {s.time}</div>
                      <div className="text-xs mt-0.5" style={{ color: 'var(--site-muted)' }}>{s.label}</div>
                    </div>
                  ))}
                </div>
                {formatFullAddress(churchInfo) && (
                  <p className="text-xs font-semibold uppercase tracking-wider">{formatFullAddress(churchInfo)}</p>
                )}
              </div>
              <div className="@site-lg/site:col-span-7 relative min-h-[300px] bg-slate-100 overflow-hidden">
                {heroVideo ? (
                  heroVideo.mode === 'playable' ? (
                    <BlockPlayableVideoPlayer video={heroVideo} title={block.heading || 'Hero Video'} aboveFold />
                  ) : (
                    <BlockAmbientVideoLayer video={heroVideo} aboveFold showPauseControl />
                  )
                ) : (
                  currentImg && (
                    <>
                      <img
                        src={currentImg}
                        alt={block.heading || 'Hero'}
                        fetchPriority="high"
                        className="w-full h-full object-cover"
                        style={getImageFocusCssStyle(currentImgFocus)}
                      />
                      {heroDragOverlay}
                    </>
                  )
                )}
                {swapHeroBtn}
              </div>
            </div>
          </div>
        );
      }

      // 5. STILLWATER — Panoramic Tranquil Photo / Video Holding Headline Only; Welcome & CTA Below
      if (hv === 'panoramic_below_cta') {
        return wrapHero(
          <div className="space-y-8">
            <div className="relative overflow-hidden min-h-[360px] @site-sm/site:min-h-[460px] flex items-end p-5 @site-sm/site:p-14" style={{ borderRadius: 'var(--site-radius-card)', background: '#254457' }}>
              {renderHeroBackdrop()}
              <div className="absolute inset-0 bg-gradient-to-t from-black/65 via-black/20 to-transparent" />
              {swapHeroBtn}
              <EditableText
                editable={editable}
                value={block.heading}
                placeholder="Rest for the weary."
                as="h1"
                className="relative z-10 text-4xl @site-sm/site:text-6xl font-medium text-white max-w-3xl leading-[1.08]"
                style={headingStyle}
                onCommit={v => onInlineTextChange?.(block.id, 'heading', v)}
              />
            </div>

            <div className="grid @site-md/site:grid-cols-12 gap-6 items-end px-1">
              <div className="@site-md/site:col-span-8 space-y-2.5">
                <EditableText
                  editable={editable}
                  value={block.eyebrow || cityState}
                  placeholder="SUNDAYS AT 10 AM"
                  as="p"
                  className="text-xs font-semibold uppercase tracking-[0.18em]"
                  style={{ color: 'var(--site-primary)' }}
                  onCommit={v => onInlineTextChange?.(block.id, 'eyebrow', v)}
                />
                <EditableText
                  editable={editable}
                  value={block.subheading}
                  placeholder="A calm place to encounter grace..."
                  as="p"
                  className="text-lg @site-sm/site:text-xl leading-relaxed"
                  style={{ color: 'var(--site-muted)' }}
                  onCommit={v => onInlineTextChange?.(block.id, 'subheading', v)}
                />
              </div>
              <div className="@site-md/site:col-span-4 flex flex-wrap @site-md/site:justify-end gap-3">
                {block.data?.primaryCta?.label && (
                  <a href={block.data.primaryCta.href || '/visit'} onClick={e => handleLinkClick(e, block.data.primaryCta.href)} className="inline-flex items-center gap-2 px-7 py-3.5 text-sm font-semibold hover:opacity-90 transition" style={primaryBtn}>
                    {block.data.primaryCta.label} <ArrowRight size={15} />
                  </a>
                )}
                {watchHeroVideoBtn}
              </div>
            </div>
          </div>
        );
      }

      // 6. EDITORIAL — Full-Bleed Moody Hero + Vertical Side Rails + Floating Bottom-Right Corner Box
      if (hv === 'floating_corner_rails') {
        return wrapHero(
          <div className="relative overflow-hidden min-h-[480px] @site-sm/site:min-h-[560px] flex items-center bg-[#111111] text-white">
            {renderHeroBackdrop('opacity-80')}
            <div className="absolute inset-0 bg-gradient-to-r from-black/75 via-black/40 to-black/25" />
            {swapHeroBtn}

            {/* Left & Right Rotated Vertical Rails */}
            <div className="hidden @site-lg/site:flex absolute left-4 top-1/2 -translate-y-1/2 z-10 text-[10px] font-bold tracking-[0.3em] uppercase text-white/60 [writing-mode:vertical-rl] rotate-180">
              FOLLOW · {cityState || 'LOCAL CHURCH'}
            </div>
            <div className="hidden @site-lg/site:flex absolute right-4 top-1/2 -translate-y-1/2 z-10 text-[10px] font-bold tracking-[0.3em] uppercase text-white/60 [writing-mode:vertical-rl]">
              DISCOVER ↓
            </div>

            <div className="relative z-10 w-full max-w-5xl mx-auto px-5 @site-sm/site:px-14 py-12 @site-sm/site:py-16 grid @site-lg/site:grid-cols-12 gap-8 items-end">
              <div className="@site-lg/site:col-span-7 space-y-5">
                <EditableText
                  editable={editable}
                  value={block.eyebrow}
                  placeholder="WATCH ONLINE"
                  as="p"
                  className="text-[11px] font-bold uppercase tracking-[0.22em] text-white/80"
                  onCommit={v => onInlineTextChange?.(block.id, 'eyebrow', v)}
                />
                <EditableText
                  editable={editable}
                  value={block.heading}
                  placeholder="Faith for curious people."
                  as="h1"
                  className="text-4xl @site-sm/site:text-6xl font-bold leading-[1.04]"
                  style={headingStyle}
                  onCommit={v => onInlineTextChange?.(block.id, 'heading', v)}
                />
                <EditableText
                  editable={editable}
                  value={block.subheading}
                  placeholder="Short welcome..."
                  as="p"
                  className="text-base text-white/85 max-w-lg"
                  onCommit={v => onInlineTextChange?.(block.id, 'subheading', v)}
                />
                <div className="flex flex-wrap gap-3">
                  {block.data?.primaryCta?.label && (
                    <a href={block.data.primaryCta.href || '/visit'} onClick={e => handleLinkClick(e, block.data.primaryCta.href)} className="inline-flex items-center gap-2 px-6 py-3 text-xs font-bold uppercase tracking-[0.14em] border border-white text-white hover:bg-white hover:text-black transition">
                      {block.data.primaryCta.label} <ArrowRight size={14} />
                    </a>
                  )}
                  {watchHeroVideoBtn}
                </div>
              </div>

              {/* Floating Bottom-Right Stone Info Box */}
              <div className="@site-lg/site:col-span-5 @site-lg/site:justify-self-end w-full max-w-xs p-6 shadow-2xl" style={{ background: 'var(--site-bg)', color: 'var(--site-text)' }}>
                <div className="text-[10px] font-bold uppercase tracking-[0.2em] opacity-60 mb-2">Join Us</div>
                {serviceTimes.slice(0, 2).map(s => (
                  <div key={s.id} className="text-sm font-bold">{s.day} · {s.time}</div>
                ))}
                {cityState && <div className="text-xs uppercase tracking-wider opacity-70 mt-2">{cityState}</div>}
                <a href="/visit" onClick={e => handleLinkClick(e, '/visit')} className="mt-4 inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider underline underline-offset-4">
                  Plan a Visit <ArrowRight size={13} />
                </a>
              </div>
            </div>
          </div>
        );
      }

      // 7. REVIVAL — Dark Concert Worship Hero + Neon Badge + Below-Hero Electric Announcement Ribbon
      if (hv === 'dark_concert') {
        return wrapHero(
          <div className="overflow-hidden" style={{ borderRadius: 'var(--site-radius-card)' }}>
            <div
              className="relative min-h-[470px] @site-sm/site:min-h-[560px] flex items-center text-white px-6 @site-sm/site:px-14 py-16"
              style={{ background: 'var(--site-footer-bg)' }}
            >
              {renderHeroBackdrop('opacity-55')}
              <div
                className="absolute inset-0"
                style={{
                  background: 'linear-gradient(to right, color-mix(in srgb, var(--site-footer-bg) 90%, transparent), color-mix(in srgb, var(--site-footer-bg) 60%, transparent), transparent)',
                }}
              />
              {swapHeroBtn}
              <div className="relative z-10 max-w-2xl space-y-5">
                {showEyebrowPill && (
                  <EditableText
                    editable={editable}
                    value={block.eyebrow}
                    placeholder="● SUNDAYS AT 9 & 11 AM"
                    as="p"
                    className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full text-xs font-extrabold uppercase tracking-wider"
                    style={{ background: 'var(--site-accent)', color: 'var(--site-accent-fg)' }}
                    onCommit={v => onInlineTextChange?.(block.id, 'eyebrow', v)}
                  />
                )}
                <EditableText
                  editable={editable}
                  value={block.heading}
                  placeholder="COME ALIVE IN JESUS."
                  as="h1"
                  className="text-4xl @site-sm/site:text-7xl font-bold leading-[0.98]"
                  style={headingStyle}
                  onCommit={v => onInlineTextChange?.(block.id, 'heading', v)}
                />
                <EditableText
                  editable={editable}
                  value={block.subheading}
                  placeholder="High-energy church welcome..."
                  as="p"
                  className="text-base @site-sm/site:text-lg text-white/85 leading-relaxed"
                  onCommit={v => onInlineTextChange?.(block.id, 'subheading', v)}
                />
                <div className="flex flex-wrap gap-3 pt-2">
                  {block.data?.primaryCta?.label && (
                    <a href={block.data.primaryCta.href || '/visit'} onClick={e => handleLinkClick(e, block.data.primaryCta.href)} className="inline-flex items-center gap-2 px-7 py-3.5 text-sm font-extrabold uppercase tracking-wider shadow-lg hover:opacity-90 transition" style={primaryBtn}>
                      {block.data.primaryCta.label} <ArrowRight size={16} />
                    </a>
                  )}
                  {block.data?.secondaryCta?.label && (
                    <a href={block.data.secondaryCta.href || '/sermons'} onClick={e => handleLinkClick(e, block.data.secondaryCta.href)} className="inline-flex items-center gap-2 px-7 py-3.5 text-sm font-bold uppercase tracking-wider border border-white/60 text-white hover:bg-white/10 transition" style={{ borderRadius: 'var(--site-radius-btn)' }}>
                      {block.data.secondaryCta.label}
                    </a>
                  )}
                  {watchHeroVideoBtn}
                </div>
              </div>
            </div>
            {/* Signature Below-Hero Electric Announcement Ribbon */}
            <div className="px-6 py-3.5 text-xs font-extrabold uppercase tracking-[0.14em] flex flex-wrap items-center justify-between gap-2" style={{ background: 'var(--site-ann-bg)', color: 'var(--site-ann-fg)' }}>
              <span>{serviceTimes.map(s => `${s.day} ${s.time}`).slice(0, 2).join('  ·  ') || 'JOIN US THIS SUNDAY'}</span>
              <span>{formatFullAddress(churchInfo)}</span>
            </div>
          </div>
        );
      }

      // 8. MEADOW — Lower-Left Italic Landscape Hero + Anchored Bottom Location Bar
      if (hv === 'lower_left_bar') {
        return wrapHero(
          <div className="relative overflow-hidden min-h-[470px] @site-sm/site:min-h-[550px] flex flex-col justify-end shadow-lg" style={{ borderRadius: 'var(--site-radius-card)', background: 'var(--site-footer-bg)' }}>
            {renderHeroBackdrop()}
            <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/30 to-black/15" />
            {swapHeroBtn}
            <div className="relative z-10 p-7 @site-sm/site:p-12 max-w-2xl text-white space-y-3">
              <EditableText
                editable={editable}
                value={block.eyebrow || cityState}
                placeholder="WELCOME HOME"
                as="p"
                className="text-xs font-bold uppercase tracking-[0.2em] text-white/80"
                onCommit={v => onInlineTextChange?.(block.id, 'eyebrow', v)}
              />
              <EditableText
                editable={editable}
                value={block.heading}
                placeholder="Welcome home."
                as="h1"
                className="text-4xl @site-sm/site:text-6xl font-semibold italic leading-[1.06]"
                style={headingStyle}
                onCommit={v => onInlineTextChange?.(block.id, 'heading', v)}
              />
              <EditableText
                editable={editable}
                value={block.subheading}
                placeholder="Warm family welcome..."
                as="p"
                className="text-base text-white/90"
                onCommit={v => onInlineTextChange?.(block.id, 'subheading', v)}
              />
              <div className="flex flex-wrap gap-3 pt-2">
                {block.data?.primaryCta?.label && (
                  <a href={block.data.primaryCta.href || '/visit'} onClick={e => handleLinkClick(e, block.data.primaryCta.href)} className="inline-flex items-center gap-2 px-6 py-3 text-sm font-bold shadow hover:opacity-90 transition" style={primaryBtn}>
                    {block.data.primaryCta.label} <ArrowRight size={15} />
                  </a>
                )}
                {watchHeroVideoBtn}
              </div>
            </div>
            <div className="relative z-10 px-7 @site-sm/site:px-12 py-3.5 bg-black/45 backdrop-blur-md border-t border-white/15 text-white/90 text-xs flex flex-wrap items-center justify-between gap-3">
              <span className="inline-flex items-center gap-1.5 font-semibold">
                <Clock size={13} /> {serviceTimes.slice(0, 2).map(s => `${s.day} ${s.time}`).join(' · ') || 'Join us Sunday'}
              </span>
              {formatFullAddress(churchInfo) && (
                <span className="inline-flex items-center gap-1.5 opacity-85">
                  <MapPin size={13} /> {formatFullAddress(churchInfo)}
                </span>
              )}
            </div>
          </div>
        );
      }

      // 9. CORNERSTONE — Centered Symmetrical Traditional Hero with Dual Frosted Time Pills
      if (hv === 'centered_pills') {
        return wrapHero(
          <div className="relative overflow-hidden min-h-[460px] @site-sm/site:min-h-[540px] flex items-center shadow-lg" style={{ borderRadius: 'var(--site-radius-card)', background: 'var(--site-footer-bg)' }}>
            {renderHeroBackdrop()}
            <div className="absolute inset-0" style={{ background: 'color-mix(in srgb, var(--site-footer-bg) 65%, transparent)' }} />
            {swapHeroBtn}
            <div className="relative z-10 max-w-3xl mx-auto px-6 @site-sm/site:px-12 py-16 text-center text-white">
              {heroPills.visible && (
                <div className="flex flex-wrap items-center justify-center gap-2.5 mb-5">
                  {heroPills.pills.map((pillText, pIdx) => (
                    <span
                      key={`cs_pill_${pIdx}`}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white/15 backdrop-blur-md border border-white/25 text-xs font-semibold"
                    >
                      <Clock size={12} />
                      <EditableText
                        editable={editable && Boolean(onUpdateBlockData)}
                        value={pillText}
                        placeholder="Sundays at 9:00 AM"
                        as="span"
                        onCommit={v => commitHeroPillAt(pIdx, v)}
                      />
                    </span>
                  ))}
                </div>
              )}
              <EditableText
                editable={editable}
                value={block.heading}
                placeholder="Come worship with us"
                as="h1"
                className="text-4xl @site-sm/site:text-6xl font-bold leading-[1.12] mb-5"
                style={headingStyle}
                onCommit={v => onInlineTextChange?.(block.id, 'heading', v)}
              />
              <EditableText
                editable={editable}
                value={block.subheading}
                placeholder="A church for every generation..."
                as="p"
                className="text-base @site-sm/site:text-lg text-white/90 max-w-2xl mx-auto mb-8 leading-relaxed"
                onCommit={v => onInlineTextChange?.(block.id, 'subheading', v)}
              />
              <div className="flex flex-wrap items-center justify-center gap-3.5">
                {block.data?.primaryCta?.label && (
                  <a href={block.data.primaryCta.href || '/visit'} onClick={e => handleLinkClick(e, block.data.primaryCta.href)} className="inline-flex items-center gap-2 px-7 py-3.5 text-sm font-bold shadow-lg hover:opacity-90 transition" style={primaryBtn}>
                    {block.data.primaryCta.label} <ArrowRight size={15} />
                  </a>
                )}
                {block.data?.secondaryCta?.label && (
                  <a href={block.data.secondaryCta.href || '/sermons'} onClick={e => handleLinkClick(e, block.data.secondaryCta.href)} className="inline-flex items-center gap-2 px-7 py-3.5 text-sm font-bold text-white border-2 border-white/80 hover:bg-white/15 transition" style={{ borderRadius: 'var(--site-radius-btn)' }}>
                    {block.data.secondaryCta.label}
                  </a>
                )}
                {watchHeroVideoBtn}
              </div>
            </div>
          </div>
        );
      }

      // 10. BEACON (Default) — Framed Rounded Card Slideshow / Video Hero
      return wrapHero(
        <div
          className="relative overflow-hidden min-h-[440px] @site-sm/site:min-h-[540px] flex items-center shadow-xl"
          style={{
            borderRadius: 'var(--site-radius-card)',
            background: currentImg || heroVideo ? '#0f172a' : 'linear-gradient(135deg, var(--site-primary), #111827)',
          }}
        >
          {renderHeroBackdrop()}
          <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/45 to-black/30" />
          {swapHeroBtn}

          <div className="relative z-10 max-w-4xl mx-auto px-6 @site-sm/site:px-12 py-16 text-center text-white">
            {showEyebrowPill && (
              <EditableText
                editable={editable}
                value={block.eyebrow}
                placeholder="SUNDAYS AT 9:00 & 11:00 AM"
                as="p"
                className="inline-block px-3.5 py-1 rounded-full bg-white/15 backdrop-blur-sm text-xs font-bold uppercase tracking-[0.18em] mb-4"
                onCommit={v => onInlineTextChange?.(block.id, 'eyebrow', v)}
              />
            )}
            <EditableText
              editable={editable}
              value={block.heading}
              placeholder="Find What You're Looking For"
              as="h1"
              className="text-4xl @site-sm/site:text-6xl font-bold leading-[1.06] mb-5 drop-shadow-sm"
              style={headingStyle}
              onCommit={v => onInlineTextChange?.(block.id, 'heading', v)}
            />
            <EditableText
              editable={editable}
              value={block.subheading}
              placeholder="Welcome message for visitors..."
              as="p"
              className="text-base @site-sm/site:text-xl text-white/90 max-w-2xl mx-auto mb-8 leading-relaxed"
              onCommit={v => onInlineTextChange?.(block.id, 'subheading', v)}
            />
            <div className="flex flex-wrap items-center justify-center gap-3.5">
              {block.data?.primaryCta?.label && (
                <a
                  href={block.data.primaryCta.href || '/visit'}
                  onClick={e => handleLinkClick(e, block.data.primaryCta.href)}
                  className="inline-flex items-center gap-2 px-7 py-3.5 text-sm font-bold shadow-lg hover:scale-[1.02] transition"
                  style={primaryBtn}
                >
                  {block.data.primaryCta.label} <ArrowRight size={16} />
                </a>
              )}
              {block.data?.secondaryCta?.label && (
                <a
                  href={block.data.secondaryCta.href || '/sermons'}
                  onClick={e => handleLinkClick(e, block.data.secondaryCta.href)}
                  className="inline-flex items-center gap-2 px-7 py-3.5 text-sm font-bold text-white border-2 border-white/80 hover:bg-white/15 transition"
                  style={{ borderRadius: 'var(--site-radius-btn)' }}
                >
                  {block.data.secondaryCta.label}
                </a>
              )}
              {watchHeroVideoBtn}
            </div>
          </div>
        </div>
      );
    }

    case 'split_feature': {
      const photos: string[] = Array.isArray(block.data?.images) ? block.data.images.filter(Boolean).slice(0, 4) : [];
      const storyVideo = getBlockVideoConfig(block);
      const isEditorialBook = cv === 'hairline_editorial' || cv === 'swiss_rules';
      const isMeadowBadge = cv === 'circular_rustic';
      const firstSvc = churchInfo?.serviceTimes?.[0];

      if (isEditorialBook) {
        return (
          <div className="grid @site-lg/site:grid-cols-12 gap-8 pt-6 border-t" style={{ borderColor: 'var(--site-border)' }}>
            <div className="@site-lg/site:col-span-4 space-y-2">
              <EditableText
                editable={editable}
                value={block.eyebrow}
                placeholder="OUR STORY"
                as="p"
                className="text-xs font-bold uppercase tracking-[0.16em]"
                style={{ color: 'var(--site-section-eyebrow, var(--site-primary))' }}
                onCommit={v => onInlineTextChange?.(block.id, 'eyebrow', v)}
              />
              <EditableText
                editable={editable}
                value={block.heading}
                placeholder="What's It Like Here?"
                as="h2"
                className="text-3xl @site-sm/site:text-4xl font-bold leading-tight"
                style={{ ...headingStyle, color: 'var(--site-section-fg, inherit)' }}
                onCommit={v => onInlineTextChange?.(block.id, 'heading', v)}
              />
            </div>
            <div className="@site-lg/site:col-span-8 space-y-6">
              <EditableText
                editable={editable}
                value={block.data?.body}
                placeholder="Share your church's heart..."
                as="p"
                className="text-base @site-sm/site:text-lg leading-relaxed whitespace-pre-line"
                style={{ color: 'var(--site-section-muted, var(--site-muted))' }}
                onCommit={v => onInlineTextChange?.(block.id, 'body', v)}
              />
              {storyVideo ? (
                storyVideo.mode === 'ambient' ? (
                  <div className="relative aspect-video overflow-hidden border" style={{ borderColor: 'var(--site-border)' }}>
                    <BlockAmbientVideoLayer video={storyVideo} showPauseControl />
                  </div>
                ) : (
                  <BlockPlayableVideoPlayer video={storyVideo} title={block.heading || 'Welcome Story Video'} />
                )
              ) : photos.length > 0 ? (
                <div className="grid grid-cols-2 gap-4">
                  {photos.slice(0, 2).map((u, idx) => {
                    const focus = getBlockImageFocus(block.data, u, idx);
                    const isMoving = editable && repositioningKey === `story_${idx}`;
                    return (
                      <div key={idx} className="relative aspect-[16/10] overflow-hidden group">
                        <img
                          src={u}
                          alt={`Church ${idx + 1}`}
                          loading="lazy"
                          className="w-full h-full object-cover"
                          style={getImageFocusCssStyle(focus)}
                        />
                        {editable && !isMoving && (onRequestImagePicker || onUpdateImageFocus) && (
                          <div className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 transition flex items-center justify-center gap-2">
                            {onUpdateImageFocus && (
                              <button
                                type="button"
                                onClick={e => {
                                  e.stopPropagation();
                                  setRepositioningKey(`story_${idx}`);
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold shadow"
                              >
                                <Move size={13} /> Move
                              </button>
                            )}
                            {onRequestImagePicker && (
                              <button
                                type="button"
                                onClick={e => {
                                  e.stopPropagation();
                                  onRequestImagePicker(block.id, `images.${idx}`);
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-black/70 hover:bg-black/85 text-white text-xs font-bold"
                              >
                                <ImageIcon size={13} /> Swap
                              </button>
                            )}
                          </div>
                        )}
                        {isMoving && onUpdateImageFocus && (
                          <CanvasPhotoDragOverlay
                            focus={focus}
                            compact
                            onChange={next =>
                              onUpdateImageFocus(block.id, { kind: 'image', key: u, index: idx }, next)
                            }
                            onDone={() => setRepositioningKey(null)}
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : null}
              {block.data?.cta?.label && (
                <a href={block.data.cta.href || '/about'} onClick={e => handleLinkClick(e, block.data.cta.href)} className="inline-flex items-center gap-2 text-sm font-bold underline underline-offset-4" style={{ color: 'var(--site-section-eyebrow, var(--site-primary))' }}>
                  {block.data.cta.label} <ArrowRight size={15} />
                </a>
              )}
            </div>
          </div>
        );
      }

      return (
        <div className="grid @site-lg/site:grid-cols-12 gap-10 items-center">
          <div className="@site-lg/site:col-span-6 space-y-4">
            <EditableText
              editable={editable}
              value={block.eyebrow}
              placeholder="WHY WE EXIST"
              as="p"
              className="text-xs font-bold uppercase tracking-[0.16em]"
              style={{ color: 'var(--site-section-eyebrow, var(--site-primary))' }}
              onCommit={v => onInlineTextChange?.(block.id, 'eyebrow', v)}
            />
            <EditableText
              editable={editable}
              value={block.heading}
              placeholder="What's It Like Here?"
              as="h2"
              className="text-3xl @site-sm/site:text-4xl font-bold leading-tight"
              style={{ ...headingStyle, color: 'var(--site-section-fg, inherit)' }}
              onCommit={v => onInlineTextChange?.(block.id, 'heading', v)}
            />
            <EditableText
              editable={editable}
              value={block.data?.body}
              placeholder="Share your church's heart and mission..."
              as="p"
              className="text-base leading-relaxed whitespace-pre-line"
              style={{ color: 'var(--site-section-muted, var(--site-muted))' }}
              onCommit={v => onInlineTextChange?.(block.id, 'body', v)}
            />
            {block.data?.cta?.label && (
              <div className="pt-2">
                <a
                  href={block.data.cta.href || '/about'}
                  onClick={e => handleLinkClick(e, block.data.cta.href)}
                  className="inline-flex items-center gap-2 px-6 py-3 text-sm font-bold border-2 transition hover:opacity-85"
                  style={{
                    borderColor: 'var(--site-section-eyebrow, var(--site-primary))',
                    color: 'var(--site-section-eyebrow, var(--site-primary))',
                    borderRadius: 'var(--site-radius-btn)',
                  }}
                >
                  {block.data.cta.label} <ArrowRight size={15} />
                </a>
              </div>
            )}
          </div>

          <div className="@site-lg/site:col-span-6 relative">
            {storyVideo ? (
              storyVideo.mode === 'ambient' ? (
                <div
                  className="relative overflow-hidden aspect-video border shadow-md"
                  style={{ ...cardStyle, background: '#0f172a' }}
                >
                  <BlockAmbientVideoLayer video={storyVideo} showPauseControl />
                  {isMeadowBadge && firstSvc && (
                    <div className="absolute bottom-4 left-4 z-10 bg-white text-slate-900 px-4 py-2.5 rounded-xl shadow-lg">
                      <div className="text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--site-primary)' }}>
                        {firstSvc.day}
                      </div>
                      <div className="text-xs font-bold">{firstSvc.time} · {firstSvc.label}</div>
                    </div>
                  )}
                </div>
              ) : (
                <BlockPlayableVideoPlayer
                  video={storyVideo}
                  title={block.heading || 'Welcome Story Video'}
                  className="border shadow-md"
                  radiusStyle={{ borderRadius: 'var(--site-radius-card)', borderColor: 'var(--site-border)' }}
                />
              )
            ) : photos.length >= 2 && !isMeadowBadge ? (
              <div className="grid grid-cols-2 gap-3">
                {photos.map((url, idx) => {
                  const focus = getBlockImageFocus(block.data, url, idx);
                  const isMoving = editable && repositioningKey === `story_${idx}`;
                  return (
                    <div
                      key={idx}
                      className={`relative overflow-hidden aspect-[4/3] group ${idx === 0 ? 'translate-y-2' : ''}`}
                      style={{ borderRadius: 'var(--site-radius-card)' }}
                    >
                      <img
                        src={url}
                        alt={`Church life ${idx + 1}`}
                        loading="lazy"
                        className="w-full h-full object-cover"
                        style={getImageFocusCssStyle(focus)}
                      />
                      {editable && !isMoving && (onRequestImagePicker || onUpdateImageFocus) && (
                        <div className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 transition flex items-center justify-center gap-2">
                          {onUpdateImageFocus && (
                            <button
                              type="button"
                              onClick={e => {
                                e.stopPropagation();
                                setRepositioningKey(`story_${idx}`);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold shadow"
                            >
                              <Move size={13} /> Move
                            </button>
                          )}
                          {onRequestImagePicker && (
                            <button
                              type="button"
                              onClick={e => {
                                e.stopPropagation();
                                onRequestImagePicker(block.id, `images.${idx}`);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-black/70 hover:bg-black/85 text-white text-xs font-bold"
                            >
                              <ImageIcon size={13} /> Swap
                            </button>
                          )}
                        </div>
                      )}
                      {isMoving && onUpdateImageFocus && (
                        <CanvasPhotoDragOverlay
                          focus={focus}
                          compact
                          onChange={next =>
                            onUpdateImageFocus(block.id, { kind: 'image', key: url, index: idx }, next)
                          }
                          onDone={() => setRepositioningKey(null)}
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div
                className="relative overflow-hidden aspect-[4/3] border flex items-center justify-center group"
                style={{ ...cardStyle, background: 'var(--site-surface-alt)' }}
              >
                {photos[0] ? (
                  <img
                    src={photos[0]}
                    alt={block.heading || 'Church'}
                    loading="lazy"
                    className="w-full h-full object-cover"
                    style={getImageFocusCssStyle(getBlockImageFocus(block.data, photos[0], 0))}
                  />
                ) : (
                  <div className="text-center p-6" style={{ color: 'var(--site-muted)' }}>
                    <ImageIcon size={32} className="mx-auto mb-2 opacity-40" />
                    <p className="text-xs font-medium">Add church photos or a welcome video in the editor</p>
                  </div>
                )}
                {isMeadowBadge && firstSvc && (
                  <div className="absolute bottom-4 left-4 bg-white text-slate-900 px-4 py-2.5 rounded-xl shadow-lg">
                    <div className="text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--site-primary)' }}>
                      {firstSvc.day}
                    </div>
                    <div className="text-xs font-bold">{firstSvc.time} · {firstSvc.label}</div>
                  </div>
                )}
                {editable && repositioningKey !== 'story_0' && (onRequestImagePicker || onUpdateImageFocus) && (
                  <div className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 transition flex items-center justify-center gap-2">
                    {photos[0] && onUpdateImageFocus && (
                      <button
                        type="button"
                        onClick={e => {
                          e.stopPropagation();
                          setRepositioningKey('story_0');
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold shadow"
                      >
                        <Move size={13} /> Move Photo
                      </button>
                    )}
                    {onRequestImagePicker && (
                      <button
                        type="button"
                        onClick={e => {
                          e.stopPropagation();
                          onRequestImagePicker(block.id, 'images.0');
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-black/70 hover:bg-black/85 text-white text-xs font-bold"
                      >
                        <ImageIcon size={14} /> {photos[0] ? 'Swap Photo' : 'Choose Photo'}
                      </button>
                    )}
                  </div>
                )}
                {editable && photos[0] && repositioningKey === 'story_0' && onUpdateImageFocus && (
                  <CanvasPhotoDragOverlay
                    focus={getBlockImageFocus(block.data, photos[0], 0)}
                    onChange={next =>
                      onUpdateImageFocus(block.id, { kind: 'image', key: photos[0], index: 0 }, next)
                    }
                    onDone={() => setRepositioningKey(null)}
                  />
                )}
              </div>
            )}
          </div>
        </div>
      );
    }

    case 'service_times_map': {
      const formattedAddr = formatFullAddress(churchInfo);
      const mapQuery = encodeURIComponent(
        [churchInfo.address?.street, churchInfo.address?.city, churchInfo.address?.state, churchInfo.address?.zip]
          .filter(Boolean)
          .join(', ')
      );
      const directionsUrl = mapQuery
        ? `https://www.google.com/maps/search/?api=1&query=${mapQuery}`
        : '';
      const layout = String(block.data?.layout || 'split_cards');
      const showMap = block.data?.showMap !== false;
      const reverse = Boolean(block.data?.reverseColumns);
      const mapHeightPx =
        block.data?.mapHeight === 'compact' ? 280 : block.data?.mapHeight === 'tall' ? 460 : 360;
      const directionsLabel = String(block.data?.directionsLabel || 'Get Directions').trim() || 'Get Directions';
      const showExpectNote = block.data?.showExpectNote !== false;
      const expectNoteText = String(block.data?.expectNote || churchInfo.nurseryNote || '').trim();
      const serviceTimes = Array.isArray(churchInfo.serviceTimes) ? churchInfo.serviceTimes : [];
      const accentColor = isDarkCardSurface ? 'var(--site-accent)' : 'var(--site-primary)';

      const renderMapIframe = (minHeight: number, className = 'w-full h-full border-0') =>
        mapQuery ? (
          <iframe
            title="Church location map"
            loading="lazy"
            referrerPolicy="no-referrer-when-downgrade"
            src={`https://maps.google.com/maps?q=${mapQuery}&t=&z=14&ie=UTF8&iwloc=&output=embed`}
            className={className}
            style={{ minHeight }}
          />
        ) : (
          <div
            className="w-full h-full flex flex-col items-center justify-center p-8 text-center"
            style={{ minHeight, color: cardMutedColor, background: 'var(--site-surface-alt)' }}
          >
            <MapPin size={32} className="mb-2 opacity-40" />
            <p className="text-sm font-medium max-w-xs">
              Add your church street address in Site Info to show an interactive map.
            </p>
          </div>
        );

      const renderActionButtons = (opts?: { darkSurface?: boolean; primaryOverride?: React.CSSProperties }) => (
        <div className="flex flex-wrap gap-3">
          {block.data?.primaryCta?.label && (
            <a
              href={block.data.primaryCta.href || '/visit'}
              onClick={e => handleLinkClick(e, block.data.primaryCta.href)}
              className="inline-flex items-center gap-2 px-6 py-3 text-sm font-bold hover:opacity-90 transition"
              style={opts?.primaryOverride || primaryBtn}
            >
              {block.data.primaryCta.label} <ArrowRight size={15} />
            </a>
          )}
          {directionsUrl && (
            <a
              href={directionsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-5 py-3 text-sm font-semibold border hover:opacity-80 transition"
              style={
                opts?.darkSurface
                  ? {
                      borderColor: 'rgba(255,255,255,0.28)',
                      color: 'var(--site-footer-fg)',
                      borderRadius: 'var(--site-radius-btn)',
                    }
                  : {
                      borderColor: 'var(--site-border)',
                      color: 'var(--site-text)',
                      borderRadius: 'var(--site-radius-btn)',
                    }
              }
            >
              {directionsLabel} <ExternalLink size={14} />
            </a>
          )}
        </div>
      );

      // ── Layout 2: Map Overlay Card (Full-width interactive map with floating details card) ──
      if (layout === 'map_backdrop') {
        const floatingCard = (
          <div
            className="p-6 @site-sm/site:p-8 border shadow-2xl space-y-5 backdrop-blur-md"
            style={{
              ...cardStyle,
              background: 'color-mix(in srgb, var(--site-surface) 96%, transparent)',
            }}
          >
            <div>
              <EditableText
                editable={editable}
                value={block.eyebrow}
                placeholder="PLAN A VISIT"
                as="p"
                className="text-xs font-bold uppercase tracking-[0.16em] mb-1.5"
                style={{ color: accentColor }}
                onCommit={v => onInlineTextChange?.(block.id, 'eyebrow', v)}
              />
              <EditableText
                editable={editable}
                value={block.heading}
                placeholder="Join Us This Sunday"
                as="h2"
                className="text-2xl @site-sm/site:text-3xl font-bold mb-2"
                style={headingStyle}
                onCommit={v => onInlineTextChange?.(block.id, 'heading', v)}
              />
              <EditableText
                editable={editable}
                value={block.subheading}
                placeholder="We would love to welcome you this weekend."
                as="p"
                className="text-sm"
                style={{ color: cardMutedColor }}
                onCommit={v => onInlineTextChange?.(block.id, 'subheading', v)}
              />
            </div>

            {serviceTimes.length > 0 && (
              <div className="space-y-2.5">
                {serviceTimes.map(svc => (
                  <div
                    key={svc.id}
                    className="flex items-start gap-2.5 px-3.5 py-2.5"
                    style={{ background: 'var(--site-surface-alt)', borderRadius: 'var(--site-radius-card)' }}
                  >
                    <Clock size={15} className="mt-0.5 shrink-0" style={{ color: accentColor }} />
                    <div>
                      <div className="font-bold text-sm">{svc.day} · {svc.time}</div>
                      {svc.label && <div className="text-xs" style={{ color: cardMutedColor }}>{svc.label}</div>}
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-1.5 text-sm">
              {formattedAddr && (
                <p className="flex items-start gap-2">
                  <MapPin size={16} className="mt-0.5 shrink-0" style={{ color: accentColor }} />
                  <span>{formattedAddr}</span>
                </p>
              )}
              {churchInfo.phone && (
                <p className="flex items-center gap-2" style={{ color: cardMutedColor }}>
                  <Phone size={14} style={{ color: accentColor }} />
                  <a href={`tel:${churchInfo.phone.replace(/[^\d+]/g, '')}`}>{churchInfo.phone}</a>
                </p>
              )}
              {showExpectNote && expectNoteText && (
                <p className="text-xs pt-1" style={{ color: cardMutedColor }}>
                  {expectNoteText}
                </p>
              )}
            </div>

            {renderActionButtons()}
          </div>
        );

        if (!showMap) {
          return <div className="max-w-2xl mx-auto">{floatingCard}</div>;
        }

        const stageMinH = Math.max(mapHeightPx + 100, 440);
        return (
          <div
            className="relative overflow-hidden border shadow-md"
            style={{ borderRadius: 'var(--site-radius-card)', borderColor: 'var(--site-border)' }}
          >
            {/* Mobile: stacked cleanly; Desktop: map fills backdrop with floating card */}
            <div className="@site-lg/site:hidden">{floatingCard}</div>
            <div className="@site-lg/site:hidden border-t" style={{ borderColor: 'var(--site-border)' }}>
              {renderMapIframe(Math.min(mapHeightPx, 300), 'w-full block border-0')}
            </div>

            <div className="hidden @site-lg/site:block relative" style={{ minHeight: stageMinH }}>
              <div className="absolute inset-0">
                {renderMapIframe(stageMinH, 'w-full h-full block border-0')}
              </div>
              <div
                className={`relative z-10 p-8 flex ${
                  reverse ? 'justify-end' : 'justify-start'
                } items-center pointer-events-none`}
                style={{ minHeight: stageMinH }}
              >
                <div className="w-full max-w-md pointer-events-auto">{floatingCard}</div>
              </div>
            </div>
          </div>
        );
      }

      // ── Layout 3: Horizontal Times Strip + Wide Panoramic Map Below ──
      if (layout === 'stacked_banner') {
        const colsClass =
          serviceTimes.length <= 1
            ? '@site-sm/site:grid-cols-2'
            : serviceTimes.length === 2
            ? '@site-sm/site:grid-cols-3'
            : '@site-sm/site:grid-cols-2 @site-lg/site:grid-cols-4';
        return (
          <div className="space-y-6">
            <div className="flex flex-col @site-md/site:flex-row @site-md/site:items-end justify-between gap-4">
              <div className="max-w-2xl">
                <EditableText
                  editable={editable}
                  value={block.eyebrow}
                  placeholder="PLAN A VISIT"
                  as="p"
                  className="text-xs font-bold uppercase tracking-[0.16em] mb-2"
                  style={{ color: 'var(--site-section-eyebrow, var(--site-primary))' }}
                  onCommit={v => onInlineTextChange?.(block.id, 'eyebrow', v)}
                />
                <EditableText
                  editable={editable}
                  value={block.heading}
                  placeholder="Join Us This Sunday"
                  as="h2"
                  className="text-3xl @site-sm/site:text-4xl font-bold mb-2"
                  style={{ ...headingStyle, color: 'var(--site-section-fg, inherit)' }}
                  onCommit={v => onInlineTextChange?.(block.id, 'heading', v)}
                />
                <EditableText
                  editable={editable}
                  value={block.subheading}
                  placeholder="We would love to welcome you this weekend."
                  as="p"
                  className="text-sm @site-sm/site:text-base"
                  style={{ color: 'var(--site-section-muted, var(--site-muted))' }}
                  onCommit={v => onInlineTextChange?.(block.id, 'subheading', v)}
                />
              </div>
              <div className="shrink-0">{renderActionButtons()}</div>
            </div>

            <div className={`grid ${colsClass} gap-4`}>
              {serviceTimes.map(svc => (
                <div key={svc.id} className="p-5 @site-sm/site:p-6 border shadow-xs flex flex-col justify-between" style={cardStyle}>
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <span className="text-[11px] font-extrabold uppercase tracking-[0.16em]" style={{ color: accentColor }}>
                      {svc.day}
                    </span>
                    <Clock size={15} style={{ color: accentColor }} />
                  </div>
                  <div>
                    <div className="text-2xl font-extrabold leading-tight" style={headingStyle}>
                      {svc.time}
                    </div>
                    {svc.label && (
                      <div className="text-xs mt-1.5" style={{ color: cardMutedColor }}>
                        {svc.label}
                      </div>
                    )}
                  </div>
                </div>
              ))}

              <div className="p-5 @site-sm/site:p-6 border shadow-xs flex flex-col justify-between" style={cardStyle}>
                <div className="flex items-center justify-between gap-2 mb-3">
                  <span className="text-[11px] font-extrabold uppercase tracking-[0.16em]" style={{ color: accentColor }}>
                    Location
                  </span>
                  <MapPin size={15} style={{ color: accentColor }} />
                </div>
                <div className="space-y-1.5">
                  <div className="font-bold text-sm leading-snug">
                    {formattedAddr || 'Add your street address in Site Info'}
                  </div>
                  {churchInfo.phone && (
                    <div className="text-xs" style={{ color: cardMutedColor }}>
                      <a href={`tel:${churchInfo.phone.replace(/[^\d+]/g, '')}`}>{churchInfo.phone}</a>
                    </div>
                  )}
                  {showExpectNote && expectNoteText && (
                    <div className="text-xs pt-1" style={{ color: cardMutedColor }}>
                      {expectNoteText}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {showMap && (
              <div className="overflow-hidden border shadow-sm" style={cardStyle}>
                {renderMapIframe(mapHeightPx, 'w-full block border-0')}
                {(formattedAddr || directionsUrl) && (
                  <div
                    className="px-5 py-3.5 border-t flex flex-wrap items-center justify-between gap-3 text-xs @site-sm/site:text-sm"
                    style={{ borderColor: 'var(--site-border)', background: 'var(--site-surface)' }}
                  >
                    <span className="inline-flex items-center gap-2 font-semibold">
                      <MapPin size={15} style={{ color: accentColor }} />
                      {formattedAddr || 'Church Campus'}
                    </span>
                    {directionsUrl && (
                      <a
                        href={directionsUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 font-bold hover:underline"
                        style={{ color: accentColor }}
                      >
                        {directionsLabel} <ExternalLink size={13} />
                      </a>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        );
      }

      // ── Layout 4: Dark Campus Spotlight (High-Contrast Dark Container + Accent Time Tiles + Map) ──
      if (layout === 'dark_spotlight') {
        const infoCol = (
          <div className={`${showMap ? '@site-lg/site:col-span-6' : '@site-lg/site:col-span-12 max-w-3xl'} p-7 @site-sm/site:p-10 flex flex-col justify-between gap-6`}>
            <div>
              <EditableText
                editable={editable}
                value={block.eyebrow}
                placeholder="PLAN A VISIT"
                as="p"
                className="text-xs font-extrabold uppercase tracking-[0.18em] mb-2"
                style={{ color: 'var(--site-accent)' }}
                onCommit={v => onInlineTextChange?.(block.id, 'eyebrow', v)}
              />
              <EditableText
                editable={editable}
                value={block.heading}
                placeholder="Join Us This Sunday"
                as="h2"
                className="text-3xl @site-sm/site:text-4xl font-bold mb-3"
                style={{ ...headingStyle, color: 'var(--site-footer-fg)' }}
                onCommit={v => onInlineTextChange?.(block.id, 'heading', v)}
              />
              <EditableText
                editable={editable}
                value={block.subheading}
                placeholder="We would love to welcome you this weekend."
                as="p"
                className="text-sm @site-sm/site:text-base opacity-80 mb-6"
                onCommit={v => onInlineTextChange?.(block.id, 'subheading', v)}
              />

              {serviceTimes.length > 0 && (
                <div className="grid @site-sm/site:grid-cols-2 gap-3 mb-6">
                  {serviceTimes.map(svc => (
                    <div
                      key={svc.id}
                      className="p-4 border"
                      style={{
                        background: 'rgba(255,255,255,0.06)',
                        borderColor: 'rgba(255,255,255,0.12)',
                        borderRadius: 'var(--site-radius-card)',
                      }}
                    >
                      <div
                        className="text-[10px] font-extrabold uppercase tracking-[0.16em]"
                        style={{ color: 'var(--site-accent)' }}
                      >
                        {svc.day}
                      </div>
                      <div className="text-lg font-extrabold mt-0.5">{svc.time}</div>
                      {svc.label && <div className="text-xs opacity-75 mt-0.5">{svc.label}</div>}
                    </div>
                  ))}
                </div>
              )}

              <div className="space-y-2 text-sm opacity-90">
                {formattedAddr && (
                  <p className="flex items-start gap-2.5">
                    <MapPin size={16} className="mt-0.5 shrink-0" style={{ color: 'var(--site-accent)' }} />
                    <span>{formattedAddr}</span>
                  </p>
                )}
                {churchInfo.phone && (
                  <p className="flex items-center gap-2.5 opacity-85">
                    <Phone size={15} style={{ color: 'var(--site-accent)' }} />
                    <a href={`tel:${churchInfo.phone.replace(/[^\d+]/g, '')}`}>{churchInfo.phone}</a>
                  </p>
                )}
                {showExpectNote && expectNoteText && (
                  <p className="text-xs opacity-75 pt-1">{expectNoteText}</p>
                )}
              </div>
            </div>

            {renderActionButtons({ darkSurface: true })}
          </div>
        );

        const mapCol = showMap ? (
          <div className="@site-lg/site:col-span-6 p-3 @site-sm/site:p-4 flex">
            <div
              className="w-full overflow-hidden border"
              style={{
                borderRadius: 'calc(var(--site-radius-card) * 0.75)',
                borderColor: 'rgba(255,255,255,0.14)',
              }}
            >
              {renderMapIframe(mapHeightPx, 'w-full h-full block border-0')}
            </div>
          </div>
        ) : null;

        return (
          <div
            className="overflow-hidden shadow-xl grid @site-lg/site:grid-cols-12 items-stretch"
            style={{
              background: 'var(--site-footer-bg)',
              color: 'var(--site-footer-fg)',
              borderRadius: 'var(--site-radius-card)',
            }}
          >
            {reverse ? (
              <>
                {mapCol}
                {infoCol}
              </>
            ) : (
              <>
                {infoCol}
                {mapCol}
              </>
            )}
          </div>
        );
      }

      // ── Layout 5: Editorial Ruled Schedule (Unboxed Hairline Rows + Tall Side Map) ──
      if (layout === 'editorial_rows') {
        const infoCol = (
          <div className={`${showMap ? '@site-lg/site:col-span-7' : '@site-lg/site:col-span-12 max-w-4xl'} flex flex-col justify-between gap-7`}>
            <div>
              <EditableText
                editable={editable}
                value={block.eyebrow}
                placeholder="PLAN A VISIT"
                as="p"
                className="text-xs font-bold uppercase tracking-[0.18em] mb-2"
                style={{ color: 'var(--site-section-eyebrow, var(--site-primary))' }}
                onCommit={v => onInlineTextChange?.(block.id, 'eyebrow', v)}
              />
              <EditableText
                editable={editable}
                value={block.heading}
                placeholder="Join Us This Sunday"
                as="h2"
                className="text-3xl @site-sm/site:text-5xl font-bold leading-tight mb-3"
                style={{ ...headingStyle, color: 'var(--site-section-fg, inherit)' }}
                onCommit={v => onInlineTextChange?.(block.id, 'heading', v)}
              />
              <EditableText
                editable={editable}
                value={block.subheading}
                placeholder="We would love to welcome you this weekend."
                as="p"
                className="text-base max-w-xl mb-7"
                style={{ color: 'var(--site-section-muted, var(--site-muted))' }}
                onCommit={v => onInlineTextChange?.(block.id, 'subheading', v)}
              />

              {serviceTimes.length > 0 && (
                <div className="divide-y border-t border-b mb-6" style={{ borderColor: 'var(--site-border)' }}>
                  {serviceTimes.map(svc => (
                    <div
                      key={svc.id}
                      className="py-4 grid @site-sm/site:grid-cols-12 gap-2 items-baseline"
                      style={{ borderColor: 'var(--site-border)' }}
                    >
                      <div
                        className="@site-sm/site:col-span-3 text-xs font-extrabold uppercase tracking-[0.14em]"
                        style={{ color: 'var(--site-section-eyebrow, var(--site-primary))' }}
                      >
                        {svc.day}
                      </div>
                      <div className="@site-sm/site:col-span-4 text-xl font-bold" style={headingStyle}>
                        {svc.time}
                      </div>
                      <div className="@site-sm/site:col-span-5 text-sm" style={{ color: 'var(--site-section-muted, var(--site-muted))' }}>
                        {svc.label}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="grid @site-sm/site:grid-cols-2 gap-4 text-sm">
                {formattedAddr && (
                  <div>
                    <div className="text-[10px] font-extrabold uppercase tracking-[0.16em] opacity-65 mb-1">
                      Campus Address
                    </div>
                    <div className="font-semibold">{formattedAddr}</div>
                  </div>
                )}
                {(churchInfo.phone || (showExpectNote && expectNoteText)) && (
                  <div>
                    <div className="text-[10px] font-extrabold uppercase tracking-[0.16em] opacity-65 mb-1">
                      {churchInfo.phone ? 'Phone & Family Info' : 'Kids & Guests'}
                    </div>
                    {churchInfo.phone && (
                      <div className="font-semibold">
                        <a href={`tel:${churchInfo.phone.replace(/[^\d+]/g, '')}`}>{churchInfo.phone}</a>
                      </div>
                    )}
                    {showExpectNote && expectNoteText && (
                      <div className="text-xs mt-0.5" style={{ color: 'var(--site-section-muted, var(--site-muted))' }}>
                        {expectNoteText}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {renderActionButtons()}
          </div>
        );

        const mapCol = showMap ? (
          <div className="@site-lg/site:col-span-5 overflow-hidden border shadow-xs" style={cardStyle}>
            {renderMapIframe(Math.max(mapHeightPx, 360), 'w-full h-full block border-0')}
          </div>
        ) : null;

        return (
          <div className="grid @site-lg/site:grid-cols-12 gap-10 items-stretch">
            {reverse ? (
              <>
                {mapCol}
                {infoCol}
              </>
            ) : (
              <>
                {infoCol}
                {mapCol}
              </>
            )}
          </div>
        );
      }

      // ── Layout 6: Bento Campus Grid (Modular Primary Times Tile + Location/Kids Tiles + Map Tile) ──
      if (layout === 'bento_campus') {
        return (
          <div className="space-y-5">
            <div className="max-w-2xl">
              <EditableText
                editable={editable}
                value={block.eyebrow}
                placeholder="PLAN A VISIT"
                as="p"
                className="text-xs font-bold uppercase tracking-[0.16em] mb-1.5"
                style={{ color: 'var(--site-section-eyebrow, var(--site-primary))' }}
                onCommit={v => onInlineTextChange?.(block.id, 'eyebrow', v)}
              />
              <EditableText
                editable={editable}
                value={block.heading}
                placeholder="Join Us This Sunday"
                as="h2"
                className="text-3xl @site-sm/site:text-4xl font-bold mb-2"
                style={{ ...headingStyle, color: 'var(--site-section-fg, inherit)' }}
                onCommit={v => onInlineTextChange?.(block.id, 'heading', v)}
              />
              <EditableText
                editable={editable}
                value={block.subheading}
                placeholder="We would love to welcome you this weekend."
                as="p"
                className="text-sm @site-sm/site:text-base"
                style={{ color: 'var(--site-section-muted, var(--site-muted))' }}
                onCommit={v => onInlineTextChange?.(block.id, 'subheading', v)}
              />
            </div>

            <div className="grid @site-lg/site:grid-cols-12 gap-4 items-stretch">
              {/* Tile 1: Primary Service Times Card */}
              <div
                className={`${showMap ? '@site-lg/site:col-span-5' : '@site-lg/site:col-span-6'} p-6 @site-sm/site:p-8 shadow-sm flex flex-col justify-between gap-6`}
                style={{
                  background: 'var(--site-primary)',
                  color: 'var(--site-primary-fg)',
                  borderRadius: 'var(--site-radius-card)',
                }}
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-4">
                    <span className="text-[11px] font-extrabold uppercase tracking-[0.16em] opacity-85">
                      Weekly Gatherings
                    </span>
                    <Clock size={16} className="opacity-90" />
                  </div>
                  <div className="space-y-3">
                    {serviceTimes.map(svc => (
                      <div
                        key={svc.id}
                        className="p-3.5 rounded-xl"
                        style={{ background: 'rgba(255,255,255,0.14)' }}
                      >
                        <div className="text-[11px] font-bold uppercase tracking-wider opacity-85">
                          {svc.day}
                        </div>
                        <div className="text-xl font-extrabold leading-tight mt-0.5">{svc.time}</div>
                        {svc.label && <div className="text-xs opacity-85 mt-0.5">{svc.label}</div>}
                      </div>
                    ))}
                  </div>
                </div>

                {block.data?.primaryCta?.label && (
                  <a
                    href={block.data.primaryCta.href || '/visit'}
                    onClick={e => handleLinkClick(e, block.data.primaryCta.href)}
                    className="inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-bold shadow hover:opacity-95 transition"
                    style={{
                      background: '#FFFFFF',
                      color: '#0F172A',
                      borderRadius: 'var(--site-radius-btn)',
                    }}
                  >
                    {block.data.primaryCta.label} <ArrowRight size={15} />
                  </a>
                )}
              </div>

              {/* Right Column: Info Mini-Tiles + Map Tile */}
              <div className={`${showMap ? '@site-lg/site:col-span-7' : '@site-lg/site:col-span-6'} flex flex-col gap-4`}>
                <div className={`grid ${showExpectNote && expectNoteText ? '@site-sm/site:grid-cols-2' : 'grid-cols-1'} gap-4`}>
                  <div className="p-5 border shadow-xs flex flex-col justify-between gap-3" style={cardStyle}>
                    <div>
                      <div className="text-[10px] font-extrabold uppercase tracking-[0.16em] mb-1.5" style={{ color: accentColor }}>
                        Location &amp; Contact
                      </div>
                      {formattedAddr && <p className="font-bold text-sm leading-snug">{formattedAddr}</p>}
                      {churchInfo.phone && (
                        <p className="text-xs mt-1.5" style={{ color: cardMutedColor }}>
                          <a href={`tel:${churchInfo.phone.replace(/[^\d+]/g, '')}`}>{churchInfo.phone}</a>
                        </p>
                      )}
                    </div>
                    {directionsUrl && (
                      <a
                        href={directionsUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 text-xs font-bold hover:underline"
                        style={{ color: accentColor }}
                      >
                        {directionsLabel} <ExternalLink size={12} />
                      </a>
                    )}
                  </div>

                  {showExpectNote && expectNoteText && (
                    <div className="p-5 border shadow-xs flex flex-col justify-between gap-2" style={cardStyle}>
                      <div>
                        <div className="text-[10px] font-extrabold uppercase tracking-[0.16em] mb-1.5" style={{ color: accentColor }}>
                          Kids &amp; First-Time Guests
                        </div>
                        <p className="text-sm leading-relaxed" style={{ color: cardMutedColor }}>
                          {expectNoteText}
                        </p>
                      </div>
                    </div>
                  )}
                </div>

                {showMap && (
                  <div className="flex-1 overflow-hidden border shadow-xs" style={cardStyle}>
                    {renderMapIframe(Math.max(mapHeightPx - 40, 260), 'w-full h-full block border-0')}
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      }

      // ── Layout 1 (Default): Classic Split Cards ──
      const infoCard = (
        <div
          className={`${showMap ? '@site-lg/site:col-span-6' : '@site-lg/site:col-span-12 max-w-3xl mx-auto'} p-7 @site-sm/site:p-9 border shadow-sm flex flex-col justify-between`}
          style={cardStyle}
        >
          <div>
            <EditableText
              editable={editable}
              value={block.eyebrow}
              placeholder="PLAN A VISIT"
              as="p"
              className="text-xs font-bold uppercase tracking-[0.16em] mb-2"
              style={{ color: accentColor }}
              onCommit={v => onInlineTextChange?.(block.id, 'eyebrow', v)}
            />
            <EditableText
              editable={editable}
              value={block.heading}
              placeholder="Join Us This Sunday"
              as="h2"
              className="text-3xl @site-sm/site:text-4xl font-bold mb-3"
              style={headingStyle}
              onCommit={v => onInlineTextChange?.(block.id, 'heading', v)}
            />
            <EditableText
              editable={editable}
              value={block.subheading}
              placeholder="We would love to welcome you this weekend."
              as="p"
              className="text-sm mb-6"
              style={{ color: cardMutedColor }}
              onCommit={v => onInlineTextChange?.(block.id, 'subheading', v)}
            />

            <div className="space-y-3 mb-6">
              {serviceTimes.map(svc => (
                <div
                  key={svc.id}
                  className="flex items-start gap-3 p-3.5"
                  style={{
                    background: isDarkCardSurface ? 'rgba(255,255,255,0.06)' : 'var(--site-surface-alt)',
                    borderRadius: 'var(--site-radius-card)',
                  }}
                >
                  <Clock size={17} className="mt-0.5 shrink-0" style={{ color: accentColor }} />
                  <div>
                    <div className="font-bold text-sm">
                      {svc.day} · {svc.time}
                    </div>
                    <div className="text-xs" style={{ color: cardMutedColor }}>
                      {svc.label}
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {formattedAddr && (
              <p className="text-sm flex items-start gap-2.5 mb-2">
                <MapPin size={17} className="mt-0.5 shrink-0" style={{ color: accentColor }} />
                <span>{formattedAddr}</span>
              </p>
            )}
            {churchInfo.phone && (
              <p className="text-sm flex items-center gap-2.5" style={{ color: cardMutedColor }}>
                <Phone size={15} style={{ color: accentColor }} />
                <a href={`tel:${churchInfo.phone.replace(/[^\d+]/g, '')}`}>{churchInfo.phone}</a>
              </p>
            )}
            {showExpectNote && expectNoteText && (
              <p className="text-xs mt-3 pt-3 border-t" style={{ borderColor: 'var(--site-border)', color: cardMutedColor }}>
                {expectNoteText}
              </p>
            )}
          </div>

          <div className="mt-7">{renderActionButtons()}</div>
        </div>
      );

      const mapCard = showMap ? (
        <div className="@site-lg/site:col-span-6 overflow-hidden border shadow-sm" style={cardStyle}>
          {renderMapIframe(mapHeightPx, 'w-full h-full block border-0')}
        </div>
      ) : null;

      return (
        <div className="grid @site-lg/site:grid-cols-12 gap-8 items-stretch">
          {reverse ? (
            <>
              {mapCard}
              {infoCard}
            </>
          ) : (
            <>
              {infoCard}
              {mapCard}
            </>
          )}
        </div>
      );
    }

    case 'ministries_grid': {
      const items: any[] = Array.isArray(block.data?.items) ? block.data.items : [];
      const layout = String(block.data?.layout || 'theme_auto');
      const columnsPref = String(block.data?.columns || 'auto');
      const showImages = block.data?.showImages !== false;
      const imageRatio = String(block.data?.imageRatio || '4:3');
      const photoSize = normalizeWidgetPhotoSize(block.data?.photoSize, 140, 440);
      const alternateSides = block.data?.alternateSides !== false;
      const ratioCss = getMinistriesAspectRatioCss(imageRatio);
      const scaledPhotoHeight = resolveRatioScaledPhotoHeight(photoSize, imageRatio, {
        baseline: '4:3',
        min: 105,
        max: 560,
      });
      const spotlightPhotoHeight = resolveRatioScaledPhotoHeight(photoSize, imageRatio, {
        baseline: '4:3',
        multiplier: 1.15,
        min: 120,
        max: 560,
      });
      const ratioClass = scaledPhotoHeight ? '' : getMinistriesRatioClass(imageRatio);
      const itemAccentColor = isDarkCardSurface ? 'var(--site-accent)' : 'var(--site-primary)';

      const header = (
        <div className="flex flex-col @site-sm/site:flex-row @site-sm/site:items-end justify-between gap-4 mb-8">
          <div className="max-w-2xl">
            <EditableText
              editable={editable}
              value={block.eyebrow}
              placeholder="MINISTRIES"
              as="p"
              className="text-xs font-bold uppercase tracking-[0.16em] mb-2"
              style={{ color: 'var(--site-section-eyebrow, var(--site-primary))' }}
              onCommit={v => onInlineTextChange?.(block.id, 'eyebrow', v)}
            />
            <EditableText
              editable={editable}
              value={block.heading}
              placeholder="Find Out More"
              as="h2"
              className="text-3xl @site-sm/site:text-4xl font-bold"
              style={{ ...headingStyle, color: 'var(--site-section-fg, inherit)' }}
              onCommit={v => onInlineTextChange?.(block.id, 'heading', v)}
            />
            <EditableText
              editable={editable}
              value={block.subheading}
              placeholder="Explore ways to connect, grow, and serve."
              as="p"
              className="text-base mt-2 leading-relaxed"
              style={{ color: 'var(--site-section-muted, var(--site-muted))' }}
              onCommit={v => onInlineTextChange?.(block.id, 'subheading', v)}
            />
          </div>
          {block.data?.viewAllHref && (
            <a
              href={block.data.viewAllHref}
              onClick={e => handleLinkClick(e, block.data.viewAllHref)}
              className="inline-flex items-center gap-1.5 text-sm font-semibold shrink-0"
              style={{ color: 'var(--site-section-eyebrow, var(--site-primary))' }}
            >
              All ministries <ArrowRight size={15} />
            </a>
          )}
        </div>
      );

      const renderItemCta = (item: any, styleMode: 'link' | 'button' = 'link') => {
        const href = typeof item.ctaHref === 'string' ? item.ctaHref.trim() : '';
        const label = typeof item.ctaLabel === 'string' ? item.ctaLabel.trim() : href ? 'Learn More' : '';
        if (!href || !label) return null;
        const isExternal = /^https?:\/\//i.test(href);
        if (styleMode === 'button') {
          return (
            <div className="pt-4">
              <a
                href={href}
                target={isExternal ? '_blank' : undefined}
                rel={isExternal ? 'noopener noreferrer' : undefined}
                onClick={e => {
                  if (isExternal) {
                    if (editable) e.preventDefault();
                  } else {
                    handleLinkClick(e, href);
                  }
                }}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-bold shadow-xs hover:opacity-90 transition"
                style={primaryBtn}
              >
                {label} {isExternal ? <ExternalLink size={14} /> : <ArrowRight size={14} />}
              </a>
            </div>
          );
        }
        return (
          <div className="pt-3 mt-auto">
            <a
              href={href}
              target={isExternal ? '_blank' : undefined}
              rel={isExternal ? 'noopener noreferrer' : undefined}
              onClick={e => {
                if (isExternal) {
                  if (editable) e.preventDefault();
                } else {
                  handleLinkClick(e, href);
                }
              }}
              className="inline-flex items-center gap-1.5 text-sm font-bold hover:opacity-80 transition"
              style={{ color: itemAccentColor }}
            >
              {label} {isExternal ? <ExternalLink size={14} /> : <ArrowRight size={14} />}
            </a>
          </div>
        );
      };

      const renderItemMedia = (
        item: any,
        idx: number,
        sizeClass: string,
        keyPrefix = 'min',
        frameStyle?: React.CSSProperties
      ) => {
        const moveKey = `${keyPrefix}_${idx}`;
        const isMoving = editable && repositioningKey === moveKey;
        const hasExplicitHeight = Boolean(frameStyle && frameStyle.height);
        return (
          <div
            className={`relative w-full shrink-0 overflow-hidden group ${sizeClass}`}
            style={{
              background: 'linear-gradient(135deg, var(--site-primary), #1e293b)',
              ...(!hasExplicitHeight && !(frameStyle && frameStyle.aspectRatio)
                ? { aspectRatio: ratioCss }
                : {}),
              ...frameStyle,
            }}
          >
            {item.imageUrl ? (
              <img
                src={item.imageUrl}
                alt={item.name || 'Ministry photo'}
                loading="lazy"
                className="absolute inset-0 w-full h-full object-cover"
                style={getImageFocusCssStyle(item.imageFocus)}
              />
            ) : (
              <div
                className="absolute inset-0 w-full h-full flex items-center justify-center p-4 text-center text-white/90 font-bold text-lg"
                style={headingStyle}
              >
                {editable ? (
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider px-3 py-1.5 rounded-full bg-black/30">
                    <ImageIcon size={13} /> Add Photo
                  </span>
                ) : (
                  item.name
                )}
              </div>
            )}
            {editable && !isMoving && (onRequestImagePicker || onUpdateImageFocus) && (
              <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition flex items-center justify-center gap-2">
                {item.imageUrl && onUpdateImageFocus && (
                  <button
                    type="button"
                    onClick={e => {
                      e.stopPropagation();
                      setRepositioningKey(moveKey);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold shadow"
                  >
                    <Move size={13} /> Move
                  </button>
                )}
                {onRequestImagePicker && (
                  <button
                    type="button"
                    onClick={e => {
                      e.stopPropagation();
                      onRequestImagePicker(block.id, `items.${idx}.imageUrl`);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-black/70 hover:bg-black/85 text-white text-xs font-bold"
                  >
                    <ImageIcon size={13} /> {item.imageUrl ? 'Swap' : 'Add'}
                  </button>
                )}
              </div>
            )}
            {isMoving && item.imageUrl && onUpdateImageFocus && (
              <CanvasPhotoDragOverlay
                focus={item.imageFocus}
                compact
                onChange={next =>
                  onUpdateImageFocus(block.id, { kind: 'item', key: item.imageUrl, index: idx }, next)
                }
                onDone={() => setRepositioningKey(null)}
              />
            )}
          </div>
        );
      };

      const renderStandardCard = (item: any, idx: number, keyPrefix = 'card') => {
        const showCardMedia = showImages && (Boolean(item.imageUrl) || Boolean(editable));
        return (
          <article key={item.id || idx} className="overflow-hidden border flex flex-col shadow-sm" style={cardStyle}>
            {showCardMedia &&
              renderItemMedia(
                item,
                idx,
                ratioClass,
                keyPrefix,
                scaledPhotoHeight ? { height: `${scaledPhotoHeight}px` } : { aspectRatio: ratioCss }
              )}
            <div className="p-5 @site-sm/site:p-6 flex-1 flex flex-col">
              {item.ageGroup && (
                <span
                  className="self-start text-[11px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full mb-2"
                  style={{
                    background: isDarkCardSurface ? 'rgba(255,255,255,0.1)' : 'var(--site-surface-alt)',
                    color: itemAccentColor,
                  }}
                >
                  {item.ageGroup}
                </span>
              )}
              <h3 className="font-bold text-lg mb-1.5" style={headingStyle}>
                {item.name}
              </h3>
              {item.schedule && (
                <p className="text-xs font-semibold mb-2 inline-flex items-center gap-1" style={{ color: itemAccentColor }}>
                  <Clock size={12} /> {item.schedule}
                </p>
              )}
              <p className="text-sm leading-relaxed whitespace-pre-line" style={{ color: cardMutedColor }}>
                {item.description}
              </p>
              {renderItemCta(item, 'link')}
            </div>
          </article>
        );
      };

      // 0a. ACCENT MINISTRY CARDS — Colored top border, matching age pill & optional audience filter chips
      if (layout === 'accent_cards') {
        const mapped: UnifiedCardItem[] = items.map((item, idx) => ({
          id: item.id || `min_${idx}`,
          title: item.name || '',
          ageGroup: item.ageGroup,
          schedule: item.schedule,
          category: item.category,
          description: item.description,
          imageUrl: item.imageUrl,
          imageFocus: item.imageFocus,
          ctaLabel: item.ctaLabel,
          ctaHref: item.ctaHref,
          accentColor: item.accentColor,
          icon: item.icon,
        }));
        return (
          <div>
            {header}
            <AccentMinistryCardsView
              items={mapped}
              columnsPref={columnsPref}
              showImages={showImages}
              ratioCss={ratioCss}
              scaledPhotoHeight={scaledPhotoHeight}
              showFilterChips={Boolean(block.data?.showFilterChips)}
              filterPrompt={block.data?.filterPrompt}
              editable={editable}
              headingStyle={headingStyle}
              cardStyle={cardStyle}
              cardMutedColor={cardMutedColor}
              repositioningKey={repositioningKey}
              setRepositioningKey={setRepositioningKey}
              onNavigate={handleLinkClick}
              onRequestItemPhoto={
                onRequestImagePicker
                  ? idx => onRequestImagePicker(block.id, `items.${idx}.imageUrl`)
                  : undefined
              }
              onUpdateItemFocus={
                onUpdateImageFocus
                  ? (idx, next) =>
                      onUpdateImageFocus(
                        block.id,
                        { kind: 'item', key: items[idx]?.imageUrl || String(idx), index: idx },
                        next
                      )
                  : undefined
              }
            />
          </div>
        );
      }

      // 0b. PORTRAIT PHOTO TILES — 3:4 overlay tiles with circular icon badges + optional wide bottom banner
      if (layout === 'portrait_tiles') {
        const mapped: UnifiedCardItem[] = items.map((item, idx) => ({
          id: item.id || `min_${idx}`,
          title: item.name || '',
          eyebrow: item.category,
          ageGroup: item.ageGroup,
          schedule: item.schedule,
          description: item.description,
          imageUrl: item.imageUrl,
          imageFocus: item.imageFocus,
          ctaLabel: item.ctaLabel,
          ctaHref: item.ctaHref,
          accentColor: item.accentColor,
          icon: item.icon,
        }));
        return (
          <div>
            {header}
            <PortraitTilesView
              items={mapped}
              columnsPref={columnsPref === 'auto' ? '3' : columnsPref}
              showBannerTile={Boolean(block.data?.showBannerTile)}
              bannerTitle={block.data?.bannerTitle}
              bannerSubtitle={block.data?.bannerSubtitle}
              bannerHref={block.data?.bannerHref || block.data?.viewAllHref}
              bannerImageUrl={block.data?.bannerImageUrl}
              bannerImageFocus={block.data?.bannerImageFocus}
              editable={editable}
              headingStyle={headingStyle}
              repositioningKey={repositioningKey}
              setRepositioningKey={setRepositioningKey}
              onNavigate={handleLinkClick}
              onRequestItemPhoto={
                onRequestImagePicker
                  ? idx => onRequestImagePicker(block.id, `items.${idx}.imageUrl`)
                  : undefined
              }
              onUpdateItemFocus={
                onUpdateImageFocus
                  ? (idx, next) =>
                      onUpdateImageFocus(
                        block.id,
                        { kind: 'item', key: items[idx]?.imageUrl || String(idx), index: idx },
                        next
                      )
                  : undefined
              }
              onRequestBannerPhoto={
                onRequestImagePicker
                  ? () => onRequestImagePicker(block.id, 'bannerImageUrl')
                  : undefined
              }
              onUpdateBannerFocus={
                onUpdateBlockData
                  ? next => onUpdateBlockData(block.id, { bannerImageFocus: next })
                  : undefined
              }
            />
          </div>
        );
      }

      // 0c. FLIP-TILE CAROUSEL — Horizontal snap-scrolling 2:3 portrait flip cards
      if (layout === 'flip_carousel') {
        const mapped: UnifiedCardItem[] = items.map((item, idx) => ({
          id: item.id || `min_${idx}`,
          title: item.name || '',
          eyebrow: item.category || item.ageGroup,
          ageGroup: item.ageGroup,
          schedule: item.schedule,
          description: item.description,
          imageUrl: item.imageUrl,
          imageFocus: item.imageFocus,
          ctaLabel: item.ctaLabel || 'Learn More',
          ctaHref: item.ctaHref,
          accentColor: item.accentColor,
          icon: item.icon,
        }));
        return (
          <div>
            {header}
            <FlipCarouselView
              items={mapped}
              carouselLabel={block.heading || 'Ministries'}
              editable={editable}
              headingStyle={headingStyle}
              repositioningKey={repositioningKey}
              setRepositioningKey={setRepositioningKey}
              onNavigate={handleLinkClick}
              onRequestItemPhoto={
                onRequestImagePicker
                  ? idx => onRequestImagePicker(block.id, `items.${idx}.imageUrl`)
                  : undefined
              }
              onUpdateItemFocus={
                onUpdateImageFocus
                  ? (idx, next) =>
                      onUpdateImageFocus(
                        block.id,
                        { kind: 'item', key: items[idx]?.imageUrl || String(idx), index: idx },
                        next
                      )
                  : undefined
              }
            />
          </div>
        );
      }

      // 1. ALTERNATING FEATURE ROWS — Editorial photo + full story rows (zigzag or aligned)
      if (layout === 'alternating_rows') {
        return (
          <div>
            {header}
            <div className="space-y-8 @site-sm/site:space-y-12">
              {items.map((item, idx) => {
                const hasMedia = showImages && (Boolean(item.imageUrl) || Boolean(editable));
                const flipDesktop = alternateSides && idx % 2 === 1;
                if (!hasMedia) {
                  return (
                    <article
                      key={item.id || idx}
                      className="p-6 @site-sm/site:p-8 border shadow-xs"
                      style={cardStyle}
                    >
                      <div className="flex flex-wrap items-center gap-2.5 mb-2">
                        <span className="text-xs font-bold tabular-nums opacity-70" style={{ color: itemAccentColor }}>
                          {String(idx + 1).padStart(2, '0')}
                        </span>
                        {item.ageGroup && (
                          <span
                            className="text-[11px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full"
                            style={{
                              background: isDarkCardSurface ? 'rgba(255,255,255,0.1)' : 'var(--site-surface-alt)',
                              color: itemAccentColor,
                            }}
                          >
                            {item.ageGroup}
                          </span>
                        )}
                      </div>
                      <h3 className="text-2xl @site-sm/site:text-3xl font-bold mb-2" style={headingStyle}>
                        {item.name}
                      </h3>
                      {item.schedule && (
                        <p className="text-xs font-semibold mb-3 inline-flex items-center gap-1.5" style={{ color: itemAccentColor }}>
                          <Clock size={13} /> {item.schedule}
                        </p>
                      )}
                      <p className="text-base leading-relaxed whitespace-pre-line max-w-3xl" style={{ color: cardMutedColor }}>
                        {item.description}
                      </p>
                      {renderItemCta(item, 'button')}
                    </article>
                  );
                }
                return (
                  <article
                    key={item.id || idx}
                    className="grid @site-lg/site:grid-cols-12 gap-6 @site-lg/site:gap-10 items-center"
                  >
                    <div className={`@site-lg/site:col-span-6 ${flipDesktop ? '@site-lg/site:order-2' : ''}`}>
                      {renderItemMedia(item, idx, `${ratioClass} shadow-md`, 'altrow', {
                        borderRadius: 'var(--site-radius-card)',
                        ...(scaledPhotoHeight
                          ? { height: `${scaledPhotoHeight}px` }
                          : { aspectRatio: ratioCss }),
                      })}
                    </div>
                    <div className={`@site-lg/site:col-span-6 space-y-3 ${flipDesktop ? '@site-lg/site:order-1' : ''}`}>
                      <div className="flex flex-wrap items-center gap-2.5">
                        {item.ageGroup && (
                          <span
                            className="text-[11px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full"
                            style={{
                              background: isDarkCardSurface ? 'rgba(255,255,255,0.1)' : 'var(--site-surface-alt)',
                              color: 'var(--site-section-eyebrow, var(--site-primary))',
                            }}
                          >
                            {item.ageGroup}
                          </span>
                        )}
                        {item.schedule && (
                          <span
                            className="text-xs font-semibold inline-flex items-center gap-1"
                            style={{ color: 'var(--site-section-eyebrow, var(--site-primary))' }}
                          >
                            <Clock size={12} /> {item.schedule}
                          </span>
                        )}
                      </div>
                      <h3
                        className="text-2xl @site-sm/site:text-3xl font-bold leading-tight"
                        style={{ ...headingStyle, color: 'var(--site-section-fg, inherit)' }}
                      >
                        {item.name}
                      </h3>
                      <p
                        className="text-base leading-relaxed whitespace-pre-line"
                        style={{ color: 'var(--site-section-muted, var(--site-muted))' }}
                      >
                        {item.description}
                      </p>
                      {renderItemCta(item, 'button')}
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        );
      }

      // 2. LEAD SPOTLIGHT + GRID — Item #1 spans wide above a balanced grid
      if (layout === 'spotlight_grid') {
        const [lead, ...rest] = items;
        const leadHasMedia = lead && showImages && (Boolean(lead.imageUrl) || Boolean(editable));
        return (
          <div>
            {header}
            {lead && (
              <article
                className="overflow-hidden border shadow-sm mb-6"
                style={cardStyle}
              >
                <div className={leadHasMedia ? 'grid @site-lg/site:grid-cols-12 items-stretch' : 'p-6 @site-sm/site:p-10'}>
                  {leadHasMedia && (
                    <div
                      className="@site-lg/site:col-span-6 p-4 @site-sm/site:p-6 flex items-center"
                      style={{ background: 'var(--site-surface-alt)' }}
                    >
                      {renderItemMedia(
                        lead,
                        0,
                        `${ratioClass} shadow-xs`,
                        'spot',
                        {
                          borderRadius: 'calc(var(--site-radius-card) * 0.65)',
                          ...(spotlightPhotoHeight
                            ? { height: `${spotlightPhotoHeight}px` }
                            : { aspectRatio: ratioCss }),
                        }
                      )}
                    </div>
                  )}
                  <div className={`${leadHasMedia ? '@site-lg/site:col-span-6 p-6 @site-sm/site:p-10' : ''} flex flex-col justify-center`}>
                    {lead.ageGroup && (
                      <span
                        className="self-start text-[11px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full mb-3"
                        style={{
                          background: isDarkCardSurface ? 'rgba(255,255,255,0.1)' : 'var(--site-surface-alt)',
                          color: itemAccentColor,
                        }}
                      >
                        {lead.ageGroup}
                      </span>
                    )}
                    <h3 className="text-2xl @site-sm/site:text-3xl font-bold mb-2" style={headingStyle}>
                      {lead.name}
                    </h3>
                    {lead.schedule && (
                      <p className="text-xs font-semibold mb-3 inline-flex items-center gap-1.5" style={{ color: itemAccentColor }}>
                        <Clock size={13} /> {lead.schedule}
                      </p>
                    )}
                    <p className="text-base leading-relaxed whitespace-pre-line" style={{ color: cardMutedColor }}>
                      {lead.description}
                    </p>
                    {renderItemCta(lead, 'button')}
                  </div>
                </div>
              </article>
            )}
            {rest.length > 0 && (
              <div className={getMinistriesGridColsClass(rest.length, columnsPref)}>
                {rest.map((item, idx) => renderStandardCard(item, idx + 1, 'spotcard'))}
              </div>
            )}
          </div>
        );
      }

      // 3. SIDE-BY-SIDE COMPACT HORIZONTAL CARDS — 2-column directory cards
      if (layout === 'horizontal_cards') {
        return (
          <div>
            {header}
            <div className="grid @site-md/site:grid-cols-2 gap-5">
              {items.map((item, idx) => {
                const hasImg = showImages && Boolean(item.imageUrl);
                return (
                  <article
                    key={item.id || idx}
                    className="p-5 @site-sm/site:p-6 border flex flex-col @site-sm/site:flex-row items-start gap-5 shadow-xs"
                    style={cardStyle}
                  >
                    {showImages && (
                      hasImg || editable ? (
                        <div
                          className={`${photoSize ? 'w-full' : 'w-full @site-sm/site:w-32 @site-md/site:w-36'} shrink-0`}
                          style={photoSize ? { maxWidth: `${Math.round(photoSize * 0.72)}px` } : undefined}
                        >
                          {renderItemMedia(
                            item,
                            idx,
                            getMinistriesRatioClass(imageRatio),
                            'hcard',
                            {
                              borderRadius: 'calc(var(--site-radius-card) * 0.65)',
                              aspectRatio: ratioCss,
                            }
                          )}
                        </div>
                      ) : (
                        <div
                          className="w-14 h-14 rounded-full shrink-0 flex items-center justify-center font-bold text-base"
                          style={{ background: 'var(--site-primary)', color: 'var(--site-primary-fg)' }}
                        >
                          {getInitials(item.name || 'M')}
                        </div>
                      )
                    )}
                    <div className="min-w-0 flex-1 flex flex-col">
                      {item.ageGroup && (
                        <span className="text-[10px] font-bold uppercase tracking-wider mb-1" style={{ color: itemAccentColor }}>
                          {item.ageGroup}
                        </span>
                      )}
                      <h3 className="font-bold text-lg mb-1" style={headingStyle}>
                        {item.name}
                      </h3>
                      {item.schedule && (
                        <p className="text-xs font-semibold mb-1.5 inline-flex items-center gap-1" style={{ color: itemAccentColor }}>
                          <Clock size={12} /> {item.schedule}
                        </p>
                      )}
                      <p className="text-sm leading-relaxed whitespace-pre-line" style={{ color: cardMutedColor }}>
                        {item.description}
                      </p>
                      {renderItemCta(item, 'link')}
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        );
      }

      // 4. MINIMAL NUMBERED ROWS — Editorial hairline directory
      if (layout === 'editorial_list') {
        return (
          <div>
            {header}
            <div className="divide-y border-t border-b" style={{ borderColor: 'var(--site-border)' }}>
              {items.map((item, idx) => (
                <div
                  key={item.id || idx}
                  className="py-6 grid @site-md/site:grid-cols-12 gap-4 items-start"
                  style={{ borderColor: 'var(--site-border)' }}
                >
                  <div className="@site-md/site:col-span-4 flex items-start gap-3">
                    <span
                      className="text-xs font-bold tabular-nums pt-1.5 shrink-0"
                      style={{ color: 'var(--site-section-eyebrow, var(--site-primary))' }}
                    >
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    {showImages && item.imageUrl && (
                      <div
                        className="relative shrink-0 overflow-hidden"
                        style={{
                          borderRadius: 'calc(var(--site-radius-card) * 0.4)',
                          width: `${photoSize ? Math.round(photoSize * 0.45) : 72}px`,
                          aspectRatio: ratioCss,
                        }}
                      >
                        <img
                          src={item.imageUrl}
                          alt={item.name || ''}
                          loading="lazy"
                          className="absolute inset-0 w-full h-full object-cover"
                          style={getImageFocusCssStyle(item.imageFocus)}
                        />
                      </div>
                    )}
                    <div className="min-w-0">
                      <h3 className="font-bold text-xl leading-snug" style={{ ...headingStyle, color: 'var(--site-section-fg, inherit)' }}>
                        {item.name}
                      </h3>
                      {item.ageGroup && (
                        <span className="text-[11px] font-semibold uppercase tracking-wider opacity-80" style={{ color: 'var(--site-section-eyebrow, var(--site-primary))' }}>
                          {item.ageGroup}
                        </span>
                      )}
                    </div>
                  </div>
                  <div
                    className="@site-md/site:col-span-5 text-sm leading-relaxed whitespace-pre-line"
                    style={{ color: 'var(--site-section-muted, var(--site-muted))' }}
                  >
                    {item.description}
                  </div>
                  <div className="@site-md/site:col-span-3 @site-md/site:text-right flex flex-col @site-md/site:items-end gap-1.5">
                    {item.schedule && (
                      <span className="text-xs font-semibold" style={{ color: 'var(--site-section-eyebrow, var(--site-primary))' }}>
                        {item.schedule}
                      </span>
                    )}
                    {renderItemCta(item, 'link')}
                  </div>
                </div>
              ))}
            </div>
          </div>
        );
      }

      // 5. INTERACTIVE TABS — Accessible tab selector + detail showcase stage
      if (layout === 'tabbed_showcase') {
        return (
          <div>
            {header}
            <MinistriesTabbedShowcase
              items={items}
              label={block.heading || 'Ministries'}
              showImages={showImages}
              ratioClass={ratioClass}
              headingStyle={headingStyle}
              cardStyle={cardStyle}
              primaryBtn={primaryBtn}
              accentColor={itemAccentColor}
              mutedColor={cardMutedColor}
              isDarkCardSurface={isDarkCardSurface}
              editable={editable}
              renderMedia={(it, i, rCls, prefix) =>
                renderItemMedia(
                  it,
                  i,
                  spotlightPhotoHeight ? 'shadow-xs' : rCls,
                  prefix,
                  {
                    borderRadius: 'calc(var(--site-radius-card) * 0.65)',
                    ...(spotlightPhotoHeight
                      ? { height: `${spotlightPhotoHeight}px` }
                      : { aspectRatio: ratioCss }),
                  }
                )
              }
              handleLinkClick={handleLinkClick}
            />
          </div>
        );
      }

      // 6. PHOTO CARDS — Adaptive multi-column grid (explicit layout override)
      if (layout === 'cards_grid') {
        return (
          <div>
            {header}
            <div className={getMinistriesGridColsClass(items.length, columnsPref)}>
              {items.map((item, idx) => renderStandardCard(item, idx, 'min'))}
            </div>
          </div>
        );
      }

      // 7. THEME DEFAULT (`theme_auto`) — Preserves signature theme treatments with smart column math
      // TABLE — Seamless Edge-to-Edge Color-Blocked Strip (no gaps)
      if (cv === 'color_blocks') {
        const blockBgs = [
          { bg: 'var(--site-primary)', fg: '#FFFFFF', muted: 'rgba(255,255,255,0.85)' },
          { bg: 'var(--site-accent)', fg: '#231915', muted: '#4A362E' },
          { bg: 'var(--site-surface)', fg: 'var(--site-text)', muted: 'var(--site-muted)' },
          { bg: 'var(--site-footer-bg)', fg: '#F5EDE6', muted: 'rgba(245,237,230,0.78)' },
        ];
        const stripCols =
          items.length === 2
            ? '@site-sm/site:grid-cols-2'
            : items.length === 3 || items.length === 5 || items.length === 6
            ? '@site-sm/site:grid-cols-2 @site-lg/site:grid-cols-3'
            : '@site-sm/site:grid-cols-2 @site-lg/site:grid-cols-4';
        return (
          <div>
            {header}
            <div className={`grid ${stripCols} overflow-hidden`} style={{ borderRadius: 'var(--site-radius-card)' }}>
              {items.map((item, idx) => {
                const palette = blockBgs[idx % blockBgs.length];
                return (
                  <article key={item.id || idx} className="p-7 flex flex-col justify-between min-h-[240px]" style={{ background: palette.bg, color: palette.fg }}>
                    <div>
                      <span className="text-[11px] font-bold uppercase tracking-widest opacity-80">
                        {item.ageGroup || String(idx + 1).padStart(2, '0')}
                      </span>
                      <h3 className="text-2xl font-bold mt-2 mb-3" style={headingStyle}>{item.name}</h3>
                      <p className="text-sm leading-relaxed" style={{ color: palette.muted }}>{item.description}</p>
                    </div>
                    <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
                      {item.schedule && <div className="text-xs font-bold opacity-85">{item.schedule}</div>}
                      {item.ctaHref && (
                        <a
                          href={item.ctaHref}
                          onClick={e => handleLinkClick(e, item.ctaHref)}
                          className="inline-flex items-center gap-1 text-xs font-bold underline underline-offset-4"
                          style={{ color: palette.fg }}
                        >
                          {item.ctaLabel || 'Learn More'} <ArrowRight size={12} />
                        </a>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        );
      }

      // MEADOW — 2x2 Warm Cards with Circular Photo Thumbnails
      if (cv === 'circular_rustic') {
        return (
          <div>
            {header}
            <div className="grid @site-sm/site:grid-cols-2 gap-5">
              {items.map((item, idx) => (
                <article key={item.id || idx} className="p-6 border flex items-start gap-5 shadow-xs" style={cardStyle}>
                  {showImages && (
                    <div
                      className={`relative ${photoSize ? '' : 'w-18 h-18'} rounded-full overflow-hidden shrink-0 group`}
                      style={{
                        background: 'var(--site-primary)',
                        ...(photoSize
                          ? {
                              width: `${Math.min(160, Math.round(photoSize * 0.45))}px`,
                              height: `${Math.min(160, Math.round(photoSize * 0.45))}px`,
                            }
                          : {}),
                      }}
                    >
                      {item.imageUrl ? (
                        <img
                          src={item.imageUrl}
                          alt={item.name}
                          loading="lazy"
                          className="w-full h-full object-cover"
                          style={getImageFocusCssStyle(item.imageFocus)}
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-white font-bold text-lg">{getInitials(item.name)}</div>
                      )}
                      {editable && onRequestImagePicker && (
                        <button type="button" onClick={() => onRequestImagePicker(block.id, `items.${idx}.imageUrl`)} className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition flex items-center justify-center text-white">
                          <ImageIcon size={14} />
                        </button>
                      )}
                    </div>
                  )}
                  <div className="min-w-0 flex-1 flex flex-col">
                    {item.ageGroup && <span className="text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--site-primary)' }}>{item.ageGroup}</span>}
                    <h3 className="font-bold text-lg mb-1">{item.name}</h3>
                    {item.schedule && <p className="text-xs font-semibold mb-1" style={{ color: 'var(--site-primary)' }}>{item.schedule}</p>}
                    <p className="text-sm leading-relaxed" style={{ color: 'var(--site-muted)' }}>{item.description}</p>
                    {renderItemCta(item, 'link')}
                  </div>
                </article>
              ))}
            </div>
          </div>
        );
      }

      // CATHEDRAL & MONOLITH — Unboxed Hairline Editorial / Swiss Horizontal Rows
      if (cv === 'hairline_editorial' || cv === 'swiss_rules' || cv === 'airy_unboxed') {
        return (
          <div>
            {header}
            <div className="divide-y border-t border-b" style={{ borderColor: 'var(--site-border)' }}>
              {items.map((item, idx) => (
                <div key={item.id || idx} className="py-6 grid @site-md/site:grid-cols-12 gap-4 items-baseline" style={{ borderColor: 'var(--site-border)' }}>
                  <div className="@site-md/site:col-span-4 flex items-baseline gap-3">
                    <span className="text-xs font-bold tabular-nums" style={{ color: 'var(--site-primary)' }}>
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <h3 className="font-bold text-xl" style={headingStyle}>{item.name}</h3>
                  </div>
                  <div className="@site-md/site:col-span-5 text-sm leading-relaxed" style={{ color: 'var(--site-muted)' }}>
                    {item.description}
                  </div>
                  <div className="@site-md/site:col-span-3 @site-md/site:text-right flex flex-col @site-md/site:items-end gap-1 text-xs font-semibold" style={{ color: 'var(--site-primary)' }}>
                    <span>{[item.ageGroup, item.schedule].filter(Boolean).join(' · ') || 'Every Week'}</span>
                    {renderItemCta(item, 'link')}
                  </div>
                </div>
              ))}
            </div>
          </div>
        );
      }

      // DEFAULT (Beacon, Cornerstone, Revival, Editorial, Bento, etc.) — Smart Adaptive Card Grid
      return (
        <div>
          {header}
          <div className={getMinistriesGridColsClass(items.length, columnsPref)}>
            {items.map((item, idx) => renderStandardCard(item, idx, 'min'))}
          </div>
        </div>
      );
    }

    case 'staff_grid': {
      const items: any[] = Array.isArray(block.data?.items) ? block.data.items : [];
      const staffLayout: string =
        block.data?.layout === 'portrait_cards' ||
        block.data?.layout === 'pastor_spotlight' ||
        block.data?.layout === 'centered_circles' ||
        block.data?.layout === 'magazine_overlay' ||
        block.data?.layout === 'editorial_rows'
          ? block.data.layout
          : 'avatar_cards';
      const columnsPref: string =
        block.data?.columns === '2' || block.data?.columns === '3' || block.data?.columns === '4'
          ? block.data.columns
          : 'auto';
      const imageRatio: string =
        block.data?.imageRatio === '1:1' || block.data?.imageRatio === '4:3'
          ? block.data.imageRatio
          : '3:4';
      const showImages = block.data?.showImages !== false;
      const showBio = block.data?.showBio !== false;
      const showEmail = block.data?.showEmail !== false;
      const alternateSides = block.data?.alternateSides !== false;
      const isCircularLayout = staffLayout === 'avatar_cards' || staffLayout === 'centered_circles';
      const staffAvatarSize = normalizeWidgetPhotoSize(
        block.data?.photoSize,
        48,
        staffLayout === 'centered_circles' ? 180 : 160
      );
      const staffPortraitSize = normalizeWidgetPhotoSize(block.data?.photoSize, 160, 420);
      const staffPortraitHeight = resolveRatioScaledPhotoHeight(staffPortraitSize, imageRatio, {
        baseline: '4:3',
        min: 140,
        max: 520,
      });
      const staffAspectCss = getStaffAspectRatioCss(imageRatio);
      const roleColor = isDarkCardSurface ? 'var(--site-accent)' : 'var(--site-primary)';

      const getStaffColsClass = (count: number) => {
        if (columnsPref === '2') return 'grid @site-sm/site:grid-cols-2 gap-6';
        if (columnsPref === '3') return 'grid @site-sm/site:grid-cols-2 @site-lg/site:grid-cols-3 gap-6';
        if (columnsPref === '4') return 'grid @site-sm/site:grid-cols-2 @site-lg/site:grid-cols-4 gap-5';
        if (count <= 1) return 'grid grid-cols-1 max-w-2xl gap-6';
        if (count === 2 || count === 4) return 'grid @site-sm/site:grid-cols-2 gap-6';
        return 'grid @site-sm/site:grid-cols-2 @site-lg/site:grid-cols-3 gap-6';
      };

      const staffHeader = (
        <div className="max-w-2xl mb-8">
          <EditableText
            editable={editable}
            value={block.eyebrow}
            placeholder="LEADERSHIP"
            as="p"
            className="text-xs font-bold uppercase tracking-[0.16em] mb-2"
            style={{ color: 'var(--site-section-eyebrow, var(--site-primary))' }}
            onCommit={v => onInlineTextChange?.(block.id, 'eyebrow', v)}
          />
          <EditableText
            editable={editable}
            value={block.heading}
            placeholder="Meet Our Team"
            as="h2"
            className="text-3xl @site-sm/site:text-4xl font-bold"
            style={{ ...headingStyle, color: 'var(--site-section-fg, inherit)' }}
            onCommit={v => onInlineTextChange?.(block.id, 'heading', v)}
          />
          {(editable || block.subheading) && (
            <EditableText
              editable={editable}
              value={block.subheading}
              placeholder="Dedicated pastors and ministry leaders serving our church family."
              as="p"
              className="text-sm @site-sm/site:text-base mt-2 leading-relaxed"
              style={{ color: 'var(--site-section-muted, var(--site-muted))' }}
              onCommit={v => onInlineTextChange?.(block.id, 'subheading', v)}
            />
          )}
        </div>
      );

      const renderEmailAction = (person: any, variant: 'link' | 'pill' | 'button' = 'link') => {
        if (!showEmail || !person.email) return null;
        const firstName = String(person.name || '').trim().split(/\s+/)[0] || 'Staff';
        const href = `mailto:${person.email}`;
        if (variant === 'button') {
          return (
            <div className="mt-4">
              <a
                href={href}
                onClick={e => {
                  if (editable) e.preventDefault();
                }}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-bold transition hover:opacity-90"
                style={primaryBtn}
              >
                <Mail size={13} /> Email {firstName}
              </a>
            </div>
          );
        }
        if (variant === 'pill') {
          return (
            <div className="mt-3">
              <a
                href={href}
                onClick={e => {
                  if (editable) e.preventDefault();
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold border transition hover:opacity-80"
                style={{ borderColor: 'var(--site-border)', color: roleColor }}
              >
                <Mail size={11} /> {person.email}
              </a>
            </div>
          );
        }
        return (
          <div className="mt-2.5">
            <a
              href={href}
              onClick={e => {
                if (editable) e.preventDefault();
              }}
              className="inline-flex items-center gap-1.5 text-xs font-bold hover:underline"
              style={{ color: roleColor }}
            >
              <Mail size={12} /> Email {firstName}
            </a>
          </div>
        );
      };

      const renderSwapPhotoOverlay = (idx: number, hasImg: boolean) =>
        editable && onRequestImagePicker ? (
          <button
            type="button"
            onClick={() => onRequestImagePicker(block.id, `items.${idx}.imageUrl`)}
            className="absolute inset-0 bg-black/55 opacity-0 group-hover:opacity-100 transition flex items-center justify-center gap-1.5 text-white text-xs font-bold"
            title={hasImg ? 'Swap photo' : 'Add photo'}
          >
            <ImageIcon size={14} /> {!isCircularLayout && (hasImg ? 'Swap' : 'Add Photo')}
          </button>
        ) : null;

      const renderPortraitMedia = (person: any, idx: number, heightOverride?: number) => {
        const useHeight = heightOverride ?? staffPortraitHeight;
        return (
          <div
            className="relative w-full overflow-hidden group shrink-0"
            style={{
              background: 'linear-gradient(135deg, var(--site-primary), var(--site-footer-bg, #1e293b))',
              ...(useHeight ? { height: `${useHeight}px` } : { aspectRatio: staffAspectCss }),
            }}
          >
            {person.imageUrl ? (
              <img
                src={person.imageUrl}
                alt={person.name || 'Staff member'}
                loading="lazy"
                className="absolute inset-0 w-full h-full object-cover"
                style={getImageFocusCssStyle(person.imageFocus)}
              />
            ) : (
              <div
                className="absolute inset-0 flex items-center justify-center font-bold text-3xl tracking-wider"
                style={{ color: 'var(--site-primary-fg, #ffffff)' }}
              >
                {getInitials(person.name || 'S')}
              </div>
            )}
            {renderSwapPhotoOverlay(idx, Boolean(person.imageUrl))}
          </div>
        );
      };

      // 1. Portrait Cards (Full-width top portrait above crisp bio)
      if (staffLayout === 'portrait_cards') {
        return (
          <div>
            {staffHeader}
            <div className={getStaffColsClass(items.length)}>
              {items.map((person, idx) => (
                <article
                  key={person.id || idx}
                  className="border overflow-hidden shadow-sm flex flex-col"
                  style={cardStyle}
                >
                  {showImages && renderPortraitMedia(person, idx)}
                  <div className="p-5 flex-1 flex flex-col">
                    {person.role && (
                      <span
                        className="text-[10px] font-extrabold uppercase tracking-[0.14em] mb-1"
                        style={{ color: roleColor }}
                      >
                        {person.role}
                      </span>
                    )}
                    <h3 className="font-bold text-lg leading-snug" style={headingStyle}>
                      {person.name}
                    </h3>
                    {showBio && person.bio && (
                      <p
                        className="text-xs @site-sm/site:text-sm leading-relaxed mt-2 whitespace-pre-line flex-1"
                        style={{ color: cardMutedColor }}
                      >
                        {person.bio}
                      </p>
                    )}
                    {renderEmailAction(person, 'link')}
                  </div>
                </article>
              ))}
            </div>
          </div>
        );
      }

      // 2. Lead Pastor Spotlight + Team Grid
      if (staffLayout === 'pastor_spotlight') {
        const [lead, ...rest] = items;
        const spotHeight = staffPortraitHeight
          ? Math.min(480, Math.round(staffPortraitHeight * 1.15))
          : undefined;
        return (
          <div>
            {staffHeader}
            {lead && (
              <article
                className={`border overflow-hidden shadow-sm mb-7 grid ${
                  showImages ? '@site-md/site:grid-cols-12' : 'grid-cols-1'
                }`}
                style={cardStyle}
              >
                {showImages && (
                  <div className="@site-md/site:col-span-5 @site-lg/site:col-span-4">
                    {renderPortraitMedia(lead, 0, spotHeight)}
                  </div>
                )}
                <div
                  className={`${
                    showImages ? '@site-md/site:col-span-7 @site-lg/site:col-span-8' : ''
                  } p-6 @site-sm/site:p-8 flex flex-col justify-center`}
                >
                  {lead.role && (
                    <span
                      className="inline-block self-start px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-[0.14em] mb-2.5"
                      style={{
                        background: 'var(--site-surface-alt)',
                        color: roleColor,
                      }}
                    >
                      {lead.role}
                    </span>
                  )}
                  <h3 className="font-bold text-2xl @site-sm/site:text-3xl leading-tight" style={headingStyle}>
                    {lead.name}
                  </h3>
                  {showBio && lead.bio && (
                    <p
                      className="text-sm @site-sm/site:text-base leading-relaxed mt-3 whitespace-pre-line max-w-2xl"
                      style={{ color: cardMutedColor }}
                    >
                      {lead.bio}
                    </p>
                  )}
                  {renderEmailAction(lead, 'button')}
                </div>
              </article>
            )}
            {rest.length > 0 && (
              <div className={getStaffColsClass(rest.length)}>
                {rest.map((person, rIdx) => {
                  const actualIdx = rIdx + 1;
                  return (
                    <article
                      key={person.id || actualIdx}
                      className="border overflow-hidden shadow-sm flex flex-col"
                      style={cardStyle}
                    >
                      {showImages && renderPortraitMedia(person, actualIdx)}
                      <div className="p-5 flex-1 flex flex-col">
                        {person.role && (
                          <span
                            className="text-[10px] font-extrabold uppercase tracking-[0.14em] mb-1"
                            style={{ color: roleColor }}
                          >
                            {person.role}
                          </span>
                        )}
                        <h3 className="font-bold text-lg leading-snug" style={headingStyle}>
                          {person.name}
                        </h3>
                        {showBio && person.bio && (
                          <p
                            className="text-xs @site-sm/site:text-sm leading-relaxed mt-2 whitespace-pre-line flex-1"
                            style={{ color: cardMutedColor }}
                          >
                            {person.bio}
                          </p>
                        )}
                        {renderEmailAction(person, 'link')}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        );
      }

      // 3. Centered Headshots (Warm centered circular portrait cards)
      if (staffLayout === 'centered_circles') {
        const circlePx = staffAvatarSize || 112;
        return (
          <div>
            {staffHeader}
            <div className={getStaffColsClass(items.length)}>
              {items.map((person, idx) => (
                <article
                  key={person.id || idx}
                  className="p-6 border shadow-sm flex flex-col items-center text-center"
                  style={cardStyle}
                >
                  {showImages && (
                    <div
                      className="relative rounded-full overflow-hidden shrink-0 group mb-4 shadow-md"
                      style={{
                        width: `${circlePx}px`,
                        height: `${circlePx}px`,
                        boxShadow: '0 0 0 4px var(--site-surface-alt)',
                      }}
                    >
                      {person.imageUrl ? (
                        <img
                          src={person.imageUrl}
                          alt={person.name || 'Staff member'}
                          loading="lazy"
                          className="w-full h-full object-cover"
                          style={getImageFocusCssStyle(person.imageFocus)}
                        />
                      ) : (
                        <div
                          className="w-full h-full flex items-center justify-center font-bold text-2xl"
                          style={{ background: 'var(--site-primary)', color: 'var(--site-primary-fg)' }}
                        >
                          {getInitials(person.name || 'S')}
                        </div>
                      )}
                      {renderSwapPhotoOverlay(idx, Boolean(person.imageUrl))}
                    </div>
                  )}
                  <h3 className="font-bold text-lg leading-snug" style={headingStyle}>
                    {person.name}
                  </h3>
                  {person.role && (
                    <p
                      className="text-xs font-bold uppercase tracking-[0.12em] mt-1"
                      style={{ color: roleColor }}
                    >
                      {person.role}
                    </p>
                  )}
                  {showBio && person.bio && (
                    <p
                      className="text-xs @site-sm/site:text-sm leading-relaxed mt-3 whitespace-pre-line flex-1"
                      style={{ color: cardMutedColor }}
                    >
                      {person.bio}
                    </p>
                  )}
                  {renderEmailAction(person, 'pill')}
                </article>
              ))}
            </div>
          </div>
        );
      }

      // 4. Photo Overlay Cards (Full-bleed portraits with editorial gradient scrim)
      if (staffLayout === 'magazine_overlay') {
        return (
          <div>
            {staffHeader}
            <div className={getStaffColsClass(items.length)}>
              {items.map((person, idx) => {
                const hasFooterBody = Boolean((showBio && person.bio) || (showEmail && person.email));
                return (
                  <article
                    key={person.id || idx}
                    className="border overflow-hidden shadow-md flex flex-col"
                    style={cardStyle}
                  >
                    <div
                      className="relative w-full overflow-hidden group flex items-end"
                      style={{
                        background: 'linear-gradient(145deg, var(--site-primary), var(--site-footer-bg, #0f172a))',
                        ...(staffPortraitHeight
                          ? { height: `${staffPortraitHeight}px` }
                          : { aspectRatio: staffAspectCss, minHeight: '280px' }),
                      }}
                    >
                      {showImages && person.imageUrl ? (
                        <img
                          src={person.imageUrl}
                          alt={person.name || 'Staff member'}
                          loading="lazy"
                          className="absolute inset-0 w-full h-full object-cover"
                          style={getImageFocusCssStyle(person.imageFocus)}
                        />
                      ) : (
                        <div className="absolute inset-0 flex items-center justify-center text-white/25 font-extrabold text-6xl select-none">
                          {getInitials(person.name || 'S')}
                        </div>
                      )}
                      <div
                        className="absolute inset-0 pointer-events-none"
                        style={{
                          background:
                            'linear-gradient(to top, rgba(15,23,42,0.88) 0%, rgba(15,23,42,0.38) 42%, rgba(15,23,42,0.04) 75%)',
                        }}
                      />
                      {renderSwapPhotoOverlay(idx, Boolean(person.imageUrl))}
                      <div className="relative z-10 p-5 text-white w-full pointer-events-none">
                        {person.role && (
                          <div
                            className="text-[10px] font-extrabold uppercase tracking-[0.16em] mb-1"
                            style={{ color: 'color-mix(in srgb, var(--site-accent) 70%, #ffffff)' }}
                          >
                            {person.role}
                          </div>
                        )}
                        <h3 className="font-bold text-xl leading-tight drop-shadow-xs" style={headingStyle}>
                          {person.name}
                        </h3>
                      </div>
                    </div>
                    {hasFooterBody && (
                      <div className="p-4 flex-1 flex flex-col justify-between">
                        {showBio && person.bio && (
                          <p
                            className="text-xs leading-relaxed whitespace-pre-line"
                            style={{ color: cardMutedColor }}
                          >
                            {person.bio}
                          </p>
                        )}
                        {renderEmailAction(person, 'link')}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          </div>
        );
      }

      // 5. Editorial Bios (Wide alternating rows for full pastor bios)
      if (staffLayout === 'editorial_rows') {
        const rowPhotoHeight = staffPortraitHeight
          ? Math.min(440, staffPortraitHeight)
          : undefined;
        return (
          <div>
            {staffHeader}
            <div className="divide-y border-t border-b" style={{ borderColor: 'var(--site-border)' }}>
              {items.map((person, idx) => {
                const flip = alternateSides && idx % 2 === 1;
                return (
                  <article
                    key={person.id || idx}
                    className={`py-8 grid gap-7 items-center ${
                      showImages ? '@site-md/site:grid-cols-12' : 'grid-cols-1'
                    }`}
                    style={{ borderColor: 'var(--site-border)' }}
                  >
                    {showImages && (
                      <div
                        className={`@site-md/site:col-span-4 @site-lg/site:col-span-4 overflow-hidden shadow-md ${
                          flip ? '@site-md/site:order-2' : ''
                        }`}
                        style={{ borderRadius: 'var(--site-radius-card)' }}
                      >
                        {renderPortraitMedia(person, idx, rowPhotoHeight)}
                      </div>
                    )}
                    <div
                      className={`${
                        showImages ? '@site-md/site:col-span-8 @site-lg/site:col-span-8' : 'max-w-3xl'
                      } ${flip ? '@site-md/site:order-1' : ''}`}
                    >
                      {person.role && (
                        <p
                          className="text-xs font-extrabold uppercase tracking-[0.16em] mb-1.5"
                          style={{ color: 'var(--site-section-eyebrow, var(--site-primary))' }}
                        >
                          {person.role}
                        </p>
                      )}
                      <h3
                        className="font-bold text-2xl @site-sm/site:text-3xl leading-tight"
                        style={{ ...headingStyle, color: 'var(--site-section-fg, inherit)' }}
                      >
                        {person.name}
                      </h3>
                      {showBio && person.bio && (
                        <p
                          className="text-sm @site-sm/site:text-base leading-relaxed mt-3 whitespace-pre-line"
                          style={{ color: 'var(--site-section-muted, var(--site-muted))' }}
                        >
                          {person.bio}
                        </p>
                      )}
                      {renderEmailAction(person, 'button')}
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        );
      }

      // 6. Default: Classic Avatar Cards (Horizontal cards with side circular headshot)
      const avatarPx = staffAvatarSize || 64;
      return (
        <div>
          {staffHeader}
          <div className={getStaffColsClass(items.length)}>
            {items.map((person, idx) => (
              <div key={person.id || idx} className="p-6 border flex items-start gap-4 shadow-sm" style={cardStyle}>
                {showImages && (
                  <div
                    className="relative rounded-full overflow-hidden shrink-0 group"
                    style={{ width: `${avatarPx}px`, height: `${avatarPx}px` }}
                  >
                    {person.imageUrl ? (
                      <img
                        src={person.imageUrl}
                        alt={person.name || 'Staff member'}
                        loading="lazy"
                        className="w-full h-full object-cover"
                        style={getImageFocusCssStyle(person.imageFocus)}
                      />
                    ) : (
                      <div
                        className="w-full h-full flex items-center justify-center font-bold text-lg"
                        style={{ background: 'var(--site-primary)', color: 'var(--site-primary-fg)' }}
                      >
                        {getInitials(person.name || 'S')}
                      </div>
                    )}
                    {renderSwapPhotoOverlay(idx, Boolean(person.imageUrl))}
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <h3 className="font-bold text-base">{person.name}</h3>
                  {person.role && (
                    <p className="text-xs font-semibold mb-2" style={{ color: roleColor }}>
                      {person.role}
                    </p>
                  )}
                  {showBio && person.bio && (
                    <p className="text-xs leading-relaxed whitespace-pre-line" style={{ color: cardMutedColor }}>
                      {person.bio}
                    </p>
                  )}
                  {renderEmailAction(person, 'link')}
                </div>
              </div>
            ))}
          </div>
        </div>
      );
    }

    case 'history_timeline': {
      const items: any[] = Array.isArray(block.data?.items) ? block.data.items : [];
      const tlLayout: string =
        block.data?.layout === 'alternating_editorial' || block.data?.layout === 'left_rail'
          ? block.data.layout
          : 'center_spine';
      const sortOrder: string =
        block.data?.sortOrder === 'chronological' || block.data?.sortOrder === 'reverse'
          ? block.data.sortOrder
          : 'manual';
      const showMedia = block.data?.showMedia !== false;
      const showYearNav = block.data?.showYearNav === true;
      const alternateSingleYears = block.data?.alternateSingleYears !== false;
      const tlPhotoHeight = normalizeWidgetPhotoSize(block.data?.photoSize, 140, 420);
      const roleColor = isDarkCardSurface ? 'var(--site-accent)' : 'var(--site-primary)';
      const safeBlockId = String(block.id || 'tl').replace(/[^a-zA-Z0-9_-]/g, '');

      const yearGroups = groupTimelineItemsByYear(items, sortOrder);
      const orderedEntries = sortTimelineItems(items, sortOrder);
      const isCenteredHeader = tlLayout !== 'left_rail';

      const timelineHeader = (
        <div className={isCenteredHeader ? 'max-w-2xl mx-auto text-center mb-10' : 'max-w-2xl mb-10'}>
          <EditableText
            editable={editable}
            value={block.eyebrow}
            placeholder="OUR HISTORY"
            as="p"
            className="text-xs font-bold uppercase tracking-[0.16em] mb-2"
            style={{ color: 'var(--site-section-eyebrow, var(--site-primary))' }}
            onCommit={v => onInlineTextChange?.(block.id, 'eyebrow', v)}
          />
          <EditableText
            editable={editable}
            value={block.heading}
            placeholder="God’s Faithfulness Through the Years"
            as="h2"
            className="text-3xl @site-sm/site:text-4xl font-bold"
            style={{ ...headingStyle, color: 'var(--site-section-fg, inherit)' }}
            onCommit={v => onInlineTextChange?.(block.id, 'heading', v)}
          />
          {(editable || block.subheading) && (
            <EditableText
              editable={editable}
              value={block.subheading}
              placeholder="Key milestones from our founding to today."
              as="p"
              className="text-sm @site-sm/site:text-base mt-2 leading-relaxed"
              style={{ color: 'var(--site-section-muted, var(--site-muted))' }}
              onCommit={v => onInlineTextChange?.(block.id, 'subheading', v)}
            />
          )}
        </div>
      );

      const yearNavBar =
        showYearNav && yearGroups.length > 1 ? (
          <nav
            aria-label="Timeline years"
            className={`flex items-center gap-2 flex-wrap mb-10 ${isCenteredHeader ? 'justify-center' : 'justify-start'}`}
          >
            {yearGroups.map(group => {
              const targetId = `tl-${safeBlockId}-${group.anchorSlug}`;
              return (
                <a
                  key={group.anchorSlug}
                  href={`#${targetId}`}
                  onClick={e => {
                    e.preventDefault();
                    document.getElementById(targetId)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                  }}
                  className="px-3.5 py-1.5 rounded-full text-xs font-bold border transition hover:opacity-80"
                  style={{
                    background: 'var(--site-surface)',
                    borderColor: 'var(--site-border)',
                    color: roleColor,
                  }}
                >
                  {group.year}
                </a>
              );
            })}
          </nav>
        ) : null;

      const renderTimelineMedia = (item: any, originalIdx: number, flushTop = false) => {
        if (!showMedia) return null;
        const ytId = extractTimelineYoutubeId(item?.videoUrl);
        if (ytId) {
          return (
            <div
              className={`relative w-full aspect-video bg-black overflow-hidden ${flushTop ? '' : 'mb-3.5 rounded-sm'}`}
            >
              <iframe
                src={`https://www.youtube-nocookie.com/embed/${ytId}?rel=0`}
                title={item?.title || 'Timeline video'}
                loading="lazy"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
                className="absolute inset-0 w-full h-full border-0"
              />
            </div>
          );
        }
        if (!item?.imageUrl) return null;
        return (
          <div
            className={`relative w-full overflow-hidden group ${flushTop ? '' : 'mb-3.5'}`}
            style={{
              background: 'var(--site-surface-alt)',
              ...(tlPhotoHeight ? { height: `${tlPhotoHeight}px` } : { aspectRatio: '3 / 2' }),
              ...(flushTop ? {} : { borderRadius: 'calc(var(--site-radius-card) * 0.35)' }),
            }}
          >
            <img
              src={item.imageUrl}
              alt={item.title || 'Timeline milestone'}
              loading="lazy"
              className="absolute inset-0 w-full h-full object-cover"
              style={getImageFocusCssStyle(item.imageFocus)}
            />
            {editable && onRequestImagePicker && (
              <button
                type="button"
                onClick={() => onRequestImagePicker(block.id, `items.${originalIdx}.imageUrl`)}
                className="absolute inset-0 bg-black/55 opacity-0 group-hover:opacity-100 transition flex items-center justify-center gap-1.5 text-white text-xs font-bold"
                title="Swap photo"
              >
                <ImageIcon size={14} /> Swap Photo
              </button>
            )}
          </div>
        );
      };

      const renderTimelineLink = (item: any) => {
        const href = typeof item?.ctaHref === 'string' ? item.ctaHref.trim() : '';
        const label =
          typeof item?.ctaLabel === 'string' && item.ctaLabel.trim()
            ? item.ctaLabel.trim()
            : href
            ? 'Learn More'
            : '';
        if (!href || !label) return null;
        const isExternal = /^https?:\/\//i.test(href);
        return (
          <div className="mt-3">
            <a
              href={href}
              target={isExternal ? '_blank' : undefined}
              rel={isExternal ? 'noopener noreferrer' : undefined}
              onClick={e => {
                if (editable) e.preventDefault();
                else if (onNavigate && href.startsWith('/')) {
                  e.preventDefault();
                  onNavigate(href);
                }
              }}
              className="inline-flex items-center gap-1 text-xs font-bold hover:underline"
              style={{ color: roleColor }}
            >
              {label} {isExternal ? <ExternalLink size={11} /> : <ArrowRight size={12} />}
            </a>
          </div>
        );
      };

      const renderLancasterCard = (item: any, originalIdx: number, pointerSide: 'left' | 'right' | 'none') => {
        const hasDateStamp = Boolean(item?.day || item?.month);
        return (
          <article
            key={item?.id || originalIdx}
            className="relative border shadow-xs p-5 @site-sm/site:p-6"
            style={cardStyle}
          >
            {pointerSide === 'right' && (
              <span
                aria-hidden="true"
                className="hidden @site-md/site:block absolute top-6 -right-[8px] w-3.5 h-3.5 rotate-45 border-t border-r"
                style={{
                  background: cardStyle.background,
                  borderColor: cardStyle.borderColor,
                }}
              />
            )}
            {pointerSide === 'left' && (
              <span
                aria-hidden="true"
                className={`${
                  tlLayout === 'left_rail' ? 'block' : 'hidden @site-md/site:block'
                } absolute top-6 -left-[8px] w-3.5 h-3.5 rotate-45 border-b border-l`}
                style={{
                  background: cardStyle.background,
                  borderColor: cardStyle.borderColor,
                }}
              />
            )}
            <div className={hasDateStamp ? 'flex flex-col @site-sm/site:flex-row items-start gap-3 @site-sm/site:gap-5' : ''}>
              {hasDateStamp && (
                <div className="shrink-0 @site-sm/site:w-[56px] flex @site-sm/site:flex-col items-baseline @site-sm/site:items-start gap-2 @site-sm/site:gap-0.5 select-none">
                  {item?.day && (
                    <span
                      className="text-3xl @site-sm/site:text-[40px] font-light leading-none tracking-tight tabular-nums"
                      style={{ color: roleColor }}
                    >
                      {item.day}
                    </span>
                  )}
                  {item?.month && (
                    <span className="text-sm @site-sm/site:text-[18px] font-extrabold uppercase tracking-wide leading-tight">
                      {item.month}
                    </span>
                  )}
                </div>
              )}
              <div className="min-w-0 flex-1 w-full">
                {renderTimelineMedia(item, originalIdx, false)}
                <h3
                  className="font-bold text-lg @site-sm/site:text-xl leading-snug"
                  style={{ ...headingStyle, color: roleColor }}
                >
                  {item?.title || 'Milestone'}
                </h3>
                {item?.subtitle && (
                  <h4 className="font-bold text-sm leading-snug mt-1">
                    {item.subtitle}
                  </h4>
                )}
                {item?.description && (
                  <p
                    className="text-sm leading-relaxed mt-2 whitespace-pre-line"
                    style={{ color: cardMutedColor }}
                  >
                    {item.description}
                  </p>
                )}
                {renderTimelineLink(item)}
              </div>
            </div>
          </article>
        );
      };

      const renderYearBadge = (yearText: string, size: 'lg' | 'md' = 'lg') => {
        const isShort = yearText.length <= 5;
        const pxClass = size === 'lg' ? 'w-[72px] h-[72px]' : 'w-[58px] h-[58px]';
        return (
          <div
            className={`${pxClass} rounded-full flex items-center justify-center text-center font-extrabold select-none shrink-0 px-1.5`}
            style={{
              background: 'var(--site-primary)',
              color: 'var(--site-primary-fg, #ffffff)',
              boxShadow: '0 0 0 5px color-mix(in srgb, var(--site-primary) 18%, transparent), 0 6px 16px rgba(0,0,0,0.14)',
            }}
          >
            <span
              className={
                isShort
                  ? size === 'lg'
                    ? 'text-[22px] leading-none tracking-tight tabular-nums'
                    : 'text-[17px] leading-none tracking-tight tabular-nums'
                  : 'text-[11px] leading-tight uppercase tracking-wider'
              }
            >
              {yearText}
            </span>
          </div>
        );
      };

      if (items.length === 0) {
        return (
          <div>
            {timelineHeader}
            <div
              className="max-w-xl mx-auto p-8 border border-dashed text-center text-sm"
              style={{ borderColor: 'var(--site-border)', borderRadius: 'var(--site-radius-card)', color: 'var(--site-section-muted, var(--site-muted))' }}
            >
              Add milestones in the Inspector to build your church history timeline.
            </div>
          </div>
        );
      }

      // Layout 2: Alternating Editorial Milestones (individual card per entry with full-bleed top media)
      if (tlLayout === 'alternating_editorial') {
        const seenAnchors = new Set<string>();
        return (
          <div>
            {timelineHeader}
            {yearNavBar}
            <div className="relative py-4">
              <div
                aria-hidden="true"
                className="hidden @site-md/site:block absolute top-0 bottom-0 left-1/2 -translate-x-1/2 w-[3px] rounded-full"
                style={{ background: 'color-mix(in srgb, var(--site-primary) 40%, transparent)' }}
              />
              <div className="space-y-8 @site-md/site:space-y-10">
                {orderedEntries.map(({ item, originalIndex }, idx) => {
                  const isRight = idx % 2 === 1;
                  const yLabel = String(item?.year || '').trim() || 'Milestone';
                  const yGroup = yearGroups.find(g => g.year.toLowerCase() === yLabel.toLowerCase());
                  const anchorId =
                    yGroup && !seenAnchors.has(yGroup.anchorSlug)
                      ? (seenAnchors.add(yGroup.anchorSlug), `tl-${safeBlockId}-${yGroup.anchorSlug}`)
                      : undefined;
                  const dateLabel = [item?.month, item?.day].filter(Boolean).join(' ');
                  const cardEl = (
                    <article
                      className="border overflow-hidden shadow-sm flex flex-col"
                      style={cardStyle}
                    >
                      {renderTimelineMedia(item, originalIndex, true)}
                      <div className="p-6">
                        <div className="flex items-center gap-2 flex-wrap mb-2">
                          <span
                            className="inline-block px-2.5 py-0.5 rounded-full text-xs font-extrabold tracking-wide tabular-nums"
                            style={{ background: 'var(--site-primary)', color: 'var(--site-primary-fg, #ffffff)' }}
                          >
                            {yLabel}
                          </span>
                          {dateLabel && (
                            <span
                              className="text-xs font-bold uppercase tracking-wider"
                              style={{ color: roleColor }}
                            >
                              {dateLabel}
                            </span>
                          )}
                        </div>
                        <h3 className="font-bold text-xl leading-snug" style={headingStyle}>
                          {item?.title || 'Milestone'}
                        </h3>
                        {item?.subtitle && (
                          <h4 className="font-bold text-sm mt-1" style={{ color: roleColor }}>
                            {item.subtitle}
                          </h4>
                        )}
                        {item?.description && (
                          <p
                            className="text-sm leading-relaxed mt-2.5 whitespace-pre-line"
                            style={{ color: cardMutedColor }}
                          >
                            {item.description}
                          </p>
                        )}
                        {renderTimelineLink(item)}
                      </div>
                    </article>
                  );
                  return (
                    <div
                      key={item?.id || originalIndex}
                      id={anchorId}
                      className="relative grid grid-cols-1 @site-md/site:grid-cols-2 @site-md/site:gap-x-16 items-start"
                    >
                      <span
                        aria-hidden="true"
                        className="hidden @site-md/site:block absolute left-1/2 -translate-x-1/2 top-7 w-4 h-4 rounded-full z-10"
                        style={{
                          background: 'var(--site-primary)',
                          boxShadow: '0 0 0 5px color-mix(in srgb, var(--site-primary) 20%, transparent)',
                        }}
                      />
                      {isRight ? (
                        <>
                          <div className="hidden @site-md/site:block" />
                          <div>{cardEl}</div>
                        </>
                      ) : (
                        <>
                          <div>{cardEl}</div>
                          <div className="hidden @site-md/site:block" />
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        );
      }

      // Layout 3: Compact Left Rail (single-column vertical spine along the left)
      if (tlLayout === 'left_rail') {
        return (
          <div>
            {timelineHeader}
            {yearNavBar}
            <div className="relative max-w-4xl py-2">
              <div
                aria-hidden="true"
                className="absolute top-0 bottom-0 left-[28px] w-[3px] rounded-full"
                style={{ background: 'var(--site-primary)' }}
              />
              <div className="space-y-10">
                {yearGroups.map(group => (
                  <div
                    key={group.anchorSlug}
                    id={`tl-${safeBlockId}-${group.anchorSlug}`}
                    className="relative flex items-start gap-5 @site-sm/site:gap-7"
                  >
                    <div className="relative z-10 pt-1">{renderYearBadge(group.year, 'md')}</div>
                    <div className="flex-1 min-w-0 space-y-5">
                      {group.entries.map(({ item, originalIndex }) =>
                        renderLancasterCard(item, originalIndex, 'left')
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        );
      }

      // Layout 1 (Default): Classic Year Spine (Lancaster Baptist style — center spine + 72px year circles + date-stamped cards)
      let singleYearCursor = 0;
      return (
        <div>
          {timelineHeader}
          {yearNavBar}
          <div className="relative py-6">
            <div
              aria-hidden="true"
              className="absolute top-0 bottom-0 left-1/2 -translate-x-1/2 w-[3px] rounded-full"
              style={{ background: 'var(--site-primary)' }}
            />
            <div className="space-y-12 @site-md/site:space-y-16">
              {yearGroups.map(group => {
                const isSingle = group.entries.length === 1;
                const singleOnRight = isSingle && alternateSingleYears && singleYearCursor % 2 === 1;
                if (isSingle) singleYearCursor += 1;
                return (
                  <div
                    key={group.anchorSlug}
                    id={`tl-${safeBlockId}-${group.anchorSlug}`}
                    className="relative"
                  >
                    <div className="relative z-20 flex justify-center mb-5 @site-md/site:mb-0 @site-md/site:absolute @site-md/site:top-1 @site-md/site:left-1/2 @site-md/site:-translate-x-1/2">
                      {renderYearBadge(group.year, 'lg')}
                    </div>
                    <div className="relative z-10 grid grid-cols-1 @site-md/site:grid-cols-2 @site-md/site:gap-x-28 gap-y-6 items-start">
                      {isSingle ? (
                        singleOnRight ? (
                          <>
                            <div className="hidden @site-md/site:block" />
                            <div>
                              {renderLancasterCard(group.entries[0].item, group.entries[0].originalIndex, 'left')}
                            </div>
                          </>
                        ) : (
                          <>
                            <div>
                              {renderLancasterCard(group.entries[0].item, group.entries[0].originalIndex, 'right')}
                            </div>
                            <div className="hidden @site-md/site:block" />
                          </>
                        )
                      ) : (
                        group.entries.map(({ item, originalIndex }, idxInYear) => (
                          <div key={item?.id || originalIndex}>
                            {renderLancasterCard(item, originalIndex, idxInYear % 2 === 0 ? 'right' : 'left')}
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      );
    }

    case 'social_links': {
      const socialLayout: string =
        block.data?.layout === 'pill_bar' ||
        block.data?.layout === 'icon_circles' ||
        block.data?.layout === 'split_spotlight' ||
        block.data?.layout === 'brand_tiles' ||
        block.data?.layout === 'compact_banner'
          ? block.data.layout
          : 'icon_cards';
      const colsPref: string =
        block.data?.columns === '2' || block.data?.columns === '3' || block.data?.columns === '4'
          ? block.data.columns
          : 'auto';
      const align: string =
        block.data?.align === 'left' || block.data?.align === 'right' ? block.data.align : 'center';
      const size: string =
        block.data?.size === 'sm' || block.data?.size === 'lg' ? block.data.size : 'md';
      const useBrandColors = block.data?.useBrandColors !== false;
      const showLabels = block.data?.showLabels !== false;
      const showHandles = block.data?.showHandles !== false;

      const resolvedLinks = resolveSocialLinksBlockItems(block.data, churchInfo);
      const isPlaceholder = resolvedLinks.length === 0;
      const links = isPlaceholder
        ? editable
          ? SOCIAL_PLATFORM_CATALOG.slice(0, 4).map(m => ({
              id: `demo_${m.key}`,
              platform: m.key,
              label: m.label,
              shortLabel: m.shortLabel,
              url: '#',
              handle: '@yourchurch',
              subtitle: m.defaultSubtitle,
              brandColor: m.brandColor,
              brandGradient: m.brandGradient,
            }))
          : []
        : resolvedLinks;

      if (links.length === 0) return null;

      const alignTextCls =
        align === 'left'
          ? 'text-left'
          : align === 'right'
          ? 'text-right ml-auto'
          : 'text-center mx-auto';
      const alignFlexCls =
        align === 'left'
          ? 'justify-start'
          : align === 'right'
          ? 'justify-end'
          : 'justify-center';

      const getSocialColsClass = (count: number) => {
        if (colsPref === '2') return 'grid grid-cols-1 @site-sm/site:grid-cols-2 gap-4';
        if (colsPref === '3') return 'grid grid-cols-1 @site-sm/site:grid-cols-2 @site-lg/site:grid-cols-3 gap-4';
        if (colsPref === '4') return 'grid grid-cols-1 @site-sm/site:grid-cols-2 @site-lg/site:grid-cols-4 gap-4';
        if (count <= 1) return 'grid grid-cols-1 max-w-md mx-auto gap-4';
        if (count === 2) return 'grid grid-cols-1 @site-sm/site:grid-cols-2 max-w-3xl mx-auto gap-4';
        if (count === 4) return 'grid grid-cols-1 @site-sm/site:grid-cols-2 @site-lg/site:grid-cols-4 gap-4';
        return 'grid grid-cols-1 @site-sm/site:grid-cols-2 @site-lg/site:grid-cols-3 gap-4';
      };

      const socialHeader = (
        <div className={`max-w-2xl mb-8 ${alignTextCls}`}>
          <EditableText
            editable={editable}
            value={block.eyebrow}
            placeholder="STAY CONNECTED"
            as="p"
            className="text-xs font-bold uppercase tracking-[0.16em] mb-2"
            style={{ color: 'var(--site-section-eyebrow, var(--site-primary))' }}
            onCommit={v => onInlineTextChange?.(block.id, 'eyebrow', v)}
          />
          <EditableText
            editable={editable}
            value={block.heading}
            placeholder="Follow Us Online"
            as="h2"
            className="text-3xl @site-sm/site:text-4xl font-bold"
            style={{ ...headingStyle, color: 'var(--site-section-fg, inherit)' }}
            onCommit={v => onInlineTextChange?.(block.id, 'heading', v)}
          />
          {(editable || block.subheading) && (
            <EditableText
              editable={editable}
              value={block.subheading}
              placeholder="Watch sermons, see Sunday moments, and stay up to date all week long."
              as="p"
              className="text-sm @site-sm/site:text-base mt-2 leading-relaxed"
              style={{ color: 'var(--site-section-muted, var(--site-muted))' }}
              onCommit={v => onInlineTextChange?.(block.id, 'subheading', v)}
            />
          )}
        </div>
      );

      const placeholderHint =
        isPlaceholder && editable ? (
          <p
            className="text-[11px] font-medium text-center mt-5 opacity-75"
            style={{ color: 'var(--site-section-muted, var(--site-muted))' }}
          >
            Preview sample — add your church’s real URLs in <strong>Info → Social Media Links</strong> (or add custom links in the Inspector).
          </p>
        ) : null;

      // 2. Follow Pills Bar
      if (socialLayout === 'pill_bar') {
        const padCls =
          size === 'sm' ? 'px-3.5 py-2 text-xs' : size === 'lg' ? 'px-5 py-3 text-base' : 'px-4 py-2.5 text-sm';
        const iconPx = size === 'sm' ? 14 : size === 'lg' ? 18 : 16;
        return (
          <div>
            {socialHeader}
            <div className={`flex flex-wrap items-center gap-3 ${alignFlexCls} ${isPlaceholder ? 'opacity-70' : ''}`}>
              {links.map(item => (
                <a
                  key={item.id}
                  href={item.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={e => {
                    if (editable || isPlaceholder) e.preventDefault();
                  }}
                  className={`inline-flex items-center gap-2.5 rounded-full border font-bold shadow-xs transition hover:-translate-y-0.5 hover:shadow-md ${padCls}`}
                  style={{
                    background: 'var(--site-surface)',
                    borderColor: 'var(--site-border)',
                    color: 'var(--site-text)',
                  }}
                >
                  <span
                    className="w-7 h-7 rounded-full inline-flex items-center justify-center text-white shrink-0"
                    style={{
                      background: useBrandColors ? item.brandGradient : 'var(--site-primary)',
                    }}
                  >
                    <SocialBrandIcon platform={item.platform} size={iconPx} />
                  </span>
                  {showLabels && <span>{item.label}</span>}
                  {showHandles && item.handle && (
                    <span className="text-xs font-normal opacity-65 hidden @site-sm/site:inline">
                      {item.handle}
                    </span>
                  )}
                </a>
              ))}
            </div>
            {placeholderHint}
          </div>
        );
      }

      // 3. Minimal Icon Strip
      if (socialLayout === 'icon_circles') {
        const circlePx = size === 'sm' ? 46 : size === 'lg' ? 64 : 54;
        const iconPx = size === 'sm' ? 18 : size === 'lg' ? 26 : 22;
        return (
          <div>
            {socialHeader}
            <div className={`flex flex-wrap items-start gap-5 @site-sm/site:gap-6 ${alignFlexCls} ${isPlaceholder ? 'opacity-70' : ''}`}>
              {links.map(item => (
                <a
                  key={item.id}
                  href={item.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={item.label}
                  onClick={e => {
                    if (editable || isPlaceholder) e.preventDefault();
                  }}
                  className="group inline-flex flex-col items-center gap-2 text-center"
                >
                  <span
                    className="rounded-full inline-flex items-center justify-center shadow-sm transition group-hover:-translate-y-1 group-hover:shadow-md"
                    style={{
                      width: `${circlePx}px`,
                      height: `${circlePx}px`,
                      ...(useBrandColors
                        ? { background: item.brandGradient, color: '#ffffff' }
                        : {
                            background: 'var(--site-surface)',
                            border: '1px solid var(--site-border)',
                            color: isDarkCardSurface ? 'var(--site-accent)' : 'var(--site-primary)',
                          }),
                    }}
                  >
                    <SocialBrandIcon platform={item.platform} size={iconPx} />
                  </span>
                  {showLabels && (
                    <span
                      className="text-xs font-bold"
                      style={{ color: 'var(--site-section-fg, inherit)' }}
                    >
                      {item.shortLabel}
                    </span>
                  )}
                </a>
              ))}
            </div>
            {placeholderHint}
          </div>
        );
      }

      // 4. Connect Spotlight (2-column editorial split)
      if (socialLayout === 'split_spotlight') {
        return (
          <div>
            <div className="grid grid-cols-1 @site-md/site:grid-cols-12 gap-8 items-center">
              <div className="@site-md/site:col-span-5">
                <EditableText
                  editable={editable}
                  value={block.eyebrow}
                  placeholder="STAY CONNECTED"
                  as="p"
                  className="text-xs font-bold uppercase tracking-[0.16em] mb-2"
                  style={{ color: 'var(--site-section-eyebrow, var(--site-primary))' }}
                  onCommit={v => onInlineTextChange?.(block.id, 'eyebrow', v)}
                />
                <EditableText
                  editable={editable}
                  value={block.heading}
                  placeholder="Follow Us Online"
                  as="h2"
                  className="text-3xl @site-sm/site:text-4xl font-bold leading-tight"
                  style={{ ...headingStyle, color: 'var(--site-section-fg, inherit)' }}
                  onCommit={v => onInlineTextChange?.(block.id, 'heading', v)}
                />
                {(editable || block.subheading) && (
                  <EditableText
                    editable={editable}
                    value={block.subheading}
                    placeholder="Watch sermons, see Sunday moments, and stay up to date all week long."
                    as="p"
                    className="text-sm @site-sm/site:text-base mt-3 leading-relaxed"
                    style={{ color: 'var(--site-section-muted, var(--site-muted))' }}
                    onCommit={v => onInlineTextChange?.(block.id, 'subheading', v)}
                  />
                )}
              </div>
              <div
                className={`@site-md/site:col-span-7 grid grid-cols-1 @site-sm/site:grid-cols-2 gap-3.5 ${
                  isPlaceholder ? 'opacity-70' : ''
                }`}
              >
                {links.map(item => (
                  <a
                    key={item.id}
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={e => {
                      if (editable || isPlaceholder) e.preventDefault();
                    }}
                    className="group p-4 border shadow-xs flex items-center gap-3.5 transition hover:-translate-y-0.5 hover:shadow-md"
                    style={cardStyle}
                  >
                    <span
                      className="w-11 h-11 rounded-xl inline-flex items-center justify-center text-white shrink-0 shadow-xs"
                      style={{
                        background: useBrandColors ? item.brandGradient : 'var(--site-primary)',
                      }}
                    >
                      <SocialBrandIcon platform={item.platform} size={20} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="font-bold text-sm leading-tight truncate">{item.label}</div>
                      {showHandles && (
                        <div className="text-xs truncate mt-0.5" style={{ color: cardMutedColor }}>
                          {item.handle || item.subtitle}
                        </div>
                      )}
                    </div>
                    <ExternalLink size={14} className="opacity-45 group-hover:opacity-100 shrink-0 transition" />
                  </a>
                ))}
              </div>
            </div>
            {placeholderHint}
          </div>
        );
      }

      // 5. Bold Brand Tiles (vibrant full-color platform cards)
      if (socialLayout === 'brand_tiles') {
        const iconPx = size === 'sm' ? 22 : size === 'lg' ? 30 : 26;
        return (
          <div>
            {socialHeader}
            <div className={`${getSocialColsClass(links.length)} ${isPlaceholder ? 'opacity-70' : ''}`}>
              {links.map(item => (
                <a
                  key={item.id}
                  href={item.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={e => {
                    if (editable || isPlaceholder) e.preventDefault();
                  }}
                  className="group p-6 text-white shadow-sm flex flex-col justify-between gap-5 transition hover:-translate-y-1 hover:shadow-lg"
                  style={{
                    background: useBrandColors ? item.brandGradient : 'var(--site-primary)',
                    borderRadius: 'var(--site-radius-card)',
                  }}
                >
                  <div className="flex items-center justify-between gap-3">
                    <span className="w-12 h-12 rounded-2xl bg-white/18 backdrop-blur-xs inline-flex items-center justify-center">
                      <SocialBrandIcon platform={item.platform} size={iconPx} />
                    </span>
                    <span className="w-8 h-8 rounded-full bg-white/15 inline-flex items-center justify-center group-hover:bg-white/25 transition">
                      <ExternalLink size={14} />
                    </span>
                  </div>
                  <div>
                    {showLabels && (
                      <div className="font-bold text-lg leading-snug" style={headingStyle}>
                        {item.label}
                      </div>
                    )}
                    {showHandles && (
                      <div className="text-xs text-white/80 mt-1 truncate">
                        {item.handle || item.subtitle}
                      </div>
                    )}
                  </div>
                </a>
              ))}
            </div>
            {placeholderHint}
          </div>
        );
      }

      // 6. Compact Follow Banner (high-contrast horizontal strip)
      if (socialLayout === 'compact_banner') {
        const isSectionAccent = block.variant === 'accent';
        const bannerBg = isSectionAccent ? 'var(--site-footer-bg, #0f172a)' : 'var(--site-primary)';
        const bannerFg = isSectionAccent ? 'var(--site-footer-fg, #ffffff)' : 'var(--site-primary-fg, #ffffff)';
        return (
          <div>
            <div
              className={`p-7 @site-sm/site:p-9 shadow-md flex flex-col @site-md/site:flex-row items-center justify-between gap-6 ${
                isPlaceholder ? 'opacity-80' : ''
              }`}
              style={{
                background: bannerBg,
                color: bannerFg,
                borderRadius: 'var(--site-radius-card)',
              }}
            >
              <div className="text-center @site-md/site:text-left max-w-xl">
                <EditableText
                  editable={editable}
                  value={block.eyebrow}
                  placeholder="STAY CONNECTED"
                  as="p"
                  className="text-[11px] font-bold uppercase tracking-[0.16em] opacity-80 mb-1.5"
                  onCommit={v => onInlineTextChange?.(block.id, 'eyebrow', v)}
                />
                <EditableText
                  editable={editable}
                  value={block.heading}
                  placeholder="Follow Us Online"
                  as="h2"
                  className="text-2xl @site-sm/site:text-3xl font-bold leading-tight"
                  style={headingStyle}
                  onCommit={v => onInlineTextChange?.(block.id, 'heading', v)}
                />
                {(editable || block.subheading) && (
                  <EditableText
                    editable={editable}
                    value={block.subheading}
                    placeholder="Watch sermons, see Sunday moments, and stay up to date all week long."
                    as="p"
                    className="text-sm opacity-85 mt-1.5"
                    onCommit={v => onInlineTextChange?.(block.id, 'subheading', v)}
                  />
                )}
              </div>
              <div className="flex flex-wrap items-center justify-center @site-md/site:justify-end gap-2.5">
                {links.map(item => (
                  <a
                    key={item.id}
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={item.label}
                    onClick={e => {
                      if (editable || isPlaceholder) e.preventDefault();
                    }}
                    className={`inline-flex items-center justify-center gap-2 font-bold text-xs transition hover:scale-105 ${
                      showLabels ? 'px-4 py-2.5 rounded-full' : 'w-11 h-11 rounded-full'
                    }`}
                    style={
                      useBrandColors
                        ? { background: item.brandGradient, color: '#ffffff' }
                        : { background: 'rgba(255,255,255,0.16)', color: bannerFg }
                    }
                  >
                    <SocialBrandIcon platform={item.platform} size={17} />
                    {showLabels && <span>{item.shortLabel}</span>}
                  </a>
                ))}
              </div>
            </div>
            {placeholderHint}
          </div>
        );
      }

      // 1. Default: Social Cards Grid (`icon_cards`)
      const iconBoxPx = size === 'sm' ? 40 : size === 'lg' ? 52 : 46;
      const iconPx = size === 'sm' ? 18 : size === 'lg' ? 24 : 21;
      return (
        <div>
          {socialHeader}
          <div className={`${getSocialColsClass(links.length)} ${isPlaceholder ? 'opacity-70' : ''}`}>
            {links.map(item => (
              <a
                key={item.id}
                href={item.url}
                target="_blank"
                rel="noopener noreferrer"
                onClick={e => {
                  if (editable || isPlaceholder) e.preventDefault();
                }}
                className="group p-5 border shadow-xs flex items-center gap-4 transition hover:-translate-y-0.5 hover:shadow-md"
                style={cardStyle}
              >
                <span
                  className="rounded-xl inline-flex items-center justify-center text-white shrink-0 shadow-xs"
                  style={{
                    width: `${iconBoxPx}px`,
                    height: `${iconBoxPx}px`,
                    background: useBrandColors ? item.brandGradient : 'var(--site-primary)',
                  }}
                >
                  <SocialBrandIcon platform={item.platform} size={iconPx} />
                </span>
                <div className="min-w-0 flex-1">
                  {showLabels && (
                    <div className="font-bold text-base leading-snug truncate" style={headingStyle}>
                      {item.label}
                    </div>
                  )}
                  {showHandles && (
                    <div className="text-xs truncate mt-0.5" style={{ color: cardMutedColor }}>
                      {item.handle || item.subtitle}
                    </div>
                  )}
                </div>
                <ArrowRight
                  size={16}
                  className="opacity-40 group-hover:opacity-100 group-hover:translate-x-0.5 shrink-0 transition"
                />
              </a>
            ))}
          </div>
          {placeholderHint}
        </div>
      );
    }

    case 'beliefs_accordion': {
      const items: any[] = Array.isArray(block.data?.items) ? block.data.items : [];
      return (
        <div className="max-w-4xl mx-auto">
          <div className="mb-8">
            <EditableText editable={editable} value={block.eyebrow} placeholder="WHAT WE BELIEVE" as="p" className="text-xs font-bold uppercase tracking-[0.16em] mb-2" style={{ color: 'var(--site-section-eyebrow, var(--site-primary))' }} onCommit={v => onInlineTextChange?.(block.id, 'eyebrow', v)} />
            <EditableText editable={editable} value={block.heading} placeholder="Our Core Beliefs" as="h2" className="text-3xl @site-sm/site:text-4xl font-bold" style={{ ...headingStyle, color: 'var(--site-section-fg, inherit)' }} onCommit={v => onInlineTextChange?.(block.id, 'heading', v)} />
          </div>
          <div className="space-y-3">
            {items.map((b, idx) => (
              <details key={b.id || idx} open={idx < 2} className="group border overflow-hidden" style={cardStyle}>
                <summary className="px-6 py-4 font-bold text-base cursor-pointer list-none flex items-center justify-between gap-4 select-none">
                  <span>{b.title}</span>
                  <ChevronDown size={18} className="shrink-0 opacity-60 transition-transform group-open:rotate-180" />
                </summary>
                <div className="px-6 pb-5 pt-1 text-sm leading-relaxed border-t" style={{ borderColor: 'var(--site-border)', color: cardMutedColor }}>
                  <p className="whitespace-pre-line">{b.body}</p>
                  {b.scripture && <p className="mt-2.5 text-xs font-semibold" style={{ color: isDarkCardSurface ? 'var(--site-accent)' : 'var(--site-primary)' }}>{b.scripture}</p>}
                </div>
              </details>
            ))}
          </div>
        </div>
      );
    }

    case 'photo_cards': {
      const layout = String(block.data?.layout || 'bento_mosaic');
      const columnsPref = String(block.data?.columns || '3');
      const rawItems: any[] = Array.isArray(block.data?.items) ? block.data.items : [];
      const mappedItems: UnifiedCardItem[] = rawItems.map((it, idx) => ({
        id: it.id || `pc_${idx}`,
        title: it.title || '',
        eyebrow: it.eyebrow,
        subtitle: it.subtitle,
        description: it.description,
        imageUrl: it.imageUrl,
        imageFocus: it.imageFocus,
        ctaLabel: it.ctaLabel,
        ctaHref: it.ctaHref,
        openInNewTab: Boolean(it.openInNewTab),
        accentColor: it.accentColor,
        icon: it.icon,
        cardStyle: it.cardStyle,
      }));

      const sectionHeader = (
        <div
          className={`flex flex-col @site-sm/site:flex-row @site-sm/site:items-end justify-between gap-4 ${
            layout === 'numbered_split' ? 'mb-2' : 'mb-8'
          }`}
        >
          <div className="max-w-2xl">
            <EditableText
              editable={editable}
              value={block.eyebrow}
              placeholder="EXPLORE"
              as="p"
              className="text-xs font-bold uppercase tracking-[0.16em] mb-2"
              style={{ color: 'var(--site-section-eyebrow, var(--site-primary))' }}
              onCommit={v => onInlineTextChange?.(block.id, 'eyebrow', v)}
            />
            <EditableText
              editable={editable}
              value={block.heading}
              placeholder="Take Your Next Step"
              as="h2"
              className="text-3xl @site-sm/site:text-4xl font-bold leading-tight"
              style={{ ...headingStyle, color: 'var(--site-section-fg, inherit)' }}
              onCommit={v => onInlineTextChange?.(block.id, 'heading', v)}
            />
            {(block.subheading || editable) && (
              <EditableText
                editable={editable}
                value={block.subheading}
                placeholder="Add a short description..."
                as="p"
                className="text-base mt-2 leading-relaxed"
                style={{ color: 'var(--site-section-muted, var(--site-muted))' }}
                onCommit={v => onInlineTextChange?.(block.id, 'subheading', v)}
              />
            )}
          </div>
          {block.data?.viewAllHref && layout !== 'numbered_split' && (
            <a
              href={block.data.viewAllHref}
              onClick={e => handleLinkClick(e, block.data.viewAllHref)}
              className="inline-flex items-center gap-1.5 text-sm font-semibold shrink-0"
              style={{ color: 'var(--site-section-eyebrow, var(--site-primary))' }}
            >
              {block.data.viewAllLabel || 'View all'} <ArrowRight size={15} />
            </a>
          )}
        </div>
      );

      if (mappedItems.length === 0) {
        return (
          <div>
            {sectionHeader}
            {editable && (
              <div
                className="p-8 rounded-2xl border-2 border-dashed text-center text-sm"
                style={{
                  borderColor: 'var(--site-border)',
                  color: 'var(--site-section-muted, var(--site-muted))',
                }}
              >
                No cards yet. Select this section and click <strong>Add Card</strong> in the right-hand inspector.
              </div>
            )}
          </div>
        );
      }

      if (layout === 'numbered_split') {
        return (
          <NumberedPhotoStepsView
            header={sectionHeader}
            items={mappedItems}
            featureImageUrl={block.data?.featureImageUrl}
            featureImageFocus={block.data?.featureImageFocus}
            reverseColumns={Boolean(block.data?.reverseColumns)}
            primaryCta={block.data?.primaryCta}
            editable={editable}
            headingStyle={headingStyle}
            primaryBtnStyle={primaryBtn}
            mutedColor={cardMutedColor}
            repositioningKey={repositioningKey}
            setRepositioningKey={setRepositioningKey}
            onNavigate={handleLinkClick}
            onRequestItemPhoto={
              onRequestImagePicker
                ? idx => onRequestImagePicker(block.id, `items.${idx}.imageUrl`)
                : undefined
            }
            onUpdateItemFocus={
              onUpdateImageFocus
                ? (idx, next) =>
                    onUpdateImageFocus(
                      block.id,
                      { kind: 'item', key: rawItems[idx]?.imageUrl || String(idx), index: idx },
                      next
                    )
                : undefined
            }
            onRequestFeaturePhoto={
              onRequestImagePicker
                ? () => onRequestImagePicker(block.id, 'featureImageUrl')
                : undefined
            }
            onUpdateFeatureFocus={
              onUpdateBlockData
                ? next => onUpdateBlockData(block.id, { featureImageFocus: next })
                : undefined
            }
          />
        );
      }

      if (layout === 'portrait_overlay') {
        return (
          <div>
            {sectionHeader}
            <PortraitTilesView
              items={mappedItems}
              columnsPref={columnsPref}
              showBannerTile={Boolean(block.data?.showBannerTile)}
              bannerTitle={block.data?.bannerTitle}
              bannerSubtitle={block.data?.bannerSubtitle}
              bannerHref={block.data?.bannerHref || block.data?.viewAllHref}
              bannerImageUrl={block.data?.bannerImageUrl}
              bannerImageFocus={block.data?.bannerImageFocus}
              editable={editable}
              headingStyle={headingStyle}
              repositioningKey={repositioningKey}
              setRepositioningKey={setRepositioningKey}
              onNavigate={handleLinkClick}
              onRequestItemPhoto={
                onRequestImagePicker
                  ? idx => onRequestImagePicker(block.id, `items.${idx}.imageUrl`)
                  : undefined
              }
              onUpdateItemFocus={
                onUpdateImageFocus
                  ? (idx, next) =>
                      onUpdateImageFocus(
                        block.id,
                        { kind: 'item', key: rawItems[idx]?.imageUrl || String(idx), index: idx },
                        next
                      )
                  : undefined
              }
              onRequestBannerPhoto={
                onRequestImagePicker
                  ? () => onRequestImagePicker(block.id, 'bannerImageUrl')
                  : undefined
              }
              onUpdateBannerFocus={
                onUpdateBlockData
                  ? next => onUpdateBlockData(block.id, { bannerImageFocus: next })
                  : undefined
              }
            />
          </div>
        );
      }

      if (layout === 'flip_rail') {
        return (
          <div>
            {sectionHeader}
            <FlipCarouselView
              items={mappedItems}
              carouselLabel={block.heading || 'Featured cards'}
              editable={editable}
              headingStyle={headingStyle}
              repositioningKey={repositioningKey}
              setRepositioningKey={setRepositioningKey}
              onNavigate={handleLinkClick}
              onRequestItemPhoto={
                onRequestImagePicker
                  ? idx => onRequestImagePicker(block.id, `items.${idx}.imageUrl`)
                  : undefined
              }
              onUpdateItemFocus={
                onUpdateImageFocus
                  ? (idx, next) =>
                      onUpdateImageFocus(
                        block.id,
                        { kind: 'item', key: rawItems[idx]?.imageUrl || String(idx), index: idx },
                        next
                      )
                  : undefined
              }
            />
          </div>
        );
      }

      if (layout === 'photo_strip') {
        return (
          <div>
            {sectionHeader}
            <CommunityPhotoStripView
              items={mappedItems}
              stripLabel={block.heading || 'Community photos'}
              editable={editable}
              repositioningKey={repositioningKey}
              setRepositioningKey={setRepositioningKey}
              onNavigate={handleLinkClick}
              onRequestItemPhoto={
                onRequestImagePicker
                  ? idx => onRequestImagePicker(block.id, `items.${idx}.imageUrl`)
                  : undefined
              }
              onUpdateItemFocus={
                onUpdateImageFocus
                  ? (idx, next) =>
                      onUpdateImageFocus(
                        block.id,
                        { kind: 'item', key: rawItems[idx]?.imageUrl || String(idx), index: idx },
                        next
                      )
                  : undefined
              }
            />
          </div>
        );
      }

      return (
        <div>
          {sectionHeader}
          <BentoMosaicView
            items={mappedItems}
            editable={editable}
            headingStyle={headingStyle}
            cardStyle={cardStyle}
            cardMutedColor={cardMutedColor}
            repositioningKey={repositioningKey}
            setRepositioningKey={setRepositioningKey}
            onNavigate={handleLinkClick}
            onRequestItemPhoto={
              onRequestImagePicker
                ? idx => onRequestImagePicker(block.id, `items.${idx}.imageUrl`)
                : undefined
            }
            onUpdateItemFocus={
              onUpdateImageFocus
                ? (idx, next) =>
                    onUpdateImageFocus(
                      block.id,
                      { kind: 'item', key: rawItems[idx]?.imageUrl || String(idx), index: idx },
                      next
                    )
                : undefined
            }
          />
        </div>
      );
    }

    case 'next_steps': {
      const steps: any[] = Array.isArray(block.data?.steps) ? block.data.steps : [];
      const stepsLayout = String(block.data?.layout || 'cards');
      const isRowStyle = cv === 'hairline_editorial' || cv === 'swiss_rules';
      const canInlineEditStep = Boolean(editable && onUpdateBlockData);
      const commitStepField = (idx: number, field: 'title' | 'description', value: string) => {
        if (!onUpdateBlockData) return;
        const nextSteps = steps.map((item, i) => (i === idx ? { ...item, [field]: value } : item));
        onUpdateBlockData(block.id, { steps: nextSteps });
      };

      const stepsHeader = (
        <div className={stepsLayout === 'numbered_split' ? 'mb-2' : 'mb-8'}>
          <EditableText editable={editable} value={block.eyebrow} placeholder="GET INVOLVED" as="p" className="text-xs font-bold uppercase tracking-[0.16em] mb-2" style={{ color: 'var(--site-section-eyebrow, var(--site-primary))' }} onCommit={v => onInlineTextChange?.(block.id, 'eyebrow', v)} />
          <EditableText editable={editable} value={block.heading} placeholder="Find Your Next Step" as="h2" className="text-3xl @site-sm/site:text-4xl font-bold" style={{ ...headingStyle, color: 'var(--site-section-fg, inherit)' }} onCommit={v => onInlineTextChange?.(block.id, 'heading', v)} />
          {block.subheading && (
            <EditableText
              editable={editable}
              value={block.subheading}
              placeholder="Subheading..."
              as="p"
              className="mt-2 max-w-2xl text-sm @site-sm/site:text-base"
              style={{ color: 'var(--site-section-muted, var(--site-muted))' }}
              onCommit={v => onInlineTextChange?.(block.id, 'subheading', v)}
            />
          )}
        </div>
      );

      if (steps.length > 0 && (stepsLayout === 'bento_mosaic' || stepsLayout === 'numbered_split')) {
        const mappedSteps: UnifiedCardItem[] = steps.map((st, idx) => ({
          id: st.id || `st_${idx}`,
          title: st.title || '',
          subtitle: st.description || '',
          description: st.description || '',
          imageUrl: st.imageUrl,
          imageFocus: st.imageFocus,
          ctaLabel: st.ctaLabel,
          ctaHref: st.ctaHref,
          openInNewTab: Boolean(st.openInNewTab),
          accentColor: st.accentColor,
          cardStyle: st.cardStyle,
        }));

        const updateStepFocus = onUpdateBlockData
          ? (idx: number, nextFocus: SiteImageFocus) => {
              const nextSteps = steps.map((item, i) =>
                i === idx ? { ...item, imageFocus: nextFocus } : item
              );
              onUpdateBlockData(block.id, { steps: nextSteps });
            }
          : undefined;

        if (stepsLayout === 'numbered_split') {
          return (
            <NumberedPhotoStepsView
              header={stepsHeader}
              items={mappedSteps}
              featureImageUrl={block.data?.featureImageUrl}
              featureImageFocus={block.data?.featureImageFocus}
              reverseColumns={Boolean(block.data?.reverseColumns)}
              primaryCta={block.data?.primaryCta}
              editable={editable}
              headingStyle={headingStyle}
              primaryBtnStyle={primaryBtn}
              mutedColor={cardMutedColor}
              repositioningKey={repositioningKey}
              setRepositioningKey={setRepositioningKey}
              onNavigate={handleLinkClick}
              onRequestItemPhoto={
                onRequestImagePicker
                  ? idx => onRequestImagePicker(block.id, `steps.${idx}.imageUrl`)
                  : undefined
              }
              onUpdateItemFocus={updateStepFocus}
              onRequestFeaturePhoto={
                onRequestImagePicker
                  ? () => onRequestImagePicker(block.id, 'featureImageUrl')
                  : undefined
              }
              onUpdateFeatureFocus={
                onUpdateBlockData
                  ? next => onUpdateBlockData(block.id, { featureImageFocus: next })
                  : undefined
              }
            />
          );
        }

        return (
          <div>
            {stepsHeader}
            <BentoMosaicView
              items={mappedSteps}
              editable={editable}
              headingStyle={headingStyle}
              cardStyle={cardStyle}
              cardMutedColor={cardMutedColor}
              repositioningKey={repositioningKey}
              setRepositioningKey={setRepositioningKey}
              onNavigate={handleLinkClick}
              onRequestItemPhoto={
                onRequestImagePicker
                  ? idx => onRequestImagePicker(block.id, `steps.${idx}.imageUrl`)
                  : undefined
              }
              onUpdateItemFocus={updateStepFocus}
            />
          </div>
        );
      }

      const gridColsClass =
        steps.length === 1
          ? 'max-w-md'
          : steps.length === 2
          ? 'grid @site-md/site:grid-cols-2 gap-6'
          : steps.length === 4
          ? 'grid @site-md/site:grid-cols-2 @site-lg/site:grid-cols-4 gap-6'
          : 'grid @site-md/site:grid-cols-3 gap-6';
      return (
        <div>
          {stepsHeader}
          {steps.length === 0 ? (
            editable ? (
              <div
                className="p-8 rounded-2xl border-2 border-dashed text-center text-sm"
                style={{ borderColor: 'var(--site-border)', color: 'var(--site-section-muted, var(--site-muted))' }}
              >
                No steps yet. Click this section and use <strong>Add Step</strong> in the right-hand inspector to add steps.
              </div>
            ) : null
          ) : isRowStyle ? (
            <div className="divide-y border-t border-b" style={{ borderColor: 'var(--site-border)' }}>
              {steps.map((st, idx) => {
                const ctaLabel = typeof st.ctaLabel === 'string' ? st.ctaLabel.trim() : '';
                const openNewTab = Boolean(st.openInNewTab);
                return (
                  <div key={st.id || idx} className="py-6 grid @site-md/site:grid-cols-12 gap-4 items-center" style={{ borderColor: 'var(--site-border)' }}>
                    <div className="@site-md/site:col-span-4 flex items-baseline gap-3">
                      <span className="text-xs font-bold shrink-0" style={{ color: 'var(--site-primary)' }}>{st.stepNumber || `0${idx + 1}`}</span>
                      <EditableText
                        editable={canInlineEditStep}
                        value={st.title}
                        placeholder={`Step ${idx + 1} Title`}
                        as="h3"
                        className="text-2xl font-bold"
                        style={headingStyle}
                        onCommit={v => commitStepField(idx, 'title', v)}
                      />
                    </div>
                    <EditableText
                      editable={canInlineEditStep}
                      value={st.description}
                      placeholder="Describe this step..."
                      as="p"
                      className="@site-md/site:col-span-5 text-sm"
                      style={{ color: 'var(--site-muted)' }}
                      onCommit={v => commitStepField(idx, 'description', v)}
                    />
                    <div className="@site-md/site:col-span-3 @site-md/site:text-right">
                      {ctaLabel && (
                        <a
                          href={st.ctaHref || '/visit'}
                          target={openNewTab && !editable ? '_blank' : undefined}
                          rel={openNewTab && !editable ? 'noopener noreferrer' : undefined}
                          onClick={e => {
                            if (editable || !openNewTab) handleLinkClick(e, st.ctaHref || '/visit');
                          }}
                          className="inline-flex items-center gap-1.5 text-sm font-bold"
                          style={{ color: 'var(--site-primary)' }}
                        >
                          {ctaLabel} <ArrowRight size={15} />
                        </a>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className={gridColsClass}>
              {steps.map((st, idx) => {
                const ctaLabel = typeof st.ctaLabel === 'string' ? st.ctaLabel.trim() : '';
                const openNewTab = Boolean(st.openInNewTab);
                return (
                  <div key={st.id || idx} className="p-7 border flex flex-col shadow-sm" style={cardStyle}>
                    <span
                      className={`${isDarkCardSurface ? 'text-4xl font-extrabold mb-3' : 'text-xs font-bold uppercase tracking-widest mb-3'}`}
                      style={{ color: isDarkCardSurface ? 'var(--site-accent)' : 'var(--site-primary)', fontFamily: isDarkCardSurface ? 'var(--site-font-heading)' : undefined }}
                    >
                      {isDarkCardSurface ? (st.stepNumber || `0${idx + 1}`) : `Step ${st.stepNumber || `0${idx + 1}`}`}
                    </span>
                    <EditableText
                      editable={canInlineEditStep}
                      value={st.title}
                      placeholder={`Step ${idx + 1} Title`}
                      as="h3"
                      className="text-xl font-bold mb-2"
                      onCommit={v => commitStepField(idx, 'title', v)}
                    />
                    <EditableText
                      editable={canInlineEditStep}
                      value={st.description}
                      placeholder="Describe this step..."
                      as="p"
                      className="text-sm leading-relaxed mb-6 flex-1"
                      style={{ color: cardMutedColor }}
                      onCommit={v => commitStepField(idx, 'description', v)}
                    />
                    {ctaLabel && (
                      <a
                        href={st.ctaHref || '/visit'}
                        target={openNewTab && !editable ? '_blank' : undefined}
                        rel={openNewTab && !editable ? 'noopener noreferrer' : undefined}
                        onClick={e => {
                          if (editable || !openNewTab) handleLinkClick(e, st.ctaHref || '/visit');
                        }}
                        className="inline-flex items-center gap-1.5 text-sm font-bold"
                        style={{ color: isDarkCardSurface ? 'var(--site-accent)' : 'var(--site-primary)' }}
                      >
                        {ctaLabel} <ArrowRight size={15} />
                      </a>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      );
    }

    case 'cta_banner': {
      const bg = getBlockBackgroundConfig(block);
      const hasCardBg = Boolean(bg && bg.placement === 'card');
      const hasSectionBg = Boolean(bg && bg.placement === 'section');
      const isWarmAmberAccent = !hasCardBg && !hasSectionBg && block.variant === 'accent' && cv === 'warm_editorial';
      const useLightText = isWarmAmberAccent
        ? false
        : hasCardBg
        ? !bg!.isLightOverlay
        : hasSectionBg
        ? !bg!.isLightOverlay
        : block.variant === 'accent';

      return (
        <div
          className={`p-8 @site-sm/site:p-14 text-center relative overflow-hidden isolate ${
            hasSectionBg ? '' : 'border shadow-sm'
          }`}
          style={
            hasSectionBg
              ? { background: 'transparent', color: bg!.isLightOverlay ? '#0f172a' : '#ffffff' }
              : hasCardBg
              ? {
                  borderColor: 'transparent',
                  borderRadius: 'var(--site-radius-card)',
                  color: bg!.isLightOverlay ? '#0f172a' : '#ffffff',
                }
              : isWarmAmberAccent
              ? {
                  background: 'var(--site-accent)',
                  color: 'var(--site-accent-fg)',
                  borderColor: 'transparent',
                  borderRadius: 'var(--site-radius-card)',
                }
              : block.variant === 'accent'
              ? {
                  background: 'var(--site-primary)',
                  color: 'var(--site-primary-fg)',
                  borderColor: 'transparent',
                  borderRadius: 'var(--site-radius-card)',
                }
              : cardStyle
          }
        >
          {hasCardBg && bg && <BlockBackgroundLayers bg={bg} />}
          {editable && onRequestImagePicker && (
            <button
              type="button"
              onClick={e => {
                e.stopPropagation();
                onRequestImagePicker(block.id, 'backgroundImageUrl');
              }}
              className="absolute top-3.5 right-3.5 z-20 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-black/65 hover:bg-black/85 text-white text-xs font-semibold backdrop-blur-xs opacity-0 group-hover:opacity-100 focus:opacity-100 transition"
            >
              <ImageIcon size={13} /> {bg ? 'Change Photo' : 'Background Photo'}
            </button>
          )}
          <div className="relative z-10">
            <EditableText editable={editable} value={block.eyebrow} placeholder="TAKE ACTION" as="p" className="text-xs font-bold uppercase tracking-[0.16em] opacity-85 mb-2" onCommit={v => onInlineTextChange?.(block.id, 'eyebrow', v)} />
            <EditableText editable={editable} value={block.heading} placeholder="Ready to Connect?" as="h2" className="text-3xl @site-sm/site:text-4xl font-bold mb-3" style={headingStyle} onCommit={v => onInlineTextChange?.(block.id, 'heading', v)} />
            <EditableText editable={editable} value={block.subheading} placeholder="Subheading message..." as="p" className="max-w-xl mx-auto text-base opacity-90 mb-6" onCommit={v => onInlineTextChange?.(block.id, 'subheading', v)} />
            {block.data?.primaryCta?.label && (
              <a
                href={block.data.primaryCta.href || '/contact'}
                onClick={e => handleLinkClick(e, block.data.primaryCta.href)}
                className="inline-flex items-center gap-2 px-7 py-3 text-sm font-bold shadow hover:opacity-90 transition"
                style={
                  useLightText
                    ? { background: '#ffffff', color: '#0f172a', borderRadius: 'var(--site-radius-btn)' }
                    : primaryBtn
                }
              >
                {block.data.primaryCta.label} <ArrowRight size={15} />
              </a>
            )}
          </div>
        </div>
      );
    }

    case 'button_links': {
      const cfg = normalizeButtonLinksBlockData(block.data);
      const sectionBg = getBlockBackgroundConfig(block);
      const hasSectionBg = Boolean(sectionBg && sectionBg.placement === 'section');
      const isDarkSurface = Boolean(
        (hasSectionBg && !sectionBg!.isLightOverlay) ||
          block.variant === 'dark' ||
          (!hasSectionBg && block.variant === 'accent')
      );

      const widthCls =
        cfg.containerWidth === 'wide'
          ? 'max-w-5xl mx-auto'
          : cfg.containerWidth === 'medium'
          ? 'max-w-2xl mx-auto'
          : 'max-w-md mx-auto';
      const textAlignCls =
        cfg.align === 'left'
          ? 'text-left'
          : cfg.align === 'right'
          ? 'text-right'
          : 'text-center';
      const inlineJustifyCls =
        cfg.align === 'left'
          ? 'justify-start'
          : cfg.align === 'right'
          ? 'justify-end'
          : 'justify-center';

      const visibleButtons = editable
        ? cfg.buttons
        : cfg.buttons.filter(b => b.label.trim().length > 0 && b.href.trim().length > 0);
      const hasHeaderText = Boolean(
        block.eyebrow?.trim() || block.heading?.trim() || block.subheading?.trim()
      );
      const hasBodyText = Boolean(cfg.body.trim());
      const hasAnyText = hasHeaderText || hasBodyText;

      const sizeCls =
        cfg.buttonSize === 'compact'
          ? 'min-h-[44px] px-4 py-2.5 text-sm'
          : cfg.buttonSize === 'large'
          ? 'min-h-[60px] px-5 py-4 text-base'
          : 'min-h-[52px] px-5 py-3 text-sm';

      const getButtonStyle = (styleKey: string): React.CSSProperties => {
        if (styleKey === 'link') {
          return {
            color: isDarkSurface ? '#ffffff' : 'var(--site-section-eyebrow, var(--site-primary))',
            background: 'transparent',
            borderColor: 'transparent',
          };
        }
        if (styleKey === 'outline') {
          return isDarkSurface
            ? {
                background: 'transparent',
                color: '#ffffff',
                border: '2px solid rgba(255,255,255,0.82)',
                borderRadius: 'var(--site-radius-btn)',
              }
            : {
                background: 'transparent',
                color: 'var(--site-primary)',
                border: '2px solid var(--site-primary)',
                borderRadius: 'var(--site-radius-btn)',
              };
        }
        if (styleKey === 'secondary') {
          return isDarkSurface
            ? {
                background: 'rgba(255,255,255,0.16)',
                color: '#ffffff',
                border: '1px solid rgba(255,255,255,0.24)',
                borderRadius: 'var(--site-radius-btn)',
              }
            : {
                background: 'var(--site-accent)',
                color: 'var(--site-accent-fg)',
                border: '1px solid transparent',
                borderRadius: 'var(--site-radius-btn)',
              };
        }
        if (styleKey === 'card') {
          return isDarkSurface
            ? {
                background: 'rgba(255,255,255,0.11)',
                color: '#ffffff',
                border: '1px solid rgba(255,255,255,0.24)',
                borderRadius: 'var(--site-radius-btn)',
              }
            : {
                background: 'var(--site-surface)',
                color: 'var(--site-text)',
                border: '1px solid var(--site-border)',
                borderRadius: 'var(--site-radius-btn)',
              };
        }
        return isDarkSurface
          ? {
              background: '#ffffff',
              color: '#0f172a',
              border: '1px solid transparent',
              borderRadius: 'var(--site-radius-btn)',
            }
          : {
              ...primaryBtn,
              border: '1px solid transparent',
            };
      };

      const renderTextGroup = () => {
        if (!hasAnyText) return null;
        return (
          <div className={`${textAlignCls} space-y-2`}>
            {block.eyebrow?.trim() && (
              <EditableText
                editable={editable}
                value={block.eyebrow}
                as="p"
                className="text-xs font-bold uppercase tracking-[0.16em]"
                style={{ color: 'var(--site-section-eyebrow, var(--site-primary))' }}
                onCommit={v => onInlineTextChange?.(block.id, 'eyebrow', v)}
              />
            )}
            {block.heading?.trim() && (
              <EditableText
                editable={editable}
                value={block.heading}
                as="h2"
                className="text-2xl @site-sm/site:text-3xl font-bold leading-tight"
                style={{
                  ...headingStyle,
                  color: 'var(--site-section-fg, inherit)',
                  textWrap: 'balance',
                }}
                onCommit={v => onInlineTextChange?.(block.id, 'heading', v)}
              />
            )}
            {block.subheading?.trim() && (
              <EditableText
                editable={editable}
                value={block.subheading}
                as="p"
                className="text-sm @site-sm/site:text-base leading-relaxed"
                style={{
                  color: 'var(--site-section-muted, var(--site-muted))',
                  textWrap: 'pretty',
                }}
                onCommit={v => onInlineTextChange?.(block.id, 'subheading', v)}
              />
            )}
            {hasBodyText &&
              (editable ? (
                <EditableText
                  editable={editable}
                  value={cfg.body}
                  as="p"
                  className="text-sm @site-sm/site:text-base leading-relaxed whitespace-pre-line break-words pt-1"
                  style={{
                    color: 'var(--site-section-muted, var(--site-muted))',
                    textWrap: 'pretty',
                  }}
                  onCommit={v => onInlineTextChange?.(block.id, 'body', v)}
                />
              ) : (
                <div
                  className="space-y-2.5 pt-1 text-sm @site-sm/site:text-base leading-relaxed break-words"
                  style={{
                    color: 'var(--site-section-muted, var(--site-muted))',
                    textWrap: 'pretty',
                  }}
                >
                  {cfg.body
                    .split(/\n{2,}/)
                    .map(p => p.trim())
                    .filter(Boolean)
                    .map((para, i) => (
                      <p key={i} className="whitespace-pre-line">
                        {para}
                      </p>
                    ))}
                </div>
              ))}
          </div>
        );
      };

      const renderButtonsGroup = () => {
        if (visibleButtons.length === 0) return null;
        const containerCls =
          cfg.layout === 'inline'
            ? `flex flex-wrap gap-2.5 ${inlineJustifyCls}`
            : cfg.layout === 'grid_2'
            ? 'grid grid-cols-2 gap-2.5'
            : 'grid grid-cols-1 gap-2.5';

        return (
          <div className={containerCls}>
            {visibleButtons.map((btn, idx) => {
              const styleKey = btn.style || 'primary';
              const isExternalHref = /^https?:\/\//i.test(btn.href || '');
              const openNewTab = Boolean(btn.openInNewTab);
              const displayLabel = btn.label.trim() || `Button ${idx + 1}`;
              const isInline = cfg.layout === 'inline';
              const isGrid = cfg.layout === 'grid_2';
              const isCardOrStackSplit =
                !isInline && !isGrid && (Boolean(btn.subtitle) || Boolean(btn.icon) || cfg.align === 'left');
              const justifyCls = isCardOrStackSplit
                ? 'justify-between text-left'
                : cfg.align === 'left'
                ? 'justify-start text-left'
                : cfg.align === 'right'
                ? 'justify-end text-right'
                : 'justify-center text-center';

              return (
                <a
                  key={btn.id || idx}
                  href={btn.href || '#'}
                  target={openNewTab ? '_blank' : undefined}
                  rel={openNewTab ? 'noopener noreferrer' : undefined}
                  onClick={e => {
                    if (editable) {
                      e.preventDefault();
                      return;
                    }
                    if (!btn.href) {
                      e.preventDefault();
                      return;
                    }
                    if (!openNewTab) {
                      handleLinkClick(e, btn.href);
                    }
                  }}
                  className={`${
                    isInline ? 'inline-flex' : 'flex w-full'
                  } items-center gap-3 font-bold transition hover:opacity-90 active:scale-[0.99] min-w-0 break-words ${
                    styleKey === 'card' ? 'shadow-xs' : styleKey === 'primary' ? 'shadow-xs' : ''
                  } ${sizeCls} ${justifyCls}`}
                  style={getButtonStyle(styleKey)}
                >
                  <span
                    className={`flex items-center gap-2.5 min-w-0 ${
                      isCardOrStackSplit ? 'flex-1' : ''
                    } ${isGrid && cfg.align === 'center' ? 'flex-col gap-1 text-center w-full' : ''}`}
                  >
                    {btn.icon && (
                      <span
                        aria-hidden="true"
                        className="shrink-0 text-lg leading-none select-none"
                      >
                        {btn.icon}
                      </span>
                    )}
                    <span className="min-w-0">
                      <span className="block leading-snug">{displayLabel}</span>
                      {btn.subtitle && (
                        <span className="block text-xs font-normal opacity-80 leading-snug mt-0.5">
                          {btn.subtitle}
                        </span>
                      )}
                    </span>
                  </span>
                  {cfg.showArrows && !isGrid && (
                    <span aria-hidden="true" className="shrink-0 opacity-75">
                      {openNewTab || isExternalHref ? (
                        <ExternalLink size={15} />
                      ) : (
                        <ArrowRight size={15} />
                      )}
                    </span>
                  )}
                </a>
              );
            })}
          </div>
        );
      };

      if (!hasAnyText && visibleButtons.length === 0) {
        if (!editable) return null;
        return (
          <div className={`${widthCls} p-6 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 text-center text-xs opacity-75`}>
            Add buttons or custom text in the right-hand inspector panel.
          </div>
        );
      }

      const textNode = renderTextGroup();
      const buttonsNode = renderButtonsGroup();

      return (
        <div className={`${widthCls} space-y-4`}>
          {cfg.textPosition === 'below' ? (
            <>
              {buttonsNode}
              {textNode}
            </>
          ) : (
            <>
              {textNode}
              {buttonsNode}
            </>
          )}
        </div>
      );
    }

    case 'rich_text':
    default: {
      return (
        <div className="max-w-3xl mx-auto">
          <EditableText editable={editable} value={block.heading} placeholder="Section Heading" as="h2" className="text-3xl font-bold mb-4" style={{ ...headingStyle, color: 'var(--site-section-fg, inherit)' }} onCommit={v => onInlineTextChange?.(block.id, 'heading', v)} />
          <div className="prose prose-slate max-w-none leading-relaxed" style={{ color: 'var(--site-section-muted, var(--site-muted))' }} dangerouslySetInnerHTML={{ __html: sanitizeHtml(block.data?.html || '') }} />
        </div>
      );
    }
  }
  };

  const bodyNode = renderBlockBody();
  const sectionCtaNode = renderSectionCta();
  if (!sectionCtaNode) return <>{bodyNode}</>;
  return (
    <>
      {bodyNode}
      {sectionCtaNode}
    </>
  );
};
