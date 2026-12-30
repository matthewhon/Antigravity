/**
 * Theme-native renderers for all Barnabas Website Tools (Events, Registrations,
 * Groups, YouTube Sermons, Custom Forms, Pledge Campaigns, Newsletter, Photo Galleries, Giving).
 *
 * All data is fetched exclusively from edge-cached server-side public APIs (Admin SDK),
 * eliminating client Firestore permission errors and iframe embed friction.
 */
import React, { useEffect, useRef, useState } from 'react';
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
  ArrowRight,
  X,
  Code2,
  ShieldCheck,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { getSiteTheme } from '../../constants/siteThemes';
import type {
  SiteBlock,
  SiteChurchInfo,
  SiteSermon,
  SiteThemeId,
  SiteYoutubePlaylist,
  SiteYoutubeSettings,
} from '../../types/siteBuilder';
export {
  NativeSermonsBlock,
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
}

const sectionTitleStyle: React.CSSProperties = {
  fontFamily: 'var(--site-font-heading)',
  textTransform: 'var(--site-heading-transform)' as any,
  letterSpacing: 'var(--site-heading-tracking)',
  color: 'var(--site-text)',
};

const cardStyle: React.CSSProperties = {
  background: 'var(--site-surface)',
  borderColor: 'var(--site-border)',
  borderRadius: 'var(--site-radius-card)',
  color: 'var(--site-text)',
};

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
  <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
    <div className="max-w-2xl">
      {block.eyebrow && (
        <p
          className="text-xs font-bold uppercase tracking-[0.16em] mb-2"
          style={{ color: 'var(--site-primary)' }}
        >
          {block.eyebrow}
        </p>
      )}
      {block.heading && (
        <h2 className="text-3xl sm:text-4xl font-bold leading-tight" style={sectionTitleStyle}>
          {block.heading}
        </h2>
      )}
      {block.subheading && (
        <p className="mt-2.5 text-base leading-relaxed" style={{ color: 'var(--site-muted)' }}>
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
        style={{ color: 'var(--site-primary)' }}
      >
        View all <ArrowRight size={15} />
      </a>
    )}
  </div>
);

function formatEventDate(raw?: string): { month: string; day: string; full: string; time: string } {
  if (!raw) return { month: 'SOON', day: '•', full: 'Upcoming', time: '' };
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return { month: 'EVENT', day: '•', full: raw, time: '' };
  return {
    month: d.toLocaleDateString('en-US', { month: 'short' }).toUpperCase(),
    day: String(d.getDate()),
    full: d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }),
    time: d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }),
  };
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
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [monthCursor, setMonthCursor] = useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const [selectedDayKey, setSelectedDayKey] = useState<string>('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    const endpoint = isRegs ? 'registrations' : 'events';
    fetch(`${apiBaseUrl}/api/public/${endpoint}/${encodeURIComponent(churchId)}`)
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
  }, [churchId, isRegs, apiBaseUrl]);

  const maxItems = Number(block.data?.maxItems || 6);
  const filtered = items
    .filter(ev => {
      if (!search.trim()) return true;
      const hay = `${ev.name || ev.title || ''} ${ev.location || ''} ${ev.description || ''}`.toLowerCase();
      return hay.includes(search.toLowerCase());
    })
    .slice(0, maxItems);

  const themePrefersRows = theme.layout.eventsVariant === 'tabular_rows' || theme.layout.eventsVariant === 'sharp_list';
  const layout =
    block.data?.layout === 'month'
      ? 'month'
      : block.data?.layout === 'table' || themePrefersRows
      ? 'table'
      : block.data?.layout || 'cards';

  const eventsByDay = (() => {
    const map = new Map<string, any[]>();
    for (const ev of items) {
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
  })();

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
            <button
              type="button"
              onClick={() => setMonthCursor(new Date(year, month - 1, 1))}
              className="p-2 rounded-lg border hover:opacity-80"
              style={{ borderColor: 'var(--site-border)' }}
              aria-label="Previous month"
            >
              <ChevronLeft size={16} />
            </button>
            <h3 className="text-lg font-bold" style={sectionTitleStyle}>
              {monthCursor.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}
            </h3>
            <button
              type="button"
              onClick={() => setMonthCursor(new Date(year, month + 1, 1))}
              className="p-2 rounded-lg border hover:opacity-80"
              style={{ borderColor: 'var(--site-border)' }}
              aria-label="Next month"
            >
              <ChevronRight size={16} />
            </button>
          </div>
          <div className="grid grid-cols-7 border-b text-center text-[11px] font-bold uppercase tracking-wider py-2" style={{ borderColor: 'var(--site-border)', color: 'var(--site-muted)' }}>
            {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(d => (
              <div key={d}>{d}</div>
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
                  onClick={() => cell.day && setSelectedDayKey(cell.key)}
                  className="min-h-[82px] sm:min-h-[96px] p-1.5 sm:p-2 border-r border-b text-left align-top flex flex-col gap-1 transition disabled:opacity-40"
                  style={{
                    borderColor: 'var(--site-border)',
                    background: isSelected ? 'var(--site-surface-alt)' : 'transparent',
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
                </button>
              );
            })}
          </div>
        </div>

        {selectedDayKey && (
          <div className="p-5 border space-y-3" style={cardStyle}>
            <div className="text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--site-primary)' }}>
              Events on {selectedDayKey}
            </div>
            {activeDayEvents.length === 0 ? (
              <p className="text-sm" style={{ color: 'var(--site-muted)' }}>No events scheduled on this date.</p>
            ) : (
              activeDayEvents.map((ev: any, idx: number) => {
                const dt = formatEventDate(ev.starts_at || ev.startTime || ev.date || ev.startsAt);
                const href = ev.public_url || ev.publicUrl || ev.registration_url || ev.registrationUrl || ev.url || '';
                return (
                  <div key={ev.id || idx} className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t first:border-t-0 first:pt-0" style={{ borderColor: 'var(--site-border)' }}>
                    <div>
                      <div className="font-bold text-sm">{ev.name || ev.title}</div>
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

  return (
    <div>
      <SectionHeading block={block} viewAllHref={block.data?.viewAllHref} onNavigate={onNavigate} />

      {block.data?.showSearch && items.length > 3 && (
        <div className="relative max-w-md mb-6">
          <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 opacity-50" />
          <input
            type="search"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder={isRegs ? 'Search registrations...' : 'Search events...'}
            className="w-full pl-10 pr-4 py-2.5 text-sm border outline-none"
            style={cardStyle}
          />
        </div>
      )}

      {loading ? (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {[1, 2, 3].map(n => (
            <div
              key={n}
              className="h-44 animate-pulse border"
              style={{ ...cardStyle, opacity: 0.6 }}
            />
          ))}
        </div>
      ) : layout === 'month' ? (
        renderMonthCalendar()
      ) : filtered.length === 0 ? (
        <div className="p-8 border text-center" style={cardStyle}>
          <Calendar className="mx-auto mb-3 opacity-50" size={28} />
          <p className="font-semibold">No upcoming {isRegs ? 'registrations' : 'events'} posted right now</p>
          <p className="text-sm mt-1" style={{ color: 'var(--site-muted)' }}>
            Events published in Planning Center will appear here automatically.
          </p>
        </div>
      ) : layout === 'table' ? (
        <div className="overflow-hidden border divide-y" style={{ ...cardStyle, borderColor: 'var(--site-border)' }}>
          {filtered.map((ev: any, idx: number) => {
            const dt = formatEventDate(ev.starts_at || ev.startTime || ev.date || ev.startsAt);
            const href = ev.public_url || ev.registration_url || ev.url || '';
            return (
              <div
                key={ev.id || idx}
                className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center gap-4 justify-between"
                style={{ borderColor: 'var(--site-border)' }}
              >
                <div className="flex items-center gap-4 min-w-0">
                  <div
                    className="w-14 h-14 shrink-0 flex flex-col items-center justify-center font-bold"
                    style={{
                      background: 'var(--site-surface-alt)',
                      borderRadius: '12px',
                      color: 'var(--site-primary)',
                    }}
                  >
                    <span className="text-[10px] tracking-wider">{dt.month}</span>
                    <span className="text-xl leading-none">{dt.day}</span>
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-bold text-base truncate">{ev.name || ev.title || 'Church Event'}</h3>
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
                  </div>
                </div>
                {href && (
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
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {filtered.map((ev: any, idx: number) => {
            const dt = formatEventDate(ev.starts_at || ev.startTime || ev.date || ev.startsAt);
            const href = ev.public_url || ev.registration_url || ev.url || '';
            const imageUrl = ev.image_url || ev.logo_url || ev.image;
            return (
              <article
                key={ev.id || idx}
                className="overflow-hidden border flex flex-col shadow-sm hover:shadow-md transition"
                style={cardStyle}
              >
                {imageUrl ? (
                  <img
                    src={imageUrl}
                    alt={ev.name || ev.title || 'Event'}
                    loading="lazy"
                    className="w-full h-44 object-cover"
                  />
                ) : (
                  <div
                    className="w-full h-24 px-5 flex items-center gap-3"
                    style={{ background: 'var(--site-surface-alt)' }}
                  >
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
    </div>
  );
};

// ── 2. Live PCO Groups Directory ─────────────────────────────────────────────
export const NativeGroupsBlock: React.FC<ToolBlockProps> = ({ churchId, block, apiBaseUrl = '' }) => {
  const [groups, setGroups] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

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

  const maxItems = Number(block.data?.maxItems || 12);
  const filtered = groups
    .filter(g => {
      if (block.data?.groupType && g.groupType && g.groupType !== block.data.groupType) return false;
      if (!search.trim()) return true;
      const hay = `${g.name || ''} ${g.schedule || ''} ${g.description || ''}`.toLowerCase();
      return hay.includes(search.toLowerCase());
    })
    .slice(0, maxItems);

  return (
    <div>
      <SectionHeading block={block} />

      {block.data?.showSearch !== false && groups.length > 3 && (
        <div className="relative max-w-md mb-6">
          <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 opacity-50" />
          <input
            type="search"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search groups or Bible classes..."
            className="w-full pl-10 pr-4 py-2.5 text-sm border outline-none"
            style={cardStyle}
          />
        </div>
      )}

      {loading ? (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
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
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {filtered.map((g: any, idx: number) => (
            <article key={g.id || idx} className="p-6 border flex flex-col shadow-sm" style={cardStyle}>
              {g.groupType && (
                <span
                  className="self-start text-[11px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full mb-3"
                  style={{ background: 'var(--site-surface-alt)', color: 'var(--site-primary)' }}
                >
                  {g.groupType}
                </span>
              )}
              <h3 className="font-bold text-lg mb-2">{g.name}</h3>
              {g.schedule && (
                <p className="text-xs font-medium flex items-center gap-1.5 mb-2" style={{ color: 'var(--site-primary)' }}>
                  <Clock size={13} /> {g.schedule}
                </p>
              )}
              {g.description && (
                <p className="text-sm leading-relaxed mb-5 line-clamp-3" style={{ color: 'var(--site-muted)' }}>
                  {String(g.description).replace(/<[^>]+>/g, '')}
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
            </article>
          ))}
        </div>
      )}
    </div>
  );
};

// (YouTube Sermons, Highlighted Sermon, Shorts & Playlists live in `./NativeYoutubeBlocks.tsx`)

// ── 4. Native Barnabas Form (Custom pco_forms OR Built-In Plan a Visit / Contact) ──
export const NativeFormBlock: React.FC<ToolBlockProps> = ({ churchId, block, apiBaseUrl = '' }) => {
  const formId = block.data?.formId;
  const purpose = block.data?.formPurpose || 'visit';

  const [customForm, setCustomForm] = useState<any | null>(null);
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
        if (active && data && Array.isArray(data.fields)) setCustomForm(data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [churchId, formId, apiBaseUrl]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      const endpoint = customForm
        ? `${apiBaseUrl}/api/public/form/${encodeURIComponent(churchId)}/${encodeURIComponent(formId)}/submit`
        : `${apiBaseUrl}/api/public/site/${encodeURIComponent(churchId)}/inquiry`;

      const payload = customForm
        ? { responses: values, submittedAt: new Date().toISOString() }
        : {
            purpose,
            name: values.name || '',
            email: values.email || '',
            phone: values.phone || '',
            plannedDate: values.plannedDate || '',
            notes: values.notes || '',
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

  return (
    <div className="max-w-2xl mx-auto">
      <SectionHeading block={block} />
      <div className="p-6 sm:p-8 border shadow-sm" style={cardStyle}>
        {submitted ? (
          <div className="py-8 text-center">
            <CheckCircle2 size={44} className="mx-auto mb-3 text-emerald-500" />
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
              customForm.fields.map((field: any) => (
                <div key={field.id}>
                  <label className="block text-sm font-semibold mb-1.5">
                    {field.label} {field.required && <span className="text-red-500">*</span>}
                  </label>
                  {field.type === 'textarea' ? (
                    <textarea
                      required={Boolean(field.required)}
                      rows={3}
                      value={values[field.id] || ''}
                      onChange={e => setValues(v => ({ ...v, [field.id]: e.target.value }))}
                      placeholder={field.placeholder || ''}
                      className="w-full px-3.5 py-2.5 text-sm border rounded-xl bg-transparent outline-none"
                      style={{ borderColor: 'var(--site-border)' }}
                    />
                  ) : field.type === 'select' ? (
                    <select
                      required={Boolean(field.required)}
                      value={values[field.id] || ''}
                      onChange={e => setValues(v => ({ ...v, [field.id]: e.target.value }))}
                      className="w-full px-3.5 py-2.5 text-sm border rounded-xl bg-transparent outline-none"
                      style={{ borderColor: 'var(--site-border)' }}
                    >
                      <option value="">Select an option...</option>
                      {(field.options || []).map((opt: string) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type={field.type === 'email' ? 'email' : field.type === 'phone' ? 'tel' : 'text'}
                      required={Boolean(field.required)}
                      value={values[field.id] || ''}
                      onChange={e => setValues(v => ({ ...v, [field.id]: e.target.value }))}
                      placeholder={field.placeholder || ''}
                      className="w-full px-3.5 py-2.5 text-sm border rounded-xl bg-transparent outline-none"
                      style={{ borderColor: 'var(--site-border)' }}
                    />
                  )}
                </div>
              ))
            ) : (
              <>
                <div className="grid sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-semibold mb-1.5">Your Name *</label>
                    <input
                      type="text"
                      required
                      value={values.name || ''}
                      onChange={e => setValues(v => ({ ...v, name: e.target.value }))}
                      placeholder="Full name"
                      className="w-full px-3.5 py-2.5 text-sm border rounded-xl bg-transparent outline-none"
                      style={{ borderColor: 'var(--site-border)' }}
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-semibold mb-1.5">Email Address *</label>
                    <input
                      type="email"
                      required
                      value={values.email || ''}
                      onChange={e => setValues(v => ({ ...v, email: e.target.value }))}
                      placeholder="you@example.com"
                      className="w-full px-3.5 py-2.5 text-sm border rounded-xl bg-transparent outline-none"
                      style={{ borderColor: 'var(--site-border)' }}
                    />
                  </div>
                </div>
                <div className="grid sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-semibold mb-1.5">Phone Number</label>
                    <input
                      type="tel"
                      value={values.phone || ''}
                      onChange={e => setValues(v => ({ ...v, phone: e.target.value }))}
                      placeholder="(555) 123-4567"
                      className="w-full px-3.5 py-2.5 text-sm border rounded-xl bg-transparent outline-none"
                      style={{ borderColor: 'var(--site-border)' }}
                    />
                  </div>
                  {purpose === 'visit' && (
                    <div>
                      <label className="block text-sm font-semibold mb-1.5">Which Sunday?</label>
                      <input
                        type="date"
                        value={values.plannedDate || ''}
                        onChange={e => setValues(v => ({ ...v, plannedDate: e.target.value }))}
                        className="w-full px-3.5 py-2.5 text-sm border rounded-xl bg-transparent outline-none"
                        style={{ borderColor: 'var(--site-border)' }}
                      />
                    </div>
                  )}
                </div>
                <div>
                  <label className="block text-sm font-semibold mb-1.5">
                    {purpose === 'visit' ? 'Anything we should know? (Kids ages, questions)' : 'Message'}
                  </label>
                  <textarea
                    rows={3}
                    value={values.notes || ''}
                    onChange={e => setValues(v => ({ ...v, notes: e.target.value }))}
                    placeholder="Write your note here..."
                    className="w-full px-3.5 py-2.5 text-sm border rounded-xl bg-transparent outline-none"
                    style={{ borderColor: 'var(--site-border)' }}
                  />
                </div>
              </>
            )}

            {error && <p className="text-sm text-red-500 font-medium">{error}</p>}

            <button
              type="submit"
              disabled={submitting}
              className="w-full sm:w-auto px-7 py-3 text-sm font-bold inline-flex items-center justify-center gap-2 hover:opacity-90 transition disabled:opacity-50"
              style={primaryBtnStyle}
            >
              {submitting && <Loader2 size={15} className="animate-spin" />}
              {block.data?.submitLabel || (purpose === 'visit' ? 'Plan My Visit' : 'Send Message')}
            </button>
          </form>
        )}
      </div>
    </div>
  );
};

// ── 5. Live Pledge Campaign Thermometer ──────────────────────────────────────
export const NativePledgeBlock: React.FC<ToolBlockProps> = ({ churchId, block, apiBaseUrl = '' }) => {
  const [campaign, setCampaign] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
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
  }, [churchId, block.data?.campaignId, apiBaseUrl]);

  const goal = Number(
    campaign?.goalAmount ||
      campaign?.goal ||
      (campaign?.goalCents ? Number(campaign.goalCents) / 100 : 0)
  );
  const raised = Number(
    campaign?.totalReceivedCents
      ? Number(campaign.totalReceivedCents) / 100
      : campaign?.totalPledgedCents
      ? Number(campaign.totalPledgedCents) / 100
      : campaign?.totalPledged || campaign?.totalRaised || 0
  );
  const pct = goal > 0 ? Math.min(100, Math.round((raised / goal) * 100)) : 0;

  return (
    <div>
      <SectionHeading block={block} />
      <div className="p-6 sm:p-8 border shadow-sm" style={cardStyle}>
        {loading ? (
          <div className="h-24 animate-pulse rounded-xl" style={{ background: 'var(--site-surface-alt)' }} />
        ) : !campaign ? (
          <p className="text-sm" style={{ color: 'var(--site-muted)' }}>
            Select an active Pledge Campaign in the section inspector to display live campaign progress.
          </p>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-xl font-bold">{campaign.title || campaign.name}</h3>
              {goal > 0 && (
                <span className="text-sm font-bold" style={{ color: 'var(--site-primary)' }}>
                  ${raised.toLocaleString()} raised of ${goal.toLocaleString()} ({pct}%)
                </span>
              )}
            </div>
            {goal > 0 && (
              <div className="w-full h-4 rounded-full overflow-hidden" style={{ background: 'var(--site-surface-alt)' }}>
                <div
                  className="h-full rounded-full transition-all duration-700"
                  style={{ width: `${pct}%`, background: 'var(--site-primary)' }}
                />
              </div>
            )}
            {campaign.description && (
              <p className="text-sm leading-relaxed" style={{ color: 'var(--site-muted)' }}>
                {campaign.description}
              </p>
            )}
            {campaign.churchCenterUrl && (
              <div className="pt-1">
                <a
                  href={campaign.churchCenterUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-bold hover:opacity-90 transition"
                  style={primaryBtnStyle}
                >
                  Give Toward Campaign <ExternalLink size={12} />
                </a>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

// ── 6. Live Newsletter Signup ────────────────────────────────────────────────
export const NativeNewsletterBlock: React.FC<ToolBlockProps> = ({ churchId, block, apiBaseUrl = '' }) => {
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [status, setStatus] = useState<'idle' | 'loading' | 'done' | 'error'>('idle');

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
    <div className="p-8 sm:p-10 border shadow-sm max-w-3xl mx-auto text-center" style={cardStyle}>
      <Mail size={28} className="mx-auto mb-3" style={{ color: 'var(--site-primary)' }} />
      {block.heading && (
        <h2 className="text-2xl sm:text-3xl font-bold mb-2" style={sectionTitleStyle}>
          {block.heading}
        </h2>
      )}
      {block.subheading && (
        <p className="text-sm mb-6 max-w-lg mx-auto" style={{ color: 'var(--site-muted)' }}>
          {block.subheading}
        </p>
      )}
      {status === 'done' ? (
        <p className="text-sm font-semibold text-emerald-600 inline-flex items-center gap-2">
          <CheckCircle2 size={18} /> You are subscribed! Watch your inbox for our next update.
        </p>
      ) : (
        <form onSubmit={handleSubscribe} className="flex flex-col sm:flex-row gap-3 max-w-xl mx-auto">
          <input
            type="text"
            value={name}
            onChange={e => setName(e.target.value)}
            placeholder="First name"
            className="sm:w-40 px-4 py-2.5 text-sm border rounded-xl bg-transparent outline-none"
            style={{ borderColor: 'var(--site-border)' }}
          />
          <input
            type="email"
            required
            value={email}
            onChange={e => setEmail(e.target.value)}
            placeholder="Your email address"
            className="flex-1 px-4 py-2.5 text-sm border rounded-xl bg-transparent outline-none"
            style={{ borderColor: 'var(--site-border)' }}
          />
          <button
            type="submit"
            disabled={status === 'loading'}
            className="px-6 py-2.5 text-sm font-bold hover:opacity-90 transition shrink-0"
            style={primaryBtnStyle}
          >
            {status === 'loading' ? 'Joining...' : block.data?.buttonLabel || 'Subscribe'}
          </button>
        </form>
      )}
      {status === 'error' && (
        <p className="text-xs text-red-500 mt-3">Unable to subscribe right now. Please try again later.</p>
      )}
    </div>
  );
};

// ── 7. Live Photo Gallery ────────────────────────────────────────────────────
export const NativePhotoGalleryBlock: React.FC<ToolBlockProps> = ({ block, apiBaseUrl = '' }) => {
  const [photos, setPhotos] = useState<Array<{ id: string; url: string; caption?: string }>>([]);
  const token = block.data?.galleryToken;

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
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {photos.map(p => (
            <div key={p.id} className="aspect-square overflow-hidden" style={{ borderRadius: 'var(--site-radius-card)' }}>
              <img src={p.url} alt={p.caption || 'Church photo'} loading="lazy" className="w-full h-full object-cover hover:scale-105 transition duration-300" />
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

// ── 8. Generosity / Online Giving Block ──────────────────────────────────────
export const NativeGivingBlock: React.FC<ToolBlockProps> = ({ block, churchInfo }) => {
  const givingUrl = block.data?.givingUrl || churchInfo.givingUrl || '#';
  return (
    <div
      className="p-8 sm:p-14 text-center shadow-sm relative overflow-hidden"
      style={{
        background: 'var(--site-primary)',
        color: 'var(--site-primary-fg)',
        borderRadius: 'var(--site-radius-card)',
      }}
    >
      <Heart size={32} className="mx-auto mb-4 opacity-90" />
      {block.eyebrow && (
        <p className="text-xs font-bold uppercase tracking-[0.18em] opacity-85 mb-2">{block.eyebrow}</p>
      )}
      <h2
        className="text-3xl sm:text-5xl font-bold mb-4"
        style={{
          fontFamily: 'var(--site-font-heading)',
          textTransform: 'var(--site-heading-transform)' as any,
          letterSpacing: 'var(--site-heading-tracking)',
        }}
      >
        {block.heading || 'Generosity Changes Things'}
      </h2>
      {block.subheading && <p className="max-w-2xl mx-auto text-base sm:text-lg opacity-90 mb-7">{block.subheading}</p>}
      <a
        href={givingUrl}
        target={givingUrl.startsWith('http') ? '_blank' : undefined}
        rel={givingUrl.startsWith('http') ? 'noopener noreferrer' : undefined}
        className="inline-flex items-center gap-2 px-8 py-3.5 text-sm font-bold bg-white text-slate-900 shadow-lg hover:scale-[1.02] transition"
        style={{ borderRadius: 'var(--site-radius-btn)' }}
      >
        <Heart size={16} /> {block.data?.ctaLabel || 'Give Online'}
      </a>
      {block.data?.secondaryNote && <p className="mt-4 text-xs opacity-80">{block.data.secondaryNote}</p>}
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

  const [measuredHeight, setMeasuredHeight] = useState<number>(configuredHeight);

  useEffect(() => {
    setMeasuredHeight(configuredHeight);
  }, [configuredHeight, rawHtml]);

  useEffect(() => {
    if (!autoHeight || !hasCode) return;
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
  }, [autoHeight, embedId, hasCode]);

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

  // Always isolate custom code inside a sandboxed iframe (without allow-same-origin) inside
  // the Studio editor and /site-preview so pasted scripts cannot access the Barnabas app origin.
  const srcDoc = buildCustomHtmlSrcDoc({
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
  });

  return (
    <div className={widthClass}>
      {hasHeading && <SectionHeading block={block} onNavigate={onNavigate} />}
      <div
        className={framed ? 'border shadow-sm overflow-hidden p-4 sm:p-6' : 'overflow-hidden'}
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
              {renderMode === 'inline'
                ? 'Inline on live site · Sandboxed in Studio'
                : 'Isolated Embed Frame'}
            </span>
          </div>
        )}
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
      </div>
    </div>
  );
};
