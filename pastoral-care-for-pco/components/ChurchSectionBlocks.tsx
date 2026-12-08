import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Calendar, Clock, MapPin, Megaphone, Video, Heart, BookOpen, Images,
  Plus, Trash2, Loader2, Play, Sparkles, Check, ExternalLink, RefreshCw, Upload, X
} from 'lucide-react';
import { storage, auth } from '../services/firebase';
import { ref as storageRef, uploadBytesResumable, getDownloadURL, listAll } from 'firebase/storage';
import {
  CHURCH_SECTION_CATEGORIES,
  CHURCH_SECTION_TEMPLATES,
  ChurchSectionCategory,
  ChurchSectionTemplateDef,
} from '../constants/churchSectionTemplates';
import {
  parseEventDateBadge,
  hexToRgba,
  buildDirectionsUrl,
  formatPcoEventTime,
} from '../services/pcoEventCard';
import {
  ALL_FUNDS_KEY,
  BUDGET_UPDATE_PERIODS,
  BudgetUpdatePeriod,
  computeBudgetUpdateMetrics,
  getAvailableGivingFunds,
} from '../services/givingBudgetHelper';
import { pcoService } from '../services/pcoService';
import { firestore } from '../services/firestoreService';
import { getAuthJsonHeaders } from '../services/authHeaders';
import { formatCalendarWeekLabel, getCalendarWeekKey } from '../services/photoUtils';
import { BudgetRecord, DetailedDonation, PcoFund, PhotoAlbum, TemplateSettings, TenantFile } from '../types';

function extractYouTubeId(url: string): string | null {
  if (!url) return null;
  const m = url.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/|youtube\.com\/shorts\/)([A-Za-z0-9_-]{11})/);
  return m ? m[1] : null;
}

function getYouTubeThumb(videoUrl?: string, explicitThumb?: string): string {
  if (explicitThumb?.trim()) return explicitThumb.trim();
  const id = extractYouTubeId(videoUrl || '');
  return id ? `https://img.youtube.com/vi/${id}/hqdefault.jpg` : '';
}

const CATEGORY_ICON: Record<ChurchSectionCategory, React.ReactNode> = {
  events: <Calendar size={13} />,
  announcements: <Megaphone size={13} />,
  sermons: <Video size={13} />,
  visit: <MapPin size={13} />,
  giving: <Heart size={13} />,
  resources: <BookOpen size={13} />,
  photos: <Images size={13} />,
};

// ─── 1. Sidebar Section Palette ───────────────────────────────────────────────

export const ChurchSectionPalette: React.FC<{
  onInsertSection: (def: ChurchSectionTemplateDef) => void;
}> = ({ onInsertSection }) => {
  const [cat, setCat] = useState<'all' | ChurchSectionCategory>('all');
  const filtered = cat === 'all'
    ? CHURCH_SECTION_TEMPLATES
    : CHURCH_SECTION_TEMPLATES.filter(t => t.category === cat);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1">
        <button
          type="button"
          onClick={() => setCat('all')}
          className={`px-2 py-1 rounded-full text-[10px] font-bold transition ${
            cat === 'all'
              ? 'bg-indigo-600 text-white'
              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700'
          }`}
        >
          All ({CHURCH_SECTION_TEMPLATES.length})
        </button>
        {CHURCH_SECTION_CATEGORIES.map(c => (
          <button
            key={c.id}
            type="button"
            onClick={() => setCat(c.id)}
            className={`px-2 py-1 rounded-full text-[10px] font-bold transition ${
              cat === c.id
                ? 'bg-indigo-600 text-white'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700'
            }`}
          >
            {c.label}
          </button>
        ))}
      </div>

      <div className="space-y-1.5">
        {filtered.map(def => (
          <button
            key={def.id}
            type="button"
            onClick={() => onInsertSection(def)}
            className="w-full text-left flex items-start gap-2.5 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-900/30 border border-slate-200/70 dark:border-slate-700 hover:border-indigo-300 dark:hover:border-indigo-600 transition group"
          >
            <span className="mt-0.5 w-6 h-6 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex items-center justify-center text-indigo-500 shrink-0 group-hover:scale-105 transition">
              {CATEGORY_ICON[def.category]}
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold text-slate-800 dark:text-slate-200 group-hover:text-indigo-700 dark:group-hover:text-indigo-300 truncate">
                {def.label}
              </div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                {def.description}
              </div>
            </div>
            <Plus size={13} className="text-slate-400 group-hover:text-indigo-600 shrink-0 mt-1" />
          </button>
        ))}
      </div>
    </div>
  );
};

// ─── 2. Live Preview Renderer (used in EmailPreview & EmailBuilder Canvas) ────

export const ChurchSectionPreview: React.FC<{
  type: string;
  content: any;
  settings?: TemplateSettings;
}> = ({ type, content: rawContent, settings }) => {
  const content: any = rawContent || {};
  const accent = settings?.primaryColor || '#4f46e5';
  const textColor = settings?.textColor || '#1f2937';
  const cardBg = settings?.backgroundColor || '#ffffff';
  const softTint = hexToRgba(accent, 0.09);
  const softBorder = hexToRgba(accent, 0.22);
  const btnTint = hexToRgba(accent, 0.12);

  const cardShell: React.CSSProperties = {
    border: '1px solid #e5e7eb',
    borderRadius: 16,
    overflow: 'hidden',
    background: cardBg,
    boxShadow: '0 1px 3px rgba(15,23,42,0.04)',
    color: textColor,
  };

  switch (type) {
    case 'dated_event_list': {
      const items: any[] = content.items || [];
      return (
        <div style={cardShell}>
          <div style={{ padding: '18px 20px' }}>
            {content.heading && (
              <div style={{ fontSize: 17, fontWeight: 800, color: '#0f172a', letterSpacing: '-0.015em', marginBottom: 14 }}>
                {content.heading}
              </div>
            )}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {items.map((item, idx) => {
                const badge = parseEventDateBadge(item.date, item.startsAt);
                return (
                  <div
                    key={item.id || idx}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 14,
                      paddingTop: idx > 0 ? 12 : 0,
                      borderTop: idx > 0 ? '1px solid #f1f5f9' : 'none',
                    }}
                  >
                    <div style={{ width: 48, flexShrink: 0, borderRadius: 11, background: softTint, border: `1px solid ${softBorder}`, padding: '6px 4px', textAlign: 'center' }}>
                      <div style={{ fontSize: 9.5, fontWeight: 800, color: accent, letterSpacing: '0.07em', textTransform: 'uppercase', lineHeight: 1.2 }}>
                        {badge ? badge.month : 'DATE'}
                      </div>
                      <div style={{ fontSize: 18, fontWeight: 900, color: '#0f172a', lineHeight: 1.15 }}>
                        {badge ? badge.day : '•'}
                      </div>
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 14.5, fontWeight: 700, color: '#0f172a', lineHeight: 1.3 }}>
                        {item.title || 'Event'}
                      </div>
                      {item.meta && (
                        <div style={{ fontSize: 12.5, color: '#64748b', marginTop: 2 }}>{item.meta}</div>
                      )}
                    </div>
                    {item.url && (
                      <a
                        href={item.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={e => e.stopPropagation()}
                        style={{ flexShrink: 0, padding: '6px 12px', borderRadius: 999, background: btnTint, color: accent, fontSize: 12, fontWeight: 700, textDecoration: 'none' }}
                      >
                        {item.linkText || 'Details'} ›
                      </a>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      );
    }

    case 'event_schedule': {
      const slots: any[] = content.slots || [];
      return (
        <div style={cardShell}>
          <div style={{ padding: '18px 20px' }}>
            {content.eyebrow && (
              <div style={{ fontSize: 10.5, fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase', color: accent, marginBottom: 4 }}>
                {content.eyebrow}
              </div>
            )}
            {content.heading && (
              <div style={{ fontSize: 17, fontWeight: 800, color: '#0f172a', marginBottom: 14 }}>
                {content.heading}
              </div>
            )}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {slots.map((slot, idx) => (
                <div
                  key={slot.id || idx}
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: 14,
                    paddingTop: idx > 0 ? 10 : 0,
                    borderTop: idx > 0 ? '1px solid #f1f5f9' : 'none',
                  }}
                >
                  <div style={{ width: 78, flexShrink: 0, fontSize: 12.5, fontWeight: 700, color: accent, paddingTop: 1 }}>
                    {slot.time}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 14, fontWeight: 700, color: '#0f172a' }}>{slot.title}</div>
                    {slot.subtitle && <div style={{ fontSize: 12.5, color: '#64748b', marginTop: 2 }}>{slot.subtitle}</div>}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      );
    }

    case 'map_card': {
      const addr = content.address || '';
      return (
        <div style={cardShell}>
          <div style={{ padding: '18px 20px' }}>
            {content.eyebrow && (
              <div style={{ fontSize: 10.5, fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase', color: accent, marginBottom: 4 }}>
                {content.eyebrow}
              </div>
            )}
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
              <div style={{ width: 40, height: 40, borderRadius: 12, background: softTint, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, color: accent }}>
                <MapPin size={20} />
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 16, fontWeight: 800, color: '#0f172a' }}>{content.venueName || 'Location'}</div>
                {addr && <div style={{ fontSize: 13.5, color: '#475569', marginTop: 2 }}>{addr}</div>}
                {content.notes && <div style={{ fontSize: 12.5, color: '#64748b', marginTop: 6, lineHeight: 1.5 }}>{content.notes}</div>}
              </div>
            </div>
          </div>
          {addr && (
            <div style={{ padding: '11px 20px', background: '#f8fafc', borderTop: '1px solid #f1f5f9', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12.5 }}>
              <span style={{ color: '#64748b' }}>Open in Google Maps</span>
              <a href={buildDirectionsUrl(addr)} target="_blank" rel="noopener noreferrer" onClick={e => e.stopPropagation()} style={{ color: accent, fontWeight: 700, textDecoration: 'none' }}>
                {content.ctaText || 'Get directions'} ›
              </a>
            </div>
          )}
        </div>
      );
    }

    case 'featured_card': {
      const isTinted = content.buttonStyle === 'tinted';
      return (
        <div style={cardShell}>
          {content.imageUrl && (
            <img src={content.imageUrl} alt={content.title || ''} style={{ width: '100%', height: 'auto', display: 'block' }} />
          )}
          <div style={{ padding: '20px 22px' }}>
            {content.eyebrow && (
              <div style={{ marginBottom: 8 }}>
                <span style={{ display: 'inline-block', fontSize: 10.5, fontWeight: 800, letterSpacing: '0.07em', textTransform: 'uppercase', color: accent, background: softTint, padding: '3px 10px', borderRadius: 999 }}>
                  {content.eyebrow}
                </span>
              </div>
            )}
            <div style={{ fontSize: 20, fontWeight: 800, color: '#0f172a', letterSpacing: '-0.02em', lineHeight: 1.25 }}>
              {content.title || 'Featured Story'}
            </div>
            {content.body && (
              <div style={{ fontSize: 14.5, color: '#475569', lineHeight: 1.6, marginTop: 8, whiteSpace: 'pre-wrap' }}>
                {content.body}
              </div>
            )}
            {content.buttonText && content.buttonUrl && (
              <a
                href={content.buttonUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={e => e.stopPropagation()}
                style={{
                  display: 'block',
                  textAlign: 'center',
                  marginTop: 16,
                  padding: '11px 20px',
                  borderRadius: 12,
                  background: isTinted ? btnTint : accent,
                  color: isTinted ? accent : '#ffffff',
                  fontSize: 14,
                  fontWeight: 700,
                  textDecoration: 'none',
                }}
              >
                {content.buttonText}
              </a>
            )}
          </div>
        </div>
      );
    }

    case 'side_photo_card': {
      const isTinted = content.buttonStyle === 'tinted';
      return (
        <div style={cardShell}>
          <div style={{ padding: '18px 20px', display: 'flex', alignItems: 'flex-start', gap: 16 }}>
            {content.imageUrl ? (
              <img src={content.imageUrl} alt={content.title || ''} style={{ width: 112, height: 112, borderRadius: 12, objectFit: 'cover', flexShrink: 0, display: 'block' }} />
            ) : (
              <div style={{ width: 112, height: 112, borderRadius: 12, background: softTint, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', color: accent }}>
                <Images size={24} />
              </div>
            )}
            <div style={{ flex: 1, minWidth: 0 }}>
              {content.eyebrow && (
                <div style={{ fontSize: 10.5, fontWeight: 800, letterSpacing: '0.07em', textTransform: 'uppercase', color: accent }}>
                  {content.eyebrow}
                </div>
              )}
              <div style={{ fontSize: 16.5, fontWeight: 800, color: '#0f172a', marginTop: 2, lineHeight: 1.25 }}>
                {content.title || 'Announcement'}
              </div>
              {content.body && (
                <div style={{ fontSize: 13.5, color: '#475569', lineHeight: 1.55, marginTop: 6 }}>
                  {content.body}
                </div>
              )}
              {content.buttonText && content.buttonUrl && (
                <a
                  href={content.buttonUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={e => e.stopPropagation()}
                  style={{
                    display: 'inline-block',
                    marginTop: 12,
                    padding: '8px 16px',
                    borderRadius: 10,
                    background: isTinted ? btnTint : accent,
                    color: isTinted ? accent : '#ffffff',
                    fontSize: 13,
                    fontWeight: 700,
                    textDecoration: 'none',
                  }}
                >
                  {content.buttonText} ›
                </a>
              )}
            </div>
          </div>
        </div>
      );
    }

    case 'notice_list': {
      const items: any[] = content.items || [];
      return (
        <div style={cardShell}>
          <div style={{ padding: '18px 20px' }}>
            {content.heading && (
              <div style={{ fontSize: 17, fontWeight: 800, color: '#0f172a', marginBottom: 12 }}>
                {content.heading}
              </div>
            )}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {items.map((item, idx) => (
                <div key={item.id || idx} style={{ paddingTop: idx > 0 ? 12 : 0, borderTop: idx > 0 ? '1px solid #f1f5f9' : 'none' }}>
                  <div style={{ fontSize: 14.5, fontWeight: 700, color: '#0f172a' }}>{item.title}</div>
                  {item.body && <div style={{ fontSize: 13.5, color: '#475569', lineHeight: 1.55, marginTop: 3 }}>{item.body}</div>}
                  {item.linkText && item.url && (
                    <a href={item.url} target="_blank" rel="noopener noreferrer" onClick={e => e.stopPropagation()} style={{ display: 'inline-block', marginTop: 5, fontSize: 13, fontWeight: 700, color: accent, textDecoration: 'none' }}>
                      {item.linkText} ›
                    </a>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      );
    }

    case 'pastor_letter': {
      return (
        <div style={cardShell}>
          <div style={{ padding: '22px 24px' }}>
            {content.greeting && (
              <div style={{ fontSize: 15.5, fontWeight: 700, color: '#0f172a', marginBottom: 10 }}>
                {content.greeting}
              </div>
            )}
            {content.body && (
              <div style={{ fontSize: 15, color: '#334155', lineHeight: 1.7, whiteSpace: 'pre-wrap' }}>
                {content.body}
              </div>
            )}
            {(content.signoff || content.authorName) && (
              <div style={{ marginTop: 18, paddingTop: 14, borderTop: '1px solid #f1f5f9', display: 'flex', alignItems: 'center', gap: 12 }}>
                {content.avatarUrl && (
                  <img src={content.avatarUrl} alt={content.authorName || ''} style={{ width: 42, height: 42, borderRadius: 999, objectFit: 'cover', flexShrink: 0 }} />
                )}
                <div>
                  {content.signoff && <div style={{ fontSize: 12.5, color: '#64748b' }}>{content.signoff}</div>}
                  {content.authorName && <div style={{ fontSize: 14.5, fontWeight: 800, color: '#0f172a' }}>{content.authorName}</div>}
                  {content.authorTitle && <div style={{ fontSize: 12, color: '#64748b' }}>{content.authorTitle}</div>}
                </div>
              </div>
            )}
          </div>
        </div>
      );
    }

    case 'sermon_card': {
      const thumb = getYouTubeThumb(content.videoUrl, content.thumbnailUrl);
      const meta = [content.speaker, content.date].filter(Boolean).join(' · ');
      return (
        <div style={cardShell}>
          <a href={content.videoUrl || '#'} target="_blank" rel="noopener noreferrer" onClick={e => e.stopPropagation()} style={{ display: 'block', position: 'relative', textDecoration: 'none', background: '#0f172a' }}>
            {thumb ? (
              <img src={thumb} alt={content.title || 'Sermon'} style={{ width: '100%', height: 'auto', display: 'block' }} />
            ) : (
              <div style={{ height: 170, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'linear-gradient(135deg,#0f172a,#1e293b)', color: '#94a3b8', fontSize: 12 }}>
                Select a YouTube video or paste a link
              </div>
            )}
            <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(15,23,42,0.18)' }}>
              <div style={{ width: 56, height: 56, borderRadius: 999, background: 'rgba(15,23,42,0.78)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#ffffff' }}>
                <Play size={24} fill="#ffffff" style={{ marginLeft: 3 }} />
              </div>
            </div>
          </a>
          <div style={{ padding: '18px 20px' }}>
            {content.series && (
              <div style={{ fontSize: 10.5, fontWeight: 800, letterSpacing: '0.07em', textTransform: 'uppercase', color: accent }}>
                {content.series}
              </div>
            )}
            <div style={{ fontSize: 18, fontWeight: 800, color: '#0f172a', marginTop: 3, lineHeight: 1.25 }}>
              {content.title || 'Sunday Message'}
            </div>
            {meta && <div style={{ fontSize: 12.5, color: '#64748b', marginTop: 4 }}>{meta}</div>}
            {content.summary && <div style={{ fontSize: 13.5, color: '#475569', lineHeight: 1.55, marginTop: 8 }}>{content.summary}</div>}
            {content.videoUrl && (
              <a
                href={content.videoUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={e => e.stopPropagation()}
                style={{ display: 'block', textAlign: 'center', marginTop: 14, padding: '10px 18px', borderRadius: 11, background: btnTint, color: accent, fontSize: 13.5, fontWeight: 700, textDecoration: 'none' }}
              >
                ▶ {content.buttonText || 'Watch Message'}
              </a>
            )}
          </div>
        </div>
      );
    }

    case 'sermons_list': {
      const items: any[] = content.items || [];
      return (
        <div style={cardShell}>
          <div style={{ padding: '18px 20px' }}>
            {content.heading && (
              <div style={{ fontSize: 17, fontWeight: 800, color: '#0f172a', marginBottom: 12 }}>
                {content.heading}
              </div>
            )}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {items.map((item, idx) => {
                const thumb = getYouTubeThumb(item.videoUrl, item.thumbnailUrl);
                return (
                  <a
                    key={item.id || idx}
                    href={item.videoUrl || '#'}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={e => e.stopPropagation()}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 12,
                      textDecoration: 'none',
                      paddingTop: idx > 0 ? 12 : 0,
                      borderTop: idx > 0 ? '1px solid #f1f5f9' : 'none',
                    }}
                  >
                    <div style={{ width: 84, height: 50, borderRadius: 8, overflow: 'hidden', background: '#0f172a', flexShrink: 0, position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      {thumb && <img src={thumb} alt={item.title || ''} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />}
                      <span style={{ position: 'absolute', width: 24, height: 24, borderRadius: 999, background: 'rgba(15,23,42,0.75)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff' }}>
                        <Play size={11} fill="#fff" style={{ marginLeft: 1 }} />
                      </span>
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 14, fontWeight: 700, color: '#0f172a', lineHeight: 1.3 }}>{item.title}</div>
                      {item.meta && <div style={{ fontSize: 12, color: '#64748b', marginTop: 2 }}>{item.meta}</div>}
                    </div>
                    <span style={{ fontSize: 12, fontWeight: 700, color: accent, flexShrink: 0 }}>Watch ›</span>
                  </a>
                );
              })}
            </div>
          </div>
        </div>
      );
    }

    case 'what_to_expect': {
      const items: any[] = content.items || [];
      const iconChar = (k?: string) => k === 'car' ? '🚗' : k === 'kids' ? '🧸' : k === 'coffee' ? '☕' : '🕒';
      return (
        <div style={cardShell}>
          <div style={{ padding: '18px 20px' }}>
            {content.heading && <div style={{ fontSize: 17, fontWeight: 800, color: '#0f172a' }}>{content.heading}</div>}
            {content.subtitle && <div style={{ fontSize: 13.5, color: '#64748b', marginTop: 4, marginBottom: 14 }}>{content.subtitle}</div>}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {items.map((item, idx) => (
                <div key={item.id || idx} style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
                  <div style={{ width: 34, height: 34, borderRadius: 10, background: softTint, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, fontSize: 16 }}>
                    {iconChar(item.icon)}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 14, fontWeight: 700, color: '#0f172a' }}>{item.label}</div>
                    {item.detail && <div style={{ fontSize: 13, color: '#475569', lineHeight: 1.5, marginTop: 1 }}>{item.detail}</div>}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      );
    }

    case 'ways_to_give': {
      const options: any[] = content.options || [];
      return (
        <div style={cardShell}>
          <div style={{ padding: '18px 20px' }}>
            {content.heading && <div style={{ fontSize: 17, fontWeight: 800, color: '#0f172a' }}>{content.heading}</div>}
            {content.subtitle && <div style={{ fontSize: 13.5, color: '#64748b', marginTop: 4, marginBottom: 14 }}>{content.subtitle}</div>}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {options.map((opt, idx) => (
                <div key={opt.id || idx} style={{ padding: '12px 14px', borderRadius: 12, background: '#f8fafc', border: '1px solid #f1f5f9', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 14, fontWeight: 700, color: '#0f172a' }}>{opt.title}</div>
                    {opt.detail && <div style={{ fontSize: 12.5, color: '#64748b', marginTop: 2 }}>{opt.detail}</div>}
                  </div>
                  {opt.url && opt.linkText && (
                    <a href={opt.url} target="_blank" rel="noopener noreferrer" onClick={e => e.stopPropagation()} style={{ flexShrink: 0, padding: '7px 14px', borderRadius: 999, background: accent, color: '#fff', fontSize: 12, fontWeight: 700, textDecoration: 'none' }}>
                      {opt.linkText} ›
                    </a>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      );
    }

    case 'budget_update': {
      const cur = Number(content.currentAmount || 0);
      const goal = Number(content.goalAmount || 0);
      const pct = goal > 0 ? Math.min(100, Math.round((cur / goal) * 100)) : 0;
      return (
        <div style={cardShell}>
          <div style={{ padding: '20px 22px' }}>
            {content.eyebrow && (
              <div style={{ fontSize: 10.5, fontWeight: 800, letterSpacing: '0.07em', textTransform: 'uppercase', color: accent }}>
                {content.eyebrow}
              </div>
            )}
            <div style={{ fontSize: 18, fontWeight: 800, color: '#0f172a', marginTop: 3 }}>
              {content.heading || 'Budget Update'}
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginTop: 14, marginBottom: 8 }}>
              <span style={{ fontSize: 22, fontWeight: 900, color: '#0f172a' }}>${cur.toLocaleString()}</span>
              <span style={{ fontSize: 12.5, fontWeight: 700, color: accent }}>{pct}% of ${goal.toLocaleString()} goal</span>
            </div>
            <div style={{ height: 10, borderRadius: 999, background: '#e2e8f0', overflow: 'hidden' }}>
              <div style={{ width: `${pct}%`, height: '100%', borderRadius: 999, background: accent }} />
            </div>
            {content.note && <div style={{ fontSize: 13.5, color: '#475569', lineHeight: 1.55, marginTop: 12 }}>{content.note}</div>}
            {content.buttonText && content.buttonUrl && (
              <a href={content.buttonUrl} target="_blank" rel="noopener noreferrer" onClick={e => e.stopPropagation()} style={{ display: 'block', textAlign: 'center', marginTop: 14, padding: '10px 18px', borderRadius: 11, background: btnTint, color: accent, fontSize: 13.5, fontWeight: 700, textDecoration: 'none' }}>
                {content.buttonText}
              </a>
            )}
          </div>
        </div>
      );
    }

    case 'resource_list': {
      const items: any[] = content.items || [];
      return (
        <div style={cardShell}>
          <div style={{ padding: '18px 20px' }}>
            {content.heading && <div style={{ fontSize: 17, fontWeight: 800, color: '#0f172a', marginBottom: 12 }}>{content.heading}</div>}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {items.map((item, idx) => (
                <div key={item.id || idx} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingTop: idx > 0 ? 10 : 0, borderTop: idx > 0 ? '1px solid #f1f5f9' : 'none' }}>
                  <div style={{ minWidth: 0 }}>
                    {item.badge && (
                      <span style={{ display: 'inline-block', fontSize: 9.5, fontWeight: 800, letterSpacing: '0.07em', textTransform: 'uppercase', color: accent, background: softTint, padding: '2px 7px', borderRadius: 999, marginBottom: 3 }}>
                        {item.badge}
                      </span>
                    )}
                    <div style={{ fontSize: 14.5, fontWeight: 700, color: '#0f172a' }}>{item.title}</div>
                    {item.subtitle && <div style={{ fontSize: 12.5, color: '#64748b', marginTop: 1 }}>{item.subtitle}</div>}
                  </div>
                  {item.url && (
                    <a href={item.url} target="_blank" rel="noopener noreferrer" onClick={e => e.stopPropagation()} style={{ flexShrink: 0, padding: '7px 13px', borderRadius: 999, background: btnTint, color: accent, fontSize: 12, fontWeight: 700, textDecoration: 'none' }}>
                      {item.linkText || 'Open'} ›
                    </a>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      );
    }

    case 'photo_gallery': {
      const photos: any[] = content.photos || [];
      const cols = content.columns || (photos.length <= 1 ? 1 : 2);
      return (
        <div style={cardShell}>
          <div style={{ padding: '16px 18px' }}>
            {content.heading && <div style={{ fontSize: 16, fontWeight: 800, color: '#0f172a', marginBottom: 10 }}>{content.heading}</div>}
            <div style={{ display: 'grid', gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gap: 8 }}>
              {photos.map((p, idx) => (
                p.url ? (
                  <img key={p.id || idx} src={p.url} alt={p.alt || ''} style={{ width: '100%', aspectRatio: '4 / 3', objectFit: 'cover', borderRadius: 10, display: 'block' }} />
                ) : (
                  <div key={p.id || idx} style={{ width: '100%', aspectRatio: '4 / 3', borderRadius: 10, background: '#f1f5f9', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#94a3b8', fontSize: 11 }}>
                    Photo {idx + 1}
                  </div>
                )
              ))}
            </div>
            {content.caption && <div style={{ fontSize: 12.5, color: '#64748b', marginTop: 10, lineHeight: 1.5 }}>{content.caption}</div>}
          </div>
        </div>
      );
    }

    default:
      return null;
  }
};

// ─── 3a. Reusable Image Field (Upload + Church Media Library + URL) ───────────

const SectionMediaLibraryModal: React.FC<{
  churchId?: string;
  onPick: (url: string) => void;
  onClose: () => void;
}> = ({ churchId, onPick, onClose }) => {
  const [tenantImages, setTenantImages] = useState<TenantFile[]>([]);
  const [legacyUrls, setLegacyUrls] = useState<string[]>([]);
  const [albums, setAlbums] = useState<PhotoAlbum[]>([]);
  const [selectedAlbumId, setSelectedAlbumId] = useState('');
  const [selectedWeek, setSelectedWeek] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [aiResults, setAiResults] = useState<TenantFile[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const seen = new Set<string>();
      const approvedFiles: TenantFile[] = [];

      if (churchId) {
        try {
          const [files, albumList] = await Promise.all([
            firestore.getTenantFiles(churchId),
            firestore.getPhotoAlbums(churchId).catch(() => []),
          ]);
          if (!cancelled) setAlbums(albumList as PhotoAlbum[]);
          files
            .filter(
              (f: any) =>
                f.publicUrl &&
                (!f.approvalStatus || f.approvalStatus === 'approved') &&
                (f.mimeType?.startsWith('image/') || /\.(png|jpe?g|gif|webp|svg|avif)$/i.test(f.originalName || ''))
            )
            .forEach((f: any) => {
              if (!seen.has(f.publicUrl)) {
                seen.add(f.publicUrl);
                approvedFiles.push(f);
              }
            });
        } catch (err) {
          console.warn('[ChurchSectionBlocks] Failed to load tenant files:', err);
        }
      }

      const extras: string[] = [];
      try {
        const res = await listAll(storageRef(storage, 'email_images'));
        const storageUrls = await Promise.all(res.items.map(item => getDownloadURL(item).catch(() => '')));
        storageUrls.forEach(u => {
          if (u && !seen.has(u)) {
            seen.add(u);
            extras.push(u);
          }
        });
      } catch {
        // Folder may not exist yet
      }

      if (!cancelled) {
        setTenantImages(approvedFiles);
        setLegacyUrls(extras);
        setLoading(false);
      }
    };
    load();
    return () => { cancelled = true; };
  }, [churchId]);

  const handleAiSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    if (!q || !churchId) {
      setAiResults(null);
      return;
    }
    setSearching(true);
    try {
      const headers = await getAuthJsonHeaders();
      const resp = await fetch('/api/files/search', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          churchId,
          query: q,
          albumId: selectedAlbumId || undefined,
          weekendKey: selectedWeek || undefined,
        }),
      });
      if (resp.ok) {
        const data = await resp.json();
        setAiResults((data.results || []).map((r: any) => r.file));
      }
    } catch {
      // Fallback to local text filter if search endpoint unavailable
      const ql = q.toLowerCase();
      setAiResults(
        tenantImages.filter(f =>
          [f.originalName, f.caption, f.eventName, f.aiDescription, ...(f.tags || []), ...(f.aiTags || [])]
            .filter(Boolean)
            .join(' ')
            .toLowerCase()
            .includes(ql)
        )
      );
    } finally {
      setSearching(false);
    }
  };

  const allWeeks: string[] = Array.from(
    new Set<string>(
      tenantImages.map(f => f.weekendKey || getCalendarWeekKey(f.eventDate || f.createdAt)).filter(Boolean)
    )
  ).sort((a, b) => b.localeCompare(a));

  const displayedTenantImages = (aiResults ?? tenantImages).filter(f => {
    if (selectedAlbumId && f.albumId !== selectedAlbumId) return false;
    if (selectedWeek) {
      const wk = f.weekendKey || getCalendarWeekKey(f.eventDate || f.createdAt);
      if (wk !== selectedWeek) return false;
    }
    return true;
  });

  const showLegacy = !selectedAlbumId && !selectedWeek && aiResults === null;

  return (
    <div className="fixed inset-0 z-[70] bg-black/50 backdrop-blur-xs flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl w-full max-w-2xl max-h-[84vh] flex flex-col overflow-hidden border border-slate-200 dark:border-slate-700" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800">
          <h3 className="font-bold text-slate-900 dark:text-white text-sm flex items-center gap-2">
            <Images size={15} className="text-indigo-500" /> Church Media Library
          </h3>
          <button type="button" onClick={onClose} className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-lg">
            <X size={16} />
          </button>
        </div>

        {/* AI Search + Album / Week Filters */}
        {churchId && (
          <div className="px-4 py-2.5 border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 space-y-2">
            <form onSubmit={handleAiSearch} className="flex gap-1.5">
              <div className="relative flex-1">
                <Sparkles size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-indigo-500" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={e => {
                    setSearchQuery(e.target.value);
                    if (!e.target.value.trim()) setAiResults(null);
                  }}
                  placeholder='Search photos (e.g. "baptism", "worship night")...'
                  className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <button
                type="submit"
                disabled={searching || !searchQuery.trim()}
                className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold shrink-0"
              >
                {searching ? 'Searching…' : 'AI Search'}
              </button>
            </form>
            <div className="flex flex-wrap gap-2">
              {albums.length > 0 && (
                <select
                  value={selectedAlbumId}
                  onChange={e => setSelectedAlbumId(e.target.value)}
                  className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-700 dark:text-slate-200 outline-none"
                >
                  <option value="">All Albums</option>
                  {albums.map(a => (
                    <option key={a.id} value={a.id}>{a.title}</option>
                  ))}
                </select>
              )}
              {allWeeks.length > 0 && (
                <select
                  value={selectedWeek}
                  onChange={e => setSelectedWeek(e.target.value)}
                  className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-700 dark:text-slate-200 outline-none"
                >
                  <option value="">All Calendar Weeks</option>
                  {allWeeks.map(wk => (
                    <option key={wk} value={wk}>{formatCalendarWeekLabel(wk).title}</option>
                  ))}
                </select>
              )}
              {(selectedAlbumId || selectedWeek || aiResults !== null) && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedAlbumId('');
                    setSelectedWeek('');
                    setSearchQuery('');
                    setAiResults(null);
                  }}
                  className="text-xs font-semibold text-indigo-600 hover:underline px-1"
                >
                  Clear
                </button>
              )}
            </div>
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-4">
          {loading ? (
            <div className="flex items-center justify-center py-12 text-slate-400 text-xs">
              <Loader2 size={18} className="animate-spin mr-2" /> Loading images…
            </div>
          ) : displayedTenantImages.length === 0 && (!showLegacy || legacyUrls.length === 0) ? (
            <div className="text-center py-12 text-slate-400 text-xs">
              No matching images found. Try clearing filters or uploading a new image.
            </div>
          ) : (
            <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5">
              {displayedTenantImages.map(file => (
                <button
                  key={file.id}
                  type="button"
                  onClick={() => { if (file.publicUrl) { onPick(file.publicUrl); onClose(); } }}
                  title={file.caption || file.originalName}
                  className="aspect-square rounded-xl overflow-hidden border-2 border-transparent hover:border-indigo-500 bg-slate-100 dark:bg-slate-800 transition relative group"
                >
                  <img src={file.thumbnailUrl || file.publicUrl} alt={file.originalName} className="w-full h-full object-cover" />
                </button>
              ))}
              {showLegacy && legacyUrls.map((url, idx) => (
                <button
                  key={`legacy_${idx}`}
                  type="button"
                  onClick={() => { onPick(url); onClose(); }}
                  className="aspect-square rounded-xl overflow-hidden border-2 border-transparent hover:border-indigo-500 bg-slate-100 dark:bg-slate-800 transition"
                >
                  <img src={url} alt="" className="w-full h-full object-cover" />
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

const SectionImageField: React.FC<{
  label?: string;
  value: string;
  churchId?: string;
  placeholder?: string;
  onChange: (url: string) => void;
  compact?: boolean;
}> = ({ label, value, churchId, placeholder = 'https://…', onChange, compact = false }) => {
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [showLibrary, setShowLibrary] = useState(false);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      alert('Please select an image file (PNG, JPG, WebP, GIF, etc.).');
      return;
    }
    setUploading(true);
    setProgress(0);
    try {
      const fileId = `file_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
      const path = churchId
        ? `tenants/${churchId}/uploads/${fileId}_${safeName}`
        : `email_images/${Date.now()}_${safeName}`;
      const sRef = storageRef(storage, path);
      await new Promise<void>((resolve, reject) => {
        const task = uploadBytesResumable(sRef, file, { contentType: file.type || 'image/jpeg' });
        task.on(
          'state_changed',
          snap => {
            if (snap.totalBytes > 0) setProgress(Math.round((snap.bytesTransferred / snap.totalBytes) * 100));
          },
          reject,
          () => resolve()
        );
      });
      const url = await getDownloadURL(sRef);
      if (churchId) {
        try {
          await firestore.saveTenantFile({
            id: fileId,
            churchId,
            uploaderUid: auth.currentUser?.uid || 'system',
            originalName: file.name,
            mimeType: file.type || 'image/jpeg',
            sizeBytes: file.size,
            publicUrl: url,
            gcsPath: path,
            createdAt: Date.now(),
            folder: 'email picture gallery',
            tags: ['email'],
          });
        } catch (err) {
          console.warn('[ChurchSectionBlocks] Failed to save tenant file metadata:', err);
        }
      }
      onChange(url);
    } catch (err) {
      console.error('[ChurchSectionBlocks] Image upload failed:', err);
      alert('Image upload failed. Please try again.');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-1.5">
      {label && (
        <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
          {label}
        </label>
      )}
      <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={handleFileChange} />

      <div className="flex items-center gap-1.5">
        {value && (
          <img
            src={value}
            alt=""
            className={`${compact ? 'w-7 h-7' : 'w-8 h-8'} rounded-lg object-cover shrink-0 border border-slate-200 dark:border-slate-700 bg-slate-100`}
            onError={e => { (e.target as HTMLImageElement).style.display = 'none'; }}
          />
        )}
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          disabled={uploading}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-900/30 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 text-[11px] font-semibold shrink-0 transition disabled:opacity-60"
        >
          {uploading ? <Loader2 size={11} className="animate-spin" /> : <Upload size={11} />}
          {uploading ? `${progress}%` : 'Upload'}
        </button>
        <button
          type="button"
          onClick={() => setShowLibrary(true)}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 text-[11px] font-semibold shrink-0 transition"
        >
          <Images size={11} /> Library
        </button>
        <input
          type="text"
          value={value || ''}
          onChange={e => onChange(e.target.value)}
          placeholder={placeholder}
          className="flex-1 min-w-0 text-xs border border-slate-200 dark:border-slate-600 rounded-lg px-2 py-1.5 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-indigo-500"
        />
        {value && (
          <button
            type="button"
            onClick={() => onChange('')}
            title="Clear image"
            className="p-1 text-slate-400 hover:text-red-500 shrink-0"
          >
            <X size={13} />
          </button>
        )}
      </div>

      {showLibrary && (
        <SectionMediaLibraryModal
          churchId={churchId}
          onPick={url => onChange(url)}
          onClose={() => setShowLibrary(false)}
        />
      )}
    </div>
  );
};

// ─── 3b. Live Giving & Budget Editor Subcomponent ─────────────────────────────

const BudgetUpdateLiveEditor: React.FC<{
  content: any;
  churchId?: string;
  onUpdate: (next: any) => void;
  inputCls: string;
  labelCls: string;
}> = ({ content, churchId, onUpdate, inputCls, labelCls }) => {
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [funds, setFunds] = useState<PcoFund[]>([]);
  const [budgets, setBudgets] = useState<BudgetRecord[]>([]);
  const [donations, setDonations] = useState<DetailedDonation[]>([]);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const selectedFund: string = content.fundName || ALL_FUNDS_KEY;
  const selectedPeriod: BudgetUpdatePeriod = content.period || 'ytd';

  const applySelection = useCallback(
    (
      fundName: string,
      period: BudgetUpdatePeriod,
      bList: BudgetRecord[],
      dList: DetailedDonation[]
    ) => {
      const calc = computeBudgetUpdateMetrics({
        fundName,
        period,
        budgets: bList,
        donations: dList,
      });
      onUpdate({
        ...content,
        fundName,
        period,
        eyebrow: calc.eyebrow,
        heading: calc.heading,
        currentAmount: calc.currentAmount,
        goalAmount: calc.goalAmount,
        note: calc.note,
      });
      setStatusMsg(
        calc.hasBudget
          ? `Populated from ${calc.donationCount.toLocaleString()} gifts · ${calc.percent}% of budget`
          : `Populated $${calc.currentAmount.toLocaleString()} from ${calc.donationCount.toLocaleString()} gifts (no active budget set — enter a manual goal below)`
      );
    },
    [content, onUpdate]
  );

  const loadGivingData = useCallback(async (autoApply = false) => {
    if (!churchId) return;
    setLoading(true);
    setError(null);
    try {
      const [fList, bList, dList] = await Promise.all([
        firestore.getFunds(churchId),
        firestore.getBudgets(churchId),
        firestore.getDetailedDonations(churchId),
      ]);
      setFunds(fList);
      setBudgets(bList);
      setDonations(dList);
      setLoaded(true);
      if (autoApply) {
        applySelection(selectedFund, selectedPeriod, bList, dList);
      }
    } catch (e: any) {
      setError(e?.message || 'Could not load giving & budget data.');
    } finally {
      setLoading(false);
    }
  }, [churchId, selectedFund, selectedPeriod, applySelection]);

  useEffect(() => {
    if (churchId && !loaded && !loading) {
      loadGivingData(false);
    }
  }, [churchId, loaded, loading, loadGivingData]);

  const availableFunds = getAvailableGivingFunds(funds, budgets, donations);

  return (
    <div className="space-y-3 p-3" onClick={e => e.stopPropagation()}>
      {/* Live Giving & Budget Auto-Populate Box */}
      {churchId && (
        <div className="p-3 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200/80 dark:border-indigo-800/60 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-indigo-900 dark:text-indigo-200 flex items-center gap-1.5">
              <Sparkles size={12} className="text-indigo-500" />
              Populate from Giving &amp; Budgets
            </span>
            <button
              type="button"
              onClick={() => loadGivingData(true)}
              disabled={loading}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] font-bold transition disabled:opacity-50"
            >
              {loading ? <Loader2 size={10} className="animate-spin" /> : <RefreshCw size={10} />}
              {loading ? 'Loading…' : 'Populate Now'}
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className={labelCls}>Fund</label>
              <select
                className={inputCls}
                value={selectedFund}
                disabled={loading}
                onChange={e => {
                  const nextFund = e.target.value;
                  if (loaded) {
                    applySelection(nextFund, selectedPeriod, budgets, donations);
                  } else {
                    onUpdate({ ...content, fundName: nextFund });
                  }
                }}
              >
                <option value={ALL_FUNDS_KEY}>All Budgeted Funds</option>
                {availableFunds.map(f => (
                  <option key={f.name} value={f.name}>
                    {f.name}{f.hasActiveBudget ? ' (Budget set)' : ''}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls}>Time Period</label>
              <select
                className={inputCls}
                value={selectedPeriod}
                disabled={loading}
                onChange={e => {
                  const nextPeriod = e.target.value as BudgetUpdatePeriod;
                  if (loaded) {
                    applySelection(selectedFund, nextPeriod, budgets, donations);
                  } else {
                    onUpdate({ ...content, period: nextPeriod });
                  }
                }}
              >
                {BUDGET_UPDATE_PERIODS.map(p => (
                  <option key={p.value} value={p.value}>{p.label}</option>
                ))}
              </select>
            </div>
          </div>

          {error && (
            <div className="text-[11px] text-red-600 dark:text-red-400">{error}</div>
          )}
          {statusMsg && !error && (
            <div className="text-[11px] text-emerald-700 dark:text-emerald-300 flex items-center gap-1">
              <Check size={11} className="shrink-0" /> {statusMsg}
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-2 gap-2">
        <div><label className={labelCls}>Eyebrow</label><input className={inputCls} value={content.eyebrow || ''} onChange={e => onUpdate({ ...content, eyebrow: e.target.value })} /></div>
        <div><label className={labelCls}>Heading</label><input className={inputCls} value={content.heading || ''} onChange={e => onUpdate({ ...content, heading: e.target.value })} /></div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div><label className={labelCls}>Amount Given ($)</label><input type="number" className={inputCls} value={content.currentAmount ?? 0} onChange={e => onUpdate({ ...content, currentAmount: Number(e.target.value) })} /></div>
        <div><label className={labelCls}>Goal / Budget ($)</label><input type="number" className={inputCls} value={content.goalAmount ?? 0} onChange={e => onUpdate({ ...content, goalAmount: Number(e.target.value) })} /></div>
      </div>
      <div><label className={labelCls}>Note</label><textarea rows={2} className={inputCls} value={content.note || ''} onChange={e => onUpdate({ ...content, note: e.target.value })} /></div>
      <div className="grid grid-cols-2 gap-2">
        <div><label className={labelCls}>Button Text</label><input className={inputCls} value={content.buttonText || ''} onChange={e => onUpdate({ ...content, buttonText: e.target.value })} /></div>
        <div><label className={labelCls}>Button URL</label><input className={inputCls} value={content.buttonUrl || ''} onChange={e => onUpdate({ ...content, buttonUrl: e.target.value })} /></div>
      </div>
    </div>
  );
};

// ─── 3. Inline Editor for Modular Church Sections ─────────────────────────────

export const ChurchSectionEditor: React.FC<{
  type: string;
  content: any;
  churchId?: string;
  onUpdate: (next: any) => void;
}> = ({ type, content: rawContent, churchId, onUpdate }) => {
  const content: any = rawContent || {};
  const [loadingPco, setLoadingPco] = useState(false);
  const [loadingYt, setLoadingYt] = useState(false);
  const [ytVideos, setYtVideos] = useState<{ id: string; title: string; thumbnail: string; url: string; publishedAt?: string }[] | null>(null);
  const [ytError, setYtError] = useState<string | null>(null);

  const inputCls = 'w-full text-xs border border-slate-200 dark:border-slate-600 rounded-lg px-2.5 py-1.5 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-indigo-500';
  const labelCls = 'block text-[10px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1';

  const handleFillPcoEvents = async () => {
    if (!churchId || loadingPco) return;
    setLoadingPco(true);
    try {
      const raw: any[] = await pcoService.getEvents(churchId);
      const upcoming = raw.slice(0, 5).map((item, idx) => {
        const start = item.attributes?.starts_at;
        const date = start ? new Date(start).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '';
        const time = formatPcoEventTime(start);
        const loc = item.attributes?.location || '';
        return {
          id: `pco_ev_${item.id || idx}`,
          date,
          startsAt: start || undefined,
          title: item.attributes?.name || 'Event',
          meta: [time, loc].filter(Boolean).join(' · '),
          url: item.attributes?.registration_url || item.attributes?.app_info?.desktop_url || '#',
          linkText: 'Details',
        };
      });
      if (upcoming.length > 0) {
        onUpdate({ ...content, items: upcoming });
      }
    } catch (e) {
      console.error('Failed to load PCO events:', e);
    } finally {
      setLoadingPco(false);
    }
  };

  const loadYouTubeVideos = async () => {
    if (!churchId || loadingYt) return;
    setLoadingYt(true);
    setYtError(null);
    try {
      const church = await firestore.getChurch(churchId);
      const ms = (church as any)?.metricsSettings || {};
      const list: { id: string; title: string; thumbnail: string; url: string; publishedAt?: string }[] = [];
      const seen = new Set<string>();
      const pushVid = (id?: string, title?: string, thumb?: string, publishedAt?: string) => {
        if (!id || seen.has(id)) return;
        seen.add(id);
        list.push({
          id,
          title: title || 'YouTube Video',
          thumbnail: thumb || `https://img.youtube.com/vi/${id}/hqdefault.jpg`,
          url: `https://www.youtube.com/watch?v=${id}`,
          publishedAt,
        });
      };
      if (ms.youtubeLatestVideo?.id) {
        pushVid(ms.youtubeLatestVideo.id, ms.youtubeLatestVideo.title, ms.youtubeLatestVideo.thumbnail, ms.youtubeLatestVideo.publishedAt);
      }
      if (ms.youtubeLivestream?.videoId) {
        pushVid(ms.youtubeLivestream.videoId, ms.youtubeLivestream.title, ms.youtubeLivestream.thumbnail, ms.youtubeLivestream.liveDate);
      }
      (ms.youtubeTopVideos || []).forEach((v: any) => pushVid(v.id, v.title, v.thumbnail, v.publishedAt));

      if (list.length === 0) {
        setYtError('No synced YouTube videos found yet. Connect your channel in YouTube Settings or paste any YouTube URL below.');
      }
      setYtVideos(list);
    } catch (e: any) {
      setYtError(e?.message || 'Could not load YouTube videos.');
    } finally {
      setLoadingYt(false);
    }
  };

  if (type === 'dated_event_list') {
    const items: any[] = content.items || [];
    const updateItem = (idx: number, patch: any) => {
      const next = items.map((it, i) => (i === idx ? { ...it, ...patch } : it));
      onUpdate({ ...content, items: next });
    };
    return (
      <div className="space-y-3 p-3" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold text-slate-500">Dated Event List</span>
          {churchId && (
            <button
              type="button"
              onClick={handleFillPcoEvents}
              disabled={loadingPco}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-900/30 text-indigo-700 dark:text-indigo-300 text-[11px] font-semibold hover:bg-indigo-100 transition disabled:opacity-50"
            >
              {loadingPco ? <Loader2 size={11} className="animate-spin" /> : <Sparkles size={11} />}
              Fill from PCO Calendar
            </button>
          )}
        </div>
        <div>
          <label className={labelCls}>Section Heading</label>
          <input className={inputCls} value={content.heading || ''} onChange={e => onUpdate({ ...content, heading: e.target.value })} />
        </div>
        <div className="space-y-2">
          {items.map((item, idx) => (
            <div key={item.id || idx} className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase text-slate-400">Event {idx + 1}</span>
                <button type="button" onClick={() => onUpdate({ ...content, items: items.filter((_, i) => i !== idx) })} className="text-slate-400 hover:text-red-500"><Trash2 size={12} /></button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input className={inputCls} placeholder="Sep 7, 2026" value={item.date || ''} onChange={e => updateItem(idx, { date: e.target.value, startsAt: undefined })} />
                <input className={inputCls} placeholder="Event title" value={item.title || ''} onChange={e => updateItem(idx, { title: e.target.value })} />
              </div>
              <input className={inputCls} placeholder="Time & location (e.g. 9:00 AM · Main Campus)" value={item.meta || ''} onChange={e => updateItem(idx, { meta: e.target.value })} />
              <div className="grid grid-cols-2 gap-2">
                <input className={inputCls} placeholder="Link label (e.g. RSVP)" value={item.linkText || ''} onChange={e => updateItem(idx, { linkText: e.target.value })} />
                <input className={inputCls} placeholder="https://..." value={item.url || ''} onChange={e => updateItem(idx, { url: e.target.value })} />
              </div>
            </div>
          ))}
          <button
            type="button"
            onClick={() => onUpdate({ ...content, items: [...items, { id: `ev_${Date.now()}`, date: 'Sep 21, 2026', title: 'New Event', meta: '10:00 AM · Lobby', url: '#', linkText: 'Details' }] })}
            className="w-full py-1.5 rounded-lg border border-dashed border-slate-300 dark:border-slate-600 text-xs font-semibold text-slate-500 hover:text-indigo-600 hover:border-indigo-400 transition"
          >
            + Add Event Row
          </button>
        </div>
      </div>
    );
  }

  if (type === 'event_schedule') {
    const slots: any[] = content.slots || [];
    const updateSlot = (idx: number, patch: any) => onUpdate({ ...content, slots: slots.map((s, i) => (i === idx ? { ...s, ...patch } : s)) });
    return (
      <div className="space-y-3 p-3" onClick={e => e.stopPropagation()}>
        <div className="grid grid-cols-2 gap-2">
          <div><label className={labelCls}>Eyebrow</label><input className={inputCls} value={content.eyebrow || ''} onChange={e => onUpdate({ ...content, eyebrow: e.target.value })} /></div>
          <div><label className={labelCls}>Heading</label><input className={inputCls} value={content.heading || ''} onChange={e => onUpdate({ ...content, heading: e.target.value })} /></div>
        </div>
        {slots.map((slot, idx) => (
          <div key={slot.id || idx} className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-1.5">
            <div className="flex justify-between"><span className="text-[10px] font-bold text-slate-400">Slot {idx + 1}</span><button type="button" onClick={() => onUpdate({ ...content, slots: slots.filter((_, i) => i !== idx) })} className="text-slate-400 hover:text-red-500"><Trash2 size={12} /></button></div>
            <div className="grid grid-cols-3 gap-1.5">
              <input className={inputCls} placeholder="9:00 AM" value={slot.time || ''} onChange={e => updateSlot(idx, { time: e.target.value })} />
              <input className={`col-span-2 ${inputCls}`} placeholder="Title" value={slot.title || ''} onChange={e => updateSlot(idx, { title: e.target.value })} />
            </div>
            <input className={inputCls} placeholder="Location / details" value={slot.subtitle || ''} onChange={e => updateSlot(idx, { subtitle: e.target.value })} />
          </div>
        ))}
        <button type="button" onClick={() => onUpdate({ ...content, slots: [...slots, { id: `sl_${Date.now()}`, time: '12:00 PM', title: 'New Item', subtitle: '' }] })} className="w-full py-1.5 rounded-lg border border-dashed border-slate-300 dark:border-slate-600 text-xs font-semibold text-slate-500 hover:text-indigo-600">+ Add Time Slot</button>
      </div>
    );
  }

  if (type === 'map_card') {
    return (
      <div className="space-y-3 p-3" onClick={e => e.stopPropagation()}>
        <div className="grid grid-cols-2 gap-2">
          <div><label className={labelCls}>Eyebrow</label><input className={inputCls} value={content.eyebrow || ''} onChange={e => onUpdate({ ...content, eyebrow: e.target.value })} /></div>
          <div><label className={labelCls}>Venue Name</label><input className={inputCls} value={content.venueName || ''} onChange={e => onUpdate({ ...content, venueName: e.target.value })} /></div>
        </div>
        <div><label className={labelCls}>Address (for Google Maps link)</label><input className={inputCls} value={content.address || ''} onChange={e => onUpdate({ ...content, address: e.target.value })} /></div>
        <div><label className={labelCls}>Parking / Arrival Notes</label><textarea rows={2} className={inputCls} value={content.notes || ''} onChange={e => onUpdate({ ...content, notes: e.target.value })} /></div>
      </div>
    );
  }

  if (type === 'featured_card' || type === 'side_photo_card') {
    return (
      <div className="space-y-3 p-3" onClick={e => e.stopPropagation()}>
        <div className="grid grid-cols-2 gap-2">
          <div><label className={labelCls}>Eyebrow Tag</label><input className={inputCls} value={content.eyebrow || ''} onChange={e => onUpdate({ ...content, eyebrow: e.target.value })} /></div>
          <div>
            <label className={labelCls}>Button Style</label>
            <select className={inputCls} value={content.buttonStyle || 'solid'} onChange={e => onUpdate({ ...content, buttonStyle: e.target.value })}>
              <option value="solid">Solid</option>
              <option value="tinted">Soft Tinted</option>
            </select>
          </div>
        </div>
        <div><label className={labelCls}>Title</label><input className={inputCls} value={content.title || ''} onChange={e => onUpdate({ ...content, title: e.target.value })} /></div>
        <SectionImageField
          label="Image"
          value={content.imageUrl || ''}
          churchId={churchId}
          onChange={url => onUpdate({ ...content, imageUrl: url })}
        />
        <div><label className={labelCls}>Body Copy</label><textarea rows={3} className={inputCls} value={content.body || ''} onChange={e => onUpdate({ ...content, body: e.target.value })} /></div>
        <div className="grid grid-cols-2 gap-2">
          <div><label className={labelCls}>Button Text</label><input className={inputCls} value={content.buttonText || ''} onChange={e => onUpdate({ ...content, buttonText: e.target.value })} /></div>
          <div><label className={labelCls}>Button URL</label><input className={inputCls} value={content.buttonUrl || ''} onChange={e => onUpdate({ ...content, buttonUrl: e.target.value })} /></div>
        </div>
      </div>
    );
  }

  if (type === 'notice_list') {
    const items: any[] = content.items || [];
    const updateItem = (idx: number, patch: any) => onUpdate({ ...content, items: items.map((it, i) => (i === idx ? { ...it, ...patch } : it)) });
    return (
      <div className="space-y-3 p-3" onClick={e => e.stopPropagation()}>
        <div><label className={labelCls}>Heading</label><input className={inputCls} value={content.heading || ''} onChange={e => onUpdate({ ...content, heading: e.target.value })} /></div>
        {items.map((item, idx) => (
          <div key={item.id || idx} className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-1.5">
            <div className="flex justify-between"><span className="text-[10px] font-bold text-slate-400">Notice {idx + 1}</span><button type="button" onClick={() => onUpdate({ ...content, items: items.filter((_, i) => i !== idx) })} className="text-slate-400 hover:text-red-500"><Trash2 size={12} /></button></div>
            <input className={inputCls} placeholder="Notice title" value={item.title || ''} onChange={e => updateItem(idx, { title: e.target.value })} />
            <textarea rows={2} className={inputCls} placeholder="Details" value={item.body || ''} onChange={e => updateItem(idx, { body: e.target.value })} />
            <div className="grid grid-cols-2 gap-1.5">
              <input className={inputCls} placeholder="Link text (optional)" value={item.linkText || ''} onChange={e => updateItem(idx, { linkText: e.target.value })} />
              <input className={inputCls} placeholder="Link URL" value={item.url || ''} onChange={e => updateItem(idx, { url: e.target.value })} />
            </div>
          </div>
        ))}
        <button type="button" onClick={() => onUpdate({ ...content, items: [...items, { id: `n_${Date.now()}`, title: 'New Notice', body: '', linkText: '', url: '' }] })} className="w-full py-1.5 rounded-lg border border-dashed border-slate-300 dark:border-slate-600 text-xs font-semibold text-slate-500 hover:text-indigo-600">+ Add Notice</button>
      </div>
    );
  }

  if (type === 'pastor_letter') {
    return (
      <div className="space-y-3 p-3" onClick={e => e.stopPropagation()}>
        <div><label className={labelCls}>Greeting (supports {'{firstName}'})</label><input className={inputCls} value={content.greeting || ''} onChange={e => onUpdate({ ...content, greeting: e.target.value })} /></div>
        <div><label className={labelCls}>Letter Body</label><textarea rows={5} className={inputCls} value={content.body || ''} onChange={e => onUpdate({ ...content, body: e.target.value })} /></div>
        <div className="grid grid-cols-2 gap-2">
          <div><label className={labelCls}>Sign-off</label><input className={inputCls} value={content.signoff || ''} onChange={e => onUpdate({ ...content, signoff: e.target.value })} /></div>
          <div><label className={labelCls}>Author Name</label><input className={inputCls} value={content.authorName || ''} onChange={e => onUpdate({ ...content, authorName: e.target.value })} /></div>
        </div>
        <div><label className={labelCls}>Title / Role</label><input className={inputCls} value={content.authorTitle || ''} onChange={e => onUpdate({ ...content, authorTitle: e.target.value })} /></div>
        <SectionImageField
          label="Author Photo (optional)"
          value={content.avatarUrl || ''}
          churchId={churchId}
          onChange={url => onUpdate({ ...content, avatarUrl: url })}
        />
      </div>
    );
  }

  if (type === 'sermon_card') {
    return (
      <div className="space-y-3 p-3" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold text-slate-500">Featured Sermon</span>
          {churchId && (
            <button
              type="button"
              onClick={loadYouTubeVideos}
              disabled={loadingYt}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-red-50 dark:bg-red-900/30 text-red-600 dark:text-red-300 text-[11px] font-semibold hover:bg-red-100 transition disabled:opacity-50"
            >
              {loadingYt ? <Loader2 size={11} className="animate-spin" /> : <Play size={11} />}
              Pick from YouTube
            </button>
          )}
        </div>
        {ytError && <div className="text-[11px] text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-900/20 px-2.5 py-1.5 rounded-lg">{ytError}</div>}
        {ytVideos && ytVideos.length > 0 && (
          <div className="space-y-1.5 max-h-44 overflow-y-auto p-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
            <div className="text-[10px] font-bold uppercase text-slate-400">Select a synced YouTube video</div>
            {ytVideos.map(v => (
              <button
                key={v.id}
                type="button"
                onClick={() => {
                  onUpdate({
                    ...content,
                    title: v.title,
                    videoUrl: v.url,
                    thumbnailUrl: v.thumbnail,
                    date: v.publishedAt ? new Date(v.publishedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : content.date,
                  });
                  setYtVideos(null);
                }}
                className="w-full flex items-center gap-2 p-1.5 rounded-lg hover:bg-white dark:hover:bg-slate-700 text-left transition"
              >
                <img src={v.thumbnail} alt="" className="w-12 h-8 rounded object-cover shrink-0" />
                <span className="text-xs font-medium text-slate-800 dark:text-slate-200 line-clamp-2">{v.title}</span>
              </button>
            ))}
          </div>
        )}
        <div><label className={labelCls}>YouTube / Video URL</label><input className={inputCls} placeholder="https://youtube.com/watch?v=..." value={content.videoUrl || ''} onChange={e => onUpdate({ ...content, videoUrl: e.target.value })} /></div>
        <SectionImageField
          label="Custom Thumbnail (optional — auto-fills from YouTube)"
          value={content.thumbnailUrl || ''}
          churchId={churchId}
          placeholder="Leave blank to use YouTube thumbnail"
          onChange={url => onUpdate({ ...content, thumbnailUrl: url })}
        />
        <div className="grid grid-cols-2 gap-2">
          <div><label className={labelCls}>Series Eyebrow</label><input className={inputCls} value={content.series || ''} onChange={e => onUpdate({ ...content, series: e.target.value })} /></div>
          <div><label className={labelCls}>Button Text</label><input className={inputCls} value={content.buttonText || ''} onChange={e => onUpdate({ ...content, buttonText: e.target.value })} /></div>
        </div>
        <div><label className={labelCls}>Sermon Title</label><input className={inputCls} value={content.title || ''} onChange={e => onUpdate({ ...content, title: e.target.value })} /></div>
        <div className="grid grid-cols-2 gap-2">
          <div><label className={labelCls}>Speaker</label><input className={inputCls} value={content.speaker || ''} onChange={e => onUpdate({ ...content, speaker: e.target.value })} /></div>
          <div><label className={labelCls}>Date</label><input className={inputCls} value={content.date || ''} onChange={e => onUpdate({ ...content, date: e.target.value })} /></div>
        </div>
        <div><label className={labelCls}>Summary</label><textarea rows={2} className={inputCls} value={content.summary || ''} onChange={e => onUpdate({ ...content, summary: e.target.value })} /></div>
      </div>
    );
  }

  if (type === 'sermons_list') {
    const items: any[] = content.items || [];
    const updateItem = (idx: number, patch: any) => onUpdate({ ...content, items: items.map((it, i) => (i === idx ? { ...it, ...patch } : it)) });
    return (
      <div className="space-y-3 p-3" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold text-slate-500">Recent Sermons</span>
          {churchId && (
            <button
              type="button"
              onClick={async () => {
                await loadYouTubeVideos();
              }}
              disabled={loadingYt}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-red-50 dark:bg-red-900/30 text-red-600 dark:text-red-300 text-[11px] font-semibold hover:bg-red-100 transition disabled:opacity-50"
            >
              {loadingYt ? <Loader2 size={11} className="animate-spin" /> : <Play size={11} />}
              Fill from YouTube
            </button>
          )}
        </div>
        {ytError && <div className="text-[11px] text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-900/20 px-2.5 py-1.5 rounded-lg">{ytError}</div>}
        {ytVideos && ytVideos.length > 0 && (
          <div className="p-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2">
            <span className="text-xs text-slate-600 dark:text-slate-300">Found {ytVideos.length} synced videos</span>
            <button
              type="button"
              onClick={() => {
                onUpdate({
                  ...content,
                  items: ytVideos.slice(0, 4).map(v => ({
                    id: `yt_${v.id}`,
                    title: v.title,
                    meta: v.publishedAt ? new Date(v.publishedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : 'YouTube',
                    videoUrl: v.url,
                    thumbnailUrl: v.thumbnail,
                  })),
                });
                setYtVideos(null);
              }}
              className="px-2.5 py-1 rounded-lg bg-indigo-600 text-white text-xs font-semibold"
            >
              Use Latest {Math.min(4, ytVideos.length)}
            </button>
          </div>
        )}
        <div><label className={labelCls}>Heading</label><input className={inputCls} value={content.heading || ''} onChange={e => onUpdate({ ...content, heading: e.target.value })} /></div>
        {items.map((item, idx) => (
          <div key={item.id || idx} className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-1.5">
            <div className="flex justify-between"><span className="text-[10px] font-bold text-slate-400">Sermon {idx + 1}</span><button type="button" onClick={() => onUpdate({ ...content, items: items.filter((_, i) => i !== idx) })} className="text-slate-400 hover:text-red-500"><Trash2 size={12} /></button></div>
            <input className={inputCls} placeholder="Title" value={item.title || ''} onChange={e => updateItem(idx, { title: e.target.value })} />
            <input className={inputCls} placeholder="Date / duration" value={item.meta || ''} onChange={e => updateItem(idx, { meta: e.target.value })} />
            <input className={inputCls} placeholder="YouTube URL" value={item.videoUrl || ''} onChange={e => updateItem(idx, { videoUrl: e.target.value })} />
          </div>
        ))}
        <button type="button" onClick={() => onUpdate({ ...content, items: [...items, { id: `s_${Date.now()}`, title: 'Sermon Title', meta: 'Sunday', videoUrl: '#', thumbnailUrl: '' }] })} className="w-full py-1.5 rounded-lg border border-dashed border-slate-300 dark:border-slate-600 text-xs font-semibold text-slate-500 hover:text-indigo-600">+ Add Sermon</button>
      </div>
    );
  }

  if (type === 'what_to_expect') {
    const items: any[] = content.items || [];
    const updateItem = (idx: number, patch: any) => onUpdate({ ...content, items: items.map((it, i) => (i === idx ? { ...it, ...patch } : it)) });
    return (
      <div className="space-y-3 p-3" onClick={e => e.stopPropagation()}>
        <div><label className={labelCls}>Heading</label><input className={inputCls} value={content.heading || ''} onChange={e => onUpdate({ ...content, heading: e.target.value })} /></div>
        <div><label className={labelCls}>Subtitle</label><input className={inputCls} value={content.subtitle || ''} onChange={e => onUpdate({ ...content, subtitle: e.target.value })} /></div>
        {items.map((item, idx) => (
          <div key={item.id || idx} className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-1.5">
            <div className="flex justify-between"><span className="text-[10px] font-bold text-slate-400">Item {idx + 1}</span><button type="button" onClick={() => onUpdate({ ...content, items: items.filter((_, i) => i !== idx) })} className="text-slate-400 hover:text-red-500"><Trash2 size={12} /></button></div>
            <div className="grid grid-cols-3 gap-1.5">
              <select className={inputCls} value={item.icon || 'clock'} onChange={e => updateItem(idx, { icon: e.target.value })}>
                <option value="clock">🕒 Time</option>
                <option value="car">🚗 Parking</option>
                <option value="kids">🧸 Kids</option>
                <option value="coffee">☕ Casual</option>
              </select>
              <input className={`col-span-2 ${inputCls}`} placeholder="Label" value={item.label || ''} onChange={e => updateItem(idx, { label: e.target.value })} />
            </div>
            <input className={inputCls} placeholder="Detail" value={item.detail || ''} onChange={e => updateItem(idx, { detail: e.target.value })} />
          </div>
        ))}
        <button type="button" onClick={() => onUpdate({ ...content, items: [...items, { id: `w_${Date.now()}`, icon: 'clock', label: 'New Detail', detail: '' }] })} className="w-full py-1.5 rounded-lg border border-dashed border-slate-300 dark:border-slate-600 text-xs font-semibold text-slate-500 hover:text-indigo-600">+ Add Item</button>
      </div>
    );
  }

  if (type === 'ways_to_give') {
    const options: any[] = content.options || [];
    const updateOpt = (idx: number, patch: any) => onUpdate({ ...content, options: options.map((it, i) => (i === idx ? { ...it, ...patch } : it)) });
    return (
      <div className="space-y-3 p-3" onClick={e => e.stopPropagation()}>
        <div><label className={labelCls}>Heading</label><input className={inputCls} value={content.heading || ''} onChange={e => onUpdate({ ...content, heading: e.target.value })} /></div>
        <div><label className={labelCls}>Subtitle</label><input className={inputCls} value={content.subtitle || ''} onChange={e => onUpdate({ ...content, subtitle: e.target.value })} /></div>
        {options.map((opt, idx) => (
          <div key={opt.id || idx} className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-1.5">
            <div className="flex justify-between"><span className="text-[10px] font-bold text-slate-400">Option {idx + 1}</span><button type="button" onClick={() => onUpdate({ ...content, options: options.filter((_, i) => i !== idx) })} className="text-slate-400 hover:text-red-500"><Trash2 size={12} /></button></div>
            <input className={inputCls} placeholder="Title (e.g. Give Online)" value={opt.title || ''} onChange={e => updateOpt(idx, { title: e.target.value })} />
            <input className={inputCls} placeholder="Description" value={opt.detail || ''} onChange={e => updateOpt(idx, { detail: e.target.value })} />
            <div className="grid grid-cols-2 gap-1.5">
              <input className={inputCls} placeholder="Button text (optional)" value={opt.linkText || ''} onChange={e => updateOpt(idx, { linkText: e.target.value })} />
              <input className={inputCls} placeholder="URL (optional)" value={opt.url || ''} onChange={e => updateOpt(idx, { url: e.target.value })} />
            </div>
          </div>
        ))}
        <button type="button" onClick={() => onUpdate({ ...content, options: [...options, { id: `g_${Date.now()}`, title: 'Text to Give', detail: '', linkText: '', url: '' }] })} className="w-full py-1.5 rounded-lg border border-dashed border-slate-300 dark:border-slate-600 text-xs font-semibold text-slate-500 hover:text-indigo-600">+ Add Giving Option</button>
      </div>
    );
  }

  if (type === 'budget_update') {
    return (
      <BudgetUpdateLiveEditor
        content={content}
        churchId={churchId}
        onUpdate={onUpdate}
        inputCls={inputCls}
        labelCls={labelCls}
      />
    );
  }

  if (type === 'resource_list') {
    const items: any[] = content.items || [];
    const updateItem = (idx: number, patch: any) => onUpdate({ ...content, items: items.map((it, i) => (i === idx ? { ...it, ...patch } : it)) });
    return (
      <div className="space-y-3 p-3" onClick={e => e.stopPropagation()}>
        <div><label className={labelCls}>Heading</label><input className={inputCls} value={content.heading || ''} onChange={e => onUpdate({ ...content, heading: e.target.value })} /></div>
        {items.map((item, idx) => (
          <div key={item.id || idx} className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-1.5">
            <div className="flex justify-between"><span className="text-[10px] font-bold text-slate-400">Resource {idx + 1}</span><button type="button" onClick={() => onUpdate({ ...content, items: items.filter((_, i) => i !== idx) })} className="text-slate-400 hover:text-red-500"><Trash2 size={12} /></button></div>
            <div className="grid grid-cols-3 gap-1.5">
              <input className={inputCls} placeholder="Badge" value={item.badge || ''} onChange={e => updateItem(idx, { badge: e.target.value })} />
              <input className={`col-span-2 ${inputCls}`} placeholder="Title" value={item.title || ''} onChange={e => updateItem(idx, { title: e.target.value })} />
            </div>
            <input className={inputCls} placeholder="Subtitle" value={item.subtitle || ''} onChange={e => updateItem(idx, { subtitle: e.target.value })} />
            <div className="grid grid-cols-2 gap-1.5">
              <input className={inputCls} placeholder="Link label" value={item.linkText || ''} onChange={e => updateItem(idx, { linkText: e.target.value })} />
              <input className={inputCls} placeholder="https://..." value={item.url || ''} onChange={e => updateItem(idx, { url: e.target.value })} />
            </div>
          </div>
        ))}
        <button type="button" onClick={() => onUpdate({ ...content, items: [...items, { id: `r_${Date.now()}`, badge: 'LINK', title: 'New Resource', subtitle: '', linkText: 'Open', url: '#' }] })} className="w-full py-1.5 rounded-lg border border-dashed border-slate-300 dark:border-slate-600 text-xs font-semibold text-slate-500 hover:text-indigo-600">+ Add Resource</button>
      </div>
    );
  }

  if (type === 'photo_gallery') {
    const photos: any[] = content.photos || [];
    const updatePhoto = (idx: number, patch: any) => onUpdate({ ...content, photos: photos.map((p, i) => (i === idx ? { ...p, ...patch } : p)) });
    return (
      <div className="space-y-3 p-3" onClick={e => e.stopPropagation()}>
        <div className="grid grid-cols-2 gap-2">
          <div><label className={labelCls}>Heading</label><input className={inputCls} value={content.heading || ''} onChange={e => onUpdate({ ...content, heading: e.target.value })} /></div>
          <div>
            <label className={labelCls}>Columns</label>
            <select className={inputCls} value={content.columns || 2} onChange={e => onUpdate({ ...content, columns: Number(e.target.value) })}>
              <option value={1}>1 Column</option>
              <option value={2}>2 Columns</option>
              <option value={3}>3 Columns</option>
            </select>
          </div>
        </div>
        {photos.map((p, idx) => (
          <div key={p.id || idx} className="flex items-center gap-1.5">
            <div className="flex-1 min-w-0">
              <SectionImageField
                value={p.url || ''}
                churchId={churchId}
                placeholder={`Photo ${idx + 1} URL`}
                onChange={url => updatePhoto(idx, { url })}
                compact
              />
            </div>
            <button type="button" onClick={() => onUpdate({ ...content, photos: photos.filter((_, i) => i !== idx) })} className="text-slate-400 hover:text-red-500 shrink-0 p-1"><Trash2 size={13} /></button>
          </div>
        ))}
        <button type="button" onClick={() => onUpdate({ ...content, photos: [...photos, { id: `p_${Date.now()}`, url: '', alt: `Photo ${photos.length + 1}` }] })} className="w-full py-1.5 rounded-lg border border-dashed border-slate-300 dark:border-slate-600 text-xs font-semibold text-slate-500 hover:text-indigo-600">+ Add Photo</button>
        <div><label className={labelCls}>Caption (optional)</label><input className={inputCls} value={content.caption || ''} onChange={e => onUpdate({ ...content, caption: e.target.value })} /></div>
      </div>
    );
  }

  return null;
};
