/**
 * Theme-native renderers for all Barnabas Website Tools (Events, Registrations,
 * Groups, YouTube Sermons, Custom Forms, Pledge Campaigns, Newsletter, Photo Galleries, Giving).
 *
 * All data is fetched exclusively from edge-cached server-side public APIs (Admin SDK),
 * eliminating client Firestore permission errors and iframe embed friction.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Calendar,
  Clock,
  MapPin,
  Users,
  Play,
  Heart,
  Mail,
  CheckCircle2,
  ExternalLink,
  Search,
  Loader2,
  Images,
  Image as ImageIcon,
  ArrowRight,
  X,
  Code2,
  ShieldCheck,
  ChevronLeft,
  ChevronRight,
  Sparkles,
  Target,
  Award,
  DollarSign,
  Move,
  Smartphone,
  RefreshCw,
  Lock,
  Building2,
  Receipt,
} from 'lucide-react';
import { getSiteTheme } from '../../constants/siteThemes';
import { sanitizeHtml } from '../../services/sanitizeHtml';
import {
  DEFAULT_GIVING_HIGHLIGHTS,
  DEFAULT_GIVING_SCRIPTURE,
  DIRECT_EXTERNAL_IFRAME_ALLOW,
  DIRECT_EXTERNAL_IFRAME_SANDBOX,
  extractDirectExternalIframeEmbed,
  formatChurchGivingAddress,
  getBlockBackgroundConfig,
  getBlockImageFocus,
  getImageFocusCssStyle,
  isChurchCenterGivingUrl,
  normalizeImageFocus,
  normalizeWidgetPhotoSize,
  PLEDGE_ACCENT_PALETTES,
  resolvePledgeCampaignDisplayConfig,
  resolveRatioScaledPhotoHeight,
} from '../../shared/siteToolHelpers';
import { BlockBackgroundLayers } from './BlockBackgroundLayers';
import { CanvasPhotoDragOverlay } from './ImagePositionEditor';
import { PledgeCampaignWidget, formatShortDate } from '../widgets/PledgeCampaignWidget';
import type {
  SiteBlock,
  SiteChurchInfo,
  SiteImageFocus,
  SiteSermon,
  SiteThemeId,
  SiteYoutubePlaylist,
  SiteYoutubeSettings,
} from '../../types/siteBuilder';
export {
  NativeSermonsBlock,
  NativeYoutubeLiveBlock,
  NativeYoutubeFeaturedBlock,
  NativeYoutubeShortsBlock,
  NativeYoutubePlaylistsBlock,
} from './NativeYoutubeBlocks';
export {
  NativeFeaturedEventBlock,
  NativeBulletinBlock,
  NativePollBlock,
  NativeAssessmentBlock,
  NativeSermonNotesBlock,
  NativePhotoUploadBlock,
  NativeFormsDirectoryBlock,
  NativeLivestreamBannerBlock,
  NativePrayerRequestBlock,
  NativePodcastBlock,
} from './NativeExtendedToolBlocks';

interface ToolBlockProps {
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
  onUpdateImageFocus?: (
    blockId: string,
    target: { kind: 'image' | 'item' | 'background'; key: string; index?: number },
    focus: SiteImageFocus
  ) => void;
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
}) => (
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

function formatEventDate(raw?: string): { month: string; day: string; full: string; time: string; numeric: string; monthKey: string; monthLabel: string } {
  if (!raw) return { month: 'SOON', day: '•', full: 'Upcoming', time: '', numeric: 'TBD', monthKey: '', monthLabel: '' };
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return { month: 'EVENT', day: '•', full: raw, time: '', numeric: raw, monthKey: '', monthLabel: '' };
  return {
    month: d.toLocaleDateString('en-US', { month: 'short' }).toUpperCase(),
    day: String(d.getDate()),
    full: d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }),
    time: d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }),
    numeric: `${d.getMonth() + 1}/${d.getDate()}/${String(d.getFullYear()).slice(-2)}`,
    monthKey: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`,
    monthLabel: d.toLocaleDateString('en-US', { month: 'short', year: 'numeric' }),
  };
}

function getColsClass(gridCols?: string): string {
  if (gridCols === '2') return 'grid-cols-1 @site-sm/site:grid-cols-2';
  if (gridCols === '4') return 'grid-cols-1 @site-sm/site:grid-cols-2 @site-lg/site:grid-cols-4';
  return 'grid-cols-1 @site-sm/site:grid-cols-2 @site-lg/site:grid-cols-3';
}

function buildGoogleCalendarUrl(ev: any): string {
  const title = encodeURIComponent(ev.name || ev.title || 'Church Event');
  const details = encodeURIComponent(String(ev.description || '').replace(/<[^>]+>/g, '').slice(0, 600));
  const loc = encodeURIComponent(ev.location || '');
  const raw = ev.startsAt || ev.starts_at || ev.date;
  const start = raw ? new Date(raw) : null;
  if (!start || Number.isNaN(start.getTime())) {
    return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${title}&details=${details}&location=${loc}`;
  }
  const endRaw = ev.endsAt || ev.ends_at;
  const end = endRaw && !Number.isNaN(new Date(endRaw).getTime()) ? new Date(endRaw) : new Date(start.getTime() + 60 * 60 * 1000);
  const fmt = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${title}&dates=${fmt(start)}/${fmt(end)}&details=${details}&location=${loc}`;
}

// ── 1. Live PCO Events & Registrations ───────────────────────────────────────
export const NativeEventsBlock: React.FC<ToolBlockProps> = ({
  churchId,
  block,
  themeId,
  apiBaseUrl = '',
  onNavigate,
}) => {
  const theme = getSiteTheme(themeId);
  const isRegs = block.type === 'tool_registrations' || block.data?.source === 'registrations';
  const includeArchived = Boolean(block.data?.includeArchived);
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [selectedMonth, setSelectedMonth] = useState<string>('all');
  const [selectedTag, setSelectedTag] = useState<string>('');
  const [selectedLocation, setSelectedLocation] = useState<string>('');
  const [selectedEvent, setSelectedEvent] = useState<any | null>(null);
  const [monthCursor, setMonthCursor] = useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const [selectedDayKey, setSelectedDayKey] = useState<string>('');
  const calDetailRef = useRef<HTMLDivElement | null>(null);

  const selectCalendarDay = (dayKey: string, singleEvent?: any) => {
    if (singleEvent && (typeof window === 'undefined' || window.innerWidth >= 640)) {
      setSelectedEvent(singleEvent);
    }
    setSelectedDayKey(dayKey);
    if (typeof window !== 'undefined' && window.innerWidth < 640) {
      window.setTimeout(() => {
        calDetailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }, 40);
    }
  };

  const themePrefersRows = theme.layout.eventsVariant === 'tabular_rows' || theme.layout.eventsVariant === 'sharp_list';
  const configuredLayout = String(
    block.data?.layout || (!isRegs && themePrefersRows ? 'table' : 'cards')
  );
  const [activeLayout, setActiveLayout] = useState<string>(configuredLayout);

  useEffect(() => {
    setActiveLayout(configuredLayout);
  }, [configuredLayout]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    const endpoint = isRegs ? 'registrations' : 'events';
    const qs = isRegs && includeArchived ? '?includeArchived=true' : '';
    fetch(`${apiBaseUrl}/api/public/${endpoint}/${encodeURIComponent(churchId)}${qs}`)
      .then(r => (r.ok ? r.json() : []))
      .then(data => {
        if (!active) return;
        const list = Array.isArray(data) ? data : Array.isArray(data?.events) ? data.events : [];
        setItems(list);
      })
      .catch(() => {
        if (active) setItems([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [churchId, isRegs, includeArchived, apiBaseUrl]);

  const preFiltered = useMemo(() => {
    let list = items;
    const now = new Date();
    if (isRegs) {
      const dateFilter = String(block.data?.dateFilter || 'future');
      if (dateFilter === 'future') {
        list = list.filter(ev => {
          const raw = ev.startsAt || ev.starts_at || ev.date;
          if (!raw) return true;
          const d = new Date(raw);
          return Number.isNaN(d.getTime()) || d >= now;
        });
      } else if (dateFilter === 'month') {
        const mStart = new Date(now.getFullYear(), now.getMonth(), 1);
        const mEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59);
        list = list.filter(ev => {
          const raw = ev.startsAt || ev.starts_at || ev.date;
          if (!raw) return false;
          const d = new Date(raw);
          return !Number.isNaN(d.getTime()) && d >= mStart && d <= mEnd;
        });
      }
    }
    const tagFilter = String(block.data?.tagFilter || '').trim().toLowerCase();
    if (tagFilter) {
      list = list.filter(ev => {
        const tagsArr: string[] = Array.isArray(ev.tags) ? ev.tags : [];
        return (
          tagsArr.some(t => t.toLowerCase().includes(tagFilter)) ||
          `${ev.name || ev.title || ''} ${ev.description || ''}`.toLowerCase().includes(tagFilter)
        );
      });
    }
    return list;
  }, [items, isRegs, block.data?.dateFilter, block.data?.tagFilter]);

  const monthBuckets = useMemo(() => {
    const map = new Map<string, string>();
    for (const ev of preFiltered) {
      const dt = formatEventDate(ev.starts_at || ev.startTime || ev.date || ev.startsAt);
      if (dt.monthKey) map.set(dt.monthKey, dt.monthLabel);
    }
    return Array.from(map.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [preFiltered]);

  const uniqueTags = useMemo(() => {
    const set = new Set<string>();
    for (const ev of preFiltered) {
      if (Array.isArray(ev.tags)) ev.tags.forEach((t: string) => t && set.add(t));
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [preFiltered]);

  const uniqueLocations = useMemo(() => {
    const set = new Set<string>();
    for (const ev of preFiltered) {
      if (ev.location && String(ev.location).trim()) set.add(String(ev.location).trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [preFiltered]);

  const rawMax = Number(block.data?.maxItems ?? 6);
  const maxItems = Number.isFinite(rawMax) && rawMax > 0 ? rawMax : 0;
  const showFilters = Boolean(block.data?.showSearch || block.data?.showFilters);
  const showTagFilters = Boolean(block.data?.showTagFilters);
  const showLocationFilters = Boolean(block.data?.showLocationFilters);
  const gridCols = String(block.data?.gridCols || '3');
  const ratioMode = String(block.data?.imageRatio || '16:9');
  const ratioCls =
    ratioMode === '1:1' ? 'aspect-square' : ratioMode === 'auto' ? '' : 'aspect-video';
  const ratioCss =
    ratioMode === '1:1' ? '1 / 1' : ratioMode === 'auto' ? undefined : '16 / 9';
  const imgFitCls = block.data?.imageFit === 'cover' ? 'object-cover' : 'object-contain';
  const photoSize = normalizeWidgetPhotoSize(block.data?.photoSize, 120, 420);
  const scaledPhotoHeight = resolveRatioScaledPhotoHeight(photoSize, ratioMode, {
    baseline: '16:9',
    min: 110,
    max: 560,
  });
  const useNaturalAutoImg = ratioMode === 'auto' && !scaledPhotoHeight;

  const filtered = useMemo(() => {
    let list = preFiltered;
    if (showFilters && activeLayout !== 'month') {
      if (selectedMonth !== 'all') {
        list = list.filter(ev => formatEventDate(ev.starts_at || ev.startTime || ev.date || ev.startsAt).monthKey === selectedMonth);
      }
      if (search.trim()) {
        const q = search.toLowerCase();
        list = list.filter(ev =>
          `${ev.name || ev.title || ''} ${ev.location || ''} ${ev.description || ''} ${(ev.tags || []).join(' ')}`.toLowerCase().includes(q)
        );
      }
      if (showTagFilters && selectedTag) {
        list = list.filter(ev => Array.isArray(ev.tags) && ev.tags.includes(selectedTag));
      }
      if (showLocationFilters && selectedLocation) {
        list = list.filter(ev => String(ev.location || '').trim() === selectedLocation);
      }
    }
    return maxItems > 0 && activeLayout !== 'month' ? list.slice(0, maxItems) : list;
  }, [preFiltered, showFilters, showTagFilters, showLocationFilters, selectedMonth, search, selectedTag, selectedLocation, maxItems, activeLayout]);

  const featuredHeroEvent = useMemo(() => {
    if (isRegs || !block.data?.showFeaturedHero || preFiltered.length === 0) return null;
    return preFiltered.find(ev => ev.featured) || preFiltered[0];
  }, [isRegs, block.data?.showFeaturedHero, preFiltered]);

  const eventsByDay = useMemo(() => {
    const map = new Map<string, any[]>();
    for (const ev of preFiltered) {
      const raw = ev.starts_at || ev.startTime || ev.date || ev.startsAt;
      if (!raw) continue;
      const d = new Date(raw);
      if (Number.isNaN(d.getTime())) continue;
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const arr = map.get(key) || [];
      arr.push(ev);
      map.set(key, arr);
    }
    return map;
  }, [preFiltered]);

  const getHref = (ev: any) => ev.registrationUrl || ev.registration_url || ev.publicUrl || ev.public_url || ev.url || '';
  const getImg = (ev: any) => ev.imageUrl || ev.image_url || ev.logoUrl || ev.logo_url || ev.image || '';
  const calendarUrl = preFiltered[0]?.churchCenterCalendarUrl || '';

  const renderMonthCalendar = () => {
    const year = monthCursor.getFullYear();
    const month = monthCursor.getMonth();
    const firstWeekday = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const cells: Array<{ day: number | null; key: string }> = [];
    for (let i = 0; i < firstWeekday; i++) cells.push({ day: null, key: `pad_${i}` });
    for (let day = 1; day <= daysInMonth; day++) {
      const key = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      cells.push({ day, key });
    }
    const todayKey = (() => {
      const t = new Date();
      return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
    })();
    const activeDayEvents = selectedDayKey ? eventsByDay.get(selectedDayKey) || [] : [];

    return (
      <div className="space-y-5">
        <div className="border overflow-hidden shadow-sm" style={cardStyle}>
          <div
            className="px-5 py-4 border-b flex items-center justify-between gap-3"
            style={{ background: 'var(--site-surface-alt)', borderColor: 'var(--site-border)' }}
          >
            <h3 className="text-lg font-bold" style={sectionTitleStyle}>
              {monthCursor.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}
            </h3>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setMonthCursor(new Date(year, month - 1, 1))}
                className="p-2 rounded-lg border hover:opacity-80"
                style={{ borderColor: 'var(--site-border)' }}
                aria-label="Previous month"
              >
                <ChevronLeft size={16} />
              </button>
              <button
                type="button"
                onClick={() => {
                  const now = new Date();
                  setMonthCursor(new Date(now.getFullYear(), now.getMonth(), 1));
                  selectCalendarDay(todayKey);
                }}
                className="px-3 py-1.5 min-h-10 text-xs font-bold rounded-lg border hover:opacity-80"
                style={{ borderColor: 'var(--site-border)' }}
              >
                Today
              </button>
              <button
                type="button"
                onClick={() => setMonthCursor(new Date(year, month + 1, 1))}
                className="min-w-10 min-h-10 inline-flex items-center justify-center rounded-lg border hover:opacity-80"
                style={{ borderColor: 'var(--site-border)' }}
                aria-label="Next month"
              >
                <ChevronRight size={16} />
              </button>
            </div>
          </div>
          <div className="grid grid-cols-7 border-b text-center text-[11px] font-bold uppercase tracking-wider py-2" style={{ borderColor: 'var(--site-border)', color: 'var(--site-muted)' }}>
            {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(d => (
              <div key={d}>
                <span>{d[0]}</span>
                <span className="hidden @site-sm/site:inline">{d.slice(1)}</span>
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7">
            {cells.map(cell => {
              const dayEvs = cell.day ? eventsByDay.get(cell.key) || [] : [];
              const isSelected = cell.day !== null && selectedDayKey === cell.key;
              const isToday = cell.key === todayKey;
              return (
                <button
                  key={cell.key}
                  type="button"
                  disabled={cell.day === null}
                  aria-label={
                    cell.day
                      ? `${monthCursor.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })} ${cell.day}${dayEvs.length ? `, ${dayEvs.length} event${dayEvs.length === 1 ? '' : 's'}` : ''}`
                      : undefined
                  }
                  onClick={() => {
                    if (!cell.day) return;
                    selectCalendarDay(cell.key, dayEvs.length === 1 ? dayEvs[0] : undefined);
                  }}
                  className="min-h-12 @site-sm/site:min-h-[100px] p-1 @site-sm/site:p-2 border-r border-b flex flex-col items-center @site-sm/site:items-stretch justify-start gap-1 text-center @site-sm/site:text-left align-top transition disabled:opacity-40"
                  style={{
                    borderColor: 'var(--site-border)',
                    background: isSelected ? 'var(--site-surface-alt)' : 'transparent',
                    boxShadow: isSelected ? 'inset 0 0 0 2px var(--site-primary)' : undefined,
                  }}
                >
                  {cell.day && (
                    <span
                      className="inline-flex items-center justify-center w-6 h-6 rounded-full text-xs font-bold"
                      style={isToday ? primaryBtnStyle : undefined}
                    >
                      {cell.day}
                    </span>
                  )}
                  {dayEvs.length > 0 && (
                    <span className="flex @site-sm/site:hidden items-center justify-center gap-0.5 mt-0.5" aria-hidden="true">
                      {dayEvs.slice(0, 3).map((ev: any, idx: number) => (
                        <span
                          key={ev.id || idx}
                          className="w-1.5 h-1.5 rounded-full"
                          style={{ background: 'var(--site-primary)' }}
                        />
                      ))}
                    </span>
                  )}
                  <div className="hidden @site-sm/site:flex @site-sm/site:flex-col @site-sm/site:gap-1 @site-sm/site:w-full">
                    {dayEvs.length === 1 && getImg(dayEvs[0]) ? (
                      <div
                        className="relative w-full aspect-video rounded overflow-hidden mt-0.5 flex items-center justify-center"
                        style={{ background: 'var(--site-surface-alt)' }}
                      >
                        <img src={getImg(dayEvs[0])} alt={dayEvs[0].name || 'Event'} className={`w-full h-full ${imgFitCls}`} />
                        <div className="absolute inset-x-0 bottom-0 bg-black/65 px-1 py-0.5 text-[9px] font-bold text-white truncate">
                          {dayEvs[0].name || dayEvs[0].title}
                        </div>
                      </div>
                    ) : (
                      <>
                        {dayEvs.slice(0, 2).map((ev: any, idx: number) => (
                          <span
                            key={ev.id || idx}
                            className="block w-full truncate text-[10px] font-semibold px-1.5 py-0.5 rounded"
                            style={{ background: 'var(--site-primary)', color: 'var(--site-primary-fg)' }}
                          >
                            {ev.name || ev.title}
                          </span>
                        ))}
                        {dayEvs.length > 2 && (
                          <span className="text-[10px] font-bold" style={{ color: 'var(--site-primary)' }}>
                            +{dayEvs.length - 2} more
                          </span>
                        )}
                      </>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {selectedDayKey && (
          <div ref={calDetailRef} className="p-5 border space-y-3" style={cardStyle}>
            <div className="text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--site-primary)' }}>
              Events on {selectedDayKey}
            </div>
            {activeDayEvents.length === 0 ? (
              <p className="text-sm" style={{ color: 'var(--site-muted)' }}>No events scheduled on this date.</p>
            ) : (
              activeDayEvents.map((ev: any, idx: number) => {
                const dt = formatEventDate(ev.starts_at || ev.startTime || ev.date || ev.startsAt);
                const href = getHref(ev);
                return (
                  <div key={ev.id || idx} className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t first:border-t-0 first:pt-0" style={{ borderColor: 'var(--site-border)' }}>
                    <div>
                      <button type="button" onClick={() => setSelectedEvent(ev)} className="font-bold text-sm hover:underline text-left">
                        {ev.name || ev.title}
                      </button>
                      <div className="text-xs" style={{ color: 'var(--site-muted)' }}>
                        {dt.time}{ev.location ? ` · ${ev.location}` : ''}
                      </div>
                    </div>
                    {href && (
                      <a href={href} target="_blank" rel="noopener noreferrer" className="px-3.5 py-1.5 text-xs font-bold" style={primaryBtnStyle}>
                        {block.data?.ctaText || 'Details'}
                      </a>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>
    );
  };

  // Table customization options
  const tableStyle = String(block.data?.tableStyle || 'clean'); // clean | striped | bordered | card
  const tableHeaderStyle = String(block.data?.tableHeaderStyle || 'accent'); // accent | tinted | minimal | hidden
  const tableDensity = String(block.data?.tableDensity || 'comfortable'); // compact | comfortable | spacious
  const tableDateFormat = String(block.data?.tableDateFormat || 'badge'); // badge | short | numeric
  const rowPad = tableDensity === 'compact' ? 'p-3' : tableDensity === 'spacious' ? 'p-5 @site-sm/site:p-6' : 'p-4 @site-sm/site:p-5';

  return (
    <div>
      <SectionHeading block={block} viewAllHref={block.data?.viewAllHref} onNavigate={onNavigate} />

      {/* Optional Featured Event Hero Banner */}
      {featuredHeroEvent && (
        <article className="mb-7 overflow-hidden border shadow-sm grid @site-md/site:grid-cols-12" style={cardStyle}>
          {getImg(featuredHeroEvent) && (
            <div
              className={`@site-md/site:col-span-5 relative flex items-center justify-center overflow-hidden ${
                photoSize ? '' : 'min-h-[210px]'
              }`}
              style={{
                background: 'var(--site-surface-alt)',
                ...(photoSize ? { height: `${photoSize}px` } : {}),
              }}
            >
              <img
                src={getImg(featuredHeroEvent)}
                alt={featuredHeroEvent.name}
                className={useNaturalAutoImg ? 'w-full h-auto block' : `w-full h-full ${imgFitCls}`}
              />
            </div>
          )}
          <div className={`${getImg(featuredHeroEvent) ? '@site-md/site:col-span-7' : '@site-md/site:col-span-12'} p-6 flex flex-col justify-center gap-2.5`}>
            <span className="self-start inline-flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wider px-2.5 py-1 rounded-full" style={{ background: 'var(--site-surface-alt)', color: 'var(--site-primary)' }}>
              <Sparkles size={11} /> Featured Upcoming Event
            </span>
            <h3 className="text-2xl font-bold leading-snug">{featuredHeroEvent.name || featuredHeroEvent.title}</h3>
            <p className="text-xs font-semibold" style={{ color: 'var(--site-primary)' }}>
              {(() => {
                const dt = formatEventDate(featuredHeroEvent.startsAt || featuredHeroEvent.starts_at || featuredHeroEvent.date);
                return `${dt.full}${dt.time ? ` · ${dt.time}` : ''}${featuredHeroEvent.location ? ` · ${featuredHeroEvent.location}` : ''}`;
              })()}
            </p>
            {featuredHeroEvent.description && (
              <p className="text-sm line-clamp-2" style={{ color: 'var(--site-muted)' }}>
                {String(featuredHeroEvent.description).replace(/<[^>]+>/g, '')}
              </p>
            )}
            <div className="pt-1 flex flex-wrap gap-2">
              <button type="button" onClick={() => setSelectedEvent(featuredHeroEvent)} className="px-4 py-2 text-xs font-bold" style={primaryBtnStyle}>
                View Details
              </button>
              {getHref(featuredHeroEvent) && (
                <a href={getHref(featuredHeroEvent)} target="_blank" rel="noopener noreferrer" className="px-4 py-2 text-xs font-bold border inline-flex items-center gap-1.5" style={{ borderColor: 'var(--site-border)', borderRadius: 'var(--site-radius-btn)' }}>
                  {block.data?.ctaText || 'Register'} <ExternalLink size={12} />
                </a>
              )}
            </div>
          </div>
        </article>
      )}

      {/* Optional Visitor View Switcher */}
      {!isRegs && block.data?.allowViewSwitch && (
        <div className="flex flex-wrap items-center justify-end gap-1.5 mb-5">
          {[
            { id: 'featured_strip', label: 'Featured' },
            { id: 'poster', label: 'Poster' },
            { id: 'cards', label: 'Tiles' },
            { id: 'list', label: 'List' },
            { id: 'table', label: 'Table' },
            { id: 'month', label: 'Month' },
          ].map(v => (
            <button
              key={v.id}
              type="button"
              onClick={() => setActiveLayout(v.id)}
              className="px-3.5 py-1.5 rounded-full text-xs font-bold border transition"
              style={activeLayout === v.id ? primaryBtnStyle : { borderColor: 'var(--site-border)', background: 'var(--site-surface)' }}
            >
              {v.label}
            </button>
          ))}
        </div>
      )}

      {/* Search + Month + Tag + Location Filter Bar */}
      {showFilters && activeLayout !== 'month' && preFiltered.length > 0 && (
        <div className="mb-6 p-4 border space-y-3" style={cardStyle}>
          {monthBuckets.length > 1 && (
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setSelectedMonth('all')}
                className="px-3 py-1 rounded-full text-xs font-bold border transition"
                style={selectedMonth === 'all' ? primaryBtnStyle : { borderColor: 'var(--site-border)' }}
              >
                All Dates ({preFiltered.length})
              </button>
              {monthBuckets.map(([mKey, mLabel]) => (
                <button
                  key={mKey}
                  type="button"
                  onClick={() => setSelectedMonth(selectedMonth === mKey ? 'all' : mKey)}
                  className="px-3 py-1 rounded-full text-xs font-bold border transition"
                  style={selectedMonth === mKey ? primaryBtnStyle : { borderColor: 'var(--site-border)' }}
                >
                  {mLabel}
                </button>
              ))}
            </div>
          )}
          {showTagFilters && uniqueTags.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setSelectedTag('')}
                className="px-2.5 py-1 rounded-full text-[11px] font-bold border"
                style={!selectedTag ? primaryBtnStyle : { borderColor: 'var(--site-border)' }}
              >
                All Ministries
              </button>
              {uniqueTags.map(t => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setSelectedTag(selectedTag === t ? '' : t)}
                  className="px-2.5 py-1 rounded-full text-[11px] font-bold border"
                  style={selectedTag === t ? primaryBtnStyle : { borderColor: 'var(--site-border)' }}
                >
                  {t}
                </button>
              ))}
            </div>
          )}
          {showLocationFilters && uniqueLocations.length > 1 && (
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setSelectedLocation('')}
                className="px-2.5 py-1 rounded-full text-[11px] font-bold border"
                style={!selectedLocation ? primaryBtnStyle : { borderColor: 'var(--site-border)' }}
              >
                All Locations
              </button>
              {uniqueLocations.map(loc => (
                <button
                  key={loc}
                  type="button"
                  onClick={() => setSelectedLocation(selectedLocation === loc ? '' : loc)}
                  className="px-2.5 py-1 rounded-full text-[11px] font-bold border"
                  style={selectedLocation === loc ? primaryBtnStyle : { borderColor: 'var(--site-border)' }}
                >
                  {loc}
                </button>
              ))}
            </div>
          )}
          <div className="flex flex-col @site-sm/site:flex-row @site-sm/site:items-center justify-between gap-2">
            <div className="relative max-w-md w-full">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 opacity-50" />
              <input
                type="search"
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder={isRegs ? 'Search registrations...' : 'Search events...'}
                className="w-full pl-9 pr-3.5 py-2 text-base @site-sm/site:text-sm border rounded-xl bg-transparent outline-none"
                style={{ borderColor: 'var(--site-border)' }}
              />
            </div>
            <span className="text-xs font-medium" style={{ color: 'var(--site-muted)' }}>
              Showing {filtered.length} of {preFiltered.length}
            </span>
          </div>
        </div>
      )}

      {loading ? (
        <div className="grid @site-sm/site:grid-cols-2 @site-lg/site:grid-cols-3 gap-5">
          {[1, 2, 3].map(n => (
            <div key={n} className="h-44 animate-pulse border" style={{ ...cardStyle, opacity: 0.6 }} />
          ))}
        </div>
      ) : activeLayout === 'month' && !isRegs ? (
        renderMonthCalendar()
      ) : filtered.length === 0 ? (
        <div className="p-8 border text-center" style={cardStyle}>
          <Calendar className="mx-auto mb-3 opacity-50" size={28} />
          <p className="font-semibold">No upcoming {isRegs ? 'registrations' : 'events'} match your criteria</p>
          <p className="text-sm mt-1" style={{ color: 'var(--site-muted)' }}>
            Events published in Planning Center will appear here automatically.
          </p>
        </div>
      ) : activeLayout === 'featured_strip' ? (
        (() => {
          const leadEvent = filtered.find((x: any) => x.featured) || filtered[0];
          const stripEvents = filtered.filter((x: any) => x !== leadEvent).slice(0, 3);
          const leadDt = formatEventDate(leadEvent.starts_at || leadEvent.startTime || leadEvent.date || leadEvent.startsAt);
          const leadImg = getImg(leadEvent);
          const leadHref = getHref(leadEvent);
          const leadDesc = leadEvent.description ? String(leadEvent.description).replace(/<[^>]+>/g, '').trim() : '';

          return (
            <div className="space-y-4">
              {/* Top 50/50 Split Featured Event Card */}
              <article
                onClick={() => setSelectedEvent(leadEvent)}
                className="overflow-hidden border grid @site-md/site:grid-cols-2 shadow-sm hover:shadow-md transition cursor-pointer"
                style={cardStyle}
              >
                <div
                  className="relative min-h-[240px] @site-md/site:min-h-[320px] flex items-center justify-center overflow-hidden"
                  style={{
                    background: leadImg
                      ? 'var(--site-surface-alt)'
                      : 'linear-gradient(135deg, var(--site-primary), #0f172a)',
                  }}
                >
                  {leadImg ? (
                    <img
                      src={leadImg}
                      alt={leadEvent.name || leadEvent.title || 'Featured event'}
                      className={`w-full h-full ${block.data?.imageFit === 'contain' ? 'object-contain' : 'object-cover'}`}
                    />
                  ) : (
                    <div className="p-8 text-center text-white space-y-1">
                      <div className="text-xs font-extrabold uppercase tracking-[0.18em] opacity-80">
                        {leadDt.month} {leadDt.day}
                      </div>
                      <div className="text-2xl font-bold leading-tight">
                        {leadEvent.name || leadEvent.title || 'Upcoming Event'}
                      </div>
                    </div>
                  )}
                </div>

                <div className="p-6 @site-md/site:p-9 flex flex-col justify-center gap-3">
                  <div className="text-xs font-bold tracking-wide" style={{ color: 'var(--site-primary)' }}>
                    {leadDt.full}
                    {leadDt.time ? ` · ${leadDt.time}` : ''}
                  </div>
                  <h3
                    className="text-2xl @site-md/site:text-3xl font-bold leading-tight"
                    style={{ fontFamily: 'var(--site-font-heading)' }}
                  >
                    {leadEvent.name || leadEvent.title || 'Upcoming Event'}
                  </h3>
                  {leadDesc && (
                    <p className="text-sm leading-relaxed line-clamp-3" style={{ color: 'var(--site-muted)' }}>
                      {leadDesc}
                    </p>
                  )}
                  {leadEvent.location && (
                    <p className="text-xs font-medium inline-flex items-center gap-1.5" style={{ color: 'var(--site-muted)' }}>
                      <MapPin size={13} aria-hidden="true" />
                      {leadEvent.location}
                    </p>
                  )}
                  <div className="pt-2">
                    {leadHref ? (
                      <a
                        href={leadHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={e => e.stopPropagation()}
                        className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-bold shadow-xs hover:opacity-90 transition"
                        style={primaryBtnStyle}
                      >
                        {block.data?.ctaText || 'Learn More'} <ArrowRight size={14} aria-hidden="true" />
                      </a>
                    ) : (
                      <button
                        type="button"
                        onClick={e => {
                          e.stopPropagation();
                          setSelectedEvent(leadEvent);
                        }}
                        className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-bold shadow-xs hover:opacity-90 transition"
                        style={primaryBtnStyle}
                      >
                        {block.data?.ctaText || 'View Details'} <ArrowRight size={14} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>
              </article>

              {/* Unified 3-Column Upcoming Events Strip */}
              {stripEvents.length > 0 && (
                <div
                  className="border overflow-hidden shadow-xs grid @site-md/site:grid-cols-3 divide-y @site-md/site:divide-y-0 @site-md/site:divide-x"
                  style={{ ...cardStyle, borderColor: 'var(--site-border)' }}
                >
                  {stripEvents.map((ev: any, idx: number) => {
                    const dt = formatEventDate(ev.starts_at || ev.startTime || ev.date || ev.startsAt);
                    const compactDate = `${dt.month.slice(0, 1)}${dt.month.slice(1).toLowerCase()} ${dt.day}`;
                    return (
                      <button
                        key={ev.id || idx}
                        type="button"
                        onClick={() => setSelectedEvent(ev)}
                        className="p-5 text-left hover:bg-black/[0.025] dark:hover:bg-white/[0.03] transition space-y-1.5"
                        style={{ borderColor: 'var(--site-border)' }}
                      >
                        <div className="text-xs font-bold" style={{ color: 'var(--site-primary)' }}>
                          {compactDate}
                          {dt.time ? ` · ${dt.time}` : ''}
                        </div>
                        <div className="text-sm @site-sm/site:text-[15px] font-bold leading-snug line-clamp-2">
                          {ev.name || ev.title || 'Church Event'}
                        </div>
                        {ev.location && (
                          <div className="text-[11px] truncate" style={{ color: 'var(--site-muted)' }}>
                            {ev.location}
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })()
      ) : activeLayout === 'simplified_list' ? (
        <div className="space-y-3">
          {filtered.map((ev: any, idx: number) => {
            const dt = formatEventDate(ev.starts_at || ev.startTime || ev.date || ev.startsAt);
            const href = getHref(ev);
            return (
              <div
                key={ev.id || idx}
                onClick={() => setSelectedEvent(ev)}
                className="p-4 @site-sm/site:p-5 border flex flex-col @site-sm/site:flex-row @site-sm/site:items-center justify-between gap-4 cursor-pointer shadow-xs hover:shadow-md transition"
                style={cardStyle}
              >
                <div className="min-w-0">
                  <h3 className="font-bold text-base @site-sm/site:text-lg leading-snug">{ev.name || ev.title || 'Church Event'}</h3>
                  <div className="text-xs mt-1 flex flex-wrap items-center gap-3" style={{ color: 'var(--site-muted)' }}>
                    <span>{dt.full}{dt.time ? ` · ${dt.time}` : ''}</span>
                    {ev.location && <span>· {ev.location}</span>}
                  </div>
                </div>
                {href ? (
                  <a
                    href={href}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={e => e.stopPropagation()}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-bold shrink-0 hover:opacity-90 transition"
                    style={primaryBtnStyle}
                  >
                    {block.data?.ctaText || 'More Info'} <ExternalLink size={12} />
                  </a>
                ) : (
                  <button type="button" className="px-4 py-2 text-xs font-bold shrink-0" style={primaryBtnStyle}>
                    More Info
                  </button>
                )}
              </div>
            );
          })}
        </div>
      ) : activeLayout === 'list' ? (
        <div className="space-y-4">
          {filtered.map((ev: any, idx: number) => {
            const dt = formatEventDate(ev.starts_at || ev.startTime || ev.date || ev.startsAt);
            const href = getHref(ev);
            const imageUrl = getImg(ev);
            return (
              <article
                key={ev.id || idx}
                onClick={() => setSelectedEvent(ev)}
                className="overflow-hidden border flex flex-col @site-sm/site:flex-row shadow-sm hover:shadow-md transition cursor-pointer"
                style={cardStyle}
              >
                {imageUrl ? (
                  <div
                    className={
                      photoSize
                        ? 'w-full h-[var(--ev-media-h)] @site-sm/site:w-[var(--ev-media-size)] @site-sm/site:h-auto @site-sm/site:min-h-[var(--ev-media-h)] shrink-0 overflow-hidden flex items-center justify-center'
                        : `@site-sm/site:w-72 @site-md/site:w-80 shrink-0 overflow-hidden flex items-center justify-center ${
                            ratioMode === 'auto' ? '' : `${ratioCls} @site-sm/site:aspect-auto @site-sm/site:min-h-[180px]`
                          }`
                    }
                    style={{
                      background: 'var(--site-surface-alt)',
                      ...(photoSize
                        ? ({
                            '--ev-media-size': `${photoSize}px`,
                            '--ev-media-h': `${Math.round(photoSize * 0.68)}px`,
                          } as React.CSSProperties)
                        : {}),
                    }}
                  >
                    <img
                      src={imageUrl}
                      alt={ev.name || 'Event'}
                      loading="lazy"
                      className={useNaturalAutoImg ? 'w-full h-auto block' : `w-full h-full ${imgFitCls}`}
                    />
                  </div>
                ) : (
                  <div className="@site-sm/site:w-44 shrink-0 p-5 flex flex-col items-center justify-center text-center" style={{ background: 'var(--site-surface-alt)', color: 'var(--site-primary)' }}>
                    <span className="text-xs font-extrabold tracking-widest">{dt.month}</span>
                    <span className="text-3xl font-extrabold leading-none my-0.5">{dt.day}</span>
                    {dt.time && <span className="text-[11px] font-semibold mt-1" style={{ color: 'var(--site-muted)' }}>{dt.time}</span>}
                  </div>
                )}
                <div className="p-5 flex-1 flex flex-col">
                  <div className="text-xs font-semibold mb-1" style={{ color: 'var(--site-primary)' }}>
                    {dt.full} {dt.time && `· ${dt.time}`}
                  </div>
                  <h3 className="font-bold text-lg leading-snug mb-1.5">{ev.name || ev.title || 'Church Event'}</h3>
                  {ev.location && (
                    <p className="text-xs flex items-center gap-1.5 mb-2" style={{ color: 'var(--site-muted)' }}>
                      <MapPin size={13} /> {ev.location}
                    </p>
                  )}
                  {ev.description && (
                    <p className="text-sm line-clamp-2 mb-4" style={{ color: 'var(--site-muted)' }}>
                      {String(ev.description).replace(/<[^>]+>/g, '')}
                    </p>
                  )}
                  <div className="mt-auto pt-3 border-t flex items-center justify-between gap-3" style={{ borderColor: 'var(--site-border)' }}>
                    <span className="text-xs font-semibold" style={{ color: 'var(--site-muted)' }}>Tap for full details</span>
                    {href && (
                      <a
                        href={href}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={e => e.stopPropagation()}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold hover:opacity-90 transition"
                        style={primaryBtnStyle}
                      >
                        {block.data?.ctaText || (isRegs ? 'Register Now' : 'Details')} <ExternalLink size={12} />
                      </a>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      ) : activeLayout === 'poster' ? (
        <div className={`grid gap-6 ${getColsClass(gridCols)}`}>
          {filtered.map((ev: any, idx: number) => {
            const dt = formatEventDate(ev.starts_at || ev.startTime || ev.date || ev.startsAt);
            const imageUrl = getImg(ev);
            const regUrl = ev.registrationUrl || ev.registration_url || '';
            const pubUrl = ev.publicUrl || ev.public_url || ev.url || '';
            return (
              <article
                key={ev.id || idx}
                className="overflow-hidden border flex flex-col shadow-sm hover:shadow-md transition group"
                style={cardStyle}
              >
                <div
                  className={`relative w-full shrink-0 overflow-hidden flex items-center justify-center ${
                    scaledPhotoHeight ? '' : ratioMode === 'auto' ? 'min-h-[160px]' : ratioCls
                  }`}
                  style={{
                    background: imageUrl
                      ? 'var(--site-surface-alt)'
                      : 'linear-gradient(135deg, var(--site-primary), #1e293b)',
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
                      alt={ev.name || 'Event'}
                      loading="lazy"
                      className={`${
                        useNaturalAutoImg
                          ? 'w-full h-auto block'
                          : `absolute inset-0 w-full h-full ${imgFitCls}`
                      } group-hover:scale-[1.02] transition duration-300`}
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center p-6 text-white font-bold text-xl text-center">
                      {ev.name || ev.title}
                    </div>
                  )}
                  <span className="absolute top-3 left-3 px-3 py-1 rounded-full bg-white/95 text-slate-900 text-xs font-bold shadow-sm">
                    {dt.full}
                  </span>
                  {(regUrl || pubUrl) && (
                    <a
                      href={regUrl || pubUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="absolute top-3 right-3 px-3.5 py-1 rounded-full text-xs font-bold shadow-sm transition hover:opacity-90"
                      style={
                        block.data?.posterCtaAccent
                          ? primaryBtnStyle
                          : { background: 'rgba(255,255,255,0.95)', color: '#0f172a' }
                      }
                    >
                      {block.data?.posterCtaText || 'Register'}
                    </a>
                  )}
                </div>
                <div className="p-5 text-center flex-1 flex flex-col justify-center">
                  <button
                    type="button"
                    onClick={() => setSelectedEvent(ev)}
                    className="font-extrabold text-lg leading-snug hover:underline mb-1"
                  >
                    {ev.name || ev.title || 'Church Event'}
                  </button>
                  <div className="text-xs font-medium" style={{ color: 'var(--site-muted)' }}>
                    {[dt.full, dt.time, ev.location].filter(Boolean).join(' · ')}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      ) : activeLayout === 'table' ? (
        <div
          className={tableStyle === 'card' ? 'space-y-2.5' : 'overflow-hidden border'}
          style={tableStyle === 'card' ? undefined : { ...cardStyle, borderColor: 'var(--site-border)' }}
        >
          {tableHeaderStyle !== 'hidden' && tableStyle !== 'card' && (
            <div
              className="px-5 py-3 text-[11px] font-extrabold uppercase tracking-wider flex items-center justify-between"
              style={
                tableHeaderStyle === 'accent'
                  ? { background: 'var(--site-primary)', color: 'var(--site-primary-fg)' }
                  : tableHeaderStyle === 'tinted'
                  ? { background: 'var(--site-surface-alt)', color: 'var(--site-primary)' }
                  : { background: 'var(--site-surface-alt)', color: 'var(--site-muted)', borderBottom: '1px solid var(--site-border)' }
              }
            >
              <span>Upcoming Schedule</span>
              <span>{filtered.length} {filtered.length === 1 ? 'Event' : 'Events'}</span>
            </div>
          )}
          <div className={tableStyle === 'card' ? 'space-y-2.5' : 'divide-y'} style={{ borderColor: 'var(--site-border)' }}>
            {filtered.map((ev: any, idx: number) => {
              const dt = formatEventDate(ev.starts_at || ev.startTime || ev.date || ev.startsAt);
              const href = getHref(ev);
              const stripedBg = tableStyle === 'striped' && idx % 2 === 1 ? 'var(--site-surface-alt)' : 'var(--site-surface)';
              return (
                <div
                  key={ev.id || idx}
                  className={`${rowPad} flex flex-col @site-sm/site:flex-row @site-sm/site:items-center gap-4 justify-between ${
                    tableStyle === 'card' ? 'border shadow-xs' : tableStyle === 'bordered' ? 'border-b' : ''
                  }`}
                  style={{
                    ...(tableStyle === 'card' ? cardStyle : { background: stripedBg }),
                    borderColor: 'var(--site-border)',
                  }}
                >
                  <div className="flex items-center gap-4 min-w-0">
                    {tableDateFormat === 'badge' ? (
                      <div
                        className="w-14 h-14 shrink-0 flex flex-col items-center justify-center font-bold"
                        style={{ background: 'var(--site-surface-alt)', borderRadius: '12px', color: 'var(--site-primary)' }}
                      >
                        <span className="text-[10px] tracking-wider">{dt.month}</span>
                        <span className="text-xl leading-none">{dt.day}</span>
                      </div>
                    ) : (
                      <span className="text-xs font-extrabold shrink-0 min-w-[84px]" style={{ color: 'var(--site-primary)' }}>
                        {tableDateFormat === 'numeric' ? dt.numeric : dt.full}
                      </span>
                    )}
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => setSelectedEvent(ev)}
                        className="font-bold text-base truncate hover:underline text-left block max-w-full"
                      >
                        {ev.name || ev.title || 'Church Event'}
                      </button>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs mt-1" style={{ color: 'var(--site-muted)' }}>
                        {block.data?.showTime !== false && (
                          <span className="inline-flex items-center gap-1">
                            <Clock size={12} /> {dt.full} {dt.time && `· ${dt.time}`}
                          </span>
                        )}
                        {block.data?.showLocation !== false && ev.location && (
                          <span className="inline-flex items-center gap-1">
                            <MapPin size={12} /> {ev.location}
                          </span>
                        )}
                      </div>
                      {block.data?.showDescription && ev.description && (
                        <p className="text-xs mt-1.5 line-clamp-2" style={{ color: 'var(--site-muted)' }}>
                          {String(ev.description).replace(/<[^>]+>/g, '')}
                        </p>
                      )}
                    </div>
                  </div>
                  {block.data?.showAction !== false && href && (
                    <a
                      href={href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold shrink-0 hover:opacity-90 transition"
                      style={primaryBtnStyle}
                    >
                      {block.data?.ctaText || 'Details'} <ExternalLink size={12} />
                    </a>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className={`grid gap-6 ${getColsClass(gridCols)}`}>
          {filtered.map((ev: any, idx: number) => {
            const dt = formatEventDate(ev.starts_at || ev.startTime || ev.date || ev.startsAt);
            const href = getHref(ev);
            const imageUrl = getImg(ev);
            return (
              <article
                key={ev.id || idx}
                onClick={() => setSelectedEvent(ev)}
                className="overflow-hidden border flex flex-col shadow-sm hover:shadow-md transition cursor-pointer"
                style={cardStyle}
              >
                {imageUrl ? (
                  <div
                    className={`relative w-full shrink-0 overflow-hidden flex items-center justify-center ${
                      scaledPhotoHeight ? '' : ratioCls
                    }`}
                    style={{
                      background: 'var(--site-surface-alt)',
                      ...(scaledPhotoHeight
                        ? { height: `${scaledPhotoHeight}px` }
                        : ratioCss
                        ? { aspectRatio: ratioCss }
                        : {}),
                    }}
                  >
                    <img
                      src={imageUrl}
                      alt={ev.name || ev.title || 'Event'}
                      loading="lazy"
                      className={
                        useNaturalAutoImg
                          ? 'w-full h-auto block'
                          : `absolute inset-0 w-full h-full ${imgFitCls}`
                      }
                    />
                  </div>
                ) : (
                  <div className="w-full h-24 px-5 flex items-center gap-3" style={{ background: 'var(--site-surface-alt)' }}>
                    <div
                      className="px-3 py-1.5 text-center font-bold rounded-lg"
                      style={{ background: 'var(--site-primary)', color: 'var(--site-primary-fg)' }}
                    >
                      <div className="text-[10px] leading-tight">{dt.month}</div>
                      <div className="text-lg leading-tight">{dt.day}</div>
                    </div>
                    <span className="text-xs font-semibold" style={{ color: 'var(--site-muted)' }}>
                      {dt.full} {dt.time && `· ${dt.time}`}
                    </span>
                  </div>
                )}
                <div className="p-5 flex-1 flex flex-col">
                  <div className="text-xs font-semibold mb-1.5" style={{ color: 'var(--site-primary)' }}>
                    {dt.full} {dt.time && `· ${dt.time}`}
                  </div>
                  <h3 className="font-bold text-lg leading-snug mb-2">{ev.name || ev.title || 'Church Event'}</h3>
                  {ev.location && (
                    <p className="text-xs flex items-center gap-1.5 mb-3" style={{ color: 'var(--site-muted)' }}>
                      <MapPin size={13} /> {ev.location}
                    </p>
                  )}
                  {ev.description && (
                    <p className="text-sm line-clamp-2 mb-4" style={{ color: 'var(--site-muted)' }}>
                      {String(ev.description).replace(/<[^>]+>/g, '')}
                    </p>
                  )}
                  {href && (
                    <div className="mt-auto pt-2">
                      <a
                        href={href}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={e => e.stopPropagation()}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold hover:opacity-90 transition"
                        style={primaryBtnStyle}
                      >
                        {block.data?.ctaText || (isRegs ? 'Register Now' : 'Learn More')} <ExternalLink size={12} />
                      </a>
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Optional Weekly Rhythm / Service Times Strip */}
      {!isRegs && block.data?.showWeeklyRhythm && block.data?.weeklyRhythmText && (
        <div className="mt-6 p-4 @site-sm/site:p-5 border flex flex-col @site-sm/site:flex-row @site-sm/site:items-center justify-between gap-3" style={cardStyle}>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-semibold">
            <span className="uppercase tracking-wider font-extrabold" style={{ color: 'var(--site-primary)' }}>
              Weekly Rhythm:
            </span>
            {String(block.data.weeklyRhythmText)
              .split('|')
              .map(s => s.trim())
              .filter(Boolean)
              .map((part, i) => (
                <span key={i}>{part}</span>
              ))}
          </div>
          {block.data?.planVisitUrl && (
            <a
              href={block.data.planVisitUrl}
              onClick={e => {
                if (onNavigate && String(block.data.planVisitUrl).startsWith('/')) {
                  e.preventDefault();
                  onNavigate(block.data.planVisitUrl);
                }
              }}
              className="text-xs font-bold shrink-0 hover:opacity-80"
              style={{ color: 'var(--site-primary)' }}
            >
              Plan Your Visit &rarr;
            </a>
          )}
        </div>
      )}

      {/* Optional Open Live Calendar Link */}
      {!isRegs && block.data?.showCalendarLink && calendarUrl && (
        <div className="mt-4 flex justify-end">
          <a
            href={calendarUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-xs font-bold hover:opacity-80"
            style={{ color: 'var(--site-primary)' }}
          >
            Open Live Calendar <ExternalLink size={12} />
          </a>
        </div>
      )}

      {/* Event / Registration Detail Modal (portaled so @container never traps fixed positioning) */}
      {selectedEvent &&
        (typeof document !== 'undefined' ? createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={selectedEvent.name || 'Event details'}
            className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
            onClick={() => setSelectedEvent(null)}
          >
            <div className="w-full max-w-lg max-h-[86dvh] overflow-y-auto border shadow-2xl" style={cardStyle} onClick={e => e.stopPropagation()}>
              {getImg(selectedEvent) && (
                <div
                  className="w-full flex items-center justify-center overflow-hidden"
                  style={{ background: 'var(--site-surface-alt)' }}
                >
                  <img
                    src={getImg(selectedEvent)}
                    alt={selectedEvent.name}
                    className="w-full max-h-72 object-contain block"
                  />
                </div>
              )}
              <div className="p-6 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-xl font-bold leading-snug">{selectedEvent.name || selectedEvent.title}</h3>
                    <p className="text-xs font-semibold mt-1" style={{ color: 'var(--site-primary)' }}>
                      {(() => {
                        const dt = formatEventDate(selectedEvent.startsAt || selectedEvent.starts_at || selectedEvent.date);
                        return `${dt.full}${dt.time ? ` · ${dt.time}` : ''}`;
                      })()}
                    </p>
                    {selectedEvent.location && (
                      <p className="text-xs mt-1 flex items-center gap-1" style={{ color: 'var(--site-muted)' }}>
                        <MapPin size={12} /> {selectedEvent.location}
                      </p>
                    )}
                  </div>
                  <button type="button" onClick={() => setSelectedEvent(null)} aria-label="Close" className="min-w-10 min-h-10 inline-flex items-center justify-center rounded-lg hover:bg-black/10 shrink-0">
                    <X size={18} />
                  </button>
                </div>
                {selectedEvent.description && (
                  <div
                    className="prose prose-sm max-w-none leading-relaxed"
                    style={{ color: 'var(--site-muted)' }}
                    dangerouslySetInnerHTML={{ __html: sanitizeHtml(String(selectedEvent.description)) }}
                  />
                )}
                <div className="flex flex-wrap items-center gap-2 pt-2">
                  {getHref(selectedEvent) && (
                    <a
                      href={getHref(selectedEvent)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-bold hover:opacity-90"
                      style={primaryBtnStyle}
                    >
                      {block.data?.ctaText || (isRegs ? 'Register on Church Center' : 'Event Details')} <ExternalLink size={12} />
                    </a>
                  )}
                  <a
                    href={buildGoogleCalendarUrl(selectedEvent)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-bold border hover:opacity-80"
                    style={{ borderColor: 'var(--site-border)', borderRadius: 'var(--site-radius-btn)' }}
                  >
                    <Calendar size={12} /> Add to Google Calendar
                  </a>
                </div>
              </div>
            </div>
          </div>,
          document.body
        ) : null)}
    </div>
  );
};

// ── 2. Live PCO Groups Directory ─────────────────────────────────────────────
export const NativeGroupsBlock: React.FC<ToolBlockProps> = ({ churchId, block, apiBaseUrl = '' }) => {
  const [groups, setGroups] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [selectedType, setSelectedType] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetch(`${apiBaseUrl}/api/public/groups/${encodeURIComponent(churchId)}`)
      .then(r => (r.ok ? r.json() : []))
      .then(data => {
        if (!active) return;
        const live = Array.isArray(data) ? data : [];
        if (live.length > 0) {
          setGroups(live);
        } else if (Array.isArray(block.data?.fallbackGroups)) {
          setGroups(block.data.fallbackGroups);
        }
      })
      .catch(() => {
        if (active && Array.isArray(block.data?.fallbackGroups)) {
          setGroups(block.data.fallbackGroups);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [churchId, apiBaseUrl, block.data?.fallbackGroups]);

  const preFiltered = useMemo(() => {
    const gtFilter = String(block.data?.groupType || '').trim().toLowerCase();
    if (!gtFilter) return groups;
    return groups.filter(g => {
      const label = String(g.groupTypeName || g.groupType || '').toLowerCase();
      return label.includes(gtFilter);
    });
  }, [groups, block.data?.groupType]);

  const groupTypes = useMemo(() => {
    const set = new Set<string>();
    for (const g of preFiltered) {
      const t = g.groupTypeName || g.groupType;
      if (t) set.add(String(t));
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [preFiltered]);

  const rawMax = Number(block.data?.maxItems ?? 12);
  const maxItems = Number.isFinite(rawMax) && rawMax > 0 ? rawMax : 0;
  const layout = block.data?.layout === 'list' ? 'list' : 'grid';
  const gridCols = String(block.data?.gridCols || '3');
  const groupRatioMode = block.data?.imageRatio === '1:1' ? '1:1' : '16:9';
  const ratioCls = groupRatioMode === '1:1' ? 'aspect-square' : 'aspect-video';
  const groupRatioCss = groupRatioMode === '1:1' ? '1 / 1' : '16 / 9';
  const groupPhotoSize = normalizeWidgetPhotoSize(block.data?.photoSize, 120, 400);
  const scaledGroupPhotoHeight = resolveRatioScaledPhotoHeight(groupPhotoSize, groupRatioMode, {
    baseline: '16:9',
    min: 110,
    max: 520,
  });
  const showTags = block.data?.showTags !== false;
  const showSearch = block.data?.showSearch !== false;

  const filtered = useMemo(() => {
    let list = preFiltered;
    if (showSearch) {
      if (selectedType) {
        list = list.filter(g => String(g.groupTypeName || g.groupType || '') === selectedType);
      }
      if (search.trim()) {
        const q = search.toLowerCase();
        list = list.filter(g =>
          `${g.name || ''} ${g.groupTypeName || g.groupType || ''} ${g.schedule || ''} ${g.description || ''}`
            .toLowerCase()
            .includes(q)
        );
      }
    }
    return maxItems > 0 ? list.slice(0, maxItems) : list;
  }, [preFiltered, showSearch, selectedType, search, maxItems]);

  return (
    <div>
      <SectionHeading block={block} />

      {showSearch && preFiltered.length > 0 && (
        <div className="mb-6 p-4 border space-y-3" style={cardStyle}>
          {groupTypes.length > 1 && (
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setSelectedType('')}
                className="px-3 py-1 rounded-full text-xs font-bold border transition"
                style={!selectedType ? primaryBtnStyle : { borderColor: 'var(--site-border)' }}
              >
                All Groups ({preFiltered.length})
              </button>
              {groupTypes.map(gt => (
                <button
                  key={gt}
                  type="button"
                  onClick={() => setSelectedType(selectedType === gt ? '' : gt)}
                  className="px-3 py-1 rounded-full text-xs font-bold border transition"
                  style={selectedType === gt ? primaryBtnStyle : { borderColor: 'var(--site-border)' }}
                >
                  {gt}
                </button>
              ))}
            </div>
          )}
          <div className="flex flex-col @site-sm/site:flex-row @site-sm/site:items-center justify-between gap-2">
            <div className="relative max-w-md w-full">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 opacity-50" />
              <input
                type="search"
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Search groups by name, type, or schedule..."
                className="w-full pl-9 pr-3.5 py-2 text-base @site-sm/site:text-sm border rounded-xl bg-transparent outline-none"
                style={{ borderColor: 'var(--site-border)' }}
              />
            </div>
            <span className="text-xs font-medium" style={{ color: 'var(--site-muted)' }}>
              Showing {filtered.length} {filtered.length === 1 ? 'group' : 'groups'}
            </span>
          </div>
        </div>
      )}

      {loading ? (
        <div className="grid @site-sm/site:grid-cols-2 @site-lg/site:grid-cols-3 gap-6">
          {[1, 2, 3].map(n => (
            <div key={n} className="h-44 animate-pulse border" style={{ ...cardStyle, opacity: 0.6 }} />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="p-8 border text-center" style={cardStyle}>
          <Users className="mx-auto mb-3 opacity-50" size={28} />
          <p className="font-semibold">No open groups found</p>
          <p className="text-sm mt-1" style={{ color: 'var(--site-muted)' }}>
            Groups enabled in Planning Center will appear here automatically.
          </p>
        </div>
      ) : layout === 'list' ? (
        <div className="space-y-4">
          {filtered.map((g: any, idx: number) => {
            const typeLabel = g.groupTypeName || g.groupType;
            const locPref =
              g.locationTypePreference === 'virtual'
                ? 'Online'
                : g.locationTypePreference === 'physical'
                ? 'In Person'
                : g.locationTypePreference || '';
            return (
              <article key={g.id || idx} className="overflow-hidden border flex flex-col @site-sm/site:flex-row shadow-sm hover:shadow-md transition" style={cardStyle}>
                {g.headerImage && (
                  <div
                    className={
                      groupPhotoSize
                        ? 'w-full h-[var(--grp-media-h)] @site-sm/site:w-[var(--grp-media-size)] @site-sm/site:h-auto @site-sm/site:min-h-[var(--grp-media-h)] shrink-0 overflow-hidden'
                        : `@site-sm/site:w-56 shrink-0 overflow-hidden ${ratioCls} @site-sm/site:aspect-auto`
                    }
                    style={{
                      background: 'var(--site-surface-alt)',
                      ...(groupPhotoSize
                        ? ({
                            '--grp-media-size': `${groupPhotoSize}px`,
                            '--grp-media-h': `${Math.round(groupPhotoSize * 0.68)}px`,
                          } as React.CSSProperties)
                        : {}),
                    }}
                  >
                    <img src={g.headerImage} alt={g.name} loading="lazy" className="w-full h-full object-cover" />
                  </div>
                )}
                <div className="p-5 flex-1 flex flex-col">
                  <div className="flex flex-wrap items-center gap-1.5 mb-2">
                    {showTags && typeLabel && (
                      <span
                        className="text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full"
                        style={{ background: 'var(--site-surface-alt)', color: 'var(--site-primary)' }}
                      >
                        {typeLabel}
                      </span>
                    )}
                    {showTags && locPref && (
                      <span
                        className="text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full border"
                        style={{ borderColor: 'var(--site-border)', color: 'var(--site-muted)' }}
                      >
                        {locPref}
                      </span>
                    )}
                  </div>
                  <h3 className="font-bold text-lg mb-1.5">{g.name}</h3>
                  {block.data?.showSchedule !== false && g.schedule && (
                    <p className="text-xs font-semibold flex items-center gap-1.5 mb-2" style={{ color: 'var(--site-primary)' }}>
                      <Clock size={13} /> {g.schedule}
                    </p>
                  )}
                  {g.description && (
                    <p className="text-sm leading-relaxed mb-4 line-clamp-2" style={{ color: 'var(--site-muted)' }}>
                      {String(g.description).replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ')}
                    </p>
                  )}
                  {(g.publicUrl || g.churchCenterUrl) && (
                    <div className="mt-auto">
                      <a
                        href={g.publicUrl || g.churchCenterUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold hover:opacity-90 transition"
                        style={primaryBtnStyle}
                      >
                        Join Group <ExternalLink size={12} />
                      </a>
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className={`grid gap-6 ${getColsClass(gridCols)}`}>
          {filtered.map((g: any, idx: number) => {
            const typeLabel = g.groupTypeName || g.groupType;
            const locPref =
              g.locationTypePreference === 'virtual'
                ? 'Online'
                : g.locationTypePreference === 'physical'
                ? 'In Person'
                : g.locationTypePreference || '';
            return (
              <article key={g.id || idx} className="overflow-hidden border flex flex-col shadow-sm hover:shadow-md transition" style={cardStyle}>
                {g.headerImage && (
                  <div
                    className={`relative w-full shrink-0 overflow-hidden ${
                      scaledGroupPhotoHeight ? '' : ratioCls
                    }`}
                    style={{
                      background: 'var(--site-surface-alt)',
                      ...(scaledGroupPhotoHeight
                        ? { height: `${scaledGroupPhotoHeight}px` }
                        : { aspectRatio: groupRatioCss }),
                    }}
                  >
                    <img
                      src={g.headerImage}
                      alt={g.name}
                      loading="lazy"
                      className="absolute inset-0 w-full h-full object-cover"
                    />
                  </div>
                )}
                <div className="p-6 flex-1 flex flex-col">
                  {showTags && (typeLabel || locPref) && (
                    <div className="flex flex-wrap gap-1.5 mb-2.5">
                      {typeLabel && (
                        <span
                          className="text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full"
                          style={{ background: 'var(--site-surface-alt)', color: 'var(--site-primary)' }}
                        >
                          {typeLabel}
                        </span>
                      )}
                      {locPref && (
                        <span
                          className="text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full border"
                          style={{ borderColor: 'var(--site-border)', color: 'var(--site-muted)' }}
                        >
                          {locPref}
                        </span>
                      )}
                    </div>
                  )}
                  <h3 className="font-bold text-lg mb-2">{g.name}</h3>
                  {block.data?.showSchedule !== false && g.schedule && (
                    <p className="text-xs font-medium flex items-center gap-1.5 mb-2" style={{ color: 'var(--site-primary)' }}>
                      <Clock size={13} /> {g.schedule}
                    </p>
                  )}
                  {g.description && (
                    <p className="text-sm leading-relaxed mb-5 line-clamp-3" style={{ color: 'var(--site-muted)' }}>
                      {String(g.description).replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ')}
                    </p>
                  )}
                  {(g.publicUrl || g.churchCenterUrl) && (
                    <div className="mt-auto">
                      <a
                        href={g.publicUrl || g.churchCenterUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold hover:opacity-90 transition"
                        style={primaryBtnStyle}
                      >
                        Join Group <ExternalLink size={12} />
                      </a>
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};

// (YouTube Sermons, Highlighted Sermon, Shorts & Playlists live in `./NativeYoutubeBlocks.tsx`)

// ── 4. Native Barnabas Form (Custom pco_forms OR Built-In Plan a Visit / Contact) ──
function resolveCustomFormFields(data: any): any[] {
  if (Array.isArray(data?.customFields) && data.customFields.length > 0) return data.customFields;
  if (Array.isArray(data?.fields) && data.fields.length > 0) return data.fields;
  return [];
}

function inferFormInputHints(field: any): { inputType: string; autoComplete?: string } {
  const hint = `${field.mapToPco || ''} ${field.id || ''} ${field.label || ''}`.toLowerCase();
  const inputType =
    field.type === 'date'
      ? 'date'
      : field.type === 'email' || hint.includes('email')
      ? 'email'
      : field.type === 'phone' || /(phone|mobile|cell|sms)/.test(hint)
      ? 'tel'
      : 'text';
  const autoComplete =
    hint.includes('first') ? 'given-name' :
    hint.includes('last') ? 'family-name' :
    hint.includes('email') ? 'email' :
    /(phone|mobile|cell)/.test(hint) ? 'tel' :
    hint.includes('street') || hint.includes('address') ? 'street-address' :
    hint.includes('city') ? 'address-level2' :
    hint.includes('state') ? 'address-level1' :
    hint.includes('zip') || hint.includes('postal') ? 'postal-code' :
    hint.includes('birth') ? 'bday' : undefined;
  return { inputType, autoComplete };
}

export const NativeFormBlock: React.FC<ToolBlockProps> = ({ churchId, block, apiBaseUrl = '' }) => {
  const formId = block.data?.formId;
  const purpose = block.data?.formPurpose || 'visit';
  const workflowId = block.data?.workflowId || '';

  const [customForm, setCustomForm] = useState<{ form: any; fields: any[] } | null>(null);
  const [values, setValues] = useState<Record<string, any>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!formId) {
      setCustomForm(null);
      return;
    }
    let active = true;
    fetch(`${apiBaseUrl}/api/public/form/${encodeURIComponent(churchId)}/${encodeURIComponent(formId)}`)
      .then(r => (r.ok ? r.json() : null))
      .then(data => {
        if (!active) return;
        const resolved = resolveCustomFormFields(data);
        if (data && resolved.length > 0) {
          setCustomForm({ form: data, fields: resolved });
          const initVals: Record<string, any> = {};
          resolved.forEach((f: any) => {
            if (f.type === 'section_heading' || f.type === 'text_block') return;
            if (f.type === 'checkboxes') initVals[f.id] = [];
            else if (f.type === 'checkbox_single' || f.type === 'checkbox') initVals[f.id] = false;
            else initVals[f.id] = '';
          });
          setValues(initVals);
        } else {
          setCustomForm(null);
        }
      })
      .catch(() => {
        if (active) setCustomForm(null);
      });
    return () => {
      active = false;
    };
  }, [churchId, formId, apiBaseUrl]);

  const hasFileField = Boolean(customForm?.fields.some((f: any) => f.type === 'file'));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (customForm) {
      const missing: string[] = [];
      customForm.fields.forEach((f: any) => {
        if (!f.required || f.type === 'section_heading' || f.type === 'text_block') return;
        const val = values[f.id];
        if (f.type === 'checkboxes') {
          if (!Array.isArray(val) || val.length === 0) missing.push(f.label);
        } else if (f.type === 'checkbox_single' || f.type === 'checkbox') {
          if (!val) missing.push(f.label);
        } else if (!val || (typeof val === 'string' && !val.trim())) {
          missing.push(f.label);
        }
      });
      if (missing.length > 0) {
        setError(`Please complete required fields: ${missing.join(', ')}`);
        return;
      }
    }

    setSubmitting(true);
    try {
      const endpoint = customForm
        ? `${apiBaseUrl}/api/public/form/${encodeURIComponent(churchId)}/${encodeURIComponent(formId)}/submit`
        : `${apiBaseUrl}/api/public/site/${encodeURIComponent(churchId)}/inquiry`;

      const payload = customForm
        ? values
        : {
            purpose,
            name: values.name || '',
            email: values.email || '',
            phone: values.phone || '',
            plannedDate: values.plannedDate || '',
            notes: values.notes || '',
            ...(workflowId ? { workflowId } : {}),
          };

      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await resp.json().catch(() => ({}));
      if (!resp.ok) throw new Error(json.error || 'Submission failed');
      setSubmitted(true);
    } catch (err: any) {
      setError(err?.message || 'Unable to submit right now. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  if (hasFileField && formId) {
    const embedSrc = `${apiBaseUrl}/form/${encodeURIComponent(churchId)}/${encodeURIComponent(formId)}?embedded=true`;
    return (
      <div className="max-w-2xl mx-auto">
        <SectionHeading block={block} />
        <div className="border shadow-sm overflow-hidden" style={cardStyle}>
          <iframe
            src={embedSrc}
            title={customForm?.form?.name || block.heading || 'Church Form'}
            className="w-full min-h-[540px] max-h-[70dvh] @site-sm/site:max-h-none @site-sm/site:min-h-[680px] border-0"
          />
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-2xl mx-auto">
      <SectionHeading block={block} />
      <div className="p-6 @site-sm/site:p-8 border shadow-sm" style={cardStyle}>
        {submitted ? (
          <div className="py-8 text-center" role="status" aria-live="polite">
            <CheckCircle2 size={44} className="mx-auto mb-3 text-emerald-500" aria-hidden="true" />
            <h3 className="text-xl font-bold mb-1">Thank you! We received your submission.</h3>
            <p className="text-sm" style={{ color: 'var(--site-muted)' }}>
              Our team is looking forward to connecting with you soon.
            </p>
            <button
              type="button"
              onClick={() => {
                setSubmitted(false);
                setValues({});
              }}
              className="mt-5 px-4 py-2 text-xs font-semibold border rounded-lg"
              style={{ borderColor: 'var(--site-border)' }}
            >
              Submit another response
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {customForm ? (
              customForm.fields.map((field: any) => {
                const inputId = `${block.id}_${field.id}`;
                if (field.type === 'section_heading') {
                  return (
                    <div key={field.id} className="pt-3 pb-1 border-b" style={{ borderColor: 'var(--site-border)' }}>
                      <h4 className="text-sm font-bold uppercase tracking-wider">{field.label}</h4>
                    </div>
                  );
                }
                if (field.type === 'text_block') {
                  return (
                    <p key={field.id} className="text-sm whitespace-pre-line" style={{ color: 'var(--site-muted)' }}>
                      {field.label}
                    </p>
                  );
                }
                if (field.type === 'checkboxes') {
                  const selectedArr = Array.isArray(values[field.id]) ? values[field.id] : [];
                  return (
                    <fieldset key={field.id} className="space-y-2 border-0 p-0 m-0">
                      <legend className="block text-sm font-semibold mb-1.5">
                        {field.label} {field.required && <span className="text-red-500" aria-hidden="true">*</span>}
                      </legend>
                      <div className="grid @site-sm/site:grid-cols-2 gap-2.5 p-3 border rounded-xl" style={{ borderColor: 'var(--site-border)' }}>
                        {(field.options || []).map((opt: string, oi: number) => {
                          const optId = `${inputId}_${oi}`;
                          const checked = selectedArr.includes(opt);
                          return (
                            <div key={optId} className="flex items-center gap-2">
                              <input
                                type="checkbox"
                                id={optId}
                                checked={checked}
                                onChange={e => {
                                  const next = e.target.checked
                                    ? [...selectedArr, opt]
                                    : selectedArr.filter((x: string) => x !== opt);
                                  setValues(v => ({ ...v, [field.id]: next }));
                                }}
                                className="w-4 h-4 rounded cursor-pointer"
                                style={{ accentColor: 'var(--site-primary)' }}
                              />
                              <label htmlFor={optId} className="text-sm cursor-pointer">
                                {opt}
                              </label>
                            </div>
                          );
                        })}
                      </div>
                    </fieldset>
                  );
                }
                if (field.type === 'checkbox_single' || field.type === 'checkbox') {
                  return (
                    <div key={field.id} className="flex items-center gap-2.5 pt-1">
                      <input
                        type="checkbox"
                        id={inputId}
                        name={field.id}
                        required={Boolean(field.required)}
                        checked={Boolean(values[field.id])}
                        onChange={e => setValues(v => ({ ...v, [field.id]: e.target.checked }))}
                        className="w-4 h-4 rounded cursor-pointer"
                        style={{ accentColor: 'var(--site-primary)' }}
                      />
                      <label htmlFor={inputId} className="text-sm font-medium cursor-pointer">
                        {field.label} {field.required && <span className="text-red-500" aria-hidden="true">*</span>}
                      </label>
                    </div>
                  );
                }

                const { inputType, autoComplete } = inferFormInputHints(field);
                return (
                  <div key={field.id}>
                    <label htmlFor={inputId} className="block text-sm font-semibold mb-1.5">
                      {field.label} {field.required && <span className="text-red-500" aria-hidden="true">*</span>}
                    </label>
                    {field.type === 'paragraph' || field.type === 'textarea' ? (
                      <textarea
                        id={inputId}
                        name={field.id}
                        required={Boolean(field.required)}
                        rows={3}
                        value={values[field.id] || ''}
                        onChange={e => setValues(v => ({ ...v, [field.id]: e.target.value }))}
                        placeholder={field.placeholder || ''}
                        className="w-full px-3.5 py-2.5 text-base @site-sm/site:text-sm border rounded-xl bg-transparent outline-none"
                        style={{ borderColor: 'var(--site-border)' }}
                      />
                    ) : field.type === 'select' ? (
                      <select
                        id={inputId}
                        name={field.id}
                        required={Boolean(field.required)}
                        value={values[field.id] || ''}
                        onChange={e => setValues(v => ({ ...v, [field.id]: e.target.value }))}
                        className="w-full px-3.5 py-2.5 text-base @site-sm/site:text-sm border rounded-xl bg-transparent outline-none"
                        style={{ borderColor: 'var(--site-border)' }}
                      >
                        <option value="">{field.placeholder || 'Select an option...'}</option>
                        {(field.options || []).map((opt: string) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        id={inputId}
                        name={field.id}
                        type={inputType}
                        autoComplete={autoComplete}
                        autoCorrect={inputType === 'email' ? 'off' : undefined}
                        autoCapitalize={inputType === 'email' ? 'none' : undefined}
                        required={Boolean(field.required)}
                        value={values[field.id] || ''}
                        onChange={e => setValues(v => ({ ...v, [field.id]: e.target.value }))}
                        placeholder={field.placeholder || ''}
                        className="w-full px-3.5 py-2.5 text-base @site-sm/site:text-sm border rounded-xl bg-transparent outline-none"
                        style={{ borderColor: 'var(--site-border)' }}
                      />
                    )}
                  </div>
                );
              })
            ) : (
              <>
                <div className="grid @site-sm/site:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor={`${block.id}_name`} className="block text-sm font-semibold mb-1.5">Your Name <span className="text-red-500" aria-hidden="true">*</span></label>
                    <input
                      id={`${block.id}_name`}
                      name="name"
                      type="text"
                      autoComplete="name"
                      required
                      value={values.name || ''}
                      onChange={e => setValues(v => ({ ...v, name: e.target.value }))}
                      placeholder="Full name"
                      className="w-full px-3.5 py-2.5 text-base @site-sm/site:text-sm border rounded-xl bg-transparent outline-none"
                      style={{ borderColor: 'var(--site-border)' }}
                    />
                  </div>
                  <div>
                    <label htmlFor={`${block.id}_email`} className="block text-sm font-semibold mb-1.5">Email Address <span className="text-red-500" aria-hidden="true">*</span></label>
                    <input
                      id={`${block.id}_email`}
                      name="email"
                      type="email"
                      autoComplete="email"
                      autoCorrect="off"
                      autoCapitalize="none"
                      required
                      value={values.email || ''}
                      onChange={e => setValues(v => ({ ...v, email: e.target.value }))}
                      placeholder="you@example.com"
                      className="w-full px-3.5 py-2.5 text-base @site-sm/site:text-sm border rounded-xl bg-transparent outline-none"
                      style={{ borderColor: 'var(--site-border)' }}
                    />
                  </div>
                </div>
                <div className="grid @site-sm/site:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor={`${block.id}_phone`} className="block text-sm font-semibold mb-1.5">Phone Number</label>
                    <input
                      id={`${block.id}_phone`}
                      name="phone"
                      type="tel"
                      autoComplete="tel"
                      value={values.phone || ''}
                      onChange={e => setValues(v => ({ ...v, phone: e.target.value }))}
                      placeholder="(555) 123-4567"
                      className="w-full px-3.5 py-2.5 text-base @site-sm/site:text-sm border rounded-xl bg-transparent outline-none"
                      style={{ borderColor: 'var(--site-border)' }}
                    />
                  </div>
                  {purpose === 'visit' && (
                    <div>
                      <label htmlFor={`${block.id}_plannedDate`} className="block text-sm font-semibold mb-1.5">Which Sunday?</label>
                      <input
                        id={`${block.id}_plannedDate`}
                        name="plannedDate"
                        type="date"
                        value={values.plannedDate || ''}
                        onChange={e => setValues(v => ({ ...v, plannedDate: e.target.value }))}
                        className="w-full px-3.5 py-2.5 text-base @site-sm/site:text-sm border rounded-xl bg-transparent outline-none"
                        style={{ borderColor: 'var(--site-border)' }}
                      />
                    </div>
                  )}
                </div>
                <div>
                  <label htmlFor={`${block.id}_notes`} className="block text-sm font-semibold mb-1.5">
                    {purpose === 'visit' ? 'Anything we should know? (Kids ages, questions)' : 'Message'}
                  </label>
                  <textarea
                    id={`${block.id}_notes`}
                    name="notes"
                    rows={3}
                    value={values.notes || ''}
                    onChange={e => setValues(v => ({ ...v, notes: e.target.value }))}
                    placeholder="Write your note here..."
                    className="w-full px-3.5 py-2.5 text-base @site-sm/site:text-sm border rounded-xl bg-transparent outline-none"
                    style={{ borderColor: 'var(--site-border)' }}
                  />
                </div>
              </>
            )}

            {error && <p className="text-sm text-red-500 font-medium" role="alert">{error}</p>}

            <button
              type="submit"
              disabled={submitting}
              className="w-full @site-sm/site:w-auto px-7 py-3 text-sm font-bold inline-flex items-center justify-center gap-2 hover:opacity-90 transition disabled:opacity-50"
              style={primaryBtnStyle}
            >
              {submitting && <Loader2 size={15} className="animate-spin" aria-hidden="true" />}
              {block.data?.submitLabel || (purpose === 'visit' ? 'Plan My Visit' : 'Send Message')}
            </button>
          </form>
        )}
      </div>
    </div>
  );
};

// ── 5. Live Pledge Campaign (Designed Campaign Card, Theme-Native Studio, & Exact Embed + Custom Buttons) ──
function formatPledgeCountdownText(endRaw?: string | null): { text: string; ended: boolean } | null {
  if (!endRaw) return null;
  let target: Date;
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(endRaw).trim())) {
    const [y, m, d] = String(endRaw).trim().split('-').map(Number);
    target = new Date(y, m - 1, d, 23, 59, 59, 999);
  } else {
    target = new Date(endRaw);
  }
  if (Number.isNaN(target.getTime())) return null;
  const diffMs = target.getTime() - Date.now();
  if (diffMs <= 0) return { text: 'Campaign Ended', ended: true };
  const totalSec = Math.floor(diffMs / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const parts: string[] = [];
  if (days > 0) parts.push(`${days}d`);
  parts.push(`${hours}h`, `${String(mins).padStart(2, '0')}m`, `${String(secs).padStart(2, '0')}s`);
  return { text: parts.join(' '), ended: false };
}

export const NativePledgeBlock: React.FC<ToolBlockProps> = ({
  churchId,
  block,
  apiBaseUrl = '',
  onNavigate,
  editable,
  onRequestImagePicker,
}) => {
  const [campaign, setCampaign] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const [pledgeOpen, setPledgeOpen] = useState(false);
  const [pledgeForm, setPledgeForm] = useState({
    firstName: '',
    lastName: '',
    email: '',
    phone: '',
    pledgeType: 'monthly' as 'monthly' | 'one_time',
    monthlyAmount: '100',
    durationMonths: 12,
    amount: '500',
    notes: '',
  });
  const [pledgeSubmitting, setPledgeSubmitting] = useState(false);
  const [pledgeDone, setPledgeDone] = useState(false);
  const [pledgeSummary, setPledgeSummary] = useState('');
  const [pledgeErr, setPledgeErr] = useState('');
  const [, setTick] = useState(0);

  const resolved = useMemo(
    () => resolvePledgeCampaignDisplayConfig(block.data, campaign),
    [block.data, campaign]
  );

  // Load Church Center modal script when Giving modal mode is enabled
  useEffect(() => {
    if (resolved.givingEmbedMode !== 'modal' || !resolved.showGivingButton) return;
    if (typeof document === 'undefined') return;
    if (!document.querySelector('script[src="https://js.churchcenter.com/modal/v1"]')) {
      const s = document.createElement('script');
      s.src = 'https://js.churchcenter.com/modal/v1';
      s.async = true;
      document.body.appendChild(s);
    }
  }, [resolved.givingEmbedMode, resolved.showGivingButton]);

  // Fetch campaign data (skipped in embed_widget mode where PledgeCampaignWidget fetches directly)
  useEffect(() => {
    if (block.data?.viewMode === 'embed_widget') {
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    const cid = block.data?.campaignId;
    const url = cid
      ? `${apiBaseUrl}/api/public/pledge-campaign/${encodeURIComponent(churchId)}/${encodeURIComponent(cid)}`
      : `${apiBaseUrl}/api/public/pledge-campaigns/${encodeURIComponent(churchId)}`;
    fetch(url)
      .then(r => (r.ok ? r.json() : null))
      .then(data => {
        if (!active) return;
        setCampaign(Array.isArray(data) ? data[0] || null : data);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [churchId, block.data?.campaignId, block.data?.viewMode, apiBaseUrl]);

  // Live 1s countdown ticker when end date is present
  useEffect(() => {
    if (!resolved.showCountdown || !(campaign?.endDate || campaign?.endsAt)) return;
    const id = setInterval(() => setTick(t => t + 1), 1000);
    return () => clearInterval(id);
  }, [resolved.showCountdown, campaign?.endDate, campaign?.endsAt]);

  // Mode 3: Exact Campaign Pledges Embed Widget (1:1 parity with Design & Embed Widget preview)
  if (resolved.viewMode === 'embed_widget') {
    const rawGraphic = String(block.data?.graphicStyle || 'auto');
    const rawBasis = String(block.data?.progressBasis || 'auto');
    const rawColor = String(block.data?.colorTheme || 'auto');
    const rawTheme = String(block.data?.themeMode || 'auto');
    const rawGiveMode = String(block.data?.givingEmbedMode || 'auto');
    return (
      <div>
        <SectionHeading block={block} onNavigate={onNavigate} />
        <PledgeCampaignWidget
          churchId={churchId}
          campaignId={block.data?.campaignId || undefined}
          graphicStyle={rawGraphic !== 'auto' ? (rawGraphic as any) : undefined}
          progressBasis={rawBasis !== 'auto' ? (rawBasis as any) : undefined}
          color={rawColor !== 'auto' && rawColor !== 'site' ? rawColor : undefined}
          theme={rawTheme === 'light' || rawTheme === 'dark' ? rawTheme : undefined}
          givingEmbedMode={rawGiveMode === 'modal' || rawGiveMode === 'direct_link' ? rawGiveMode : undefined}
          showGivingButton={typeof block.data?.showGivingButton === 'boolean' ? block.data.showGivingButton : undefined}
          givingButtonText={block.data?.givingButtonText || undefined}
          givingButtonUrl={block.data?.givingButtonUrl || undefined}
          pledgeButtonText={block.data?.pledgeButtonText || undefined}
          allowOnlinePledging={
            typeof block.data?.allowOnlinePledging === 'boolean' ? block.data.allowOnlinePledging : undefined
          }
          customButtons={
            Array.isArray(block.data?.customButtons) && block.data.customButtons.length > 0
              ? block.data.customButtons
              : block.data?.hideCampaignCustomButtons
              ? []
              : undefined
          }
          showBanner={resolved.showBanner}
          showCountdown={resolved.showCountdown}
          showDates={resolved.showDates}
          showMilestones={resolved.showMilestones}
          apiBaseUrl={apiBaseUrl}
          onNavigate={onNavigate}
        />
      </div>
    );
  }

  const bg = getBlockBackgroundConfig(block);
  const hasCardBg = Boolean(bg && bg.placement === 'card');
  const isCampaignCard = resolved.viewMode === 'campaign_card' && !hasCardBg;
  const isDarkCard = isCampaignCard && resolved.themeMode === 'dark';
  const palette = PLEDGE_ACCENT_PALETTES[resolved.colorTheme] || null;
  const accentPrimary = palette ? palette.primary : 'var(--site-primary)';
  const accentEnd = palette ? palette.gradientEnd : 'var(--site-primary)';
  const pledgedTrackColor = palette ? palette.pledgedBar : 'rgba(99,102,241,0.38)';

  const useLightTextOnCard = hasCardBg
    ? !bg!.isLightOverlay
    : isDarkCard || (resolved.viewMode === 'studio_native' && resolved.graphicStyle === 'card_hero');

  const pledgeSurfaceStyle: React.CSSProperties = hasCardBg
    ? {
        borderColor: 'transparent',
        borderRadius: 'var(--site-radius-card)',
        color: bg!.isLightOverlay ? '#0f172a' : '#ffffff',
      }
    : isCampaignCard
    ? {
        background: isDarkCard ? '#0f172a' : '#ffffff',
        borderColor: isDarkCard ? '#1e293b' : 'var(--site-border)',
        borderRadius: 'var(--site-radius-card)',
        color: isDarkCard ? '#f8fafc' : '#0f172a',
      }
    : resolved.graphicStyle === 'card_hero'
    ? {
        background: accentPrimary,
        color: '#ffffff',
        borderRadius: 'var(--site-radius-card)',
      }
    : cardStyle;

  const pledgeMutedColor = useLightTextOnCard
    ? 'rgba(255,255,255,0.82)'
    : hasCardBg
    ? '#334155'
    : isCampaignCard
    ? '#64748b'
    : 'var(--site-muted)';
  const pledgeAccentColor = hasCardBg || (!isCampaignCard && resolved.graphicStyle === 'card_hero')
    ? useLightTextOnCard
      ? '#ffffff'
      : accentPrimary
    : accentPrimary;
  const pledgeTrackBg = useLightTextOnCard
    ? 'rgba(255,255,255,0.22)'
    : isCampaignCard
    ? '#e2e8f0'
    : 'var(--site-surface-alt)';
  const pledgeFillBg = hasCardBg || (!isCampaignCard && resolved.graphicStyle === 'card_hero')
    ? useLightTextOnCard
      ? '#ffffff'
      : accentPrimary
    : `linear-gradient(90deg, ${accentPrimary}, ${accentEnd})`;

  const pledgeBgBtn =
    editable && onRequestImagePicker ? (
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
    ) : null;

  const {
    graphicStyle,
    progressBasis,
    goalDollars,
    receivedDollars,
    pledgedDollars,
    receivedPctNum,
    pledgedPctNum,
    receivedPctStr,
    pledgedPctStr,
    primaryDollars,
    primaryPctNum,
    primaryPctStr,
    primaryLabel,
    showGivingButton,
    givingButtonText,
    givingUrl,
    givingEmbedMode,
    allowOnlinePledging,
    pledgeButtonText,
    customButtons,
  } = resolved;

  const showReceived = progressBasis !== 'pledged';
  const showPledged = progressBasis !== 'received';
  const cleanDescription = campaign?.description
    ? String(campaign.description).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
    : '';
  const countdown = resolved.showCountdown ? formatPledgeCountdownText(campaign?.endDate || campaign?.endsAt) : null;
  const heroBannerImg = campaign?.bannerUrl || campaign?.imageUrl || null;
  const milestones: Array<{ amount: string; title: string }> =
    resolved.showMilestones && Array.isArray(campaign?.milestones) ? campaign.milestones : [];

  const totalCommitment =
    pledgeForm.pledgeType === 'monthly'
      ? Math.max(0, Number(pledgeForm.monthlyAmount) || 0) * Math.max(1, Number(pledgeForm.durationMonths) || 1)
      : Math.max(0, Number(pledgeForm.amount) || 0);

  const handleSubmitPledge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!campaign?.id) return;
    setPledgeSubmitting(true);
    setPledgeErr('');
    try {
      const amountNum = Math.max(1, totalCommitment);
      const isMonthly = pledgeForm.pledgeType === 'monthly';
      const monthlyNum = Math.max(1, Number(pledgeForm.monthlyAmount) || 0);
      const monthsNum = Math.max(1, Number(pledgeForm.durationMonths) || 12);
      const resp = await fetch(
        `${apiBaseUrl}/api/public/pledge-campaign/${encodeURIComponent(churchId)}/${encodeURIComponent(campaign.id)}/pledge`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            firstName: pledgeForm.firstName.trim(),
            lastName: pledgeForm.lastName.trim(),
            email: pledgeForm.email.trim(),
            phone: pledgeForm.phone.trim(),
            pledgeType: pledgeForm.pledgeType,
            amountCents: Math.round(amountNum * 100),
            amount: String(amountNum),
            monthlyAmount: isMonthly ? monthlyNum : null,
            durationMonths: isMonthly ? monthsNum : null,
            notes: pledgeForm.notes.trim(),
          }),
        }
      );
      const j = await resp.json().catch(() => ({}));
      if (!resp.ok) throw new Error(j.error || 'Could not record pledge');
      setPledgeSummary(
        isMonthly
          ? `$${monthlyNum.toLocaleString()}/month for ${monthsNum} months ($${amountNum.toLocaleString()} total commitment)`
          : `$${amountNum.toLocaleString()} one-time faith pledge`
      );
      setPledgeDone(true);
      setCampaign((prev: any) =>
        prev
          ? {
              ...prev,
              totalPledgedCents: (prev.totalPledgedCents || 0) + Math.round(amountNum * 100),
              pledgeCount: (prev.pledgeCount || 0) + 1,
            }
          : prev
      );
    } catch (err: any) {
      setPledgeErr(err?.message || 'Unable to submit pledge right now.');
    } finally {
      setPledgeSubmitting(false);
    }
  };

  const handleNavClick = (e: React.MouseEvent, href: string, openInNewTab?: boolean) => {
    if (editable) {
      e.preventDefault();
      return;
    }
    if (!openInNewTab && onNavigate && href.startsWith('/')) {
      e.preventDefault();
      onNavigate(href);
    }
  };

  const btnItems = customButtons.filter(b => b.style !== 'link');
  const linkItems = customButtons.filter(b => b.style === 'link');
  const hasAnyAction = showGivingButton || allowOnlinePledging || customButtons.length > 0;

  const actionButtons = campaign && hasAnyAction ? (
    <div className="space-y-2.5 pt-2">
      {(showGivingButton || allowOnlinePledging || btnItems.length > 0) && (
        <div className="flex flex-wrap items-center gap-2.5">
          {allowOnlinePledging && (
            <button
              type="button"
              onClick={() => {
                setPledgeDone(false);
                setPledgeOpen(true);
              }}
              className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 text-xs @site-sm/site:text-sm font-bold hover:opacity-90 transition shadow-sm"
              style={
                useLightTextOnCard && !isDarkCard
                  ? { background: '#ffffff', color: '#0f172a', borderRadius: 'var(--site-radius-btn)' }
                  : { background: accentPrimary, color: '#ffffff', borderRadius: 'var(--site-radius-btn)' }
              }
            >
              <Heart size={14} /> {pledgeButtonText}
            </button>
          )}
          {showGivingButton && (
            givingEmbedMode === 'modal' ? (
              <a
                href={givingUrl}
                data-open-in-church-center-modal="true"
                onClick={e => {
                  if (editable) e.preventDefault();
                }}
                className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 text-xs @site-sm/site:text-sm font-bold hover:opacity-90 transition shadow-sm"
                style={
                  useLightTextOnCard && !isDarkCard
                    ? { background: 'rgba(15,23,42,0.85)', color: '#ffffff', borderRadius: 'var(--site-radius-btn)', border: '1px solid rgba(255,255,255,0.25)' }
                    : isDarkCard
                    ? { background: '#334155', color: '#ffffff', borderRadius: 'var(--site-radius-btn)' }
                    : { background: '#0f172a', color: '#ffffff', borderRadius: 'var(--site-radius-btn)' }
                }
              >
                <DollarSign size={14} /> {givingButtonText}
              </a>
            ) : (
              <a
                href={givingUrl}
                target={/^https?:\/\//i.test(givingUrl) ? '_blank' : undefined}
                rel={/^https?:\/\//i.test(givingUrl) ? 'noopener noreferrer' : undefined}
                onClick={e => handleNavClick(e, givingUrl, /^https?:\/\//i.test(givingUrl))}
                className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 text-xs @site-sm/site:text-sm font-bold hover:opacity-90 transition shadow-sm"
                style={
                  useLightTextOnCard && !isDarkCard
                    ? { background: 'rgba(15,23,42,0.85)', color: '#ffffff', borderRadius: 'var(--site-radius-btn)', border: '1px solid rgba(255,255,255,0.25)' }
                    : isDarkCard
                    ? { background: '#334155', color: '#ffffff', borderRadius: 'var(--site-radius-btn)' }
                    : { background: '#0f172a', color: '#ffffff', borderRadius: 'var(--site-radius-btn)' }
                }
              >
                {givingButtonText} <ExternalLink size={12} />
              </a>
            )
          )}
          {btnItems.map(btn => {
            const btnStyleObj: React.CSSProperties =
              btn.style === 'primary'
                ? useLightTextOnCard && !isDarkCard
                  ? { background: '#ffffff', color: '#0f172a', borderRadius: 'var(--site-radius-btn)' }
                  : { background: accentPrimary, color: '#ffffff', borderRadius: 'var(--site-radius-btn)' }
                : btn.style === 'secondary'
                ? useLightTextOnCard
                  ? { background: 'rgba(255,255,255,0.16)', color: '#ffffff', borderRadius: 'var(--site-radius-btn)' }
                  : { background: 'var(--site-surface-alt)', color: 'var(--site-text)', borderRadius: 'var(--site-radius-btn)' }
                : useLightTextOnCard
                ? { border: '1.5px solid rgba(255,255,255,0.65)', color: '#ffffff', borderRadius: 'var(--site-radius-btn)' }
                : { border: '1.5px solid var(--site-border)', color: 'inherit', borderRadius: 'var(--site-radius-btn)' };
            return (
              <a
                key={btn.id}
                href={btn.href}
                target={btn.openInNewTab ? '_blank' : undefined}
                rel={btn.openInNewTab ? 'noopener noreferrer' : undefined}
                onClick={e => handleNavClick(e, btn.href, btn.openInNewTab)}
                className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 text-xs @site-sm/site:text-sm font-bold hover:opacity-85 transition"
                style={btnStyleObj}
              >
                <span>{btn.label}</span>
                {btn.openInNewTab ? <ExternalLink size={12} /> : <ArrowRight size={13} />}
              </a>
            );
          })}
        </div>
      )}
      {linkItems.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 pt-0.5">
          {linkItems.map(btn => (
            <a
              key={btn.id}
              href={btn.href}
              target={btn.openInNewTab ? '_blank' : undefined}
              rel={btn.openInNewTab ? 'noopener noreferrer' : undefined}
              onClick={e => handleNavClick(e, btn.href, btn.openInNewTab)}
              className="inline-flex items-center gap-1 text-xs font-bold underline underline-offset-4 hover:opacity-80 transition"
              style={{ color: pledgeAccentColor }}
            >
              <span>{btn.label}</span>
              {btn.openInNewTab ? <ExternalLink size={11} /> : <ArrowRight size={12} />}
            </a>
          ))}
        </div>
      )}
    </div>
  ) : null;

  const renderMilestonesSection = () =>
    milestones.length > 0 && graphicStyle !== 'minimal' ? (
      <div className="space-y-2.5 pt-2">
        <div className="text-[11px] font-extrabold uppercase tracking-wider flex items-center gap-1.5" style={{ color: pledgeMutedColor }}>
          <Award size={13} className="text-amber-500" /> Campaign Milestones
        </div>
        <div className="grid grid-cols-1 @site-sm/site:grid-cols-2 @site-md/site:grid-cols-3 gap-2.5">
          {milestones.map((m, idx) => {
            const targetAmt = parseFloat(m.amount) || 0;
            const reached = Math.max(pledgedDollars, receivedDollars) >= targetAmt && targetAmt > 0;
            return (
              <div
                key={idx}
                className="p-3 rounded-xl border flex items-center gap-2.5"
                style={{
                  borderColor: reached ? 'rgba(16,185,129,0.45)' : useLightTextOnCard ? 'rgba(255,255,255,0.2)' : 'var(--site-border)',
                  background: reached
                    ? useLightTextOnCard
                      ? 'rgba(16,185,129,0.2)'
                      : 'rgba(16,185,129,0.08)'
                    : useLightTextOnCard
                    ? 'rgba(255,255,255,0.08)'
                    : 'var(--site-surface-alt)',
                }}
              >
                <span
                  className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0"
                  style={{
                    background: reached ? '#10b981' : useLightTextOnCard ? 'rgba(255,255,255,0.18)' : 'rgba(148,163,184,0.25)',
                    color: reached ? '#ffffff' : pledgeMutedColor,
                  }}
                >
                  <CheckCircle2 size={14} />
                </span>
                <div className="min-w-0">
                  <div className="text-xs font-bold truncate">{m.title || `Milestone ${idx + 1}`}</div>
                  <div className="text-[11px]" style={{ color: pledgeMutedColor }}>
                    ${targetAmt.toLocaleString()}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    ) : null;

  const renderGraphicBody = () => {
    if (graphicStyle === 'minimal') {
      return (
        <div className="space-y-3">
          <div className="flex flex-col @site-sm/site:flex-row @site-sm/site:items-center justify-between gap-3">
            <div className="flex-1 min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm font-bold">
                <span className="truncate">{campaign.headline || campaign.title || campaign.name}</span>
                {goalDollars > 0 && (
                  <span style={{ color: pledgeAccentColor }}>
                    ${Math.round(primaryDollars).toLocaleString()} / ${Math.round(goalDollars).toLocaleString()} ({primaryPctStr}%)
                  </span>
                )}
              </div>
              {goalDollars > 0 && (
                <div className="relative w-full h-3 rounded-full overflow-hidden" style={{ background: pledgeTrackBg }}>
                  {showPledged && pledgedPctNum > 0 && (
                    <div
                      className="absolute inset-y-0 left-0 rounded-full transition-all duration-700"
                      style={{
                        width: `${Math.max(4, pledgedPctNum)}%`,
                        background: progressBasis === 'pledged' ? pledgeFillBg : pledgedTrackColor,
                      }}
                    />
                  )}
                  {showReceived && receivedPctNum > 0 && (
                    <div
                      className="relative h-full rounded-full transition-all duration-700"
                      style={{ width: `${Math.max(4, receivedPctNum)}%`, background: pledgeFillBg }}
                    />
                  )}
                </div>
              )}
            </div>
          </div>
          {actionButtons}
        </div>
      );
    }

    if (graphicStyle === 'thermometer') {
      return (
        <div className="space-y-6">
          <div className="flex flex-col @site-md/site:flex-row items-center gap-8">
            <div className="relative w-28 h-64 shrink-0 flex items-center justify-center">
              <svg viewBox="0 0 100 240" className="w-full h-full drop-shadow-md">
                <rect x="35" y="20" width="30" height="160" rx="15" fill={useLightTextOnCard ? 'rgba(255,255,255,0.22)' : '#e2e8f0'} stroke={useLightTextOnCard ? 'rgba(255,255,255,0.4)' : '#cbd5e1'} strokeWidth="2" />
                <circle cx="50" cy="195" r="30" fill={useLightTextOnCard ? 'rgba(255,255,255,0.22)' : '#e2e8f0'} stroke={useLightTextOnCard ? 'rgba(255,255,255,0.4)' : '#cbd5e1'} strokeWidth="2" />
                <circle cx="50" cy="195" r="24" fill={progressBasis === 'pledged' ? '#6366f1' : '#10b981'} />
                {showPledged && pledgedPctNum > 0 && (
                  <rect
                    x="40"
                    y={170 - (Math.min(100, pledgedPctNum) / 100) * 140}
                    width="20"
                    height={(Math.min(100, pledgedPctNum) / 100) * 140 + 10}
                    rx="10"
                    fill="#6366f1"
                    opacity={progressBasis === 'pledged' ? '1' : '0.55'}
                  />
                )}
                {showReceived && receivedPctNum > 0 && (
                  <rect
                    x="40"
                    y={170 - (Math.min(100, receivedPctNum) / 100) * 140}
                    width="20"
                    height={(Math.min(100, receivedPctNum) / 100) * 140 + 10}
                    rx="10"
                    fill="#10b981"
                  />
                )}
                {[0, 25, 50, 75, 100].map(t => {
                  const y = 170 - (t / 100) * 140;
                  return (
                    <g key={t}>
                      <line x1="68" y1={y} x2="78" y2={y} stroke={useLightTextOnCard ? 'rgba(255,255,255,0.6)' : '#94a3b8'} strokeWidth="2" />
                      <text x="82" y={y + 3} fontSize="8" fontWeight="bold" fill={useLightTextOnCard ? 'rgba(255,255,255,0.85)' : '#64748b'}>{t}%</text>
                    </g>
                  );
                })}
              </svg>
            </div>
            <div className="flex-1 space-y-4 text-center @site-md/site:text-left">
              {!isCampaignCard && (
                <h3 className="text-2xl font-bold">{campaign.headline || campaign.title || campaign.name}</h3>
              )}
              <div>
                <span className="text-[11px] font-extrabold uppercase tracking-wider" style={{ color: pledgeAccentColor }}>
                  {progressBasis === 'pledged' ? 'Total Pledged Toward Goal' : 'Total Given Toward Fund'}
                </span>
                <div className="text-3xl @site-sm/site:text-4xl font-black tracking-tight mt-0.5">
                  ${Math.round(primaryDollars).toLocaleString()}
                </div>
                <div className="flex flex-wrap items-center justify-center @site-md/site:justify-start gap-2 mt-2 text-xs font-bold">
                  {showReceived && (
                    <span className="px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                      {receivedPctStr}% Given
                    </span>
                  )}
                  {showPledged && (
                    <span className="px-2.5 py-1 rounded-lg bg-indigo-500/15 text-indigo-600 dark:text-indigo-400">
                      {pledgedPctStr}% Pledged
                    </span>
                  )}
                  {goalDollars > 0 && (
                    <span style={{ color: pledgeMutedColor }}>
                      Goal: <strong>${Math.round(goalDollars).toLocaleString()}</strong>
                    </span>
                  )}
                </div>
              </div>
              <div className="grid grid-cols-2 @site-sm/site:grid-cols-3 gap-2.5">
                {showPledged && (
                  <div className="p-3 rounded-xl border" style={{ borderColor: useLightTextOnCard ? 'rgba(255,255,255,0.2)' : 'var(--site-border)' }}>
                    <div className="text-[10px] font-bold uppercase" style={{ color: pledgeMutedColor }}>Total Pledged</div>
                    <div className="text-base font-black mt-0.5">${Math.round(pledgedDollars).toLocaleString()}</div>
                  </div>
                )}
                <div className="p-3 rounded-xl border" style={{ borderColor: useLightTextOnCard ? 'rgba(255,255,255,0.2)' : 'var(--site-border)' }}>
                  <div className="text-[10px] font-bold uppercase" style={{ color: pledgeMutedColor }}>Pledges</div>
                  <div className="text-base font-black mt-0.5">{campaign.pledgeCount || 0}</div>
                </div>
                <div className="p-3 rounded-xl border col-span-2 @site-sm/site:col-span-1" style={{ borderColor: useLightTextOnCard ? 'rgba(255,255,255,0.2)' : 'var(--site-border)' }}>
                  <div className="text-[10px] font-bold uppercase" style={{ color: pledgeMutedColor }}>Target Goal</div>
                  <div className="text-base font-black mt-0.5">${Math.round(goalDollars).toLocaleString()}</div>
                </div>
              </div>
              {!isCampaignCard && cleanDescription && (
                <p className="text-sm leading-relaxed" style={{ color: pledgeMutedColor }}>{cleanDescription}</p>
              )}
            </div>
          </div>
          {renderMilestonesSection()}
          {actionButtons}
        </div>
      );
    }

    if (graphicStyle === 'radial_gauge') {
      return (
        <div className="space-y-6">
          <div className="flex flex-col @site-sm/site:flex-row items-center gap-7">
            <div className="relative w-44 h-44 shrink-0 flex items-center justify-center">
              <svg viewBox="0 0 120 120" className="w-full h-full -rotate-90">
                <circle cx="60" cy="60" r="50" fill="none" stroke={pledgeTrackBg} strokeWidth="12" />
                {showPledged && (
                  <circle
                    cx="60"
                    cy="60"
                    r="50"
                    fill="none"
                    stroke={progressBasis === 'pledged' ? accentPrimary : pledgedTrackColor}
                    strokeWidth="12"
                    strokeLinecap="round"
                    strokeDasharray="314.159"
                    strokeDashoffset={314.159 - (314.159 * Math.min(100, pledgedPctNum)) / 100}
                  />
                )}
                {showReceived && (
                  <circle
                    cx="60"
                    cy="60"
                    r="50"
                    fill="none"
                    stroke={hasCardBg && useLightTextOnCard ? '#ffffff' : '#10b981'}
                    strokeWidth="12"
                    strokeLinecap="round"
                    strokeDasharray="314.159"
                    strokeDashoffset={314.159 - (314.159 * Math.min(100, receivedPctNum)) / 100}
                  />
                )}
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="text-2xl font-black leading-none">{primaryPctStr}%</span>
                <span className="text-[10px] font-extrabold uppercase tracking-wider mt-1" style={{ color: pledgeAccentColor }}>
                  {primaryLabel}
                </span>
              </div>
            </div>
            <div className="flex-1 space-y-3 text-center @site-sm/site:text-left">
              {!isCampaignCard && (
                <h3 className="text-xl font-bold">{campaign.headline || campaign.title || campaign.name}</h3>
              )}
              <div>
                <div className="text-[11px] font-bold uppercase" style={{ color: pledgeMutedColor }}>
                  {progressBasis === 'pledged' ? 'Total Pledged' : 'Given Toward Fund'}
                </div>
                <div className="text-3xl font-black" style={{ color: pledgeAccentColor }}>
                  ${Math.round(primaryDollars).toLocaleString()}
                </div>
              </div>
              <div className="flex flex-wrap justify-center @site-sm/site:justify-start gap-5 text-sm">
                {showPledged && progressBasis !== 'pledged' && (
                  <div>
                    <div className="text-[10px] font-bold uppercase" style={{ color: pledgeMutedColor }}>Pledged ({pledgedPctStr}%)</div>
                    <div className="font-black">${Math.round(pledgedDollars).toLocaleString()}</div>
                  </div>
                )}
                {goalDollars > 0 && (
                  <div>
                    <div className="text-[10px] font-bold uppercase" style={{ color: pledgeMutedColor }}>Target Goal</div>
                    <div className="font-black">${Math.round(goalDollars).toLocaleString()}</div>
                  </div>
                )}
                <div>
                  <div className="text-[10px] font-bold uppercase" style={{ color: pledgeMutedColor }}>Pledges</div>
                  <div className="font-black">{campaign.pledgeCount || 0}</div>
                </div>
              </div>
              {!isCampaignCard && cleanDescription && (
                <p className="text-sm leading-relaxed" style={{ color: pledgeMutedColor }}>{cleanDescription}</p>
              )}
            </div>
          </div>
          {renderMilestonesSection()}
          {actionButtons}
        </div>
      );
    }

    // progress_bar & card_hero
    return (
      <div className="space-y-5">
        {graphicStyle === 'card_hero' && (
          <div className="grid grid-cols-1 @site-sm/site:grid-cols-3 gap-3">
            {showReceived && (
              <div
                className="p-4 rounded-2xl border text-center"
                style={{
                  borderColor: useLightTextOnCard ? 'rgba(255,255,255,0.22)' : 'var(--site-border)',
                  background: useLightTextOnCard ? 'rgba(255,255,255,0.1)' : 'var(--site-surface-alt)',
                }}
              >
                <div className="text-[10px] font-extrabold uppercase tracking-wider" style={{ color: pledgeMutedColor }}>
                  Given ({receivedPctStr}%)
                </div>
                <div className="text-2xl font-black mt-1">${Math.round(receivedDollars).toLocaleString()}</div>
              </div>
            )}
            {showPledged && (
              <div
                className="p-4 rounded-2xl border text-center"
                style={{
                  borderColor: useLightTextOnCard ? 'rgba(255,255,255,0.22)' : 'var(--site-border)',
                  background: useLightTextOnCard ? 'rgba(255,255,255,0.1)' : 'var(--site-surface-alt)',
                }}
              >
                <div className="text-[10px] font-extrabold uppercase tracking-wider" style={{ color: pledgeMutedColor }}>
                  Pledged ({pledgedPctStr}%)
                </div>
                <div className="text-2xl font-black mt-1">${Math.round(pledgedDollars).toLocaleString()}</div>
              </div>
            )}
            <div
              className="p-4 rounded-2xl border text-center"
              style={{
                borderColor: useLightTextOnCard ? 'rgba(255,255,255,0.22)' : 'var(--site-border)',
                background: useLightTextOnCard ? 'rgba(255,255,255,0.1)' : 'var(--site-surface-alt)',
              }}
            >
              <div className="text-[10px] font-extrabold uppercase tracking-wider" style={{ color: pledgeMutedColor }}>
                Goal · {campaign.pledgeCount || 0} Pledges
              </div>
              <div className="text-2xl font-black mt-1">${Math.round(goalDollars).toLocaleString()}</div>
            </div>
          </div>
        )}

        {graphicStyle === 'progress_bar' && (
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <div>
              {!isCampaignCard && (
                <h3 className="text-xl @site-sm/site:text-2xl font-bold mb-1">
                  {campaign.headline || campaign.title || campaign.name}
                </h3>
              )}
              <div className="text-2xl @site-sm/site:text-3xl font-black">
                {showReceived && (
                  <>
                    ${Math.round(receivedDollars).toLocaleString()}{' '}
                    <span className="text-sm font-semibold" style={{ color: pledgeMutedColor }}>Given</span>
                  </>
                )}
                {showReceived && showPledged && <span className="mx-2 opacity-40">·</span>}
                {showPledged && (
                  <>
                    <span style={{ color: pledgeAccentColor }}>${Math.round(pledgedDollars).toLocaleString()}</span>{' '}
                    <span className="text-sm font-semibold" style={{ color: pledgeMutedColor }}>Pledged</span>
                  </>
                )}
              </div>
            </div>
            <div className="flex items-center gap-3 text-right">
              {showReceived && (
                <div>
                  <div className="text-xl font-black">{receivedPctStr}%</div>
                  <div className="text-[10px] font-bold uppercase" style={{ color: pledgeMutedColor }}>Given</div>
                </div>
              )}
              {showPledged && (
                <div className={showReceived ? 'pl-3 border-l' : ''} style={{ borderColor: useLightTextOnCard ? 'rgba(255,255,255,0.25)' : 'var(--site-border)' }}>
                  <div className="text-xl font-black" style={{ color: pledgeAccentColor }}>{pledgedPctStr}%</div>
                  <div className="text-[10px] font-bold uppercase" style={{ color: pledgeMutedColor }}>Pledged</div>
                </div>
              )}
            </div>
          </div>
        )}

        {goalDollars > 0 && (
          <div className="space-y-1.5">
            <div className="relative w-full h-5 rounded-full overflow-hidden p-0.5" style={{ background: pledgeTrackBg }}>
              {showPledged && pledgedPctNum > 0 && (
                <div
                  className="absolute inset-y-0.5 left-0.5 rounded-full transition-all duration-700"
                  style={{
                    width: `calc(${Math.min(100, Math.max(4, pledgedPctNum))}% - 4px)`,
                    background: progressBasis === 'pledged' ? pledgeFillBg : pledgedTrackColor,
                  }}
                />
              )}
              {showReceived && receivedPctNum > 0 && (
                <div
                  className="relative h-full rounded-full transition-all duration-700"
                  style={{ width: `${Math.min(100, Math.max(4, receivedPctNum))}%`, background: pledgeFillBg }}
                />
              )}
            </div>
            <div className="flex flex-wrap justify-between text-xs font-bold" style={{ color: pledgeMutedColor }}>
              <span>
                {showReceived ? `Given: $${Math.round(receivedDollars).toLocaleString()}` : ''}
                {showReceived && showPledged ? ' · ' : ''}
                {showPledged ? `Pledged: $${Math.round(pledgedDollars).toLocaleString()}` : ''}
              </span>
              <span>Goal: ${Math.round(goalDollars).toLocaleString()}</span>
            </div>
          </div>
        )}

        {!isCampaignCard && cleanDescription && (
          <p className="text-sm leading-relaxed max-w-2xl" style={{ color: pledgeMutedColor }}>
            {cleanDescription}
          </p>
        )}
        {renderMilestonesSection()}
        {actionButtons}
      </div>
    );
  };

  return (
    <div>
      <SectionHeading block={block} onNavigate={onNavigate} />
      {loading ? (
        <div className="p-8 border" style={cardStyle}>
          <div className="h-28 animate-pulse rounded-xl" style={{ background: 'var(--site-surface-alt)' }} />
        </div>
      ) : !campaign ? (
        <div className="p-8 border text-center" style={cardStyle}>
          <p className="text-sm" style={{ color: 'var(--site-muted)' }}>
            Select an active Pledge Campaign in the section inspector to display live campaign progress.
          </p>
        </div>
      ) : isCampaignCard ? (
        <div className="border shadow-xl overflow-hidden relative" style={pledgeSurfaceStyle}>
          {resolved.showBanner && graphicStyle !== 'minimal' && (
            <div className={`relative overflow-hidden bg-slate-950 text-white ${graphicStyle === 'card_hero' ? 'min-h-[240px]' : 'min-h-[190px]'} flex flex-col justify-end p-6 @site-sm/site:p-8`}>
              {heroBannerImg ? (
                <>
                  <img src={heroBannerImg} alt={campaign.name || 'Campaign'} className="absolute inset-0 w-full h-full object-cover opacity-45" />
                  <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/60 to-slate-950/20" />
                </>
              ) : (
                <div
                  className="absolute inset-0"
                  style={{ background: `linear-gradient(135deg, #0f172a 0%, ${accentPrimary} 140%)` }}
                />
              )}
              <div className="relative z-10 space-y-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-extrabold uppercase tracking-wider bg-white/15 backdrop-blur-sm border border-white/20">
                    <Sparkles size={11} className="text-amber-300" /> Pledge Campaign
                  </span>
                  {campaign.fundName && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-black/40 border border-white/10">
                      <Target size={11} /> {campaign.fundName}
                    </span>
                  )}
                  {resolved.showDates && (campaign.startDate || campaign.endDate || campaign.startsAt || campaign.endsAt) && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-black/40 border border-white/10">
                      <Calendar size={11} />
                      {formatShortDate(campaign.startDate || campaign.startsAt) || 'Open'} → {formatShortDate(campaign.endDate || campaign.endsAt) || 'Ongoing'}
                    </span>
                  )}
                  {countdown && (
                    <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-mono font-bold border ${countdown.ended ? 'bg-rose-950/60 border-rose-500/30 text-rose-300' : 'bg-black/40 border-white/10 text-amber-300'}`}>
                      <Clock size={11} /> {countdown.text}
                    </span>
                  )}
                </div>
                <h3 className="text-2xl @site-sm/site:text-3xl font-black tracking-tight text-white" style={{ fontFamily: 'var(--site-font-heading)' }}>
                  {campaign.headline || campaign.title || campaign.name}
                </h3>
                {cleanDescription && (
                  <p className="text-sm text-slate-200 max-w-2xl leading-relaxed line-clamp-3">{cleanDescription}</p>
                )}
              </div>
            </div>
          )}
          <div className={graphicStyle === 'minimal' ? 'p-5 @site-sm/site:p-6' : 'p-6 @site-sm/site:p-8'}>
            {renderGraphicBody()}
          </div>
        </div>
      ) : (
        <div
          className={`${graphicStyle === 'minimal' ? 'p-5' : 'p-6 @site-sm/site:p-8'} ${graphicStyle === 'card_hero' && !hasCardBg ? 'shadow-md' : 'border shadow-sm'} relative overflow-hidden isolate`}
          style={pledgeSurfaceStyle}
        >
          {hasCardBg && bg && <BlockBackgroundLayers bg={bg} />}
          {pledgeBgBtn}
          <div className="relative z-10 space-y-4">
            {(resolved.showDates || countdown || campaign.fundName) && graphicStyle !== 'minimal' && (
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
                {campaign.fundName && (
                  <span className="px-2.5 py-0.5 rounded-full" style={{ background: useLightTextOnCard ? 'rgba(255,255,255,0.16)' : 'var(--site-surface-alt)' }}>
                    {campaign.fundName}
                  </span>
                )}
                {resolved.showDates && (campaign.startDate || campaign.endDate || campaign.startsAt || campaign.endsAt) && (
                  <span style={{ color: pledgeMutedColor }}>
                    {formatShortDate(campaign.startDate || campaign.startsAt) || 'Open'} → {formatShortDate(campaign.endDate || campaign.endsAt) || 'Ongoing'}
                  </span>
                )}
                {countdown && (
                  <span className="font-mono px-2 py-0.5 rounded-full" style={{ background: useLightTextOnCard ? 'rgba(255,255,255,0.16)' : 'var(--site-surface-alt)' }}>
                    {countdown.text}
                  </span>
                )}
              </div>
            )}
            {renderGraphicBody()}
          </div>
        </div>
      )}

      {/* Monthly & One-Time Online Pledge Modal (portaled to document.body; keeps viewport sm: breakpoints) */}
      {pledgeOpen &&
        campaign &&
        (typeof document !== 'undefined' ? createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Make a Faith Pledge"
            className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
            onClick={() => setPledgeOpen(false)}
          >
            <div className="w-full max-w-md border shadow-2xl p-5 sm:p-6 space-y-4 max-h-[90dvh] overflow-y-auto" style={cardStyle} onClick={e => e.stopPropagation()}>
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-bold">{pledgeButtonText}</h3>
                <button type="button" onClick={() => setPledgeOpen(false)} aria-label="Close" className="min-w-10 min-h-10 inline-flex items-center justify-center rounded-lg hover:bg-black/10"><X size={18} /></button>
              </div>
              {pledgeDone ? (
                <div className="py-6 text-center space-y-2.5">
                  <CheckCircle2 size={36} className="mx-auto text-emerald-500" />
                  <p className="font-bold">Thank you for your generous commitment!</p>
                  {pledgeSummary && (
                    <p className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">{pledgeSummary}</p>
                  )}
                  <p className="text-xs" style={{ color: 'var(--site-muted)' }}>
                    Your pledge has been recorded for {campaign.headline || campaign.title || campaign.name}.
                  </p>
                </div>
              ) : (
                <form onSubmit={handleSubmitPledge} className="space-y-3">
                  <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl border" style={{ borderColor: 'var(--site-border)', background: 'var(--site-surface-alt)' }}>
                    {(['monthly', 'one_time'] as const).map(pt => (
                      <button
                        key={pt}
                        type="button"
                        onClick={() => setPledgeForm(p => ({ ...p, pledgeType: pt }))}
                        className="min-h-10 py-1.5 text-xs font-bold rounded-lg transition"
                        style={
                          pledgeForm.pledgeType === pt
                            ? { background: accentPrimary, color: '#ffffff' }
                            : { color: 'var(--site-muted)' }
                        }
                      >
                        {pt === 'monthly' ? 'Monthly Pledge' : 'One-Time Gift'}
                      </button>
                    ))}
                  </div>

                  {pledgeForm.pledgeType === 'monthly' ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-bold mb-1">Monthly ($)</label>
                        <input
                          required
                          type="number"
                          min="1"
                          step="1"
                          value={pledgeForm.monthlyAmount}
                          onChange={e => setPledgeForm(p => ({ ...p, monthlyAmount: e.target.value }))}
                          className="w-full px-3 py-2 text-base sm:text-sm border rounded-xl bg-transparent"
                          style={{ borderColor: 'var(--site-border)' }}
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold mb-1">Months</label>
                        <select
                          value={pledgeForm.durationMonths}
                          onChange={e => setPledgeForm(p => ({ ...p, durationMonths: Number(e.target.value) }))}
                          className="w-full px-3 py-2 text-base sm:text-sm border rounded-xl bg-transparent"
                          style={{ borderColor: 'var(--site-border)' }}
                        >
                          {[6, 12, 18, 24, 36].map(m => (
                            <option key={m} value={m}>{m} months</option>
                          ))}
                        </select>
                      </div>
                      <div className="sm:col-span-2 text-xs font-bold text-center py-1.5 rounded-lg" style={{ background: 'var(--site-surface-alt)' }}>
                        Total Commitment: ${totalCommitment.toLocaleString()}
                      </div>
                    </div>
                  ) : (
                    <input
                      required
                      type="number"
                      min="1"
                      step="1"
                      placeholder="Total pledge amount ($) *"
                      value={pledgeForm.amount}
                      onChange={e => setPledgeForm(p => ({ ...p, amount: e.target.value }))}
                      className="w-full px-3 py-2 text-base sm:text-sm border rounded-xl bg-transparent"
                      style={{ borderColor: 'var(--site-border)' }}
                    />
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <input required autoComplete="given-name" placeholder="First name *" value={pledgeForm.firstName} onChange={e => setPledgeForm(p => ({ ...p, firstName: e.target.value }))} className="w-full px-3 py-2 text-base sm:text-sm border rounded-xl bg-transparent" style={{ borderColor: 'var(--site-border)' }} />
                    <input required autoComplete="family-name" placeholder="Last name *" value={pledgeForm.lastName} onChange={e => setPledgeForm(p => ({ ...p, lastName: e.target.value }))} className="w-full px-3 py-2 text-base sm:text-sm border rounded-xl bg-transparent" style={{ borderColor: 'var(--site-border)' }} />
                  </div>
                  <input required type="email" autoComplete="email" autoCorrect="off" autoCapitalize="none" placeholder="Email address *" value={pledgeForm.email} onChange={e => setPledgeForm(p => ({ ...p, email: e.target.value }))} className="w-full px-3 py-2 text-base sm:text-sm border rounded-xl bg-transparent" style={{ borderColor: 'var(--site-border)' }} />
                  <textarea rows={2} placeholder="Notes (optional)" value={pledgeForm.notes} onChange={e => setPledgeForm(p => ({ ...p, notes: e.target.value }))} className="w-full px-3 py-2 text-base sm:text-sm border rounded-xl bg-transparent" style={{ borderColor: 'var(--site-border)' }} />
                  {pledgeErr && <p className="text-xs text-red-500">{pledgeErr}</p>}
                  <button type="submit" disabled={pledgeSubmitting} className="w-full min-h-11 py-2.5 text-sm font-bold inline-flex items-center justify-center gap-2" style={{ background: accentPrimary, color: '#ffffff', borderRadius: 'var(--site-radius-btn)' }}>
                    {pledgeSubmitting && <Loader2 size={14} className="animate-spin" />} Confirm Pledge
                  </button>
                </form>
              )}
            </div>
          </div>,
          document.body
        ) : null)}
    </div>
  );
};

// ── 6. Live Newsletter Signup ────────────────────────────────────────────────
export const NativeNewsletterBlock: React.FC<ToolBlockProps> = ({
  churchId,
  block,
  apiBaseUrl = '',
  editable,
  onRequestImagePicker,
}) => {
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [status, setStatus] = useState<'idle' | 'loading' | 'done' | 'error'>('idle');
  const bg = getBlockBackgroundConfig(block);
  const hasCardBg = Boolean(bg && bg.placement === 'card');
  const hasSectionBg = Boolean(bg && bg.placement === 'section');
  const useLightText = Boolean(bg && !bg.isLightOverlay);

  const handleSubscribe = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;
    setStatus('loading');
    try {
      const resp = await fetch(
        `${apiBaseUrl}/api/public/newsletter-widget/${encodeURIComponent(churchId)}/subscribe`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: email.trim(),
            name: name.trim(),
            widgetId: block.data?.widgetId || undefined,
          }),
        }
      );
      if (!resp.ok) throw new Error('Subscribe failed');
      setStatus('done');
    } catch {
      setStatus('error');
    }
  };

  return (
    <div
      className={`p-8 @site-sm/site:p-12 max-w-3xl mx-auto text-center relative overflow-hidden isolate ${
        hasSectionBg ? '' : 'border shadow-sm'
      }`}
      style={
        hasSectionBg
          ? { background: 'transparent', color: useLightText ? '#ffffff' : '#0f172a' }
          : hasCardBg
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
      <div className="relative z-10">
        <Mail
          size={28}
          className="mx-auto mb-3"
          style={{ color: useLightText ? '#ffffff' : 'var(--site-primary)' }}
        />
        {block.heading && (
          <h2
            className="text-2xl @site-sm/site:text-3xl font-bold mb-2"
            style={{
              ...sectionTitleStyle,
              color: bg ? (useLightText ? '#ffffff' : '#0f172a') : 'var(--site-text)',
            }}
          >
            {block.heading}
          </h2>
        )}
        {block.subheading && (
          <p
            className="text-sm mb-6 max-w-lg mx-auto"
            style={{ color: useLightText ? 'rgba(255,255,255,0.88)' : hasCardBg || hasSectionBg ? '#334155' : 'var(--site-muted)' }}
          >
            {block.subheading}
          </p>
        )}
        {status === 'done' ? (
          <p className={`text-sm font-semibold inline-flex items-center gap-2 ${useLightText ? 'text-emerald-300' : 'text-emerald-600'}`}>
            <CheckCircle2 size={18} /> You are subscribed! Watch your inbox for our next update.
          </p>
        ) : (
          <form onSubmit={handleSubscribe} className="flex flex-col @site-sm/site:flex-row gap-3 max-w-xl mx-auto">
            <input
              type="text"
              autoComplete="given-name"
              value={name}
              onChange={e => setName(e.target.value)}
              placeholder="First name"
              className={`@site-sm/site:w-40 px-4 py-2.5 text-base @site-sm/site:text-sm border rounded-xl outline-none ${
                useLightText ? 'bg-white/95 text-slate-900 placeholder:text-slate-500 border-white/40' : 'bg-transparent'
              }`}
              style={useLightText ? undefined : { borderColor: 'var(--site-border)' }}
            />
            <input
              type="email"
              autoComplete="email"
              autoCorrect="off"
              autoCapitalize="none"
              required
              value={email}
              onChange={e => setEmail(e.target.value)}
              placeholder="Your email address"
              className={`flex-1 px-4 py-2.5 text-base @site-sm/site:text-sm border rounded-xl outline-none ${
                useLightText ? 'bg-white/95 text-slate-900 placeholder:text-slate-500 border-white/40' : 'bg-transparent'
              }`}
              style={useLightText ? undefined : { borderColor: 'var(--site-border)' }}
            />
            <button
              type="submit"
              disabled={status === 'loading'}
              className="px-6 py-2.5 text-sm font-bold hover:opacity-90 transition shrink-0 shadow"
              style={
                useLightText
                  ? { background: '#ffffff', color: '#0f172a', borderRadius: 'var(--site-radius-btn)' }
                  : primaryBtnStyle
              }
            >
              {status === 'loading' ? 'Joining...' : block.data?.buttonLabel || 'Subscribe'}
            </button>
          </form>
        )}
        {status === 'error' && (
          <p className={`text-xs mt-3 ${useLightText ? 'text-red-200' : 'text-red-500'}`}>
            Unable to subscribe right now. Please try again later.
          </p>
        )}
      </div>
    </div>
  );
};

// ── 7. Live Photo Gallery ────────────────────────────────────────────────────
export const NativePhotoGalleryBlock: React.FC<ToolBlockProps> = ({
  block,
  apiBaseUrl = '',
  editable,
  onUpdateImageFocus,
}) => {
  const [photos, setPhotos] = useState<Array<{ id: string; url: string; caption?: string }>>([]);
  const [movingPhotoUrl, setMovingPhotoUrl] = useState<string | null>(null);
  const token = block.data?.galleryToken;
  const photoCrop = String(block.data?.photoCrop || 'square');
  const galleryPhotoSize = normalizeWidgetPhotoSize(block.data?.photoSize, 120, 420);
  const defaultFocusY =
    block.data?.photoFocusY === 'top' ? 15 : block.data?.photoFocusY === 'bottom' ? 85 : 50;
  const aspectCls =
    photoCrop === 'landscape'
      ? 'aspect-[4/3]'
      : photoCrop === 'portrait'
      ? 'aspect-[4/5]'
      : photoCrop === 'natural'
      ? ''
      : 'aspect-square';

  useEffect(() => {
    if (!token) return;
    let active = true;
    fetch(`${apiBaseUrl}/api/public/gallery/${encodeURIComponent(token)}`)
      .then(r => (r.ok ? r.json() : null))
      .then(data => {
        if (!active || !data) return;
        const list = Array.isArray(data.photos) ? data.photos : Array.isArray(data.files) ? data.files : [];
        setPhotos(list.slice(0, Number(block.data?.maxPhotos || 12)));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [token, block.data?.maxPhotos, apiBaseUrl]);

  return (
    <div>
      <SectionHeading block={block} />
      {photos.length === 0 ? (
        <div className="p-8 border text-center" style={cardStyle}>
          <Images className="mx-auto mb-3 opacity-50" size={28} />
          <p className="text-sm" style={{ color: 'var(--site-muted)' }}>
            Link a public Photo Album in the block settings to showcase church photos here.
          </p>
        </div>
      ) : (
        <div
          className={galleryPhotoSize ? 'grid gap-3 items-start' : 'grid grid-cols-2 @site-md/site:grid-cols-4 gap-3 items-start'}
          style={
            galleryPhotoSize
              ? { gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, ${galleryPhotoSize}px), 1fr))` }
              : undefined
          }
        >
          {photos.map((p, idx) => {
            const hasExplicit = Boolean(block.data?.imageFocuses?.[p.url]);
            const focus = hasExplicit
              ? getBlockImageFocus(block.data, p.url, idx)
              : normalizeImageFocus({ x: 50, y: defaultFocusY, zoom: 1 });
            const isMoving = editable && movingPhotoUrl === p.url;
            return (
              <div
                key={p.id}
                className={`relative overflow-hidden group ${aspectCls}`}
                style={{ borderRadius: 'var(--site-radius-card)', background: 'var(--site-surface-alt)' }}
              >
                <img
                  src={p.url}
                  alt={p.caption || 'Church photo'}
                  loading="lazy"
                  className={
                    photoCrop === 'natural'
                      ? 'w-full h-auto block'
                      : `w-full h-full object-cover ${isMoving || (focus.zoom ?? 1) > 1.005 ? '' : 'hover:scale-105'} transition duration-300`
                  }
                  style={photoCrop === 'natural' ? undefined : getImageFocusCssStyle(focus)}
                />
                {editable && onUpdateImageFocus && photoCrop !== 'natural' && !isMoving && (
                  <button
                    type="button"
                    onClick={e => {
                      e.stopPropagation();
                      setMovingPhotoUrl(p.url);
                    }}
                    className="absolute top-2 right-2 z-20 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-black/75 hover:bg-indigo-600 text-white text-[11px] font-bold opacity-0 group-hover:opacity-100 transition backdrop-blur-xs"
                  >
                    <Move size={11} /> Move
                  </button>
                )}
                {isMoving && onUpdateImageFocus && (
                  <CanvasPhotoDragOverlay
                    focus={focus}
                    compact
                    onChange={next =>
                      onUpdateImageFocus(block.id, { kind: 'image', key: p.url, index: idx }, next)
                    }
                    onDone={() => setMovingPhotoUrl(null)}
                  />
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

// ── 8. Generosity / Online Giving Block (6 Distinct Designs) ─────────────────
export const NativeGivingBlock: React.FC<ToolBlockProps> = ({
  block,
  churchInfo,
  onNavigate,
  editable,
  onRequestImagePicker,
}) => {
  const d = block.data || {};
  const layout = String(d.layout || 'accent_banner');
  const givingUrl = String(d.givingUrl || churchInfo.givingUrl || '#').trim() || '#';
  const isExternalGiving = /^https?:\/\//i.test(givingUrl);
  const useChurchCenterModal = Boolean(d.openInModal && isChurchCenterGivingUrl(givingUrl));
  const ctaLabel = String(d.ctaLabel || 'Give Online').trim() || 'Give Online';
  const secondaryNote = String(d.secondaryNote || '').trim();
  const secondaryCtaLabel = String(d.secondaryCtaLabel || '').trim();
  const secondaryCtaHref = String(d.secondaryCtaHref || '').trim();
  const isExternalSecondary = /^https?:\/\//i.test(secondaryCtaHref);
  const showTrustBadges = d.showTrustBadges !== false;
  const reverse = Boolean(d.reverseColumns);

  const bg = getBlockBackgroundConfig(block);
  const hasCardBg = Boolean(bg && bg.placement === 'card');
  const hasSectionBg = Boolean(bg && bg.placement === 'section');
  const useLightCardText = bg ? !bg.isLightOverlay : true;
  const isDarkSectionSurface = Boolean(
    (hasSectionBg && bg && !bg.isLightOverlay) || (!hasSectionBg && block.variant === 'dark')
  );

  // Load Church Center modal script when modal giving mode is active on a live site
  useEffect(() => {
    if (!useChurchCenterModal || editable) return;
    if (typeof document === 'undefined') return;
    if (!document.querySelector('script[src="https://js.churchcenter.com/modal/v1"]')) {
      const s = document.createElement('script');
      s.src = 'https://js.churchcenter.com/modal/v1';
      s.async = true;
      document.body.appendChild(s);
    }
  }, [useChurchCenterModal, editable]);

  const formattedAddr = formatChurchGivingAddress(churchInfo?.address);
  const effectiveMailAddr = String(d.mailAddress || '').trim() || formattedAddr;
  const mailPayableTo = String(d.mailPayableTo || '').trim();
  const serviceSummary = (churchInfo?.serviceTimes || [])
    .slice(0, 2)
    .map(t => `${t.day} · ${t.time}`)
    .join(' | ');
  const inPersonTitle = String(d.inPersonTitle || '').trim() || 'In Person';
  const inPersonNote =
    String(d.inPersonNote || '').trim() ||
    (serviceSummary
      ? `Give during any weekly worship service (${serviceSummary}) using offering baskets or lobby kiosks.`
      : 'Drop your gift in the offering baskets or giving boxes during any weekend worship gathering.');
  const textToGive = String(d.textToGive || '').trim();
  const textToGiveNote =
    String(d.textToGiveNote || '').trim() ||
    'Fast, secure mobile giving right from your phone in seconds.';
  const showInPerson = d.showInPerson !== false;
  const showMail = d.showMail !== false && Boolean(effectiveMailAddr);

  const customQuote = String(d.scriptureQuote || '').trim();
  const customRef = String(d.scriptureRef || '').trim();
  const showScripture =
    typeof d.showScripture === 'boolean'
      ? d.showScripture
      : layout === 'editorial_scripture' || Boolean(customQuote);
  const activeQuote = customQuote || (showScripture ? DEFAULT_GIVING_SCRIPTURE.quote : '');
  const activeRef = customQuote ? customRef : showScripture ? DEFAULT_GIVING_SCRIPTURE.ref : '';

  const highlights =
    Array.isArray(d.highlights) && d.highlights.length > 0
      ? d.highlights.filter(
          (h: any) => h && (String(h.title || '').trim() || String(h.description || '').trim())
        )
      : DEFAULT_GIVING_HIGHLIGHTS;
  const impactHeading = String(d.impactHeading || '').trim() || 'Where Your Generosity Goes';

  const headingFontStyle: React.CSSProperties = {
    fontFamily: 'var(--site-font-heading)',
    textTransform: 'var(--site-heading-transform)' as any,
    letterSpacing: 'var(--site-heading-tracking)',
  };

  const handleGivingClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (editable || givingUrl === '#') {
      e.preventDefault();
      return;
    }
    if (!useChurchCenterModal && !isExternalGiving && onNavigate && givingUrl.startsWith('/')) {
      e.preventDefault();
      onNavigate(givingUrl);
    }
  };

  const handleSecondaryClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (editable || !secondaryCtaHref) {
      e.preventDefault();
      return;
    }
    if (!isExternalSecondary && onNavigate && secondaryCtaHref.startsWith('/')) {
      e.preventDefault();
      onNavigate(secondaryCtaHref);
    }
  };

  const renderGiveButton = (opts?: {
    inverted?: boolean;
    fullWidth?: boolean;
    size?: 'md' | 'lg';
  }) => {
    const inverted = Boolean(opts?.inverted);
    const fullWidth = Boolean(opts?.fullWidth);
    const padCls = opts?.size === 'md' ? 'px-6 py-3 text-sm' : 'px-8 py-3.5 text-sm';
    return (
      <a
        href={givingUrl}
        {...(!editable && useChurchCenterModal
          ? { 'data-open-in-church-center-modal': 'true' }
          : isExternalGiving
          ? { target: '_blank', rel: 'noopener noreferrer' }
          : {})}
        onClick={handleGivingClick}
        className={`inline-flex items-center justify-center gap-2 ${padCls} font-bold shadow-md hover:opacity-95 hover:scale-[1.01] transition ${
          fullWidth ? 'w-full' : ''
        }`}
        style={
          inverted
            ? { background: '#ffffff', color: '#0f172a', borderRadius: 'var(--site-radius-btn)' }
            : primaryBtnStyle
        }
      >
        <Heart size={16} className="shrink-0" />
        <span>{ctaLabel}</span>
        {!useChurchCenterModal && isExternalGiving ? (
          <ExternalLink size={14} className="shrink-0 opacity-80" />
        ) : (
          <ArrowRight size={14} className="shrink-0 opacity-80" />
        )}
      </a>
    );
  };

  const renderSecondaryButton = (opts?: {
    onDark?: boolean;
    fullWidth?: boolean;
    asLink?: boolean;
  }) => {
    if (!secondaryCtaLabel || !secondaryCtaHref) return null;
    if (opts?.asLink) {
      return (
        <a
          href={secondaryCtaHref}
          target={isExternalSecondary ? '_blank' : undefined}
          rel={isExternalSecondary ? 'noopener noreferrer' : undefined}
          onClick={handleSecondaryClick}
          className="inline-flex items-center gap-1.5 text-sm font-bold underline underline-offset-4 hover:opacity-80 transition"
          style={{ color: opts?.onDark ? '#ffffff' : 'var(--site-primary)' }}
        >
          {secondaryCtaLabel}
          {isExternalSecondary ? <ExternalLink size={13} /> : <ArrowRight size={13} />}
        </a>
      );
    }
    return (
      <a
        href={secondaryCtaHref}
        target={isExternalSecondary ? '_blank' : undefined}
        rel={isExternalSecondary ? 'noopener noreferrer' : undefined}
        onClick={handleSecondaryClick}
        className={`inline-flex items-center justify-center gap-2 px-6 py-3.5 text-sm font-bold border transition hover:opacity-90 ${
          opts?.fullWidth ? 'w-full' : ''
        }`}
        style={
          opts?.onDark
            ? {
                borderColor: 'rgba(255,255,255,0.45)',
                color: '#ffffff',
                background: 'rgba(255,255,255,0.08)',
                borderRadius: 'var(--site-radius-btn)',
              }
            : {
                borderColor: 'var(--site-border)',
                color: 'var(--site-text)',
                background: 'transparent',
                borderRadius: 'var(--site-radius-btn)',
              }
        }
      >
        <span>{secondaryCtaLabel}</span>
        {isExternalSecondary ? <ExternalLink size={14} /> : <ArrowRight size={14} />}
      </a>
    );
  };

  const photoActionBtn = editable && onRequestImagePicker && (
    <button
      type="button"
      onClick={e => {
        e.stopPropagation();
        onRequestImagePicker(block.id, 'backgroundImageUrl');
      }}
      className="absolute top-3.5 right-3.5 z-20 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-black/65 hover:bg-black/85 text-white text-xs font-semibold backdrop-blur-xs opacity-0 group-hover:opacity-100 focus:opacity-100 transition"
    >
      <ImageIcon size={13} /> {bg ? 'Change Background Photo' : 'Add Background Photo'}
    </button>
  );

  // ── Layout 2: Split Story & Elevated Give Card ─────────────────────────────
  if (layout === 'split_story') {
    const storyCol = (
      <div className="@site-lg/site:col-span-7 space-y-5">
        {block.eyebrow && (
          <div className="inline-flex items-center gap-2.5">
            <span
              className="inline-block w-7 h-0.5 rounded-full"
              style={{ background: 'var(--site-section-eyebrow, var(--site-primary))' }}
            />
            <p
              className="text-xs font-bold uppercase tracking-[0.18em]"
              style={{ color: 'var(--site-section-eyebrow, var(--site-primary))' }}
            >
              {block.eyebrow}
            </p>
          </div>
        )}
        <h2
          className="text-3xl @site-sm/site:text-5xl font-bold leading-[1.08]"
          style={{ ...headingFontStyle, color: 'var(--site-section-fg, var(--site-text))' }}
        >
          {block.heading || 'Generosity Changes Things'}
        </h2>
        {block.subheading && (
          <p
            className="text-base @site-sm/site:text-lg leading-relaxed max-w-2xl"
            style={{ color: 'var(--site-section-muted, var(--site-muted))' }}
          >
            {block.subheading}
          </p>
        )}

        {activeQuote && (
          <blockquote
            className="pl-4 border-l-2 py-1 space-y-1.5 max-w-xl"
            style={{
              borderColor: isDarkSectionSurface ? 'var(--site-accent)' : 'var(--site-primary)',
            }}
          >
            <p
              className="text-sm @site-sm/site:text-base italic leading-relaxed"
              style={{ color: 'var(--site-section-fg, var(--site-text))', opacity: 0.92 }}
            >
              &ldquo;{activeQuote}&rdquo;
            </p>
            {activeRef && (
              <cite
                className="block not-italic text-[11px] font-bold uppercase tracking-[0.16em]"
                style={{ color: 'var(--site-section-eyebrow, var(--site-primary))' }}
              >
                &mdash; {activeRef}
              </cite>
            )}
          </blockquote>
        )}

        {showTrustBadges && (
          <div className="flex flex-wrap gap-x-5 gap-y-2.5 pt-2">
            {[
              { icon: ShieldCheck, label: '256-bit Encrypted' },
              { icon: RefreshCw, label: 'One-Time or Recurring' },
              { icon: Receipt, label: 'Tax-Deductible Receipts' },
            ].map(item => (
              <div
                key={item.label}
                className="inline-flex items-center gap-2 text-xs font-semibold"
                style={{ color: 'var(--site-section-muted, var(--site-muted))' }}
              >
                <item.icon
                  size={15}
                  style={{ color: 'var(--site-section-eyebrow, var(--site-primary))' }}
                />
                <span>{item.label}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    );

    const cardIsLightText = Boolean(hasCardBg && useLightCardText);
    const giveCard = (
      <div className="@site-lg/site:col-span-5">
        <div
          className="relative overflow-hidden isolate border shadow-md"
          style={
            hasCardBg
              ? {
                  borderColor: 'transparent',
                  borderRadius: 'var(--site-radius-card)',
                  color: cardIsLightText ? '#ffffff' : '#0f172a',
                }
              : cardStyle
          }
        >
          {hasCardBg && bg && <BlockBackgroundLayers bg={bg} />}
          {!hasCardBg && (
            <div className="h-1.5 w-full" style={{ background: 'var(--site-primary)' }} />
          )}
          {photoActionBtn}
          <div className="relative z-10 p-7 @site-sm/site:p-9 space-y-5">
            <div className="flex items-center gap-3">
              <div
                className="w-11 h-11 rounded-xl flex items-center justify-center shrink-0"
                style={
                  cardIsLightText
                    ? { background: 'rgba(255,255,255,0.16)', color: '#ffffff' }
                    : {
                        background: 'color-mix(in srgb, var(--site-primary) 13%, transparent)',
                        color: 'var(--site-primary)',
                      }
                }
              >
                <Heart size={20} />
              </div>
              <div>
                <div className="text-[11px] font-bold uppercase tracking-[0.16em] opacity-75">
                  Online Giving Portal
                </div>
                <div className="text-lg font-bold leading-snug" style={headingFontStyle}>
                  Give Quickly &amp; Securely
                </div>
              </div>
            </div>

            <p className="text-sm leading-relaxed opacity-85">
              {secondaryNote ||
                'Make a one-time gift or set up automatic recurring generosity in under a minute.'}
            </p>

            <div className="space-y-2.5 pt-1">
              {renderGiveButton({ inverted: cardIsLightText, fullWidth: true })}
              {renderSecondaryButton({ onDark: cardIsLightText, fullWidth: true })}
            </div>

            {(textToGive || showMail) && (
              <div
                className="pt-4 border-t space-y-2 text-xs"
                style={{
                  borderColor: cardIsLightText ? 'rgba(255,255,255,0.2)' : 'var(--site-border)',
                }}
              >
                {textToGive && (
                  <div className="flex items-center gap-2 opacity-90">
                    <Smartphone size={13} className="shrink-0 opacity-75" />
                    <span className="font-semibold">{textToGive}</span>
                  </div>
                )}
                {showMail && effectiveMailAddr && (
                  <div className="flex items-start gap-2 opacity-80">
                    <Mail size={13} className="shrink-0 mt-0.5 opacity-75" />
                    <span>Mail: {effectiveMailAddr}</span>
                  </div>
                )}
              </div>
            )}

            <div className="flex items-center gap-1.5 text-[11px] opacity-70 pt-1">
              <Lock size={12} className="shrink-0" />
              <span>Encrypted checkout · Instant email receipt</span>
            </div>
          </div>
        </div>
      </div>
    );

    return (
      <div className="grid @site-lg/site:grid-cols-12 gap-8 @site-lg/site:gap-12 items-center relative">
        {reverse ? (
          <>
            {giveCard}
            {storyCol}
          </>
        ) : (
          <>
            {storyCol}
            {giveCard}
          </>
        )}
      </div>
    );
  }

  // ── Layout 3: Ways to Give Multi-Card Grid ─────────────────────────────────
  if (layout === 'ways_to_give') {
    const wayCount =
      1 + (showInPerson ? 1 : 0) + (textToGive ? 1 : 0) + (showMail ? 1 : 0);
    const gridCls =
      wayCount === 1
        ? 'max-w-xl mx-auto'
        : wayCount === 2
        ? 'grid @site-md/site:grid-cols-2 gap-6'
        : wayCount === 3
        ? 'grid @site-md/site:grid-cols-3 gap-6'
        : 'grid @site-sm/site:grid-cols-2 @site-lg/site:grid-cols-4 gap-5';

    const onlineCardLight = hasCardBg ? useLightCardText : true;

    return (
      <div className="space-y-8">
        <div className="max-w-2xl mx-auto text-center space-y-3">
          {block.eyebrow && (
            <p
              className="text-xs font-bold uppercase tracking-[0.18em]"
              style={{ color: 'var(--site-section-eyebrow, var(--site-primary))' }}
            >
              {block.eyebrow}
            </p>
          )}
          <h2
            className="text-3xl @site-sm/site:text-5xl font-bold leading-tight"
            style={{ ...headingFontStyle, color: 'var(--site-section-fg, var(--site-text))' }}
          >
            {block.heading || 'Ways to Give'}
          </h2>
          {block.subheading && (
            <p
              className="text-base @site-sm/site:text-lg leading-relaxed"
              style={{ color: 'var(--site-section-muted, var(--site-muted))' }}
            >
              {block.subheading}
            </p>
          )}
          {activeQuote && (
            <p
              className="text-sm italic pt-1 opacity-85"
              style={{ color: 'var(--site-section-muted, var(--site-muted))' }}
            >
              &ldquo;{activeQuote}&rdquo; {activeRef ? `— ${activeRef}` : ''}
            </p>
          )}
        </div>

        <div className={gridCls}>
          {/* Featured Card 1: Online Giving */}
          <div
            className="relative overflow-hidden isolate p-7 flex flex-col justify-between gap-6 shadow-md"
            style={
              hasCardBg
                ? {
                    borderRadius: 'var(--site-radius-card)',
                    color: onlineCardLight ? '#ffffff' : '#0f172a',
                  }
                : {
                    background: 'var(--site-primary)',
                    color: 'var(--site-primary-fg)',
                    borderRadius: 'var(--site-radius-card)',
                  }
            }
          >
            {hasCardBg && bg && <BlockBackgroundLayers bg={bg} />}
            {photoActionBtn}
            <div className="relative z-10 space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <div
                  className="w-11 h-11 rounded-xl flex items-center justify-center"
                  style={
                    onlineCardLight
                      ? { background: 'rgba(255,255,255,0.18)', color: '#ffffff' }
                      : { background: 'rgba(15,23,42,0.08)', color: 'var(--site-primary)' }
                  }
                >
                  <Heart size={20} />
                </div>
                <span
                  className="px-2.5 py-1 rounded-full text-[10px] font-extrabold uppercase tracking-[0.14em]"
                  style={
                    onlineCardLight
                      ? { background: 'rgba(255,255,255,0.18)', color: '#ffffff' }
                      : { background: 'rgba(15,23,42,0.08)', color: '#0f172a' }
                  }
                >
                  Fastest
                </span>
              </div>
              <h3 className="text-xl font-bold" style={headingFontStyle}>
                Online Giving
              </h3>
              <p className="text-sm leading-relaxed opacity-90">
                {secondaryNote ||
                  'Give a single gift or schedule recurring generosity quickly and securely online.'}
              </p>
            </div>
            <div className="relative z-10 space-y-2.5">
              {renderGiveButton({ inverted: onlineCardLight, fullWidth: true, size: 'md' })}
              {secondaryCtaLabel && secondaryCtaHref && (
                <div className="text-center pt-1">
                  {renderSecondaryButton({ onDark: onlineCardLight, asLink: true })}
                </div>
              )}
            </div>
          </div>

          {/* Card 2: In Person */}
          {showInPerson && (
            <div className="p-7 border flex flex-col justify-between gap-5" style={cardStyle}>
              <div className="space-y-3.5">
                <div
                  className="w-11 h-11 rounded-xl flex items-center justify-center"
                  style={{
                    background: 'color-mix(in srgb, var(--site-primary) 12%, transparent)',
                    color: 'var(--site-primary)',
                  }}
                >
                  <Building2 size={20} />
                </div>
                <h3 className="text-xl font-bold" style={headingFontStyle}>
                  {inPersonTitle}
                </h3>
                <p className="text-sm leading-relaxed" style={{ color: 'var(--site-muted)' }}>
                  {inPersonNote}
                </p>
              </div>
              {serviceSummary && (
                <div
                  className="pt-3.5 border-t flex items-center gap-2 text-xs font-semibold"
                  style={{ borderColor: 'var(--site-border)', color: 'var(--site-text)' }}
                >
                  <Clock size={14} className="shrink-0" style={{ color: 'var(--site-primary)' }} />
                  <span>{serviceSummary}</span>
                </div>
              )}
            </div>
          )}

          {/* Card 3: Text to Give */}
          {textToGive && (
            <div className="p-7 border flex flex-col justify-between gap-5" style={cardStyle}>
              <div className="space-y-3.5">
                <div
                  className="w-11 h-11 rounded-xl flex items-center justify-center"
                  style={{
                    background: 'color-mix(in srgb, var(--site-primary) 12%, transparent)',
                    color: 'var(--site-primary)',
                  }}
                >
                  <Smartphone size={20} />
                </div>
                <h3 className="text-xl font-bold" style={headingFontStyle}>
                  Text to Give
                </h3>
                <p className="text-sm leading-relaxed" style={{ color: 'var(--site-muted)' }}>
                  {textToGiveNote}
                </p>
              </div>
              <div
                className="px-3.5 py-2.5 rounded-xl font-mono text-xs font-bold text-center border"
                style={{
                  background: 'var(--site-surface-alt)',
                  borderColor: 'var(--site-border)',
                  color: 'var(--site-text)',
                }}
              >
                {textToGive}
              </div>
            </div>
          )}

          {/* Card 4: By Mail */}
          {showMail && effectiveMailAddr && (
            <div className="p-7 border flex flex-col justify-between gap-5" style={cardStyle}>
              <div className="space-y-3.5">
                <div
                  className="w-11 h-11 rounded-xl flex items-center justify-center"
                  style={{
                    background: 'color-mix(in srgb, var(--site-primary) 12%, transparent)',
                    color: 'var(--site-primary)',
                  }}
                >
                  <Mail size={20} />
                </div>
                <h3 className="text-xl font-bold" style={headingFontStyle}>
                  By Mail
                </h3>
                <p className="text-sm leading-relaxed" style={{ color: 'var(--site-muted)' }}>
                  {mailPayableTo
                    ? `Make checks payable to ${mailPayableTo} and send to our church office:`
                    : 'Checks may be mailed directly to our church office at the address below:'}
                </p>
              </div>
              <div
                className="pt-3.5 border-t flex items-start gap-2 text-xs font-semibold leading-snug"
                style={{ borderColor: 'var(--site-border)', color: 'var(--site-text)' }}
              >
                <MapPin
                  size={14}
                  className="shrink-0 mt-0.5"
                  style={{ color: 'var(--site-primary)' }}
                />
                <span>{effectiveMailAddr}</span>
              </div>
            </div>
          )}
        </div>

        {showTrustBadges && (
          <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2 pt-1 text-xs font-medium">
            {[
              { icon: ShieldCheck, text: 'Bank-level SSL encryption' },
              { icon: RefreshCw, text: 'Flexible recurring schedules' },
              { icon: Receipt, text: 'Annual tax-deductible statements' },
            ].map(item => (
              <span
                key={item.text}
                className="inline-flex items-center gap-1.5"
                style={{ color: 'var(--site-section-muted, var(--site-muted))' }}
              >
                <item.icon
                  size={14}
                  style={{ color: 'var(--site-section-eyebrow, var(--site-primary))' }}
                />
                {item.text}
              </span>
            ))}
          </div>
        )}
      </div>
    );
  }

  // ── Layout 4: Dark Spotlight Showcase ──────────────────────────────────────
  if (layout === 'dark_spotlight') {
    const spotlightLightText = bg ? !bg.isLightOverlay : true;
    const spotlightFg = spotlightLightText ? 'var(--site-footer-fg, #ffffff)' : '#0f172a';
    const glassPanelStyle: React.CSSProperties = spotlightLightText
      ? {
          background: 'rgba(255,255,255,0.07)',
          borderColor: 'rgba(255,255,255,0.16)',
          borderRadius: 'calc(var(--site-radius-card) * 0.85)',
        }
      : {
          background: 'rgba(255,255,255,0.88)',
          borderColor: 'rgba(15,23,42,0.12)',
          borderRadius: 'calc(var(--site-radius-card) * 0.85)',
        };

    const copyCol = (
      <div className="@site-lg/site:col-span-7 space-y-5">
        {block.eyebrow && (
          <span
            className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-[11px] font-extrabold uppercase tracking-[0.18em] border"
            style={
              spotlightLightText
                ? {
                    background: 'rgba(255,255,255,0.09)',
                    borderColor: 'rgba(255,255,255,0.2)',
                    color: '#ffffff',
                  }
                : {
                    background: 'rgba(15,23,42,0.06)',
                    borderColor: 'rgba(15,23,42,0.15)',
                    color: 'var(--site-primary)',
                  }
            }
          >
            <Heart size={12} /> {block.eyebrow}
          </span>
        )}
        <h2 className="text-3xl @site-sm/site:text-5xl font-bold leading-[1.06]" style={headingFontStyle}>
          {block.heading || 'Generosity Changes Things'}
        </h2>
        {block.subheading && (
          <p className="text-base @site-sm/site:text-lg leading-relaxed opacity-85 max-w-xl">
            {block.subheading}
          </p>
        )}
        {activeQuote && (
          <blockquote
            className="pl-4 border-l-2 py-0.5 space-y-1 max-w-xl"
            style={{
              borderColor: spotlightLightText
                ? 'var(--site-accent, rgba(255,255,255,0.6))'
                : 'var(--site-primary)',
            }}
          >
            <p className="text-sm italic opacity-90 leading-relaxed">&ldquo;{activeQuote}&rdquo;</p>
            {activeRef && (
              <cite className="block not-italic text-[11px] font-bold uppercase tracking-[0.16em] opacity-75">
                &mdash; {activeRef}
              </cite>
            )}
          </blockquote>
        )}
        {(textToGive || (showMail && effectiveMailAddr)) && (
          <div className="flex flex-wrap gap-x-5 gap-y-2 pt-2 text-xs opacity-80">
            {textToGive && (
              <span className="inline-flex items-center gap-1.5 font-semibold">
                <Smartphone size={13} /> {textToGive}
              </span>
            )}
            {showMail && effectiveMailAddr && (
              <span className="inline-flex items-center gap-1.5">
                <Mail size={13} /> {effectiveMailAddr}
              </span>
            )}
          </div>
        )}
      </div>
    );

    const actionCol = (
      <div className="@site-lg/site:col-span-5">
        <div
          className="p-6 @site-sm/site:p-8 border backdrop-blur-md space-y-5"
          style={glassPanelStyle}
        >
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-[11px] font-bold uppercase tracking-[0.16em] opacity-75">
                Partner With Us
              </div>
              <div className="text-lg font-bold mt-0.5" style={headingFontStyle}>
                Online Giving
              </div>
            </div>
            <div
              className="w-10 h-10 rounded-full flex items-center justify-center shrink-0"
              style={
                spotlightLightText
                  ? { background: 'rgba(255,255,255,0.14)', color: '#ffffff' }
                  : {
                      background: 'color-mix(in srgb, var(--site-primary) 14%, transparent)',
                      color: 'var(--site-primary)',
                    }
              }
            >
              <Lock size={17} />
            </div>
          </div>

          <div className="space-y-2.5">
            {renderGiveButton({ inverted: spotlightLightText, fullWidth: true })}
            {renderSecondaryButton({ onDark: spotlightLightText, fullWidth: true })}
          </div>

          {showTrustBadges && (
            <ul
              className="space-y-2 pt-4 border-t text-xs opacity-85"
              style={{
                borderColor: spotlightLightText
                  ? 'rgba(255,255,255,0.14)'
                  : 'rgba(15,23,42,0.12)',
              }}
            >
              <li className="flex items-center gap-2">
                <ShieldCheck size={14} className="shrink-0 opacity-90" />
                <span>Safe, 256-bit encrypted online portal</span>
              </li>
              <li className="flex items-center gap-2">
                <RefreshCw size={14} className="shrink-0 opacity-90" />
                <span>Give once or set up recurring gifts</span>
              </li>
              <li className="flex items-center gap-2">
                <Receipt size={14} className="shrink-0 opacity-90" />
                <span>Instant tax-deductible giving receipt</span>
              </li>
            </ul>
          )}

          {secondaryNote && (
            <p className="text-[11px] opacity-75 leading-relaxed">{secondaryNote}</p>
          )}
        </div>
      </div>
    );

    return (
      <div
        className={`relative overflow-hidden isolate ${
          hasSectionBg ? 'py-4' : 'p-8 @site-sm/site:p-12 @site-lg/site:p-14 shadow-xl'
        }`}
        style={
          hasSectionBg
            ? { background: 'transparent', color: spotlightFg }
            : hasCardBg
            ? { color: spotlightFg, borderRadius: 'var(--site-radius-card)' }
            : {
                background: 'var(--site-footer-bg)',
                color: 'var(--site-footer-fg)',
                borderRadius: 'var(--site-radius-card)',
              }
        }
      >
        {hasCardBg && bg && <BlockBackgroundLayers bg={bg} />}
        {!hasCardBg && !hasSectionBg && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                'radial-gradient(circle at 12% 16%, color-mix(in srgb, var(--site-primary) 34%, transparent), transparent 56%)',
            }}
          />
        )}
        {photoActionBtn}
        <div className="relative z-10 grid @site-lg/site:grid-cols-12 gap-8 @site-lg/site:gap-10 items-center">
          {reverse ? (
            <>
              {actionCol}
              {copyCol}
            </>
          ) : (
            <>
              {copyCol}
              {actionCol}
            </>
          )}
        </div>
      </div>
    );
  }

  // ── Layout 5: Editorial & Scripture (Unboxed Hairline Typography) ──────────
  if (layout === 'editorial_scripture') {
    const edLightText = hasCardBg ? useLightCardText : isDarkSectionSurface;
    const ruleColor = edLightText ? 'rgba(255,255,255,0.22)' : 'var(--site-border)';
    const edHeadingColor = hasCardBg
      ? edLightText
        ? '#ffffff'
        : '#0f172a'
      : 'var(--site-section-fg, var(--site-text))';
    const edMutedColor = hasCardBg
      ? edLightText
        ? 'rgba(255,255,255,0.84)'
        : '#334155'
      : 'var(--site-section-muted, var(--site-muted))';
    const edEyebrowColor = hasCardBg
      ? edLightText
        ? 'rgba(255,255,255,0.9)'
        : 'var(--site-primary)'
      : 'var(--site-section-eyebrow, var(--site-primary))';

    const mainCol = (
      <div className="@site-lg/site:col-span-7 space-y-5">
        {block.eyebrow && (
          <p
            className="text-xs font-bold uppercase tracking-[0.22em]"
            style={{ color: edEyebrowColor }}
          >
            {block.eyebrow}
          </p>
        )}
        <h2
          className="text-3xl @site-sm/site:text-5xl font-bold leading-[1.06]"
          style={{ ...headingFontStyle, color: edHeadingColor }}
        >
          {block.heading || 'Generosity Changes Things'}
        </h2>
        {block.subheading && (
          <p className="text-base @site-sm/site:text-lg leading-relaxed max-w-2xl" style={{ color: edMutedColor }}>
            {block.subheading}
          </p>
        )}
        {activeQuote && (
          <figure className="pt-4 space-y-3 max-w-2xl">
            <div className="w-10 h-px" style={{ background: edEyebrowColor }} />
            <blockquote
              className="text-lg @site-sm/site:text-xl italic leading-relaxed"
              style={{
                fontFamily: 'var(--site-font-accent, var(--site-font-heading))',
                color: edHeadingColor,
              }}
            >
              &ldquo;{activeQuote}&rdquo;
            </blockquote>
            {activeRef && (
              <figcaption
                className="text-[11px] font-bold uppercase tracking-[0.18em]"
                style={{ color: edEyebrowColor }}
              >
                &mdash; {activeRef}
              </figcaption>
            )}
          </figure>
        )}
      </div>
    );

    const sideCol = (
      <div
        className={`@site-lg/site:col-span-5 flex flex-col justify-between gap-6 ${
          reverse ? '@site-lg/site:border-r @site-lg/site:pr-10' : '@site-lg/site:border-l @site-lg/site:pl-10'
        }`}
        style={{ borderColor: ruleColor }}
      >
        <div className="space-y-4">
          <div className="flex flex-wrap gap-3">
            {renderGiveButton({ inverted: edLightText })}
            {renderSecondaryButton({ onDark: edLightText })}
          </div>
          {secondaryNote && (
            <p className="text-xs leading-relaxed" style={{ color: edMutedColor }}>
              {secondaryNote}
            </p>
          )}
        </div>

        <dl className="divide-y text-sm" style={{ borderColor: ruleColor }}>
          {showTrustBadges && (
            <div className="py-3 flex items-baseline justify-between gap-4" style={{ borderColor: ruleColor }}>
              <dt className="text-[11px] font-bold uppercase tracking-[0.16em]" style={{ color: edEyebrowColor }}>
                Online
              </dt>
              <dd className="text-right text-xs @site-sm/site:text-sm" style={{ color: edMutedColor }}>
                Encrypted · One-time or recurring
              </dd>
            </div>
          )}
          {textToGive && (
            <div className="py-3 flex items-baseline justify-between gap-4" style={{ borderColor: ruleColor }}>
              <dt className="text-[11px] font-bold uppercase tracking-[0.16em]" style={{ color: edEyebrowColor }}>
                Text
              </dt>
              <dd className="text-right font-mono text-xs font-bold" style={{ color: edHeadingColor }}>
                {textToGive}
              </dd>
            </div>
          )}
          {showInPerson && serviceSummary && (
            <div className="py-3 flex items-baseline justify-between gap-4" style={{ borderColor: ruleColor }}>
              <dt className="text-[11px] font-bold uppercase tracking-[0.16em]" style={{ color: edEyebrowColor }}>
                In Person
              </dt>
              <dd className="text-right text-xs @site-sm/site:text-sm" style={{ color: edMutedColor }}>
                {serviceSummary}
              </dd>
            </div>
          )}
          {showMail && effectiveMailAddr && (
            <div className="py-3 flex items-baseline justify-between gap-4" style={{ borderColor: ruleColor }}>
              <dt className="text-[11px] font-bold uppercase tracking-[0.16em]" style={{ color: edEyebrowColor }}>
                By Mail
              </dt>
              <dd className="text-right text-xs @site-sm/site:text-sm" style={{ color: edMutedColor }}>
                {effectiveMailAddr}
              </dd>
            </div>
          )}
        </dl>
      </div>
    );

    if (hasCardBg && bg) {
      return (
        <div
          className="relative overflow-hidden isolate p-8 @site-sm/site:p-12 shadow-sm"
          style={{
            borderRadius: 'var(--site-radius-card)',
            color: edHeadingColor,
          }}
        >
          <BlockBackgroundLayers bg={bg} />
          {photoActionBtn}
          <div className="relative z-10 grid @site-lg/site:grid-cols-12 gap-10 items-start">
            {reverse ? (
              <>
                {sideCol}
                {mainCol}
              </>
            ) : (
              <>
                {mainCol}
                {sideCol}
              </>
            )}
          </div>
        </div>
      );
    }

    return (
      <div
        className="relative py-10 @site-sm/site:py-12 border-y"
        style={{ borderColor: ruleColor }}
      >
        {photoActionBtn}
        <div className="grid @site-lg/site:grid-cols-12 gap-10 @site-lg/site:gap-12 items-start">
          {reverse ? (
            <>
              {sideCol}
              {mainCol}
            </>
          ) : (
            <>
              {mainCol}
              {sideCol}
            </>
          )}
        </div>
      </div>
    );
  }

  // ── Layout 6: Bento Generosity Hub ─────────────────────────────────────────
  if (layout === 'bento_impact') {
    const heroTileLight = hasCardBg ? useLightCardText : true;

    const heroTile = (
      <div
        className="@site-lg/site:col-span-7 relative overflow-hidden isolate p-8 @site-sm/site:p-10 flex flex-col justify-between gap-8 shadow-sm"
        style={
          hasCardBg
            ? {
                borderRadius: 'var(--site-radius-card)',
                color: heroTileLight ? '#ffffff' : '#0f172a',
              }
            : {
                background: 'var(--site-primary)',
                color: 'var(--site-primary-fg)',
                borderRadius: 'var(--site-radius-card)',
              }
        }
      >
        {hasCardBg && bg && <BlockBackgroundLayers bg={bg} />}
        {!hasCardBg && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                'radial-gradient(circle at 88% 12%, rgba(255,255,255,0.18), transparent 52%)',
            }}
          />
        )}
        {photoActionBtn}
        <div className="relative z-10 space-y-4">
          <div className="flex items-center gap-3">
            <span
              className="w-10 h-10 rounded-full flex items-center justify-center shrink-0"
              style={
                heroTileLight
                  ? { background: 'rgba(255,255,255,0.18)', color: '#ffffff' }
                  : { background: 'rgba(15,23,42,0.08)', color: 'var(--site-primary)' }
              }
            >
              <Heart size={18} />
            </span>
            {block.eyebrow && (
              <span className="text-xs font-extrabold uppercase tracking-[0.18em] opacity-90">
                {block.eyebrow}
              </span>
            )}
          </div>
          <h2 className="text-3xl @site-sm/site:text-4xl @site-lg/site:text-5xl font-bold leading-[1.06]" style={headingFontStyle}>
            {block.heading || 'Generosity Changes Things'}
          </h2>
          {block.subheading && (
            <p className="text-base @site-sm/site:text-lg leading-relaxed opacity-90 max-w-xl">
              {block.subheading}
            </p>
          )}
          {activeQuote && (
            <p className="text-sm italic opacity-85 pt-1 max-w-xl">
              &ldquo;{activeQuote}&rdquo; {activeRef ? `— ${activeRef}` : ''}
            </p>
          )}
        </div>

        <div className="relative z-10 space-y-3">
          <div className="flex flex-wrap items-center gap-3">
            {renderGiveButton({ inverted: heroTileLight })}
            {renderSecondaryButton({ onDark: heroTileLight })}
          </div>
          {secondaryNote && <p className="text-xs opacity-80">{secondaryNote}</p>}
        </div>
      </div>
    );

    const companionStack = (
      <div className="@site-lg/site:col-span-5 flex flex-col gap-5">
        {/* Impact Highlights Tile */}
        <div className="p-6 @site-sm/site:p-7 border flex-1 space-y-4" style={cardStyle}>
          <div
            className="text-[11px] font-extrabold uppercase tracking-[0.16em]"
            style={{ color: 'var(--site-primary)' }}
          >
            {impactHeading}
          </div>
          <div className="space-y-3.5">
            {highlights.slice(0, 4).map((item: any, idx: number) => (
              <div key={item.id || idx} className="flex items-start gap-3">
                <span
                  className="w-6 h-6 rounded-full text-[11px] font-extrabold flex items-center justify-center shrink-0 mt-0.5"
                  style={{
                    background: 'color-mix(in srgb, var(--site-primary) 13%, transparent)',
                    color: 'var(--site-primary)',
                  }}
                >
                  {String(idx + 1).padStart(2, '0')}
                </span>
                <div className="min-w-0">
                  <div className="text-sm font-bold leading-snug">{item.title}</div>
                  {item.description && (
                    <p className="text-xs leading-relaxed mt-0.5" style={{ color: 'var(--site-muted)' }}>
                      {item.description}
                    </p>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Ways & Security Companion Tile */}
        <div className="p-6 border space-y-3.5" style={cardStyle}>
          {showTrustBadges && (
            <div className="flex flex-wrap gap-2">
              {[
                { icon: ShieldCheck, label: 'Encrypted' },
                { icon: RefreshCw, label: 'Recurring' },
                { icon: Receipt, label: 'Tax-Deductible' },
              ].map(badge => (
                <span
                  key={badge.label}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold border"
                  style={{
                    background: 'var(--site-surface-alt)',
                    borderColor: 'var(--site-border)',
                    color: 'var(--site-text)',
                  }}
                >
                  <badge.icon size={12} style={{ color: 'var(--site-primary)' }} />
                  {badge.label}
                </span>
              ))}
            </div>
          )}

          <div className="space-y-2 text-xs" style={{ color: 'var(--site-muted)' }}>
            {textToGive && (
              <div className="flex items-center gap-2 font-semibold" style={{ color: 'var(--site-text)' }}>
                <Smartphone size={13} className="shrink-0" style={{ color: 'var(--site-primary)' }} />
                <span>{textToGive}</span>
              </div>
            )}
            {showInPerson && serviceSummary && (
              <div className="flex items-center gap-2">
                <Clock size={13} className="shrink-0" style={{ color: 'var(--site-primary)' }} />
                <span>In Person: {serviceSummary}</span>
              </div>
            )}
            {showMail && effectiveMailAddr && (
              <div className="flex items-start gap-2">
                <Mail size={13} className="shrink-0 mt-0.5" style={{ color: 'var(--site-primary)' }} />
                <span>Mail: {effectiveMailAddr}</span>
              </div>
            )}
          </div>
        </div>
      </div>
    );

    return (
      <div className="grid @site-lg/site:grid-cols-12 gap-5 items-stretch">
        {reverse ? (
          <>
            {companionStack}
            {heroTile}
          </>
        ) : (
          <>
            {heroTile}
            {companionStack}
          </>
        )}
      </div>
    );
  }

  // ── Layout 1 (Default): Classic Centered Accent Banner ─────────────────────
  const useLightText = bg ? !bg.isLightOverlay : true;

  return (
    <div
      className={`p-8 @site-sm/site:p-14 text-center relative overflow-hidden isolate ${
        hasSectionBg ? '' : 'shadow-sm'
      }`}
      style={
        hasSectionBg
          ? {
              background: 'transparent',
              color: useLightText ? '#ffffff' : '#0f172a',
            }
          : hasCardBg
          ? {
              color: useLightText ? '#ffffff' : '#0f172a',
              borderRadius: 'var(--site-radius-card)',
            }
          : {
              background: 'var(--site-primary)',
              color: 'var(--site-primary-fg)',
              borderRadius: 'var(--site-radius-card)',
            }
      }
    >
      {hasCardBg && bg && <BlockBackgroundLayers bg={bg} />}
      {!hasCardBg && !hasSectionBg && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'radial-gradient(circle at 82% 16%, rgba(255,255,255,0.16), transparent 54%)',
          }}
        />
      )}
      {photoActionBtn}
      <div className="relative z-10">
        <div
          className="w-14 h-14 rounded-full mx-auto mb-5 flex items-center justify-center"
          style={
            useLightText
              ? { background: 'rgba(255,255,255,0.16)', color: '#ffffff' }
              : {
                  background: 'color-mix(in srgb, var(--site-primary) 12%, transparent)',
                  color: 'var(--site-primary)',
                }
          }
        >
          <Heart size={26} />
        </div>
        {block.eyebrow && (
          <p className="text-xs font-bold uppercase tracking-[0.18em] opacity-85 mb-2">
            {block.eyebrow}
          </p>
        )}
        <h2
          className="text-3xl @site-sm/site:text-5xl font-bold mb-4"
          style={headingFontStyle}
        >
          {block.heading || 'Generosity Changes Things'}
        </h2>
        {block.subheading && (
          <p className="max-w-2xl mx-auto text-base @site-sm/site:text-lg opacity-90 mb-7">
            {block.subheading}
          </p>
        )}
        {activeQuote && (
          <p className="max-w-xl mx-auto text-sm italic opacity-85 mb-6">
            &ldquo;{activeQuote}&rdquo; {activeRef ? `— ${activeRef}` : ''}
          </p>
        )}
        <div className="flex flex-wrap items-center justify-center gap-3">
          {renderGiveButton({ inverted: useLightText })}
          {renderSecondaryButton({ onDark: useLightText })}
        </div>
        {secondaryNote && <p className="mt-4 text-xs opacity-80">{secondaryNote}</p>}
        {textToGive && (
          <div className="mt-4">
            <span
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold"
              style={
                useLightText
                  ? { background: 'rgba(255,255,255,0.14)', color: '#ffffff' }
                  : { background: 'rgba(15,23,42,0.08)', color: '#0f172a' }
              }
            >
              <Smartphone size={13} /> {textToGive}
            </span>
          </div>
        )}
      </div>
    </div>
  );
};

// ── 9. Custom HTML / Third-Party Embed Code Block ────────────────────────────
function buildCustomHtmlSrcDoc(params: {
  rawHtml: string;
  embedId: string;
  autoHeight: boolean;
  textColor: string;
  mutedColor: string;
  primaryColor: string;
  borderColor: string;
  surfaceColor: string;
  bodyFont: string;
  headingFont: string;
}): string {
  const {
    rawHtml,
    embedId,
    autoHeight,
    textColor,
    mutedColor,
    primaryColor,
    borderColor,
    surfaceColor,
    bodyFont,
    headingFont,
  } = params;

  const safeIdJson = JSON.stringify(embedId);
  const autoHeightScript = autoHeight
    ? `<script>(function(){
  var id=${safeIdJson};
  var last=0;
  function measure(){
    var root=document.getElementById('barnabas-embed-root');
    var rootH=root ? Math.ceil(root.getBoundingClientRect().height) : 0;
    var bodyH=document.body ? document.body.scrollHeight : 0;
    var h=Math.max(rootH,bodyH);
    if(h>0 && Math.abs(h-last)>2){
      last=h;
      try{ window.parent.postMessage({type:'barnabas-custom-html-height',embedId:id,height:h},'*'); }catch(e){}
    }
  }
  if(typeof ResizeObserver!=='undefined'){
    var ro=new ResizeObserver(measure);
    if(document.body) ro.observe(document.body);
    var rootEl=document.getElementById('barnabas-embed-root');
    if(rootEl) ro.observe(rootEl);
  }
  window.addEventListener('load',measure);
  setTimeout(measure,120);
  setTimeout(measure,500);
  setTimeout(measure,1500);
})();</script>`
    : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<style>
  :root{
    --site-text:${textColor};
    --site-muted:${mutedColor};
    --site-primary:${primaryColor};
    --site-border:${borderColor};
    --site-surface:${surfaceColor};
    --site-font-body:${bodyFont};
    --site-font-heading:${headingFont};
  }
  *,*::before,*::after{box-sizing:border-box}
  html,body{margin:0;padding:0;background:transparent;color:var(--site-text);font-family:var(--site-font-body),system-ui,-apple-system,sans-serif;line-height:1.5}
  img,video,svg{max-width:100%;height:auto}
  iframe{max-width:100%}
</style>
</head>
<body>
<div id="barnabas-embed-root">${rawHtml}</div>
${autoHeightScript}
</body>
</html>`;
}

export const NativeCustomHtmlBlock: React.FC<ToolBlockProps> = ({
  block,
  themeId,
  editable,
  onNavigate,
}) => {
  const theme = getSiteTheme(themeId);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const rawHtml = typeof block.data?.html === 'string' ? block.data.html : '';
  const hasCode = rawHtml.trim().length > 0;
  const renderMode: 'sandboxed' | 'inline' = block.data?.renderMode === 'inline' ? 'inline' : 'sandboxed';
  const containerWidth: 'contained' | 'narrow' | 'full' =
    block.data?.containerWidth === 'narrow' || block.data?.containerWidth === 'full'
      ? block.data.containerWidth
      : 'contained';
  const autoHeight = block.data?.autoHeight !== false;
  const configuredHeight = Math.max(100, Math.min(2400, Number(block.data?.height || 360)));
  const framed = Boolean(block.data?.framed);
  const frameLabel = String(block.data?.label || block.heading || 'Custom embedded content').trim();
  const embedId = `embed_${block.id}`;

  const currentOrigin = typeof window !== 'undefined' ? window.location.origin : undefined;
  const directIframe = useMemo(
    () => (hasCode ? extractDirectExternalIframeEmbed(rawHtml, currentOrigin) : null),
    [hasCode, rawHtml, currentOrigin]
  );

  // For arbitrary HTML/script snippets, always isolate inside a sandboxed srcdoc iframe
  // (without allow-same-origin) inside Studio and /site-preview so pasted scripts cannot
  // access the Barnabas app origin. Standalone cross-origin HTTPS <iframe> embeds use the
  // direct iframe fast path above so third-party embeds keep their own origin for cookies/AJAX.
  const srcDoc = useMemo(
    () =>
      !hasCode || directIframe
        ? ''
        : buildCustomHtmlSrcDoc({
            rawHtml,
            embedId,
            autoHeight,
            textColor: block.variant === 'dark' ? theme.tokens.footerFg : theme.tokens.text,
            mutedColor: theme.tokens.muted,
            primaryColor: theme.tokens.defaultPrimary,
            borderColor: theme.tokens.border,
            surfaceColor: theme.tokens.surface,
            bodyFont: theme.tokens.bodyFont,
            headingFont: theme.tokens.headingFont,
          }),
    [
      hasCode,
      directIframe,
      rawHtml,
      embedId,
      autoHeight,
      block.variant,
      theme.tokens.footerFg,
      theme.tokens.text,
      theme.tokens.muted,
      theme.tokens.defaultPrimary,
      theme.tokens.border,
      theme.tokens.surface,
      theme.tokens.bodyFont,
      theme.tokens.headingFont,
    ]
  );

  const [measuredHeight, setMeasuredHeight] = useState<number>(configuredHeight);

  useEffect(() => {
    setMeasuredHeight(configuredHeight);
  }, [configuredHeight, rawHtml]);

  useEffect(() => {
    if (!autoHeight || !hasCode || directIframe) return;
    const onMessage = (event: MessageEvent) => {
      if (!iframeRef.current || event.source !== iframeRef.current.contentWindow) return;
      const payload = event.data;
      if (
        !payload ||
        typeof payload !== 'object' ||
        payload.type !== 'barnabas-custom-html-height' ||
        payload.embedId !== embedId
      ) {
        return;
      }
      const nextH = Number(payload.height);
      if (Number.isFinite(nextH) && nextH >= 40) {
        setMeasuredHeight(Math.max(60, Math.min(4000, Math.ceil(nextH) + 8)));
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [autoHeight, directIframe, embedId, hasCode]);

  const hasHeading = Boolean(block.eyebrow || block.heading || block.subheading);
  const widthClass =
    containerWidth === 'narrow'
      ? 'max-w-3xl mx-auto'
      : containerWidth === 'full'
      ? 'w-full'
      : 'w-full';

  if (!hasCode) {
    if (!editable) return null;
    return (
      <div className={widthClass}>
        {hasHeading && <SectionHeading block={block} onNavigate={onNavigate} />}
        <div
          className="p-8 border-2 border-dashed text-center"
          style={{
            borderColor: 'var(--site-border)',
            borderRadius: 'var(--site-radius-card)',
            background: 'var(--site-surface)',
            color: 'var(--site-text)',
          }}
        >
          <Code2 size={28} className="mx-auto mb-2.5 opacity-60" style={{ color: 'var(--site-primary)' }} />
          <p className="font-bold text-sm">Custom HTML / Embed Code</p>
          <p className="text-xs mt-1 max-w-md mx-auto" style={{ color: 'var(--site-muted)' }}>
            Select this block and paste custom HTML, an &lt;iframe&gt;, CSS, or a third-party widget script in the right inspector panel.
          </p>
        </div>
      </div>
    );
  }

  const renderDirectIframe = () => {
    if (!directIframe) return null;
    const alignMargin =
      directIframe.align === 'center'
        ? '0 auto'
        : directIframe.align === 'right'
        ? '0 0 0 auto'
        : undefined;
    const resolvedTitle = directIframe.title || frameLabel;

    if (autoHeight && (directIframe.aspectPaddingBottom || directIframe.aspectRatio)) {
      const boxStyle: React.CSSProperties = {
        position: 'relative',
        width: directIframe.width || '100%',
        maxWidth: directIframe.maxWidth || '100%',
        overflow: 'hidden',
        margin: alignMargin,
        ...(directIframe.borderRadius ? { borderRadius: directIframe.borderRadius } : {}),
        ...(directIframe.aspectPaddingBottom
          ? { paddingBottom: directIframe.aspectPaddingBottom, height: 0 }
          : { aspectRatio: directIframe.aspectRatio }),
      };
      return (
        <div style={boxStyle}>
          <iframe
            title={resolvedTitle}
            src={directIframe.src}
            sandbox={DIRECT_EXTERNAL_IFRAME_SANDBOX}
            referrerPolicy={directIframe.referrerPolicy}
            allow={DIRECT_EXTERNAL_IFRAME_ALLOW}
            allowFullScreen
            loading="lazy"
            className="absolute inset-0 w-full h-full border-0 block bg-transparent"
          />
        </div>
      );
    }

    const effectiveHeight = autoHeight ? directIframe.heightPx ?? configuredHeight : configuredHeight;
    const frameStyle: React.CSSProperties = {
      width: directIframe.width || '100%',
      maxWidth: directIframe.maxWidth || '100%',
      height: `${effectiveHeight}px`,
      minHeight: `${Math.min(effectiveHeight, 120)}px`,
      border: 0,
      display: 'block',
      background: 'transparent',
      ...(alignMargin ? { margin: alignMargin } : {}),
      ...(directIframe.borderRadius ? { borderRadius: directIframe.borderRadius } : {}),
    };

    return (
      <iframe
        title={resolvedTitle}
        src={directIframe.src}
        sandbox={DIRECT_EXTERNAL_IFRAME_SANDBOX}
        referrerPolicy={directIframe.referrerPolicy}
        allow={DIRECT_EXTERNAL_IFRAME_ALLOW}
        allowFullScreen
        loading="lazy"
        style={frameStyle}
      />
    );
  };

  return (
    <div className={widthClass}>
      {hasHeading && <SectionHeading block={block} onNavigate={onNavigate} />}
      <div
        className={framed ? 'border shadow-sm overflow-hidden p-4 @site-sm/site:p-6' : 'overflow-hidden'}
        style={framed ? cardStyle : undefined}
      >
        {editable && (
          <div className="flex items-center justify-between gap-2 px-3 py-1.5 mb-2 rounded-lg bg-slate-900/5 dark:bg-white/10 text-[11px] font-semibold">
            <span className="inline-flex items-center gap-1.5 truncate">
              <Code2 size={13} className="shrink-0 opacity-75" />
              <span className="truncate">{frameLabel}</span>
            </span>
            <span className="inline-flex items-center gap-1 text-[10px] opacity-75 shrink-0">
              <ShieldCheck size={12} />
              {directIframe
                ? 'Direct External Embed Frame'
                : renderMode === 'inline'
                ? 'Inline on live site · Sandboxed in Studio'
                : 'Isolated Embed Frame'}
            </span>
          </div>
        )}
        {directIframe ? (
          renderDirectIframe()
        ) : (
          <iframe
            ref={iframeRef}
            title={frameLabel}
            srcDoc={srcDoc}
            sandbox="allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox"
            referrerPolicy="strict-origin-when-cross-origin"
            allow="autoplay; fullscreen; picture-in-picture; clipboard-write; payment"
            loading="lazy"
            className="w-full border-0 block bg-transparent"
            style={{
              height: `${autoHeight ? measuredHeight : configuredHeight}px`,
              minHeight: `${Math.min(configuredHeight, 120)}px`,
            }}
          />
        )}
      </div>
    </div>
  );
};
