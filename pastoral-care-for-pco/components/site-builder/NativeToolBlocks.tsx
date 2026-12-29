/**
 * Theme-native renderers for all Barnabas Website Tools (Events, Registrations,
 * Groups, YouTube Sermons, Custom Forms, Pledge Campaigns, Newsletter, Photo Galleries, Giving).
 *
 * All data is fetched exclusively from edge-cached server-side public APIs (Admin SDK),
 * eliminating client Firestore permission errors and iframe embed friction.
 */
import React, { useEffect, useState } from 'react';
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
} from 'lucide-react';
import type { SiteBlock, SiteChurchInfo, SiteSermon } from '../../types/siteBuilder';

interface ToolBlockProps {
  churchId: string;
  block: SiteBlock;
  churchInfo: SiteChurchInfo;
  sermons: SiteSermon[];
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
  apiBaseUrl = '',
  onNavigate,
}) => {
  const isRegs = block.type === 'tool_registrations' || block.data?.source === 'registrations';
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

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

  const layout = block.data?.layout || 'cards';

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

// ── 3. YouTube Sermons Archive & Featured Player ─────────────────────────────
export const NativeSermonsBlock: React.FC<ToolBlockProps> = ({
  block,
  sermons,
  onNavigate,
}) => {
  const [activeVideo, setActiveVideo] = useState<SiteSermon | null>(null);
  const [query, setQuery] = useState('');

  const excludeShorts = block.data?.excludeShorts !== false;
  const maxItems = Number(block.data?.maxItems || 4);
  const layout = block.data?.layout || 'featured_grid';

  const visibleSermons = sermons
    .filter(s => (!excludeShorts || !s.isShort))
    .filter(s => {
      if (!query.trim()) return true;
      const hay = `${s.title} ${s.speaker || ''} ${s.scripture || ''} ${s.series || ''}`.toLowerCase();
      return hay.includes(query.toLowerCase());
    })
    .slice(0, maxItems);

  const featured = visibleSermons[0];
  const rest = layout === 'featured_grid' ? visibleSermons.slice(1) : visibleSermons;

  return (
    <div>
      <SectionHeading block={block} viewAllHref={block.data?.viewAllHref} onNavigate={onNavigate} />

      {layout === 'archive' && sermons.length > 4 && (
        <div className="relative max-w-md mb-6">
          <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 opacity-50" />
          <input
            type="search"
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Search messages by title, speaker, or scripture..."
            className="w-full pl-10 pr-4 py-2.5 text-sm border outline-none"
            style={cardStyle}
          />
        </div>
      )}

      {visibleSermons.length === 0 ? (
        <div className="p-8 border text-center" style={cardStyle}>
          <Play className="mx-auto mb-3 opacity-50" size={28} />
          <p className="font-semibold">Connect your YouTube channel to auto-import sermons</p>
          <p className="text-sm mt-1" style={{ color: 'var(--site-muted)' }}>
            New sermons appear here automatically the day you post them (Shorts filtered out).
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Featured Latest Sermon */}
          {layout === 'featured_grid' && featured && (
            <div
              className="grid lg:grid-cols-12 overflow-hidden border shadow-sm cursor-pointer group"
              style={cardStyle}
              onClick={() => setActiveVideo(featured)}
            >
              <div className="lg:col-span-7 relative aspect-video bg-black overflow-hidden">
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
              </div>
              <div className="lg:col-span-5 p-6 sm:p-8 flex flex-col justify-center">
                <span className="text-xs font-bold uppercase tracking-wider mb-2" style={{ color: 'var(--site-primary)' }}>
                  Latest Message
                </span>
                <h3 className="text-2xl font-bold leading-snug mb-3" style={sectionTitleStyle}>
                  {featured.title}
                </h3>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs mb-4" style={{ color: 'var(--site-muted)' }}>
                  {featured.speaker && <span>{featured.speaker}</span>}
                  {featured.publishedAt && (
                    <span>
                      {new Date(featured.publishedAt).toLocaleDateString('en-US', {
                        month: 'long',
                        day: 'numeric',
                        year: 'numeric',
                      })}
                    </span>
                  )}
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
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {rest.map(sermon => (
                <article
                  key={sermon.id}
                  onClick={() => setActiveVideo(sermon)}
                  className="overflow-hidden border cursor-pointer group hover:shadow-md transition flex flex-col"
                  style={cardStyle}
                >
                  <div className="relative aspect-video bg-black overflow-hidden">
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
                  </div>
                  <div className="p-4 flex-1 flex flex-col">
                    <h4 className="font-bold text-base leading-snug line-clamp-2 mb-1.5">{sermon.title}</h4>
                    <div className="mt-auto text-xs flex flex-wrap gap-x-3 gap-y-1" style={{ color: 'var(--site-muted)' }}>
                      {sermon.speaker && <span>{sermon.speaker}</span>}
                      <span>
                        {new Date(sermon.publishedAt).toLocaleDateString('en-US', {
                          month: 'short',
                          day: 'numeric',
                          year: 'numeric',
                        })}
                      </span>
                      {sermon.scripture && <span className="font-medium">{sermon.scripture}</span>}
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Video Player Modal */}
      {activeVideo && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={activeVideo.title}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setActiveVideo(null)}
        >
          <div
            className="w-full max-w-4xl overflow-hidden shadow-2xl border"
            style={cardStyle}
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-3.5 border-b" style={{ borderColor: 'var(--site-border)' }}>
              <div className="min-w-0 pr-4">
                <h3 className="font-bold text-base truncate">{activeVideo.title}</h3>
                <p className="text-xs" style={{ color: 'var(--site-muted)' }}>
                  {[activeVideo.speaker, activeVideo.scripture].filter(Boolean).join(' · ')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveVideo(null)}
                aria-label="Close sermon player"
                className="p-1.5 rounded-lg hover:bg-black/10 transition"
              >
                <X size={20} />
              </button>
            </div>
            <div className="aspect-video bg-black">
              <iframe
                src={`https://www.youtube.com/embed/${encodeURIComponent(activeVideo.videoId)}?autoplay=1&rel=0`}
                title={activeVideo.title}
                className="w-full h-full border-0"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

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

  const goal = Number(campaign?.goalAmount || campaign?.goal || 0);
  const raised = Number(campaign?.totalPledged || campaign?.totalRaised || 0);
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
