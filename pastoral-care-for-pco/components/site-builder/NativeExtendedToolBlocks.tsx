/**
 * Extended theme-native renderers for Barnabas Website Tools:
 * - Featured Single Event (with live countdown)
 * - Live Digital Bulletin
 * - Live Poll / Survey (native voting + instant results)
 * - Church Assessments (Spiritual Gifts, DISC, MBTI, Life Season Check-In)
 * - Public Sermon Notes & Study Guide (with print/copy & personal notes)
 * - Guest Photo Uploader (direct album upload)
 * - Church Forms Directory Hub (searchable Barnabas + PCO forms)
 * - Livestream Status & Service Countdown Banner
 * - Prayer Request Intake & Optional Interactive Prayer Wall
 * - Sermon Podcast RSS Audio Player & Subscribe Links
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Calendar,
  Clock,
  MapPin,
  ExternalLink,
  Search,
  Loader2,
  CheckCircle2,
  Newspaper,
  BarChart3,
  Compass,
  FileText,
  UploadCloud,
  Radio,
  Heart,
  Headphones,
  Play,
  Pause,
  Printer,
  Copy,
  Check,
  Sparkles,
  Lock,
  Globe,
  ClipboardList,
  ArrowRight,
  X,
  Image as ImageIcon,
} from 'lucide-react';
import { sanitizeHtml } from '../../services/sanitizeHtml';
import {
  createImageThumbnail,
  isSupportedImageFile,
  optimizeImageForUpload,
} from '../../services/photoUtils';
import {
  computeNextServiceOccurrence,
  getBlockBackgroundConfig,
  normalizeWidgetPhotoSize,
  resolveRatioScaledPhotoHeight,
  type ParsedPodcastEpisode,
  type ParsedPodcastFeed,
} from '../../shared/siteToolHelpers';
import { BlockBackgroundLayers } from './BlockBackgroundLayers';
import type { SiteBlock, SiteChurchInfo, SiteSermon, SiteThemeId, SiteYoutubePlaylist, SiteYoutubeSettings } from '../../types/siteBuilder';

export interface ExtendedToolBlockProps {
  churchId: string;
  block: SiteBlock;
  themeId?: SiteThemeId;
  churchInfo: SiteChurchInfo;
  sermons: SiteSermon[];
  youtubePlaylists?: SiteYoutubePlaylist[];
  youtubeSettings?: SiteYoutubeSettings;
  apiBaseUrl?: string;
  onNavigate?: (href: string) => void;
  editable?: boolean;
  onRequestImagePicker?: (blockId: string, targetPath: string) => void;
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

const SectionHeading: React.FC<{ block: SiteBlock; viewAllHref?: string; onNavigate?: (href: string) => void }> = ({
  block,
  viewAllHref,
  onNavigate,
}) => {
  if (!block.eyebrow && !block.heading && !block.subheading && !viewAllHref) return null;
  return (
    <div className="flex flex-col @site-sm/site:flex-row @site-sm/site:items-end justify-between gap-4 mb-8">
      <div className="max-w-2xl">
        {block.eyebrow && (
          <p className="text-xs font-bold uppercase tracking-[0.16em] mb-2" style={{ color: 'var(--site-section-eyebrow, var(--site-primary))' }}>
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
            if (onNavigate && viewAllHref.startsWith('/')) {
              e.preventDefault();
              onNavigate(viewAllHref);
            }
          }}
          className="inline-flex items-center gap-1.5 text-sm font-semibold hover:opacity-80 transition shrink-0"
          style={{ color: 'var(--site-section-eyebrow, var(--site-primary))' }}
        >
          View all <ArrowRight size={15} />
        </a>
      )}
    </div>
  );
};

function formatCountdownParts(targetMs: number, nowMs: number): { days: number; hours: number; mins: number; secs: number } | null {
  const diff = targetMs - nowMs;
  if (diff <= 0) return null;
  const totalSec = Math.floor(diff / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  return { days, hours, mins, secs };
}

function getBarnabasOrigin(apiBaseUrl?: string): string {
  if (apiBaseUrl && /^https?:\/\//i.test(apiBaseUrl)) return apiBaseUrl.replace(/\/+$/, '');
  if (typeof window !== 'undefined' && window.location?.origin) return window.location.origin;
  return 'https://pastoralcare.barnabassoftware.com';
}

// ── 1. Featured Single Event Spotlight ───────────────────────────────────────
export const NativeFeaturedEventBlock: React.FC<ExtendedToolBlockProps> = ({
  churchId,
  block,
  apiBaseUrl = '',
  onNavigate,
}) => {
  const [event, setEvent] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    let active = true;
    setLoading(true);
    const sourceCfg = String(block.data?.source || 'auto');
    const pinnedId = String(block.data?.eventId || '').trim();

    const load = async () => {
      try {
        let effectiveSource = sourceCfg;
        let effectiveId = pinnedId;

        if (sourceCfg === 'auto' && !pinnedId) {
          const featResp = await fetch(`${apiBaseUrl}/api/public/featured-event/${encodeURIComponent(churchId)}`).catch(() => null);
          if (featResp && featResp.ok) {
            const feat = await featResp.json().catch(() => null);
            if (feat?.eventId) {
              effectiveId = String(feat.eventId);
              effectiveSource = feat.eventSource === 'registrations' ? 'registrations' : 'calendar';
            }
          }
        }

        const ep = effectiveSource === 'registrations' ? 'registrations' : 'events';
        const resp = await fetch(`${apiBaseUrl}/api/public/${ep}/${encodeURIComponent(churchId)}`);
        const data = resp.ok ? await resp.json() : [];
        const list = Array.isArray(data) ? data : [];
        let chosen =
          (effectiveId && list.find((e: any) => String(e.id) === effectiveId)) ||
          list.find((e: any) => e.featured) ||
          list[0] ||
          null;

        if (!chosen && ep === 'events') {
          const r2 = await fetch(`${apiBaseUrl}/api/public/registrations/${encodeURIComponent(churchId)}`).catch(() => null);
          if (r2 && r2.ok) {
            const l2 = await r2.json().catch(() => []);
            chosen = Array.isArray(l2) ? l2[0] || null : null;
          }
        }
        if (active) setEvent(chosen);
      } catch {
        if (active) setEvent(null);
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => {
      active = false;
    };
  }, [churchId, block.data?.source, block.data?.eventId, apiBaseUrl]);

  useEffect(() => {
    if (block.data?.showCountdown === false) return;
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [block.data?.showCountdown]);

  const rawDate = event?.startsAt || event?.starts_at || event?.date;
  const startDate = rawDate ? new Date(rawDate) : null;
  const validStart = startDate && !Number.isNaN(startDate.getTime()) ? startDate : null;
  const countdown = validStart && block.data?.showCountdown !== false ? formatCountdownParts(validStart.getTime(), nowMs) : null;
  const href = event?.publicUrl || event?.public_url || event?.registrationUrl || event?.registration_url || event?.url || '';
  const imageUrl = event?.imageUrl || event?.image_url || event?.logoUrl || event?.logo_url || '';
  const eventStyle = String(block.data?.eventStyle || 'card'); // 'hero' | 'card' | 'compact'
  const showLocation = block.data?.showLocation !== false;
  const ratioMode = String(block.data?.imageRatio || '16:9');
  const ratioCls =
    ratioMode === '1:1' ? 'aspect-square' : ratioMode === 'auto' ? '' : 'aspect-video';
  const ratioCss =
    ratioMode === '1:1' ? '1 / 1' : ratioMode === 'auto' ? undefined : '16 / 9';
  const imgFitCls = block.data?.imageFit === 'cover' ? 'object-cover' : 'object-contain';
  const photoSize = normalizeWidgetPhotoSize(block.data?.photoSize, 140, 460);
  const scaledPhotoHeight = resolveRatioScaledPhotoHeight(photoSize, ratioMode, {
    baseline: '16:9',
    min: 120,
    max: 560,
  });
  const useNaturalAutoImg = ratioMode === 'auto' && !scaledPhotoHeight;

  return (
    <div>
      <SectionHeading block={block} onNavigate={onNavigate} />
      {loading ? (
        <div className="h-64 animate-pulse border" style={{ ...cardStyle, opacity: 0.6 }} />
      ) : !event ? (
        <div className="p-8 border text-center" style={cardStyle}>
          <Calendar className="mx-auto mb-3 opacity-50" size={28} />
          <p className="font-semibold">No featured event found right now</p>
          <p className="text-sm mt-1" style={{ color: 'var(--site-muted)' }}>
            Publish an upcoming event or registration in Planning Center to spotlight it here automatically.
          </p>
        </div>
      ) : eventStyle === 'hero' ? (
        <article
          className={`relative overflow-hidden ${photoSize ? '' : 'min-h-[360px]'} flex flex-col justify-end p-6 @site-sm/site:p-10 text-white shadow-xl`}
          style={{
            borderRadius: 'var(--site-radius-card)',
            background: '#0f172a',
            ...(photoSize ? { minHeight: `${Math.max(260, photoSize + 120)}px` } : {}),
          }}
        >
          {imageUrl ? (
            <>
              <img src={imageUrl} alt={event.name || 'Featured Event'} className="absolute inset-0 w-full h-full object-cover opacity-55" />
              <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/70 to-slate-950/25" />
            </>
          ) : (
            <div className="absolute inset-0" style={{ background: 'linear-gradient(135deg, var(--site-primary), #0f172a)' }} />
          )}
          <div className="relative z-10 max-w-2xl space-y-3.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-extrabold uppercase tracking-wider bg-white/15 backdrop-blur-sm">
                <Sparkles size={12} /> Featured Event
              </span>
              {validStart && (
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-black/45">
                  <Calendar size={12} /> {validStart.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })} · {validStart.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}
                </span>
              )}
            </div>
            <h3 className="text-3xl @site-sm/site:text-4xl font-extrabold leading-tight" style={{ fontFamily: 'var(--site-font-heading)' }}>
              {event.name || event.title}
            </h3>
            {showLocation && event.location && (
              <p className="text-sm text-white/85 flex items-center gap-1.5">
                <MapPin size={15} /> {event.location}
              </p>
            )}
            {event.description && (
              <p className="text-sm text-white/80 line-clamp-2 leading-relaxed">
                {String(event.description).replace(/<[^>]+>/g, '')}
              </p>
            )}
            {countdown && (
              <div className="grid grid-cols-4 gap-2 max-w-xs pt-1">
                {[
                  { label: 'Days', val: countdown.days },
                  { label: 'Hours', val: countdown.hours },
                  { label: 'Min', val: countdown.mins },
                  { label: 'Sec', val: countdown.secs },
                ].map(unit => (
                  <div key={unit.label} className="p-2 rounded-xl bg-white/15 backdrop-blur-sm text-center">
                    <div className="text-lg font-extrabold tabular-nums leading-none">{String(unit.val).padStart(2, '0')}</div>
                    <div className="text-[9px] font-bold uppercase tracking-wider opacity-80 mt-1">{unit.label}</div>
                  </div>
                ))}
              </div>
            )}
            {href && (
              <div className="pt-2">
                <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 px-6 py-3 text-sm font-bold shadow-lg hover:opacity-90 transition" style={primaryBtnStyle}>
                  {block.data?.ctaText || 'Register Now'} <ExternalLink size={14} />
                </a>
              </div>
            )}
          </div>
        </article>
      ) : eventStyle === 'compact' ? (
        <article className="p-4 @site-sm/site:p-5 border shadow-sm flex flex-col @site-sm/site:flex-row @site-sm/site:items-center justify-between gap-4" style={cardStyle}>
          <div className="flex items-center gap-4 min-w-0">
            {imageUrl ? (
              <div
                className={`${photoSize ? '' : 'w-24 @site-sm/site:w-28'} aspect-video rounded-xl overflow-hidden shrink-0 flex items-center justify-center`}
                style={{
                  background: 'var(--site-surface-alt)',
                  ...(photoSize ? { width: `${Math.round(photoSize * 0.55)}px` } : {}),
                }}
              >
                <img src={imageUrl} alt={event.name} className={`w-full h-full ${imgFitCls}`} />
              </div>
            ) : (
              <div className="w-14 h-14 rounded-xl flex flex-col items-center justify-center shrink-0 font-bold" style={{ background: 'var(--site-surface-alt)', color: 'var(--site-primary)' }}>
                {validStart ? (
                  <>
                    <span className="text-[10px] uppercase">{validStart.toLocaleDateString('en-US', { month: 'short' })}</span>
                    <span className="text-xl leading-none">{validStart.getDate()}</span>
                  </>
                ) : (
                  <Calendar size={20} />
                )}
              </div>
            )}
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs font-bold" style={{ color: 'var(--site-primary)' }}>
                <span className="uppercase tracking-wider text-[10px] px-2 py-0.5 rounded" style={{ background: 'var(--site-surface-alt)' }}>Featured</span>
                {validStart && <span>{validStart.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} · {validStart.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}</span>}
              </div>
              <h3 className="font-bold text-base @site-sm/site:text-lg truncate mt-0.5">{event.name || event.title}</h3>
              {showLocation && event.location && (
                <p className="text-xs truncate flex items-center gap-1 mt-0.5" style={{ color: 'var(--site-muted)' }}>
                  <MapPin size={12} /> {event.location}
                </p>
              )}
            </div>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            {countdown && (
              <div className="hidden @site-md/site:flex items-center gap-1.5 text-xs font-mono font-bold px-3 py-1.5 rounded-lg border" style={{ background: 'var(--site-surface-alt)', borderColor: 'var(--site-border)' }}>
                <span>{countdown.days}d</span>:<span>{String(countdown.hours).padStart(2, '0')}h</span>:<span>{String(countdown.mins).padStart(2, '0')}m</span>
              </div>
            )}
            {href && (
              <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-bold hover:opacity-90 transition" style={primaryBtnStyle}>
                {block.data?.ctaText || 'Register Now'} <ExternalLink size={12} />
              </a>
            )}
          </div>
        </article>
      ) : (
        <article className="overflow-hidden border shadow-sm grid @site-md/site:grid-cols-12 items-stretch" style={cardStyle}>
          <div
            className="@site-md/site:col-span-5 flex items-center justify-center p-4 @site-sm/site:p-5"
            style={{
              background: imageUrl
                ? 'var(--site-surface-alt)'
                : 'linear-gradient(135deg, var(--site-primary), #0f172a)',
            }}
          >
            <div
              className={`relative w-full overflow-hidden flex items-center justify-center ${
                scaledPhotoHeight
                  ? ''
                  : ratioMode === 'auto'
                  ? 'min-h-[200px]'
                  : ratioCls
              }`}
              style={{
                borderRadius: imageUrl ? 'calc(var(--site-radius-card) * 0.55)' : undefined,
                ...(scaledPhotoHeight
                  ? { height: `${scaledPhotoHeight}px` }
                  : ratioCss
                  ? { aspectRatio: ratioCss }
                  : {}),
              }}
            >
              {imageUrl ? (
                <img
                  src={imageUrl}
                  alt={event.name || 'Featured Event'}
                  className={
                    useNaturalAutoImg
                      ? 'w-full h-auto block'
                      : `absolute inset-0 w-full h-full ${imgFitCls}`
                  }
                />
              ) : (
                <div
                  className="w-full h-full p-8 flex flex-col items-center justify-center text-center"
                  style={{ color: '#fff' }}
                >
                  {validStart && (
                    <>
                      <span className="text-xs font-extrabold uppercase tracking-[0.2em] opacity-80">
                        {validStart.toLocaleDateString('en-US', { month: 'long' })}
                      </span>
                      <span className="text-6xl font-extrabold leading-none my-1">{validStart.getDate()}</span>
                      <span className="text-sm font-semibold opacity-90">
                        {validStart.toLocaleDateString('en-US', { weekday: 'long' })}
                      </span>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
          <div className="@site-md/site:col-span-7 p-6 @site-sm/site:p-8 flex flex-col justify-center">
            <span
              className="self-start inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider px-3 py-1 rounded-full mb-3"
              style={{ background: 'var(--site-surface-alt)', color: 'var(--site-primary)' }}
            >
              <Sparkles size={12} /> Featured Event
            </span>
            <h3 className="text-2xl @site-sm/site:text-3xl font-bold leading-tight mb-3" style={sectionTitleStyle}>
              {event.name || event.title}
            </h3>
            <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm mb-4" style={{ color: 'var(--site-muted)' }}>
              {validStart && (
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <Clock size={15} style={{ color: 'var(--site-primary)' }} />
                  {validStart.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })} ·{' '}
                  {validStart.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}
                </span>
              )}
              {showLocation && event.location && (
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <MapPin size={15} style={{ color: 'var(--site-primary)' }} /> {event.location}
                </span>
              )}
            </div>
            {event.description && (
              <p className="text-sm leading-relaxed mb-5 line-clamp-3" style={{ color: 'var(--site-muted)' }}>
                {String(event.description).replace(/<[^>]+>/g, '')}
              </p>
            )}
            {countdown && (
              <div className="grid grid-cols-4 gap-2 max-w-sm mb-6">
                {[
                  { label: 'Days', val: countdown.days },
                  { label: 'Hours', val: countdown.hours },
                  { label: 'Min', val: countdown.mins },
                  { label: 'Sec', val: countdown.secs },
                ].map(unit => (
                  <div
                    key={unit.label}
                    className="p-2.5 text-center border"
                    style={{ background: 'var(--site-surface-alt)', borderColor: 'var(--site-border)', borderRadius: '12px' }}
                  >
                    <div className="text-xl font-extrabold tabular-nums leading-none" style={{ color: 'var(--site-primary)' }}>
                      {String(unit.val).padStart(2, '0')}
                    </div>
                    <div className="text-[10px] font-bold uppercase tracking-wider mt-1" style={{ color: 'var(--site-muted)' }}>
                      {unit.label}
                    </div>
                  </div>
                ))}
              </div>
            )}
            {href && (
              <div>
                <a
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 px-6 py-3 text-sm font-bold hover:opacity-90 transition"
                  style={primaryBtnStyle}
                >
                  {block.data?.ctaText || 'Register Now'} <ExternalLink size={14} />
                </a>
              </div>
            )}
          </div>
        </article>
      )}
    </div>
  );
};

// ── 2. Live Digital Bulletin ─────────────────────────────────────────────────
export const NativeBulletinBlock: React.FC<ExtendedToolBlockProps> = ({
  churchId,
  block,
  apiBaseUrl = '',
  onNavigate,
}) => {
  const [bulletin, setBulletin] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const bulletinId = String(block.data?.bulletinId || '').trim();
  const displayMode = block.data?.displayMode === 'card_link' ? 'card_link' : 'inline';
  const height = Math.max(360, Math.min(1800, Number(block.data?.height || 760)));

  useEffect(() => {
    let active = true;
    setLoading(true);
    const qs = bulletinId ? `?bulletinId=${encodeURIComponent(bulletinId)}` : '';
    fetch(`${apiBaseUrl}/api/public/site/${encodeURIComponent(churchId)}/bulletin${qs}`)
      .then(r => (r.ok ? r.json() : null))
      .then(data => {
        if (active) setBulletin(data);
      })
      .catch(() => {
        if (active) setBulletin(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [churchId, bulletinId, apiBaseUrl]);

  const fallbackUrl = bulletinId
    ? `${getBarnabasOrigin(apiBaseUrl)}/bulletin/${encodeURIComponent(bulletinId)}`
    : `${getBarnabasOrigin(apiBaseUrl)}/bulletin/latest/${encodeURIComponent(churchId)}`;

  return (
    <div>
      <SectionHeading block={block} onNavigate={onNavigate} />
      {loading ? (
        <div className="h-48 animate-pulse border" style={{ ...cardStyle, opacity: 0.6 }} />
      ) : !bulletin ? (
        <div className="p-8 border text-center" style={cardStyle}>
          <Newspaper className="mx-auto mb-3 opacity-50" size={28} />
          <p className="font-semibold">No published Digital Bulletin yet</p>
          <p className="text-sm mt-1" style={{ color: 'var(--site-muted)' }}>
            Publish a bulletin in Barnabas Digital Bulletin Manager and it will appear here automatically every week.
          </p>
        </div>
      ) : displayMode === 'card_link' ? (
        <div className="p-6 @site-sm/site:p-8 border shadow-sm flex flex-col @site-sm/site:flex-row @site-sm/site:items-center justify-between gap-5" style={cardStyle}>
          <div className="flex items-start gap-4">
            <div
              className="w-12 h-12 rounded-xl flex items-center justify-center shrink-0"
              style={{ background: 'var(--site-surface-alt)', color: 'var(--site-primary)' }}
            >
              <Newspaper size={22} />
            </div>
            <div>
              <div className="text-xs font-bold uppercase tracking-wider mb-1" style={{ color: 'var(--site-primary)' }}>
                Current Issue
              </div>
              <h3 className="text-xl font-bold">{bulletin.title}</h3>
              {bulletin.publishedAt && (
                <p className="text-xs mt-1" style={{ color: 'var(--site-muted)' }}>
                  Published {new Date(bulletin.publishedAt).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}
                </p>
              )}
            </div>
          </div>
          <a
            href={bulletin.fullUrl || fallbackUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-2 px-6 py-3 text-sm font-bold shrink-0 hover:opacity-90 transition"
            style={primaryBtnStyle}
          >
            Open Bulletin <ExternalLink size={14} />
          </a>
        </div>
      ) : (
        <div className="border shadow-sm overflow-hidden" style={cardStyle}>
          <div
            className="px-5 py-3 border-b flex items-center justify-between gap-3 flex-wrap"
            style={{ background: 'var(--site-surface-alt)', borderColor: 'var(--site-border)' }}
          >
            <div className="flex items-center gap-2 min-w-0">
              <Newspaper size={16} style={{ color: 'var(--site-primary)' }} />
              <span className="font-bold text-sm truncate">{bulletin.title}</span>
            </div>
            <a
              href={bulletin.fullUrl || fallbackUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-xs font-bold hover:opacity-80"
              style={{ color: 'var(--site-primary)' }}
            >
              Open Full Screen <ExternalLink size={12} />
            </a>
          </div>
          <iframe
            title={bulletin.title || 'Digital Bulletin'}
            src={bulletin.publicUrl || `${fallbackUrl}?embedded=true`}
            loading="lazy"
            className="w-full border-0 block bg-white max-h-[70dvh] @site-sm/site:max-h-none"
            style={{ height: `${height}px` }}
          />
        </div>
      )}
    </div>
  );
};

// ── 3. Live Poll / Survey Block ──────────────────────────────────────────────
export const NativePollBlock: React.FC<ExtendedToolBlockProps> = ({
  churchId,
  block,
  apiBaseUrl = '',
  onNavigate,
}) => {
  const pollId = String(block.data?.pollId || '').trim();
  const [poll, setPoll] = useState<any | null>(null);
  const [loading, setLoading] = useState(Boolean(pollId));
  const [answers, setAnswers] = useState<Record<string, any>>({});
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [summary, setSummary] = useState<Record<string, Record<string, number>> | null>(null);
  const [totalResponses, setTotalResponses] = useState<number>(0);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!pollId) {
      setPoll(null);
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    setSubmitted(false);
    setSummary(null);
    fetch(`${apiBaseUrl}/api/public/site/${encodeURIComponent(churchId)}/poll/${encodeURIComponent(pollId)}`)
      .then(r => (r.ok ? r.json() : null))
      .then(data => {
        if (active) {
          setPoll(data);
          if (data?.totalResponses) setTotalResponses(Number(data.totalResponses));
        }
      })
      .catch(() => {
        if (active) setPoll(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [churchId, pollId, apiBaseUrl]);

  const handleVote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pollId) return;
    setSubmitting(true);
    setError('');
    try {
      const resp = await fetch(
        `${apiBaseUrl}/api/public/site/${encodeURIComponent(churchId)}/poll/${encodeURIComponent(pollId)}/respond`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            answers,
            respondentName: name.trim() || undefined,
            respondentEmail: email.trim() || undefined,
            sessionToken: `site_${Date.now()}`,
          }),
        }
      );
      const json = await resp.json().catch(() => ({}));
      if (!resp.ok) throw new Error(json.error || 'Unable to submit response');
      setSubmitted(true);
      if (json.totalResponses) setTotalResponses(Number(json.totalResponses));
      if (json.summary) setSummary(json.summary);
    } catch (err: any) {
      setError(err?.message || 'Unable to submit your vote right now.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-2xl mx-auto">
      <SectionHeading block={block} onNavigate={onNavigate} />
      {loading ? (
        <div className="h-44 animate-pulse border" style={{ ...cardStyle, opacity: 0.6 }} />
      ) : !poll ? (
        <div className="p-8 border text-center" style={cardStyle}>
          <BarChart3 className="mx-auto mb-3 opacity-50" size={28} />
          <p className="font-semibold">Select a Barnabas Poll</p>
          <p className="text-sm mt-1" style={{ color: 'var(--site-muted)' }}>
            Choose an active poll in the inspector panel to embed live voting here.
          </p>
        </div>
      ) : (
        <div className="p-6 @site-sm/site:p-8 border shadow-sm" style={cardStyle}>
          <div className="mb-5">
            <h3 className="text-xl font-bold">{poll.title}</h3>
            {poll.description && (
              <p className="text-sm mt-1" style={{ color: 'var(--site-muted)' }}>
                {poll.description}
              </p>
            )}
          </div>

          {poll.status !== 'active' ? (
            <p className="text-sm font-semibold" style={{ color: 'var(--site-muted)' }}>
              This poll is currently {poll.status}.
            </p>
          ) : submitted ? (
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-emerald-600 font-bold text-sm">
                <CheckCircle2 size={18} /> Thank you for participating! ({totalResponses} total {totalResponses === 1 ? 'response' : 'responses'})
              </div>
              {summary && (
                <div className="space-y-4 pt-2">
                  {(poll.questions || []).map((q: any) => {
                    const counts = summary[q.id] || {};
                    const entries = Object.entries(counts);
                    const total = entries.reduce((sum, [, c]) => sum + Number(c), 0) || 1;
                    return (
                      <div key={q.id} className="space-y-2">
                        <p className="text-sm font-bold">{q.text || q.question}</p>
                        {entries.map(([opt, count]) => {
                          const pct = Math.round((Number(count) / total) * 100);
                          return (
                            <div key={opt} className="space-y-1">
                              <div className="flex justify-between text-xs font-medium">
                                <span>{opt}</span>
                                <span>{pct}% ({count})</span>
                              </div>
                              <div className="h-2.5 rounded-full overflow-hidden" style={{ background: 'var(--site-surface-alt)' }}>
                                <div className="h-full rounded-full" style={{ width: `${pct}%`, background: 'var(--site-primary)' }} />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            <form onSubmit={handleVote} className="space-y-5">
              {(poll.questions || []).map((q: any, qIdx: number) => {
                const opts: string[] =
                  q.type === 'yes_no'
                    ? ['Yes', 'No']
                    : q.type === 'thumbs_up_down'
                    ? ['Thumbs Up', 'Thumbs Down']
                    : Array.isArray(q.options)
                    ? q.options
                    : [];

                return (
                  <div key={q.id || qIdx} className="space-y-2">
                    <label className="block text-sm font-bold">
                      {qIdx + 1}. {q.text || q.question} {q.required && <span className="text-red-500">*</span>}
                    </label>
                    {q.type === 'text' ? (
                      <textarea
                        rows={2}
                        required={Boolean(q.required)}
                        value={answers[q.id] || ''}
                        onChange={e => setAnswers(a => ({ ...a, [q.id]: e.target.value }))}
                        className="w-full px-3.5 py-2.5 text-base @site-sm/site:text-sm border rounded-xl bg-transparent outline-none"
                        style={{ borderColor: 'var(--site-border)' }}
                      />
                    ) : q.type === 'rating' ? (
                      <div className="flex flex-wrap gap-2">
                        {Array.from({ length: Number(q.ratingMax || 5) }, (_, i) => i + 1).map(n => {
                          const selected = Number(answers[q.id]) === n;
                          return (
                            <button
                              key={n}
                              type="button"
                              onClick={() => setAnswers(a => ({ ...a, [q.id]: String(n) }))}
                              className="w-11 h-11 rounded-xl border text-sm font-bold transition"
                              style={
                                selected
                                  ? primaryBtnStyle
                                  : { borderColor: 'var(--site-border)', background: 'var(--site-surface-alt)' }
                              }
                            >
                              {n}
                            </button>
                          );
                        })}
                      </div>
                    ) : q.type === 'multiple_choice' ? (
                      <div className="space-y-2">
                        {opts.map(opt => {
                          const cur: string[] = Array.isArray(answers[q.id]) ? answers[q.id] : [];
                          const checked = cur.includes(opt);
                          return (
                            <label
                              key={opt}
                              className="flex items-center gap-3 p-3 rounded-xl border cursor-pointer text-sm"
                              style={{ borderColor: checked ? 'var(--site-primary)' : 'var(--site-border)' }}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={e => {
                                  const next = e.target.checked ? [...cur, opt] : cur.filter(v => v !== opt);
                                  setAnswers(a => ({ ...a, [q.id]: next }));
                                }}
                              />
                              <span>{opt}</span>
                            </label>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {opts.map(opt => {
                          const selected = answers[q.id] === opt;
                          return (
                            <label
                              key={opt}
                              className="flex items-center gap-3 p-3 rounded-xl border cursor-pointer text-sm"
                              style={{ borderColor: selected ? 'var(--site-primary)' : 'var(--site-border)' }}
                            >
                              <input
                                type="radio"
                                name={`poll_${q.id}`}
                                required={Boolean(q.required)}
                                checked={selected}
                                onChange={() => setAnswers(a => ({ ...a, [q.id]: opt }))}
                              />
                              <span>{opt}</span>
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}

              {(poll.requireName || poll.requireEmail) && (
                <div className="grid @site-sm/site:grid-cols-2 gap-3 pt-2">
                  {poll.requireName && (
                    <input
                      type="text"
                      autoComplete="name"
                      required
                      value={name}
                      onChange={e => setName(e.target.value)}
                      placeholder="Your name *"
                      className="px-3.5 py-2.5 text-base @site-sm/site:text-sm border rounded-xl bg-transparent outline-none"
                      style={{ borderColor: 'var(--site-border)' }}
                    />
                  )}
                  {poll.requireEmail && (
                    <input
                      type="email"
                      autoComplete="email"
                      autoCorrect="off"
                      autoCapitalize="none"
                      required
                      value={email}
                      onChange={e => setEmail(e.target.value)}
                      placeholder="Your email *"
                      className="px-3.5 py-2.5 text-base @site-sm/site:text-sm border rounded-xl bg-transparent outline-none"
                      style={{ borderColor: 'var(--site-border)' }}
                    />
                  )}
                </div>
              )}

              {error && <p className="text-sm text-red-500 font-medium">{error}</p>}
              <button
                type="submit"
                disabled={submitting}
                className="px-7 py-3 text-sm font-bold inline-flex items-center gap-2 hover:opacity-90 transition disabled:opacity-50"
                style={primaryBtnStyle}
              >
                {submitting && <Loader2 size={15} className="animate-spin" />}
                Submit Response
              </button>
            </form>
          )}
        </div>
      )}
    </div>
  );
};

// ── 4. Church Assessments (Spiritual Gifts, DISC, MBTI, Life Season Check-In) ──
const ASSESSMENT_CATALOG: Record<
  string,
  { title: string; badge: string; duration: string; summary: string; path: (churchId: string) => string }
> = {
  gifts: {
    title: 'Spiritual Gifts Assessment',
    badge: 'Ministry Discovery',
    duration: '5–8 minutes',
    summary: 'Identify your God-given spiritual gifts (Helps, Teaching, Encouragement, Administration, Mercy, Giving) and find where you thrive serving.',
    path: id => `/gifts-test/${encodeURIComponent(id)}?embedded=true`,
  },
  disc: {
    title: 'Faith-Based DISC Assessment',
    badge: 'Leadership & Teamwork',
    duration: '6–8 minutes',
    summary: 'Understand your wiring, communication style, and strengths in ministry teams, small groups, and everyday relationships.',
    path: id => `/disc-test/${encodeURIComponent(id)}?embedded=true`,
  },
  mbti: {
    title: 'Myers-Briggs Personality Assessment',
    badge: 'Personal Growth',
    duration: '8–10 minutes',
    summary: 'Explore your personality temperament and receive tailored encouragement for spiritual growth and church community.',
    path: id => `/mbti-test/${encodeURIComponent(id)}?embedded=true`,
  },
  life_check: {
    title: 'Life Season & Care Check-In',
    badge: 'Pastoral Care',
    duration: '3–5 minutes',
    summary: 'A confidential Holmes-Rahe life-change check-in to help our pastoral team pray for you and offer practical care during busy or heavy seasons.',
    path: id => `/life-check/${encodeURIComponent(id)}?embedded=true`,
  },
};

export const NativeAssessmentBlock: React.FC<ExtendedToolBlockProps> = ({
  churchId,
  block,
  apiBaseUrl = '',
  onNavigate,
  editable,
  onRequestImagePicker,
}) => {
  const key = String(block.data?.assessmentType || 'gifts');
  const meta = ASSESSMENT_CATALOG[key] || ASSESSMENT_CATALOG.gifts;
  const displayMode = block.data?.displayMode === 'inline_embed' ? 'inline_embed' : 'card';
  const height = Math.max(480, Math.min(1800, Number(block.data?.height || 760)));
  const [modalOpen, setModalOpen] = useState(false);
  const bg = getBlockBackgroundConfig(block);
  const hasCardBg = Boolean(bg && bg.placement === 'card' && displayMode === 'card');
  const useLightText = Boolean(hasCardBg && !bg!.isLightOverlay);

  const origin = getBarnabasOrigin(apiBaseUrl);
  const embedUrl = `${origin}${meta.path(churchId)}`;
  const fullUrl = embedUrl.replace('?embedded=true', '');

  return (
    <div>
      <SectionHeading block={block} onNavigate={onNavigate} />
      {displayMode === 'inline_embed' ? (
        <div className="border shadow-sm overflow-hidden" style={cardStyle}>
          <div
            className="px-5 py-3 border-b flex items-center justify-between gap-3"
            style={{ background: 'var(--site-surface-alt)', borderColor: 'var(--site-border)' }}
          >
            <span className="font-bold text-sm inline-flex items-center gap-2">
              <Compass size={16} style={{ color: 'var(--site-primary)' }} /> {meta.title}
            </span>
            <a
              href={fullUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs font-bold hover:opacity-80"
              style={{ color: 'var(--site-primary)' }}
            >
              Open Full Screen <ExternalLink size={12} />
            </a>
          </div>
          <iframe
            title={meta.title}
            src={embedUrl}
            loading="lazy"
            className="w-full border-0 block bg-white max-h-[70dvh] @site-sm/site:max-h-none"
            style={{ height: `${height}px` }}
          />
        </div>
      ) : (
        <div
          className="p-7 @site-sm/site:p-10 border shadow-sm relative overflow-hidden isolate"
          style={
            hasCardBg
              ? {
                  borderColor: 'transparent',
                  borderRadius: 'var(--site-radius-card)',
                  color: useLightText ? '#ffffff' : '#0f172a',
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
          <div className="relative z-10 flex flex-col @site-md/site:flex-row @site-md/site:items-center justify-between gap-6">
            <div className="max-w-xl space-y-2.5">
              <div className="flex items-center gap-2 flex-wrap">
                <span
                  className="text-[11px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full"
                  style={
                    useLightText
                      ? { background: 'rgba(255,255,255,0.2)', color: '#ffffff' }
                      : { background: 'var(--site-surface-alt)', color: 'var(--site-primary)' }
                  }
                >
                  {meta.badge}
                </span>
                <span className="text-xs font-medium" style={{ color: useLightText ? 'rgba(255,255,255,0.85)' : hasCardBg ? '#334155' : 'var(--site-muted)' }}>
                  · {meta.duration}
                </span>
              </div>
              <h3 className="text-2xl font-bold" style={{ ...sectionTitleStyle, color: hasCardBg ? (useLightText ? '#ffffff' : '#0f172a') : 'var(--site-text)' }}>
                {meta.title}
              </h3>
              <p className="text-sm leading-relaxed" style={{ color: useLightText ? 'rgba(255,255,255,0.88)' : hasCardBg ? '#334155' : 'var(--site-muted)' }}>
                {meta.summary}
              </p>
            </div>
            <div className="flex flex-wrap gap-3 shrink-0">
              <button
                type="button"
                onClick={() => setModalOpen(true)}
                className="inline-flex items-center gap-2 px-6 py-3 text-sm font-bold hover:opacity-90 transition shadow"
                style={
                  useLightText
                    ? { background: '#ffffff', color: '#0f172a', borderRadius: 'var(--site-radius-btn)' }
                    : primaryBtnStyle
                }
              >
                {block.data?.ctaLabel || 'Start Assessment'} <ArrowRight size={15} />
              </button>
              <a
                href={fullUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-4 py-3 text-xs font-bold border hover:opacity-80 transition"
                style={
                  useLightText
                    ? { borderColor: 'rgba(255,255,255,0.65)', color: '#ffffff', borderRadius: 'var(--site-radius-btn)' }
                    : { borderColor: 'var(--site-border)', borderRadius: 'var(--site-radius-btn)' }
                }
              >
                New Tab <ExternalLink size={13} />
              </a>
            </div>
          </div>
        </div>
      )}

      {modalOpen &&
        (typeof document !== 'undefined' ? createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={meta.title}
            className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
            onClick={() => setModalOpen(false)}
          >
            <div
              className="w-full max-w-4xl h-[86dvh] border shadow-2xl overflow-hidden flex flex-col"
              style={cardStyle}
              onClick={e => e.stopPropagation()}
            >
              <div
                className="px-5 py-3 border-b flex items-center justify-between gap-3"
                style={{ borderColor: 'var(--site-border)', background: 'var(--site-surface-alt)' }}
              >
                <strong className="text-sm">{meta.title}</strong>
                <button type="button" onClick={() => setModalOpen(false)} aria-label="Close" className="min-w-10 min-h-10 inline-flex items-center justify-center rounded-lg hover:bg-black/10">
                  <X size={18} />
                </button>
              </div>
              <iframe title={meta.title} src={embedUrl} className="w-full flex-1 border-0 bg-white" />
            </div>
          </div>,
          document.body
        ) : null)}
    </div>
  );
};

// ── 5. Public Sermon Notes & Study Guide ─────────────────────────────────────
export const NativeSermonNotesBlock: React.FC<ExtendedToolBlockProps> = ({
  churchId,
  block,
  apiBaseUrl = '',
  onNavigate,
}) => {
  const noteId = String(block.data?.noteId || '').trim();
  const [note, setNote] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);
  const [personalNotes, setPersonalNotes] = useState('');

  const storageKey = `barnabas_personal_notes_${churchId}_${note?.id || noteId || 'latest'}`;

  useEffect(() => {
    let active = true;
    setLoading(true);
    const qs = noteId ? `?noteId=${encodeURIComponent(noteId)}` : '';
    fetch(`${apiBaseUrl}/api/public/site/${encodeURIComponent(churchId)}/note${qs}`)
      .then(r => (r.ok ? r.json() : null))
      .then(data => {
        if (active) setNote(data);
      })
      .catch(() => {
        if (active) setNote(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [churchId, noteId, apiBaseUrl]);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) setPersonalNotes(saved);
    } catch {
      // ignore
    }
  }, [storageKey]);

  const handleCopy = async () => {
    if (!note) return;
    try {
      const plain = String(note.content || '').replace(/<[^>]+>/g, '');
      const full = `${note.title}\n\n${plain}${personalNotes.trim() ? `\n\nMy Notes:\n${personalNotes}` : ''}`;
      await navigator.clipboard.writeText(full);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore
    }
  };

  return (
    <div className="max-w-3xl mx-auto">
      <SectionHeading block={block} onNavigate={onNavigate} />
      {loading ? (
        <div className="h-48 animate-pulse border" style={{ ...cardStyle, opacity: 0.6 }} />
      ) : !note ? (
        <div className="p-8 border text-center" style={cardStyle}>
          <FileText className="mx-auto mb-3 opacity-50" size={28} />
          <p className="font-semibold">No published sermon notes yet</p>
          <p className="text-sm mt-1" style={{ color: 'var(--site-muted)' }}>
            Publish a note in Barnabas Notes to share Sunday outlines or small group study guides here.
          </p>
        </div>
      ) : (
        <article className="border shadow-sm overflow-hidden" style={cardStyle}>
          <div
            className="px-6 py-4 border-b flex flex-wrap items-center justify-between gap-3"
            style={{ background: 'var(--site-surface-alt)', borderColor: 'var(--site-border)' }}
          >
            <div>
              <h3 className="text-xl font-bold">{note.title}</h3>
              <p className="text-xs mt-0.5" style={{ color: 'var(--site-muted)' }}>
                {note.authorName || 'Church Staff'}
                {note.updatedAt
                  ? ` · ${new Date(note.updatedAt).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}`
                  : ''}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold border rounded-lg hover:opacity-80"
                style={{ borderColor: 'var(--site-border)' }}
              >
                {copied ? <Check size={13} /> : <Copy size={13} />}
                {copied ? 'Copied' : 'Copy'}
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold border rounded-lg hover:opacity-80"
                style={{ borderColor: 'var(--site-border)' }}
              >
                <Printer size={13} /> Print
              </button>
            </div>
          </div>
          <div
            className="p-6 @site-sm/site:p-8 prose prose-slate max-w-none leading-relaxed"
            dangerouslySetInnerHTML={{
              __html: sanitizeHtml(String(note.content || '').replace(/\n/g, '<br/>')),
            }}
          />
          {block.data?.allowPersonalNotes !== false && (
            <div className="px-6 @site-sm/site:px-8 pb-7 pt-4 border-t" style={{ borderColor: 'var(--site-border)' }}>
              <label className="block text-xs font-bold uppercase tracking-wider mb-2" style={{ color: 'var(--site-primary)' }}>
                My Personal Takeaways (Saved on this device)
              </label>
              <textarea
                rows={4}
                value={personalNotes}
                onChange={e => {
                  setPersonalNotes(e.target.value);
                  try {
                    localStorage.setItem(storageKey, e.target.value);
                  } catch {
                    // ignore
                  }
                }}
                placeholder="Jot down thoughts, prayers, or action steps from this message..."
                className="w-full px-3.5 py-2.5 text-base @site-sm/site:text-sm border rounded-xl bg-transparent outline-none"
                style={{ borderColor: 'var(--site-border)' }}
              />
            </div>
          )}
        </article>
      )}
    </div>
  );
};

// ── 6. Guest Photo Uploader ──────────────────────────────────────────────────
function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

export const NativePhotoUploadBlock: React.FC<ExtendedToolBlockProps> = ({
  block,
  apiBaseUrl = '',
  onNavigate,
}) => {
  const token = String(block.data?.uploadToken || '').trim();
  const [albumInfo, setAlbumInfo] = useState<any | null>(null);
  const [guestName, setGuestName] = useState('');
  const [caption, setCaption] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState('');
  const [doneCount, setDoneCount] = useState(0);
  const [error, setError] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!token) {
      setAlbumInfo(null);
      return;
    }
    let active = true;
    fetch(`${apiBaseUrl}/api/public/album-upload/${encodeURIComponent(token)}`)
      .then(r => (r.ok ? r.json() : null))
      .then(data => {
        if (active) setAlbumInfo(data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [token, apiBaseUrl]);

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || files.length === 0) return;
    setUploading(true);
    setError('');
    const batch = files.slice(0, 10);
    let uploaded = 0;
    try {
      for (let i = 0; i < batch.length; i++) {
        const file = batch[i];
        setUploadProgress(`Optimizing & uploading ${i + 1} of ${batch.length}...`);
        const optimized = await optimizeImageForUpload(file);
        const base64Data = await blobToDataUrl(optimized.blob);
        const thumbBlob = await createImageThumbnail(optimized.blob, 640, 0.8);
        const thumbnailBase64 = thumbBlob ? await blobToDataUrl(thumbBlob) : undefined;
        const resp = await fetch(`${apiBaseUrl}/api/public/album-upload/${encodeURIComponent(token)}/upload`, {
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
        if (!resp.ok) {
          const j = await resp.json().catch(() => ({}));
          throw new Error(j.error || `Failed to upload ${file.name} (${resp.status})`);
        }
        uploaded += 1;
      }
      setDoneCount(c => c + uploaded);
      setFiles([]);
      setCaption('');
      if (fileInputRef.current) fileInputRef.current.value = '';
    } catch (err: any) {
      if (uploaded > 0) setDoneCount(c => c + uploaded);
      setError(err?.message || 'Upload failed. Please try again.');
    } finally {
      setUploading(false);
      setUploadProgress('');
    }
  };

  return (
    <div className="max-w-2xl mx-auto">
      <SectionHeading block={block} onNavigate={onNavigate} />
      {!token ? (
        <div className="p-8 border text-center" style={cardStyle}>
          <UploadCloud className="mx-auto mb-3 opacity-50" size={28} />
          <p className="font-semibold">Connect a Guest Photo Upload Album</p>
          <p className="text-sm mt-1" style={{ color: 'var(--site-muted)' }}>
            Enable Guest Upload on an album in Barnabas File Manager, then select it in the section inspector.
          </p>
        </div>
      ) : (
        <form onSubmit={handleUpload} className="p-6 @site-sm/site:p-8 border shadow-sm space-y-4" style={cardStyle}>
          {albumInfo && (
            <div>
              <h3 className="text-lg font-bold">{albumInfo.title}</h3>
              {(albumInfo.prompt || albumInfo.description) && (
                <p className="text-sm mt-1" style={{ color: 'var(--site-muted)' }}>
                  {albumInfo.prompt || albumInfo.description}
                </p>
              )}
            </div>
          )}

          <div
            onClick={() => fileInputRef.current?.click()}
            className="p-8 border-2 border-dashed rounded-2xl text-center cursor-pointer transition hover:opacity-85"
            style={{ borderColor: 'var(--site-border)', background: 'var(--site-surface-alt)' }}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={e =>
                setFiles(
                  (Array.from(e.target.files || []) as File[])
                    .filter(isSupportedImageFile)
                    .slice(0, 10)
                )
              }
            />
            <ImageIcon size={28} className="mx-auto mb-2" style={{ color: 'var(--site-primary)' }} />
            <p className="text-sm font-bold">
              {files.length > 0 ? `${files.length} photo${files.length === 1 ? '' : 's'} ready to upload` : 'Tap to choose church photos'}
            </p>
            <p className="text-xs mt-1" style={{ color: 'var(--site-muted)' }}>
              JPG, PNG, or WebP · Up to 10 photos per upload
            </p>
          </div>

          <div className="grid @site-sm/site:grid-cols-2 gap-3">
            <input
              type="text"
              autoComplete="name"
              value={guestName}
              onChange={e => setGuestName(e.target.value)}
              placeholder="Your name (optional)"
              className="px-3.5 py-2.5 text-base @site-sm/site:text-sm border rounded-xl bg-transparent outline-none"
              style={{ borderColor: 'var(--site-border)' }}
            />
            <input
              type="text"
              value={caption}
              onChange={e => setCaption(e.target.value)}
              placeholder="Caption or event note (optional)"
              className="px-3.5 py-2.5 text-base @site-sm/site:text-sm border rounded-xl bg-transparent outline-none"
              style={{ borderColor: 'var(--site-border)' }}
            />
          </div>

          {doneCount > 0 && (
            <p className="text-sm font-semibold text-emerald-600 inline-flex items-center gap-1.5">
              <CheckCircle2 size={16} /> Thank you! {doneCount} photo{doneCount === 1 ? '' : 's'} submitted
              {albumInfo?.requireApproval !== false ? ' for staff approval.' : '.'}
            </p>
          )}
          {error && <p className="text-sm text-red-500 font-medium">{error}</p>}

          <button
            type="submit"
            disabled={uploading || files.length === 0}
            className="px-7 py-3 text-sm font-bold inline-flex items-center gap-2 hover:opacity-90 transition disabled:opacity-50"
            style={primaryBtnStyle}
          >
            {uploading ? <Loader2 size={15} className="animate-spin" /> : <UploadCloud size={15} />}
            {uploading ? (uploadProgress || 'Uploading...') : 'Upload Photos'}
          </button>
        </form>
      )}
    </div>
  );
};

// ── 7. Church Forms Directory Hub ────────────────────────────────────────────
export const NativeFormsDirectoryBlock: React.FC<ExtendedToolBlockProps> = ({
  churchId,
  block,
  apiBaseUrl = '',
  onNavigate,
}) => {
  const [forms, setForms] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [activeEmbed, setActiveEmbed] = useState<{ name: string; url: string } | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetch(`${apiBaseUrl}/api/public/site/${encodeURIComponent(churchId)}/forms-hub`)
      .then(r => (r.ok ? r.json() : { forms: [] }))
      .then(data => {
        if (active) setForms(Array.isArray(data?.forms) ? data.forms : []);
      })
      .catch(() => {
        if (active) setForms([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [churchId, apiBaseUrl]);

  const rawMax = Number(block.data?.maxItems ?? 12);
  const maxItems = Number.isFinite(rawMax) && rawMax > 0 ? rawMax : 0;
  const layout = block.data?.layout === 'list' ? 'list' : 'grid';
  const gridCols = String(block.data?.gridCols || '3');
  const openInModal = block.data?.openInModal !== false;
  const visibleIds: string[] = Array.isArray(block.data?.visibleFormIds) ? block.data.visibleFormIds.filter(Boolean) : [];
  const colsCls =
    gridCols === '2'
      ? 'grid-cols-1 @site-sm/site:grid-cols-2'
      : gridCols === '4'
      ? 'grid-cols-1 @site-sm/site:grid-cols-2 @site-lg/site:grid-cols-4'
      : 'grid-cols-1 @site-sm/site:grid-cols-2 @site-lg/site:grid-cols-3';

  const preFiltered = visibleIds.length > 0 ? forms.filter(f => visibleIds.includes(String(f.id))) : forms;
  const filtered = preFiltered
    .filter(f => {
      if (!search.trim()) return true;
      return `${f.name || ''} ${f.description || ''}`.toLowerCase().includes(search.toLowerCase());
    })
    .slice(0, maxItems > 0 ? maxItems : undefined);

  return (
    <div>
      <SectionHeading block={block} onNavigate={onNavigate} />
      {block.data?.showSearch !== false && preFiltered.length > 3 && (
        <div className="relative max-w-md mb-6">
          <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 opacity-50" />
          <input
            type="search"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search church forms..."
            className="w-full pl-10 pr-4 py-2.5 text-base @site-sm/site:text-sm border outline-none"
            style={cardStyle}
          />
        </div>
      )}

      {loading ? (
        <div className="grid @site-sm/site:grid-cols-2 @site-lg/site:grid-cols-3 gap-5">
          {[1, 2, 3].map(n => (
            <div key={n} className="h-36 animate-pulse border" style={{ ...cardStyle, opacity: 0.6 }} />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="p-8 border text-center" style={cardStyle}>
          <ClipboardList className="mx-auto mb-3 opacity-50" size={28} />
          <p className="font-semibold">No active forms available</p>
          <p className="text-sm mt-1" style={{ color: 'var(--site-muted)' }}>
            Forms created in Barnabas Forms or Planning Center People will populate here automatically.
          </p>
        </div>
      ) : layout === 'list' ? (
        <div className="space-y-3">
          {filtered.map((f: any) => (
            <article key={f.id} className="p-5 border flex flex-col @site-sm/site:flex-row @site-sm/site:items-center justify-between gap-4 shadow-sm" style={cardStyle}>
              <div className="min-w-0">
                <h3 className="font-bold text-lg">{f.name}</h3>
                {f.description && (
                  <p className="text-sm leading-relaxed mt-1 line-clamp-2" style={{ color: 'var(--site-muted)' }}>
                    {f.description}
                  </p>
                )}
              </div>
              <div className="shrink-0">
                {openInModal && f.embedUrl ? (
                  <button
                    type="button"
                    onClick={() => setActiveEmbed({ name: f.name, url: f.embedUrl })}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold hover:opacity-90 transition"
                    style={primaryBtnStyle}
                  >
                    {block.data?.ctaLabel || 'Open Form'} <ArrowRight size={13} />
                  </button>
                ) : (
                  <a
                    href={f.publicUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold hover:opacity-90 transition"
                    style={primaryBtnStyle}
                  >
                    {block.data?.ctaLabel || 'Open Form'} <ExternalLink size={12} />
                  </a>
                )}
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div className={`grid gap-5 ${colsCls}`}>
          {filtered.map((f: any) => (
            <article key={f.id} className="p-6 border flex flex-col shadow-sm" style={cardStyle}>
              <h3 className="font-bold text-lg mb-2">{f.name}</h3>
              {f.description && (
                <p className="text-sm leading-relaxed mb-5 line-clamp-3" style={{ color: 'var(--site-muted)' }}>
                  {f.description}
                </p>
              )}
              <div className="mt-auto pt-2 flex items-center gap-2">
                {openInModal && f.embedUrl ? (
                  <button
                    type="button"
                    onClick={() => setActiveEmbed({ name: f.name, url: f.embedUrl })}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold hover:opacity-90 transition"
                    style={primaryBtnStyle}
                  >
                    {block.data?.ctaLabel || 'Open Form'} <ArrowRight size={13} />
                  </button>
                ) : (
                  <a
                    href={f.publicUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold hover:opacity-90 transition"
                    style={primaryBtnStyle}
                  >
                    {block.data?.ctaLabel || 'Open Form'} <ExternalLink size={12} />
                  </a>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      {activeEmbed &&
        (typeof document !== 'undefined' ? createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={activeEmbed.name}
            className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
            onClick={() => setActiveEmbed(null)}
          >
            <div className="w-full max-w-2xl h-[82dvh] border shadow-2xl overflow-hidden flex flex-col" style={cardStyle} onClick={e => e.stopPropagation()}>
              <div className="px-5 py-3 border-b flex items-center justify-between" style={{ borderColor: 'var(--site-border)', background: 'var(--site-surface-alt)' }}>
                <strong className="text-sm">{activeEmbed.name}</strong>
                <button type="button" onClick={() => setActiveEmbed(null)} aria-label="Close" className="min-w-10 min-h-10 inline-flex items-center justify-center rounded-lg hover:bg-black/10">
                  <X size={18} />
                </button>
              </div>
              <iframe title={activeEmbed.name} src={activeEmbed.url} className="w-full flex-1 border-0 bg-white" />
            </div>
          </div>,
          document.body
        ) : null)}
    </div>
  );
};

// ── 8. Livestream Status & Service Countdown Banner ──────────────────────────
export const NativeLivestreamBannerBlock: React.FC<ExtendedToolBlockProps> = ({
  churchId,
  block,
  churchInfo,
  apiBaseUrl = '',
  onNavigate,
  editable,
  onRequestImagePicker,
}) => {
  const [liveStatus, setLiveStatus] = useState<{ isLive: boolean; liveVideoId?: string; liveTitle?: string; watchUrl?: string } | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [playerOpen, setPlayerOpen] = useState(false);

  useEffect(() => {
    let active = true;
    let lastChecked = 0;
    const poll = () => {
      fetch(`${apiBaseUrl}/api/public/site/${encodeURIComponent(churchId)}/live-status`)
        .then(r => (r.ok ? r.json() : null))
        .then(data => {
          lastChecked = Date.now();
          if (active && data) setLiveStatus(data);
        })
        .catch(() => {});
    };
    poll();
    const timer = setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        poll();
      }
    }, 60_000);
    const onVis = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastChecked > 20_000) {
        poll();
      }
    };
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVis);
    return () => {
      active = false;
      clearInterval(timer);
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVis);
    };
  }, [churchId, apiBaseUrl]);

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const isLive = Boolean(block.data?.forceLive || liveStatus?.isLive);
  const nextService = useMemo(() => computeNextServiceOccurrence(churchInfo?.serviceTimes, new Date(nowMs)), [churchInfo?.serviceTimes, Math.floor(nowMs / 60000)]);
  const countdown = nextService && block.data?.showCountdown !== false ? formatCountdownParts(nextService.targetDate.getTime(), nowMs) : null;
  const watchUrl = block.data?.streamUrl || liveStatus?.watchUrl || churchInfo?.youtubeChannelUrl || '/sermons';
  const bg = getBlockBackgroundConfig(block);
  const hasCardBg = Boolean(bg && bg.placement === 'card');
  const hasSectionBg = Boolean(bg && bg.placement === 'section');
  const useLightText = hasCardBg || hasSectionBg ? !bg!.isLightOverlay : isLive || block.variant === 'accent';

  return (
    <div
      className={`p-7 @site-sm/site:p-10 relative overflow-hidden isolate ${hasSectionBg ? '' : 'border shadow-sm'}`}
      style={
        hasSectionBg
          ? { background: 'transparent', color: useLightText ? '#ffffff' : '#0f172a' }
          : hasCardBg
          ? {
              borderColor: isLive ? '#dc2626' : 'transparent',
              borderRadius: 'var(--site-radius-card)',
              color: useLightText ? '#ffffff' : '#0f172a',
            }
          : isLive
          ? { background: '#991b1b', color: '#ffffff', borderColor: '#dc2626', borderRadius: 'var(--site-radius-card)' }
          : block.variant === 'accent'
          ? { background: 'var(--site-primary)', color: 'var(--site-primary-fg)', borderColor: 'transparent', borderRadius: 'var(--site-radius-card)' }
          : cardStyle
      }
    >
      {hasCardBg && bg && <BlockBackgroundLayers bg={bg} extraDarken={isLive} />}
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
      <div className="relative z-10 flex flex-col @site-lg/site:flex-row @site-lg/site:items-center justify-between gap-6">
        <div className="space-y-2 max-w-2xl">
          <div className="inline-flex items-center gap-2 text-xs font-extrabold uppercase tracking-[0.18em]">
            {isLive ? (
              <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-red-500 text-white">
                <span className="w-2 h-2 rounded-full bg-white animate-ping" /> LIVE NOW
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 opacity-85">
                <Radio size={14} /> {block.eyebrow || 'Worship Online'}
              </span>
            )}
          </div>
          <h2
            className="text-2xl @site-sm/site:text-4xl font-bold leading-tight"
            style={{ fontFamily: 'var(--site-font-heading)', textTransform: 'var(--site-heading-transform)' as any }}
          >
            {isLive && liveStatus?.liveTitle ? liveStatus.liveTitle : block.heading || 'Join Us Live This Sunday'}
          </h2>
          {block.subheading && <p className="text-sm @site-sm/site:text-base opacity-90">{block.subheading}</p>}
          {!isLive && nextService && (
            <p className="text-xs font-bold opacity-85 pt-1">
              Next Gathering: {nextService.day} at {nextService.timeText} — {nextService.label}
            </p>
          )}
        </div>

        <div className="flex flex-col @site-sm/site:flex-row @site-lg/site:flex-col items-start @site-sm/site:items-center @site-lg/site:items-end gap-4 shrink-0">
          {!isLive && countdown && (
            <div className="grid grid-cols-4 gap-2">
              {[
                { label: 'Days', val: countdown.days },
                { label: 'Hrs', val: countdown.hours },
                { label: 'Min', val: countdown.mins },
                { label: 'Sec', val: countdown.secs },
              ].map(u => (
                <div
                  key={u.label}
                  className="px-3 py-2 rounded-xl backdrop-blur-xs text-center min-w-[58px]"
                  style={{
                    background: useLightText ? 'rgba(0,0,0,0.28)' : 'rgba(15,23,42,0.08)',
                  }}
                >
                  <div className="text-xl font-extrabold tabular-nums leading-none">{String(u.val).padStart(2, '0')}</div>
                  <div className="text-[10px] font-bold uppercase tracking-wider opacity-80 mt-1">{u.label}</div>
                </div>
              ))}
            </div>
          )}

          {isLive && liveStatus?.liveVideoId ? (
            <button
              type="button"
              onClick={() => setPlayerOpen(true)}
              className="inline-flex items-center gap-2 px-7 py-3.5 text-sm font-bold bg-white text-slate-900 shadow-lg hover:scale-[1.02] transition"
              style={{ borderRadius: 'var(--site-radius-btn)' }}
            >
              <Play size={16} /> {block.data?.liveLabel || 'Watch Live Now'}
            </button>
          ) : (
            <a
              href={isLive ? watchUrl : block.data?.offlineHref || '/sermons'}
              onClick={e => {
                const target = isLive ? watchUrl : block.data?.offlineHref || '/sermons';
                if (onNavigate && target.startsWith('/')) {
                  e.preventDefault();
                  onNavigate(target);
                }
              }}
              target={(isLive ? watchUrl : block.data?.offlineHref || '').startsWith('http') ? '_blank' : undefined}
              rel={(isLive ? watchUrl : block.data?.offlineHref || '').startsWith('http') ? 'noopener noreferrer' : undefined}
              className="inline-flex items-center gap-2 px-7 py-3.5 text-sm font-bold shadow hover:opacity-90 transition"
              style={
                useLightText
                  ? { background: '#ffffff', color: '#0f172a', borderRadius: 'var(--site-radius-btn)' }
                  : primaryBtnStyle
              }
            >
              <Play size={15} /> {isLive ? block.data?.liveLabel || 'Watch Live Now' : block.data?.offlineLabel || 'Watch Recent Sermons'}
            </a>
          )}
        </div>
      </div>

      {playerOpen &&
        liveStatus?.liveVideoId &&
        (typeof document !== 'undefined' ? createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Live Worship Stream"
            className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
            onClick={() => setPlayerOpen(false)}
          >
            <div className="w-full max-w-4xl bg-black rounded-2xl overflow-hidden shadow-2xl" onClick={e => e.stopPropagation()}>
              <div className="px-4 py-2.5 bg-slate-900 text-white flex items-center justify-between text-xs font-bold">
                <span>LIVE: {liveStatus.liveTitle || 'Worship Service'}</span>
                <button type="button" onClick={() => setPlayerOpen(false)} aria-label="Close" className="min-w-10 min-h-10 inline-flex items-center justify-center rounded-lg hover:bg-white/15"><X size={18} /></button>
              </div>
              <div className="aspect-video w-full">
                <iframe
                  title="Live Stream"
                  src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(liveStatus.liveVideoId)}?autoplay=1&rel=0`}
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                  className="w-full h-full border-0"
                />
              </div>
            </div>
          </div>,
          document.body
        ) : null)}
    </div>
  );
};

// ── 9. Prayer Request Intake & Interactive Public Prayer Wall ────────────────
export const NativePrayerRequestBlock: React.FC<ExtendedToolBlockProps> = ({
  churchId,
  block,
  apiBaseUrl = '',
  onNavigate,
}) => {
  const showWall = block.data?.showPrayerWall !== false;
  const allowPublicOption = block.data?.allowPublicOption !== false;
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [request, setRequest] = useState('');
  const [isPrivate, setIsPrivate] = useState(!allowPublicOption);
  const [isAnonymous, setIsAnonymous] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submittedMsg, setSubmittedMsg] = useState('');
  const [error, setError] = useState('');
  const [prayers, setPrayers] = useState<Array<{ id: string; displayName: string; request: string; prayedCount: number; createdAt: string }>>([]);
  const [prayedIds, setPrayedIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!showWall) return;
    let active = true;
    const limit = Number(block.data?.maxWallItems || 12);
    fetch(`${apiBaseUrl}/api/public/site/${encodeURIComponent(churchId)}/prayers?limit=${limit}`)
      .then(r => (r.ok ? r.json() : { prayers: [] }))
      .then(data => {
        if (active) setPrayers(Array.isArray(data?.prayers) ? data.prayers : []);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [churchId, showWall, block.data?.maxWallItems, apiBaseUrl]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!request.trim()) return;
    setSubmitting(true);
    setError('');
    setSubmittedMsg('');
    try {
      const resp = await fetch(`${apiBaseUrl}/api/public/site/${encodeURIComponent(churchId)}/prayer`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          email: email.trim(),
          request: request.trim(),
          isPrivate: allowPublicOption ? isPrivate : true,
          isAnonymous,
          requireApproval: Boolean(block.data?.requireApproval),
        }),
      });
      const json = await resp.json().catch(() => ({}));
      if (!resp.ok) throw new Error(json.error || 'Could not submit prayer request');
      if (json.postedToWall && json.prayer) {
        setPrayers(prev => [json.prayer, ...prev]);
        setSubmittedMsg('Your prayer request has been shared with our church prayer wall and pastoral team.');
      } else {
        setSubmittedMsg('Thank you. Your confidential prayer request has been sent to our pastoral team.');
      }
      setName('');
      setEmail('');
      setRequest('');
    } catch (err: any) {
      setError(err?.message || 'Unable to submit right now.');
    } finally {
      setSubmitting(false);
    }
  };

  const handlePray = async (prayerId: string) => {
    if (prayedIds[prayerId]) return;
    setPrayedIds(p => ({ ...p, [prayerId]: true }));
    setPrayers(prev => prev.map(p => (p.id === prayerId ? { ...p, prayedCount: p.prayedCount + 1 } : p)));
    try {
      await fetch(
        `${apiBaseUrl}/api/public/site/${encodeURIComponent(churchId)}/prayer/${encodeURIComponent(prayerId)}/pray`,
        { method: 'POST' }
      );
    } catch {
      // optimistic UI kept
    }
  };

  return (
    <div>
      <SectionHeading block={block} onNavigate={onNavigate} />
      <div className={showWall ? 'grid @site-lg/site:grid-cols-12 gap-8 items-start' : 'max-w-2xl mx-auto'}>
        <form onSubmit={handleSubmit} className={`${showWall ? '@site-lg/site:col-span-5' : ''} p-6 @site-sm/site:p-8 border shadow-sm space-y-4`} style={cardStyle}>
          <div className="grid @site-sm/site:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold mb-1">Your Name</label>
              <input
                type="text"
                autoComplete="name"
                value={name}
                onChange={e => setName(e.target.value)}
                placeholder="First & last name"
                className="w-full px-3.5 py-2.5 text-base @site-sm/site:text-sm border rounded-xl bg-transparent outline-none"
                style={{ borderColor: 'var(--site-border)' }}
              />
            </div>
            <div>
              <label className="block text-xs font-bold mb-1">Email (Optional)</label>
              <input
                type="email"
                autoComplete="email"
                autoCorrect="off"
                autoCapitalize="none"
                value={email}
                onChange={e => setEmail(e.target.value)}
                placeholder="If you'd like follow-up"
                className="w-full px-3.5 py-2.5 text-base @site-sm/site:text-sm border rounded-xl bg-transparent outline-none"
                style={{ borderColor: 'var(--site-border)' }}
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold mb-1">How can we pray for you? *</label>
            <textarea
              rows={4}
              required
              value={request}
              onChange={e => setRequest(e.target.value)}
              placeholder="Share your request or praise report..."
              className="w-full px-3.5 py-2.5 text-base @site-sm/site:text-sm border rounded-xl bg-transparent outline-none"
              style={{ borderColor: 'var(--site-border)' }}
            />
          </div>

          {allowPublicOption && (
            <div className="space-y-2 pt-1">
              <div className="grid grid-cols-1 @site-sm/site:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setIsPrivate(true)}
                  className="min-h-11 p-2.5 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition"
                  style={isPrivate ? primaryBtnStyle : { borderColor: 'var(--site-border)' }}
                >
                  <Lock size={13} /> Pastors Only
                </button>
                <button
                  type="button"
                  onClick={() => setIsPrivate(false)}
                  className="min-h-11 p-2.5 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition"
                  style={!isPrivate ? primaryBtnStyle : { borderColor: 'var(--site-border)' }}
                >
                  <Globe size={13} /> Share on Wall
                </button>
              </div>
              {!isPrivate && (
                <label className="flex items-center gap-2 min-h-11 text-xs cursor-pointer">
                  <input type="checkbox" checked={isAnonymous} onChange={e => setIsAnonymous(e.target.checked)} />
                  Post anonymously on the prayer wall
                </label>
              )}
            </div>
          )}

          {submittedMsg && (
            <p className="text-xs font-semibold text-emerald-600 flex items-start gap-1.5">
              <CheckCircle2 size={15} className="shrink-0 mt-0.5" /> {submittedMsg}
            </p>
          )}
          {error && <p className="text-xs text-red-500 font-medium">{error}</p>}

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-3 text-sm font-bold inline-flex items-center justify-center gap-2 hover:opacity-90 transition disabled:opacity-50"
            style={primaryBtnStyle}
          >
            {submitting && <Loader2 size={15} className="animate-spin" />}
            {block.data?.submitLabel || 'Submit Prayer Request'}
          </button>
        </form>

        {showWall && (
          <div className="@site-lg/site:col-span-7 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold">Church Prayer Wall</h3>
              <span className="text-xs font-semibold" style={{ color: 'var(--site-muted)' }}>
                Tap &ldquo;I Prayed&rdquo; to encourage a brother or sister
              </span>
            </div>
            {prayers.length === 0 ? (
              <div className="p-8 border text-center" style={cardStyle}>
                <Heart className="mx-auto mb-2 opacity-50" size={24} />
                <p className="text-sm" style={{ color: 'var(--site-muted)' }}>
                  No public prayer requests posted yet. Be the first to share a request or praise report.
                </p>
              </div>
            ) : (
              <div className="grid @site-sm/site:grid-cols-2 gap-4">
                {prayers.map(p => (
                  <article key={p.id} className="p-5 border flex flex-col justify-between gap-4 shadow-xs" style={cardStyle}>
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-2">
                        <span className="text-xs font-bold" style={{ color: 'var(--site-primary)' }}>
                          {p.displayName}
                        </span>
                        {p.createdAt && (
                          <span className="text-[11px]" style={{ color: 'var(--site-muted)' }}>
                            {new Date(p.createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                          </span>
                        )}
                      </div>
                      <p className="text-sm leading-relaxed whitespace-pre-line">{p.request}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handlePray(p.id)}
                      className="self-start inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-bold border transition"
                      style={
                        prayedIds[p.id]
                          ? primaryBtnStyle
                          : { borderColor: 'var(--site-border)', background: 'var(--site-surface-alt)' }
                      }
                    >
                      <Heart size={13} fill={prayedIds[p.id] ? 'currentColor' : 'none'} />
                      {prayedIds[p.id] ? 'Prayed' : 'I Prayed'} ({p.prayedCount})
                    </button>
                  </article>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

// ── 10. Sermon Podcast / Audio Feed Player ───────────────────────────────────
export const NativePodcastBlock: React.FC<ExtendedToolBlockProps> = ({
  churchId,
  block,
  churchInfo,
  apiBaseUrl = '',
  onNavigate,
}) => {
  const fallbackSocialPodcast = String(churchInfo?.socialLinks?.podcast || '').trim();
  const fallbackLooksLikeWebDirectory = /podcasts\.apple\.com|open\.spotify\.com/i.test(fallbackSocialPodcast);
  const rssFeedUrl = String(
    block.data?.rssFeedUrl || (!fallbackLooksLikeWebDirectory ? fallbackSocialPodcast : '')
  ).trim();
  const appleUrl = String(
    block.data?.applePodcastsUrl || (/podcasts\.apple\.com/i.test(fallbackSocialPodcast) ? fallbackSocialPodcast : '')
  ).trim();
  const spotifyUrl = String(
    block.data?.spotifyUrl || (/open\.spotify\.com/i.test(fallbackSocialPodcast) ? fallbackSocialPodcast : '')
  ).trim();
  const maxEpisodes = Math.max(1, Math.min(24, Number(block.data?.maxEpisodes || 8)));

  const [feed, setFeed] = useState<ParsedPodcastFeed | null>(null);
  const [loading, setLoading] = useState(Boolean(rssFeedUrl));
  const [activeEp, setActiveEp] = useState<ParsedPodcastEpisode | null>(null);
  const [playing, setPlaying] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    if (!rssFeedUrl || !/^https?:\/\//i.test(rssFeedUrl)) {
      setFeed(null);
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    fetch(
      `${apiBaseUrl}/api/public/site/${encodeURIComponent(churchId)}/podcast?feedUrl=${encodeURIComponent(
        rssFeedUrl
      )}&limit=${maxEpisodes}`
    )
      .then(r => (r.ok ? r.json() : null))
      .then((data: ParsedPodcastFeed | null) => {
        if (!active) return;
        setFeed(data);
        if (data?.episodes?.[0]) setActiveEp(data.episodes[0]);
      })
      .catch(() => {
        if (active) setFeed(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [churchId, rssFeedUrl, maxEpisodes, apiBaseUrl]);

  const selectEpisode = (ep: ParsedPodcastEpisode) => {
    setActiveEp(ep);
    setTimeout(() => {
      if (audioRef.current) {
        audioRef.current.load();
        audioRef.current.play().then(() => setPlaying(true)).catch(() => setPlaying(false));
      }
    }, 30);
  };

  return (
    <div>
      <SectionHeading block={block} onNavigate={onNavigate} />

      {(appleUrl || spotifyUrl || rssFeedUrl) && (
        <div className="flex flex-wrap gap-2 mb-6">
          {appleUrl && (
            <a
              href={appleUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold border hover:opacity-85 transition"
              style={cardStyle}
            >
              Apple Podcasts <ExternalLink size={12} />
            </a>
          )}
          {spotifyUrl && (
            <a
              href={spotifyUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold border hover:opacity-85 transition"
              style={cardStyle}
            >
              Spotify <ExternalLink size={12} />
            </a>
          )}
          {rssFeedUrl && (
            <a
              href={rssFeedUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold border hover:opacity-85 transition"
              style={cardStyle}
            >
              RSS Feed <ExternalLink size={12} />
            </a>
          )}
        </div>
      )}

      {loading ? (
        <div className="h-52 animate-pulse border" style={{ ...cardStyle, opacity: 0.6 }} />
      ) : !feed || feed.episodes.length === 0 ? (
        <div className="p-8 border text-center" style={cardStyle}>
          <Headphones className="mx-auto mb-3 opacity-50" size={28} />
          <p className="font-semibold">Connect your Sermon Podcast RSS Feed</p>
          <p className="text-sm mt-1 max-w-md mx-auto" style={{ color: 'var(--site-muted)' }}>
            Paste your church podcast RSS URL (Anchor/Spotify, Buzzsprout, Podbean, Subsplash, etc.) in the inspector to stream episodes right on your website.
          </p>
        </div>
      ) : (
        <div className="border shadow-sm overflow-hidden" style={cardStyle}>
          {/* Featured Audio Player */}
          {activeEp && (
            <div className="p-6 border-b flex flex-col @site-sm/site:flex-row gap-5 items-center" style={{ background: 'var(--site-surface-alt)', borderColor: 'var(--site-border)' }}>
              {(activeEp.imageUrl || feed.imageUrl) && (
                <img
                  src={activeEp.imageUrl || feed.imageUrl}
                  alt={feed.title}
                  className="w-24 h-24 rounded-2xl object-cover shrink-0 shadow"
                />
              )}
              <div className="flex-1 min-w-0 w-full space-y-2">
                <div className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--site-primary)' }}>
                  {feed.title}
                </div>
                <h3 className="text-lg font-bold leading-snug">{activeEp.title}</h3>
                {activeEp.description && (
                  <p className="text-xs line-clamp-2" style={{ color: 'var(--site-muted)' }}>
                    {activeEp.description}
                  </p>
                )}
                <audio
                  ref={audioRef}
                  controls
                  preload="metadata"
                  src={activeEp.audioUrl}
                  onPlay={() => setPlaying(true)}
                  onPause={() => setPlaying(false)}
                  className="w-full mt-2"
                />
              </div>
            </div>
          )}

          {/* Episode List */}
          <div className="divide-y" style={{ borderColor: 'var(--site-border)' }}>
            {feed.episodes.map(ep => {
              const isCurrent = activeEp?.id === ep.id;
              return (
                <button
                  key={ep.id}
                  type="button"
                  onClick={() => selectEpisode(ep)}
                  className="w-full text-left px-5 py-4 flex items-center justify-between gap-4 hover:opacity-85 transition"
                  style={{
                    background: isCurrent ? 'var(--site-surface-alt)' : 'transparent',
                    borderColor: 'var(--site-border)',
                  }}
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <span
                      className="w-9 h-9 rounded-full flex items-center justify-center shrink-0"
                      style={isCurrent ? primaryBtnStyle : { background: 'var(--site-surface-alt)', color: 'var(--site-primary)' }}
                    >
                      {isCurrent && playing ? <Pause size={14} /> : <Play size={14} />}
                    </span>
                    <div className="min-w-0">
                      <div className="font-bold text-sm truncate">{ep.title}</div>
                      <div className="text-xs" style={{ color: 'var(--site-muted)' }}>
                        {[
                          ep.publishedAt ? new Date(ep.publishedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '',
                          ep.duration || '',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                    </div>
                  </div>
                  <span className="text-xs font-bold shrink-0" style={{ color: 'var(--site-primary)' }}>
                    {isCurrent ? 'Playing' : 'Listen'}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
