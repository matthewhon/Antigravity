/**
 * Renders every Content Block and Native Barnabas Tool Block in either
 * public read-only mode OR live click-to-edit WYSIWYG Studio mode.
 */
import React, { useEffect, useState } from 'react';
import {
  MapPin,
  Clock,
  Phone,
  ArrowRight,
  ChevronDown,
  Image as ImageIcon,
  ExternalLink,
} from 'lucide-react';
import { SITE_THEMES } from '../../constants/siteThemes';
import { sanitizeHtml } from '../../services/sanitizeHtml';
import type {
  SiteBlock,
  SiteChurchInfo,
  SiteSermon,
  SiteThemeId,
  SiteYoutubePlaylist,
  SiteYoutubeSettings,
} from '../../types/siteBuilder';
import {
  NativeEventsBlock,
  NativeFormBlock,
  NativeGivingBlock,
  NativeGroupsBlock,
  NativeNewsletterBlock,
  NativePhotoGalleryBlock,
  NativePledgeBlock,
  NativeSermonsBlock,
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
  onInlineTextChange?: (blockId: string, field: 'eyebrow' | 'heading' | 'subheading' | 'body', value: string) => void;
  onRequestImagePicker?: (blockId: string, targetPath: string) => void;
}

const EditableText: React.FC<{
  editable?: boolean;
  value?: string;
  placeholder?: string;
  as?: 'p' | 'h1' | 'h2' | 'span';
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
      onBlur={e => {
        const next = e.currentTarget.textContent || '';
        if (next !== value && onCommit) onCommit(next);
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
  onInlineTextChange,
  onRequestImagePicker,
}) => {
  const theme = SITE_THEMES[themeId] || SITE_THEMES.beacon;
  const [heroIdx, setHeroIdx] = useState(0);

  const heroImages: string[] = Array.isArray(block.data?.images) ? block.data.images.filter(Boolean) : [];
  useEffect(() => {
    if (block.type !== 'hero' || heroImages.length <= 1) return;
    const id = setInterval(() => setHeroIdx(i => (i + 1) % heroImages.length), 6000);
    return () => clearInterval(id);
  }, [block.type, heroImages.length]);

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

  const cardStyle: React.CSSProperties = {
    background: 'var(--site-surface)',
    borderColor: 'var(--site-border)',
    borderRadius: 'var(--site-radius-card)',
    color: 'var(--site-text)',
  };

  const primaryBtn: React.CSSProperties = {
    background: 'var(--site-primary)',
    color: 'var(--site-primary-fg)',
    borderRadius: 'var(--site-radius-btn)',
  };

  // Delegate Native Barnabas Website Tool Blocks
  if (block.type.startsWith('tool_')) {
    const toolProps = {
      churchId,
      block,
      churchInfo,
      sermons,
      youtubePlaylists,
      youtubeSettings,
      apiBaseUrl,
      onNavigate,
      editable,
    };
    switch (block.type) {
      case 'tool_events':
      case 'tool_registrations':
        return <NativeEventsBlock {...toolProps} />;
      case 'tool_groups':
        return <NativeGroupsBlock {...toolProps} />;
      case 'tool_sermons':
        return <NativeSermonsBlock {...toolProps} />;
      case 'tool_youtube_featured':
        return <NativeYoutubeFeaturedBlock {...toolProps} />;
      case 'tool_youtube_shorts':
        return <NativeYoutubeShortsBlock {...toolProps} />;
      case 'tool_youtube_playlists':
        return <NativeYoutubePlaylistsBlock {...toolProps} />;
      case 'tool_form':
        return <NativeFormBlock {...toolProps} />;
      case 'tool_pledge_campaign':
        return <NativePledgeBlock {...toolProps} />;
      case 'tool_newsletter':
        return <NativeNewsletterBlock {...toolProps} />;
      case 'tool_photo_gallery':
        return <NativePhotoGalleryBlock {...toolProps} />;
      case 'tool_giving':
        return <NativeGivingBlock {...toolProps} />;
    }
  }

  switch (block.type) {
    case 'hero': {
      const currentImg = heroImages[heroIdx % Math.max(1, heroImages.length)];
      const isFramed = theme.tokens.heroStyle === 'framed';
      return (
        <div
          className={`relative overflow-hidden min-h-[440px] sm:min-h-[540px] flex items-center ${
            isFramed ? 'shadow-xl' : ''
          }`}
          style={{
            borderRadius: isFramed ? 'var(--site-radius-card)' : '0px',
            background: currentImg
              ? '#0f172a'
              : 'linear-gradient(135deg, var(--site-primary), #111827)',
          }}
        >
          {currentImg && (
            <img
              src={currentImg}
              alt={block.heading || 'Church hero'}
              fetchPriority="high"
              className="absolute inset-0 w-full h-full object-cover transition-opacity duration-700"
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/45 to-black/30" />

          {editable && onRequestImagePicker && (
            <button
              type="button"
              onClick={() => onRequestImagePicker(block.id, 'images.0')}
              className="absolute top-4 right-4 z-20 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-black/65 hover:bg-black/80 text-white text-xs font-semibold backdrop-blur-sm transition"
            >
              <ImageIcon size={14} /> Swap Hero Photo
            </button>
          )}

          <div className="relative z-10 max-w-4xl mx-auto px-6 sm:px-12 py-16 text-center text-white">
            <EditableText
              editable={editable}
              value={block.eyebrow}
              placeholder="SUNDAYS AT 9:00 & 11:00 AM"
              as="p"
              className="inline-block px-3.5 py-1 rounded-full bg-white/15 backdrop-blur-sm text-xs font-bold uppercase tracking-[0.18em] mb-4"
              onCommit={v => onInlineTextChange?.(block.id, 'eyebrow', v)}
            />
            <EditableText
              editable={editable}
              value={block.heading}
              placeholder="Find What You're Looking For"
              as="h1"
              className="text-4xl sm:text-6xl font-bold leading-[1.06] mb-5 drop-shadow-sm"
              style={headingStyle}
              onCommit={v => onInlineTextChange?.(block.id, 'heading', v)}
            />
            <EditableText
              editable={editable}
              value={block.subheading}
              placeholder="Welcome message for visitors..."
              as="p"
              className="text-base sm:text-xl text-white/90 max-w-2xl mx-auto mb-8 leading-relaxed"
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
            </div>
          </div>
        </div>
      );
    }

    case 'split_feature': {
      const photos: string[] = Array.isArray(block.data?.images) ? block.data.images.filter(Boolean).slice(0, 4) : [];
      return (
        <div className="grid lg:grid-cols-12 gap-10 items-center">
          <div className="lg:col-span-6 space-y-4">
            <EditableText
              editable={editable}
              value={block.eyebrow}
              placeholder="WHY WE EXIST"
              as="p"
              className="text-xs font-bold uppercase tracking-[0.16em]"
              style={{ color: 'var(--site-primary)' }}
              onCommit={v => onInlineTextChange?.(block.id, 'eyebrow', v)}
            />
            <EditableText
              editable={editable}
              value={block.heading}
              placeholder="What's It Like Here?"
              as="h2"
              className="text-3xl sm:text-4xl font-bold leading-tight"
              style={headingStyle}
              onCommit={v => onInlineTextChange?.(block.id, 'heading', v)}
            />
            <EditableText
              editable={editable}
              value={block.data?.body}
              placeholder="Share your church's heart and mission..."
              as="p"
              className="text-base leading-relaxed whitespace-pre-line"
              style={{ color: 'var(--site-muted)' }}
              onCommit={v => onInlineTextChange?.(block.id, 'body', v)}
            />
            {block.data?.cta?.label && (
              <div className="pt-2">
                <a
                  href={block.data.cta.href || '/about'}
                  onClick={e => handleLinkClick(e, block.data.cta.href)}
                  className="inline-flex items-center gap-2 px-6 py-3 text-sm font-bold border-2 transition hover:opacity-85"
                  style={{
                    borderColor: 'var(--site-primary)',
                    color: 'var(--site-primary)',
                    borderRadius: 'var(--site-radius-btn)',
                  }}
                >
                  {block.data.cta.label} <ArrowRight size={15} />
                </a>
              </div>
            )}
          </div>

          <div className="lg:col-span-6 relative">
            {photos.length >= 2 ? (
              <div className="grid grid-cols-2 gap-3">
                {photos.map((url, idx) => (
                  <div
                    key={idx}
                    className={`relative overflow-hidden aspect-[4/3] group ${idx === 0 ? 'translate-y-2' : ''}`}
                    style={{ borderRadius: 'var(--site-radius-card)' }}
                  >
                    <img src={url} alt={`Church life ${idx + 1}`} loading="lazy" className="w-full h-full object-cover" />
                    {editable && onRequestImagePicker && (
                      <button
                        type="button"
                        onClick={() => onRequestImagePicker(block.id, `images.${idx}`)}
                        className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 transition flex items-center justify-center text-white text-xs font-bold gap-1.5"
                      >
                        <ImageIcon size={15} /> Swap Photo
                      </button>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <div
                className="relative overflow-hidden aspect-[4/3] border flex items-center justify-center group"
                style={{ ...cardStyle, background: 'var(--site-surface-alt)' }}
              >
                {photos[0] ? (
                  <img src={photos[0]} alt={block.heading || 'Church'} loading="lazy" className="w-full h-full object-cover" />
                ) : (
                  <div className="text-center p-6" style={{ color: 'var(--site-muted)' }}>
                    <ImageIcon size={32} className="mx-auto mb-2 opacity-40" />
                    <p className="text-xs font-medium">Add church photos in the editor</p>
                  </div>
                )}
                {editable && onRequestImagePicker && (
                  <button
                    type="button"
                    onClick={() => onRequestImagePicker(block.id, 'images.0')}
                    className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 transition flex items-center justify-center text-white text-xs font-bold gap-1.5"
                  >
                    <ImageIcon size={15} /> Choose Photo
                  </button>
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
      return (
        <div className="grid lg:grid-cols-12 gap-8 items-stretch">
          <div className="lg:col-span-6 p-7 sm:p-9 border shadow-sm flex flex-col justify-between" style={cardStyle}>
            <div>
              <EditableText
                editable={editable}
                value={block.eyebrow}
                placeholder="PLAN A VISIT"
                as="p"
                className="text-xs font-bold uppercase tracking-[0.16em] mb-2"
                style={{ color: 'var(--site-primary)' }}
                onCommit={v => onInlineTextChange?.(block.id, 'eyebrow', v)}
              />
              <EditableText
                editable={editable}
                value={block.heading}
                placeholder="Join Us This Sunday"
                as="h2"
                className="text-3xl sm:text-4xl font-bold mb-3"
                style={headingStyle}
                onCommit={v => onInlineTextChange?.(block.id, 'heading', v)}
              />
              <EditableText
                editable={editable}
                value={block.subheading}
                placeholder="We would love to welcome you this weekend."
                as="p"
                className="text-sm mb-6"
                style={{ color: 'var(--site-muted)' }}
                onCommit={v => onInlineTextChange?.(block.id, 'subheading', v)}
              />

              <div className="space-y-3 mb-6">
                {churchInfo.serviceTimes.map(svc => (
                  <div
                    key={svc.id}
                    className="flex items-start gap-3 p-3.5 rounded-xl"
                    style={{ background: 'var(--site-surface-alt)' }}
                  >
                    <Clock size={17} className="mt-0.5 shrink-0" style={{ color: 'var(--site-primary)' }} />
                    <div>
                      <div className="font-bold text-sm">
                        {svc.day} · {svc.time}
                      </div>
                      <div className="text-xs" style={{ color: 'var(--site-muted)' }}>
                        {svc.label}
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {formattedAddr && (
                <p className="text-sm flex items-start gap-2.5 mb-2">
                  <MapPin size={17} className="mt-0.5 shrink-0" style={{ color: 'var(--site-primary)' }} />
                  <span>{formattedAddr}</span>
                </p>
              )}
              {churchInfo.phone && (
                <p className="text-sm flex items-center gap-2.5" style={{ color: 'var(--site-muted)' }}>
                  <Phone size={15} style={{ color: 'var(--site-primary)' }} />
                  <a href={`tel:${churchInfo.phone.replace(/[^\d+]/g, '')}`}>{churchInfo.phone}</a>
                </p>
              )}
            </div>

            <div className="flex flex-wrap gap-3 mt-7">
              {block.data?.primaryCta?.label && (
                <a
                  href={block.data.primaryCta.href || '/visit'}
                  onClick={e => handleLinkClick(e, block.data.primaryCta.href)}
                  className="inline-flex items-center gap-2 px-6 py-3 text-sm font-bold hover:opacity-90 transition"
                  style={primaryBtn}
                >
                  {block.data.primaryCta.label} <ArrowRight size={15} />
                </a>
              )}
              {mapQuery && (
                <a
                  href={`https://www.google.com/maps/search/?api=1&query=${mapQuery}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-5 py-3 text-sm font-semibold border hover:opacity-80 transition"
                  style={{ borderColor: 'var(--site-border)', borderRadius: 'var(--site-radius-btn)' }}
                >
                  Get Directions <ExternalLink size={14} />
                </a>
              )}
            </div>
          </div>

          <div
            className="lg:col-span-6 min-h-[320px] overflow-hidden border shadow-sm"
            style={cardStyle}
          >
            {mapQuery ? (
              <iframe
                title="Church location map"
                loading="lazy"
                referrerPolicy="no-referrer-when-downgrade"
                src={`https://maps.google.com/maps?q=${mapQuery}&t=&z=14&ie=UTF8&iwloc=&output=embed`}
                className="w-full h-full min-h-[320px] border-0"
              />
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center p-8 text-center" style={{ color: 'var(--site-muted)' }}>
                <MapPin size={32} className="mb-2 opacity-40" />
                <p className="text-sm font-medium">Add your church street address in Site Info to show an interactive map.</p>
              </div>
            )}
          </div>
        </div>
      );
    }

    case 'ministries_grid': {
      const items: any[] = Array.isArray(block.data?.items) ? block.data.items : [];
      return (
        <div>
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
            <div>
              <EditableText
                editable={editable}
                value={block.eyebrow}
                placeholder="MINISTRIES"
                as="p"
                className="text-xs font-bold uppercase tracking-[0.16em] mb-2"
                style={{ color: 'var(--site-primary)' }}
                onCommit={v => onInlineTextChange?.(block.id, 'eyebrow', v)}
              />
              <EditableText
                editable={editable}
                value={block.heading}
                placeholder="Find Out More"
                as="h2"
                className="text-3xl sm:text-4xl font-bold"
                style={headingStyle}
                onCommit={v => onInlineTextChange?.(block.id, 'heading', v)}
              />
            </div>
            {block.data?.viewAllHref && (
              <a
                href={block.data.viewAllHref}
                onClick={e => handleLinkClick(e, block.data.viewAllHref)}
                className="inline-flex items-center gap-1.5 text-sm font-semibold"
                style={{ color: 'var(--site-primary)' }}
              >
                All ministries <ArrowRight size={15} />
              </a>
            )}
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {items.map((item, idx) => (
              <article key={item.id || idx} className="overflow-hidden border flex flex-col shadow-sm" style={cardStyle}>
                <div
                  className="relative h-44 overflow-hidden group"
                  style={{
                    background: 'linear-gradient(135deg, var(--site-primary), #1e293b)',
                  }}
                >
                  {item.imageUrl ? (
                    <img src={item.imageUrl} alt={item.name} loading="lazy" className="w-full h-full object-cover" />
                  ) : (
                    <div className="w-full h-full flex items-end p-4 text-white/90 font-bold text-lg" style={headingStyle}>
                      {item.name}
                    </div>
                  )}
                  {editable && onRequestImagePicker && (
                    <button
                      type="button"
                      onClick={() => onRequestImagePicker(block.id, `items.${idx}.imageUrl`)}
                      className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition flex items-center justify-center text-white text-xs font-bold gap-1.5"
                    >
                      <ImageIcon size={14} /> Swap Photo
                    </button>
                  )}
                </div>
                <div className="p-5 flex-1 flex flex-col">
                  {item.ageGroup && (
                    <span
                      className="self-start text-[11px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full mb-2"
                      style={{ background: 'var(--site-surface-alt)', color: 'var(--site-primary)' }}
                    >
                      {item.ageGroup}
                    </span>
                  )}
                  <h3 className="font-bold text-lg mb-1.5">{item.name}</h3>
                  {item.schedule && (
                    <p className="text-xs font-medium mb-2" style={{ color: 'var(--site-primary)' }}>
                      {item.schedule}
                    </p>
                  )}
                  <p className="text-sm leading-relaxed" style={{ color: 'var(--site-muted)' }}>
                    {item.description}
                  </p>
                </div>
              </article>
            ))}
          </div>
        </div>
      );
    }

    case 'staff_grid': {
      const items: any[] = Array.isArray(block.data?.items) ? block.data.items : [];
      return (
        <div>
          <div className="max-w-2xl mb-8">
            <EditableText
              editable={editable}
              value={block.eyebrow}
              placeholder="LEADERSHIP"
              as="p"
              className="text-xs font-bold uppercase tracking-[0.16em] mb-2"
              style={{ color: 'var(--site-primary)' }}
              onCommit={v => onInlineTextChange?.(block.id, 'eyebrow', v)}
            />
            <EditableText
              editable={editable}
              value={block.heading}
              placeholder="Meet Our Team"
              as="h2"
              className="text-3xl sm:text-4xl font-bold"
              style={headingStyle}
              onCommit={v => onInlineTextChange?.(block.id, 'heading', v)}
            />
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {items.map((person, idx) => (
              <div key={person.id || idx} className="p-6 border flex items-start gap-4 shadow-sm" style={cardStyle}>
                <div className="relative w-16 h-16 rounded-full overflow-hidden shrink-0 group">
                  {person.imageUrl ? (
                    <img src={person.imageUrl} alt={person.name} loading="lazy" className="w-full h-full object-cover" />
                  ) : (
                    <div
                      className="w-full h-full flex items-center justify-center font-bold text-lg"
                      style={{ background: 'var(--site-primary)', color: 'var(--site-primary-fg)' }}
                    >
                      {getInitials(person.name || 'S')}
                    </div>
                  )}
                  {editable && onRequestImagePicker && (
                    <button
                      type="button"
                      onClick={() => onRequestImagePicker(block.id, `items.${idx}.imageUrl`)}
                      className="absolute inset-0 bg-black/55 opacity-0 group-hover:opacity-100 transition flex items-center justify-center text-white"
                      title="Swap photo"
                    >
                      <ImageIcon size={14} />
                    </button>
                  )}
                </div>
                <div className="min-w-0">
                  <h3 className="font-bold text-base">{person.name}</h3>
                  <p className="text-xs font-semibold mb-2" style={{ color: 'var(--site-primary)' }}>
                    {person.role}
                  </p>
                  {person.bio && (
                    <p className="text-xs leading-relaxed" style={{ color: 'var(--site-muted)' }}>
                      {person.bio}
                    </p>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      );
    }

    case 'beliefs_accordion': {
      const items: any[] = Array.isArray(block.data?.items) ? block.data.items : [];
      return (
        <div className="max-w-4xl mx-auto">
          <div className="mb-8">
            <EditableText
              editable={editable}
              value={block.eyebrow}
              placeholder="WHAT WE BELIEVE"
              as="p"
              className="text-xs font-bold uppercase tracking-[0.16em] mb-2"
              style={{ color: 'var(--site-primary)' }}
              onCommit={v => onInlineTextChange?.(block.id, 'eyebrow', v)}
            />
            <EditableText
              editable={editable}
              value={block.heading}
              placeholder="Our Core Beliefs"
              as="h2"
              className="text-3xl sm:text-4xl font-bold"
              style={headingStyle}
              onCommit={v => onInlineTextChange?.(block.id, 'heading', v)}
            />
          </div>
          <div className="space-y-3">
            {items.map((b, idx) => (
              <details
                key={b.id || idx}
                open={idx < 2}
                className="group border overflow-hidden"
                style={cardStyle}
              >
                <summary className="px-6 py-4 font-bold text-base cursor-pointer list-none flex items-center justify-between gap-4 select-none">
                  <span>{b.title}</span>
                  <ChevronDown size={18} className="shrink-0 opacity-60 transition-transform group-open:rotate-180" />
                </summary>
                <div className="px-6 pb-5 pt-1 text-sm leading-relaxed border-t" style={{ borderColor: 'var(--site-border)', color: 'var(--site-muted)' }}>
                  <p className="whitespace-pre-line">{b.body}</p>
                  {b.scripture && (
                    <p className="mt-2.5 text-xs font-semibold" style={{ color: 'var(--site-primary)' }}>
                      {b.scripture}
                    </p>
                  )}
                </div>
              </details>
            ))}
          </div>
        </div>
      );
    }

    case 'next_steps': {
      const steps: any[] = Array.isArray(block.data?.steps) ? block.data.steps : [];
      return (
        <div>
          <div className="mb-8">
            <EditableText
              editable={editable}
              value={block.eyebrow}
              placeholder="GET INVOLVED"
              as="p"
              className="text-xs font-bold uppercase tracking-[0.16em] mb-2"
              style={{ color: 'var(--site-primary)' }}
              onCommit={v => onInlineTextChange?.(block.id, 'eyebrow', v)}
            />
            <EditableText
              editable={editable}
              value={block.heading}
              placeholder="Find Your Next Step"
              as="h2"
              className="text-3xl sm:text-4xl font-bold"
              style={headingStyle}
              onCommit={v => onInlineTextChange?.(block.id, 'heading', v)}
            />
          </div>
          <div className="grid md:grid-cols-3 gap-6">
            {steps.map((st, idx) => (
              <div key={st.id || idx} className="p-7 border flex flex-col shadow-sm" style={cardStyle}>
                <span className="text-xs font-bold uppercase tracking-widest mb-3" style={{ color: 'var(--site-primary)' }}>
                  Step {st.stepNumber || `0${idx + 1}`}
                </span>
                <h3 className="text-xl font-bold mb-2">{st.title}</h3>
                <p className="text-sm leading-relaxed mb-6 flex-1" style={{ color: 'var(--site-muted)' }}>
                  {st.description}
                </p>
                <a
                  href={st.ctaHref || '/visit'}
                  onClick={e => handleLinkClick(e, st.ctaHref)}
                  className="inline-flex items-center gap-1.5 text-sm font-bold"
                  style={{ color: 'var(--site-primary)' }}
                >
                  {st.ctaLabel || 'Learn more'} <ArrowRight size={15} />
                </a>
              </div>
            ))}
          </div>
        </div>
      );
    }

    case 'cta_banner': {
      return (
        <div
          className="p-8 sm:p-12 text-center border shadow-sm"
          style={
            block.variant === 'accent'
              ? {
                  background: 'var(--site-primary)',
                  color: 'var(--site-primary-fg)',
                  borderColor: 'transparent',
                  borderRadius: 'var(--site-radius-card)',
                }
              : cardStyle
          }
        >
          <EditableText
            editable={editable}
            value={block.eyebrow}
            placeholder="TAKE ACTION"
            as="p"
            className="text-xs font-bold uppercase tracking-[0.16em] opacity-85 mb-2"
            onCommit={v => onInlineTextChange?.(block.id, 'eyebrow', v)}
          />
          <EditableText
            editable={editable}
            value={block.heading}
            placeholder="Ready to Connect?"
            as="h2"
            className="text-3xl sm:text-4xl font-bold mb-3"
            style={headingStyle}
            onCommit={v => onInlineTextChange?.(block.id, 'heading', v)}
          />
          <EditableText
            editable={editable}
            value={block.subheading}
            placeholder="Subheading message..."
            as="p"
            className="max-w-xl mx-auto text-base opacity-90 mb-6"
            onCommit={v => onInlineTextChange?.(block.id, 'subheading', v)}
          />
          {block.data?.primaryCta?.label && (
            <a
              href={block.data.primaryCta.href || '/contact'}
              onClick={e => handleLinkClick(e, block.data.primaryCta.href)}
              className="inline-flex items-center gap-2 px-7 py-3 text-sm font-bold shadow hover:opacity-90 transition"
              style={
                block.variant === 'accent'
                  ? { background: '#ffffff', color: '#0f172a', borderRadius: 'var(--site-radius-btn)' }
                  : primaryBtn
              }
            >
              {block.data.primaryCta.label} <ArrowRight size={15} />
            </a>
          )}
        </div>
      );
    }

    case 'rich_text':
    default: {
      return (
        <div className="max-w-3xl mx-auto">
          <EditableText
            editable={editable}
            value={block.heading}
            placeholder="Section Heading"
            as="h2"
            className="text-3xl font-bold mb-4"
            style={headingStyle}
            onCommit={v => onInlineTextChange?.(block.id, 'heading', v)}
          />
          <div
            className="prose prose-slate max-w-none leading-relaxed"
            style={{ color: 'var(--site-muted)' }}
            dangerouslySetInnerHTML={{ __html: sanitizeHtml(block.data?.html || '') }}
          />
        </div>
      );
    }
  }
};
