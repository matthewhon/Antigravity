import React, { useEffect, useState } from 'react';
import { EmailBlock, ColumnLayout } from './EmailBuilder';
import { TemplateSettings, ServicePlanSnapshot } from '../types';
import { AnalyticsWidgetBlock, AnalyticsWidgetId } from './DataChartSelector';
import { CalendarDays, Users, ClipboardList, Image as ImageIcon, Megaphone, Folder, ChevronDown, MapPin, Clock, Monitor, Smartphone } from 'lucide-react';
import { sanitizeHtml } from '../services/sanitizeHtml';
import {
  PcoEventCardLayout,
  PcoEventButtonStyle,
  parseEventDateBadge,
  hexToRgba,
  buildDirectionsUrl,
  getEffectiveEventLocation,
  stripHtmlTags,
} from '../services/pcoEventCard';
import { CHURCH_SECTION_BLOCK_TYPES } from '../constants/churchSectionTemplates';
import { ChurchSectionPreview } from './ChurchSectionBlocks';

// ─── YouTube helper ───────────────────────────────────────────────────────────

/** Extract YouTube video ID from any standard YouTube URL format. */
function extractYouTubeId(url: string): string | null {
  if (!url) return null;
  const patterns = [
    /(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/|youtube\.com\/shorts\/)([A-Za-z0-9_-]{11})/,
  ];
  for (const p of patterns) {
    const m = url.match(p);
    if (m) return m[1];
  }
  return null;
}

/** Render a YouTube video as a thumbnail with play button overlay (email-safe style). */
const YouTubeThumbnail: React.FC<{ url: string; videoId: string }> = ({ url, videoId }) => {
  const thumb = `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`;
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" style={{ display: 'block', position: 'relative', textDecoration: 'none' }}>
      <img
        src={thumb}
        alt="YouTube video"
        style={{ width: '100%', display: 'block', borderRadius: 10 }}
        onError={e => { (e.target as HTMLImageElement).style.background = '#000'; }}
      />
      {/* Play button overlay */}
      <span style={{
        position: 'absolute', top: '50%', left: '50%',
        transform: 'translate(-50%, -50%)',
        width: 64, height: 64,
        background: 'rgba(0,0,0,0.72)',
        borderRadius: '50%',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        pointerEvents: 'none',
      }}>
        <svg width={28} height={28} viewBox="0 0 24 24" fill="#fff">
          <polygon points="9.5,7 9.5,17 18,12" />
        </svg>
      </span>
      {/* YouTube badge */}
      <span style={{
        position: 'absolute', bottom: 10, right: 12,
        background: '#ff0000', color: '#fff',
        fontSize: 10, fontWeight: 800, letterSpacing: '0.5px',
        padding: '2px 7px', borderRadius: 4,
        fontFamily: 'sans-serif',
        pointerEvents: 'none',
      }}>▶ YouTube</span>
    </a>
  );
};

// ─── Scoped prose styles injected once into the page head ─────────────────────
// These mirror what a mail client / browser would render for common HTML tags
// produced by the Tiptap editor (p, h1–h4, ul, ol, strong, em, a).
const PROSE_STYLE_ID = 'email-preview-prose-styles';
const PROSE_CSS = `
.ep-prose p   { margin: 0 0 0.75em; line-height: 1.65; }
.ep-prose p:last-child { margin-bottom: 0; }
.ep-prose h1  { font-size: 2em;   font-weight: 700; margin: 0 0 0.5em; line-height: 1.2; }
.ep-prose h2  { font-size: 1.5em; font-weight: 700; margin: 0 0 0.5em; line-height: 1.3; }
.ep-prose h3  { font-size: 1.25em;font-weight: 600; margin: 0 0 0.4em; line-height: 1.4; }
.ep-prose h4  { font-size: 1em;   font-weight: 600; margin: 0 0 0.4em; }
.ep-prose ul  { list-style-type: disc;    padding-left: 1.5em; margin: 0 0 0.75em; }
.ep-prose ol  { list-style-type: decimal; padding-left: 1.5em; margin: 0 0 0.75em; }
.ep-prose li  { margin: 0.2em 0; line-height: 1.6; }
.ep-prose strong { font-weight: 700; }
.ep-prose em     { font-style: italic; }
.ep-prose a      { color: #4f46e5; text-decoration: underline; }
.ep-prose blockquote { border-left: 3px solid #e2e8f0; padding-left: 1em; color: #64748b; margin: 0 0 0.75em; }
.ep-prose code   { background: #f1f5f9; border-radius: 4px; padding: 0 4px; font-family: monospace; font-size: 0.9em; }
`;

function ensureProseStyles() {
  if (typeof document !== 'undefined' && !document.getElementById(PROSE_STYLE_ID)) {
    const style = document.createElement('style');
    style.id = PROSE_STYLE_ID;
    style.textContent = PROSE_CSS;
    document.head.appendChild(style);
  }
}

interface Props {
  blocks: EmailBlock[];
  settings: TemplateSettings;
  /** Church-wide logo URL fallback (from Firestore Church doc). Used when settings.logoUrl is not set. */
  churchLogoUrl?: string;
  /** Church display name fallback for minimal/banner email headers */
  churchName?: string;
  contentType?: 'blocks' | 'text' | 'html';
  content?: string;
  /** Show Desktop (600px) / Mobile (375px) viewport toggle above the email */
  showViewportToggle?: boolean;
  /** Optional inbox preview snippet metadata */
  subject?: string;
  previewText?: string;
  fromName?: string;
}

const SELF_CARD_BLOCK_TYPES = new Set([
  'pco_event',
  'pco_registration',
  'pco_group',
  'pco_announcement',
  'pco_pledge_campaign',
  'pco_service_plan',
  'pastoral_care_chart',
  'data_chart',
  ...Array.from(CHURCH_SECTION_BLOCK_TYPES),
]);

const resolveMergeTags = (html: string) => {
  if (!html) return '';
  const span = (val: string) => `<span style="background:#e0e7ff;color:#4338ca;border-radius:4px;padding:0 4px;font-family:monospace;font-size:0.9em">${val}</span>`;
  return html
    .replace(/@first-name|\{contact\.firstName\}|\{firstName\}/gi, span('John'))
    .replace(/@last-name|\{contact\.lastName\}|\{lastName\}/gi, span('Smith'))
    .replace(/\{contact\.fullName\}|\{contact\.name\}|\{fullName\}/gi, span('John Smith'))
    .replace(/@email|\{contact\.email\}|\{email\}/gi, span('john@example.com'))
    .replace(/\{contact\.phone\}|\{phone\}/gi, span('(615) 555-0100'))
    .replace(/\{contact\.birthday\}|\{birthday\}/gi, span('Jan 15'))
    .replace(/\{contact\.anniversary\}|\{anniversary\}/gi, span('Jun 10'))
    .replace(/\{contact\.city\}|\{city\}/gi, span('Nashville'))
    .replace(/\{contact\.state\}|\{state\}/gi, span('TN'))
    .replace(/\{church\.name\}|\{churchName\}/gi, span('Grace Church'))
    .replace(/\{church\.phone\}|\{churchPhone\}/gi, span('(615) 555-0199'))
    .replace(/\{church\.address\}|\{churchAddress\}/gi, span('123 Church St, Nashville, TN'))
    .replace(/\{church\.website\}|\{churchWebsite\}/gi, span('https://gracechurch.org'))
    .replace(/@current-date/g, new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }))
    .replace(/@current-month/g, new Date().toLocaleDateString('en-US', { month: 'long' }))
    .replace(/@current-year/g, String(new Date().getFullYear()))
    .replace(/@view-in-browser/g, '<a href="#" style="color:#4338ca">View in browser</a>');
};

// Convert ColumnLayout string into per-column flex-basis percentages.
function columnWidths(layout: ColumnLayout): string[] {
  switch (layout) {
    case '1':   return ['100%'];
    case '2':   return ['50%', '50%'];
    case '3':   return ['33.33%', '33.33%', '33.33%'];
    case '2:1': return ['66.66%', '33.33%'];
    case '1:2': return ['33.33%', '66.66%'];
    default:    return ['50%', '50%'];
  }
}

// Renders a single mini-block (text / image / button) inside a column cell.
const MiniBlockPreview: React.FC<{ b: { id: string; type: string; content: any }; primaryColor: string }> = ({ b, primaryColor }) => {
  const c = b.content || {};
  if (b.type === 'text') {
    return <div style={{ fontSize: 14, lineHeight: 1.6, color: '#1f2937' }} dangerouslySetInnerHTML={{ __html: sanitizeHtml(resolveMergeTags(c.text || '')) }} />;
  }
  if (b.type === 'image') {
    return c.src
      ? <img src={c.src} alt={c.alt || ''} style={{ width: '100%', borderRadius: 8, display: 'block' }} />
      : <div style={{ background: '#f1f5f9', borderRadius: 8, height: 80, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><ImageIcon size={24} color="#94a3b8" /></div>;
  }
  if (b.type === 'button') {
    const bg = c.color || primaryColor || '#6366f1';
    const tc = c.textColor || '#ffffff';
    const rad = c.borderRadius === 'pill' ? 999 : c.borderRadius === 'square' ? 4 : 8;
    const pad = c.size === 'small' ? '6px 14px' : c.size === 'large' ? '12px 28px' : '8px 20px';
    const fs = c.size === 'small' ? 12 : c.size === 'large' ? 16 : 14;
    const justifyContent = c.align === 'left' ? 'flex-start' : c.align === 'right' ? 'flex-end' : 'center';
    return (
      <div style={{ display: 'flex', justifyContent, marginTop: 4 }}>
        <a href={c.url || '#'} style={{ background: bg, color: tc, borderRadius: rad, padding: pad, fontSize: fs, fontWeight: 700, display: 'inline-block', textDecoration: 'none' }}>
          {c.text || 'Click Here'}
        </a>
      </div>
    );
  }
  if (b.type === 'html') {
    return <div dangerouslySetInnerHTML={{ __html: sanitizeHtml(c.html || '') }} />;
  }
  return null;
};



// Rich card rendering for PCO Service Plan block
const PcoServicePlanCard = ({ block, primaryColor, textColor }: { block: EmailBlock; primaryColor: string; textColor: string }) => {
  const plan: ServicePlanSnapshot = block.content?.rawPlan;
  if (!plan) return <div style={{ padding: 12, border: '1px solid #e2e8f0', borderRadius: 12, color: '#94a3b8', fontSize: 13, fontFamily: 'sans-serif' }}>Service plan details unavailable</div>;

  const planDate = plan.planTimes && plan.planTimes.length > 0
    ? new Date(plan.planTimes[0].startsAt)
    : new Date(plan.sortDate);

  const formattedDate = planDate.toLocaleDateString(undefined, { 
    weekday: 'long', 
    year: 'numeric', 
    month: 'long', 
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit'
  });

  return (
    <div style={{ border: '1px solid #e2e8f0', borderRadius: 16, overflow: 'hidden', backgroundColor: '#ffffff', marginBottom: 16, fontFamily: 'sans-serif' }}>
      {/* Header */}
      <div style={{ padding: '16px 20px', backgroundColor: '#f8fafc', borderBottom: '1px solid #e2e8f0' }}>
        <table width="100%" cellpadding="0" cellspacing="0" border={0}>
          <tr>
            <td>
              <div style={{ marginBottom: 6 }}>
                <span style={{ fontSize: 9, fontWeight: 900, textTransform: 'uppercase', backgroundColor: '#e0e7ff', color: '#4338ca', padding: '2px 6px', borderRadius: 4, border: '1px solid #c7d2fe', marginRight: 6 }}>
                  {plan.serviceTypeName || 'Service Plan'}
                </span>
                {plan.seriesTitle && (
                  <span style={{ fontSize: 9, fontWeight: 900, textTransform: 'uppercase', backgroundColor: '#fef2f2', color: '#ef4444', padding: '2px 6px', borderRadius: 4, border: '1px solid #fee2e2' }}>
                    Series: {plan.seriesTitle}
                  </span>
                )}
              </div>
              <h4 style={{ fontSize: 18, fontWeight: 800, color: '#0f172a', margin: '4px 0', letterSpacing: '-0.5px' }}>
                {plan.title || 'Service Plan'}
              </h4>
              <p style={{ fontSize: 11, color: '#64748b', margin: 0, fontWeight: 600 }}>
                🗓️ {formattedDate}
              </p>
            </td>
          </tr>
        </table>
      </div>

      <div style={{ padding: '20px' }}>
        {/* 1. ORDER OF SERVICE */}
        <div style={{ marginBottom: 20 }}>
          <h5 style={{ fontSize: 11, fontWeight: 900, textTransform: 'uppercase', color: '#64748b', letterSpacing: '0.5px', margin: '0 0 10px 0', borderBottom: '2px solid #f1f5f9', paddingBottom: 4 }}>
            📝 Order of Service
          </h5>
          {plan.items && plan.items.length > 0 ? (
            <table width="100%" cellpadding="0" cellspacing="0" border={0} style={{ borderCollapse: 'collapse' }}>
              {plan.items.map((item, idx) => {
                const isSong = item.type === 'song';
                const isHeader = item.type === 'header';
                
                if (isHeader) {
                  return (
                    <tr key={idx}>
                      <td style={{ padding: '12px 0 6px 0' }}>
                        <span style={{ fontSize: 11, fontWeight: 900, color: '#475569', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                          {item.title}
                        </span>
                        {item.description && (
                          <div 
                            style={{ fontSize: 9, color: '#94a3b8', marginTop: 2, fontWeight: 600 }}
                            dangerouslySetInnerHTML={{ __html: sanitizeHtml(item.description) }}
                          />
                        )}
                      </td>
                    </tr>
                  );
                }

                return (
                  <tr key={idx}>
                    <td style={{ padding: '6px 0' }}>
                      <div style={{ 
                        padding: '10px 12px', 
                        borderRadius: 8, 
                        border: isSong ? '1px solid #e0e7ff' : '1px solid #f1f5f9',
                        backgroundColor: isSong ? '#f8faff' : '#fafafa' 
                      }}>
                        <table width="100%" cellpadding="0" cellspacing="0" border={0}>
                          <tr>
                            <td>
                              <div style={{ display: 'inline-block', fontSize: 8, fontWeight: 800, color: '#94a3b8', textTransform: 'uppercase', marginRight: 6 }}>
                                Item {idx + 1}
                              </div>
                              <div style={{ 
                                display: 'inline-block',
                                fontSize: 8, 
                                fontWeight: 900, 
                                textTransform: 'uppercase', 
                                padding: '1px 4px', 
                                borderRadius: 3,
                                backgroundColor: isSong ? '#e0e7ff' : '#e2e8f0',
                                color: isSong ? '#4338ca' : '#475569'
                              }}>
                                {item.type}
                              </div>
                              <div style={{ fontSize: 12, fontWeight: 700, color: '#1e293b', marginTop: 4 }}>{item.title}</div>
                              {isSong && item.author && (
                                <div style={{ fontSize: 9, color: '#6366f1', fontWeight: 600, marginTop: 2 }}>by {item.author}</div>
                              )}
                              {item.description && (
                                <div 
                                  style={{ fontSize: 10, color: '#64748b', marginTop: 6, paddingLeft: 6, borderLeft: '2px solid #cbd5e1', lineHeight: 1.4 }}
                                  dangerouslySetInnerHTML={{ __html: sanitizeHtml(item.description) }}
                                />
                              )}
                            </td>
                          </tr>
                        </table>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </table>
          ) : (
            <div style={{ fontSize: 11, color: '#94a3b8', fontStyle: 'italic' }}>No order of service items synced.</div>
          )}
        </div>

        {/* 2. SCHEDULED ROSTER */}
        <div style={{ marginBottom: 20 }}>
          <h5 style={{ fontSize: 11, fontWeight: 900, textTransform: 'uppercase', color: '#64748b', letterSpacing: '0.5px', margin: '0 0 10px 0', borderBottom: '2px solid #f1f5f9', paddingBottom: 4 }}>
            👥 Scheduled Roster
          </h5>
          {plan.teamMembers && plan.teamMembers.length > 0 ? (
            (() => {
              const teamsMap = Object.groupBy(
                plan.teamMembers,
                m => m.teamName || 'Other Staff'
              ) as Record<string, typeof plan.teamMembers>;

              return (
                <table width="100%" cellpadding="0" cellspacing="0" border={0} style={{ borderCollapse: 'collapse' }}>
                  {Object.entries(teamsMap).map(([teamName, members]) => (
                    <tr key={teamName}>
                      <td style={{ padding: '8px 0' }}>
                        <div style={{ fontSize: 10, fontWeight: 800, color: '#94a3b8', textTransform: 'uppercase', marginBottom: 6 }}>
                          📁 {teamName}
                        </div>
                        <table width="100%" cellpadding="0" cellspacing="0" border={0}>
                          {members.map((m, idx) => {
                            const status = m.status || 'Pending';
                            const isConfirmed = status === 'Confirmed' || status === 'C';
                            const isDeclined = status === 'Declined' || status === 'D';
                            const statusColor = isConfirmed ? '#059669' : isDeclined ? '#dc2626' : '#d97706';
                            const statusBg = isConfirmed ? '#ecfdf5' : isDeclined ? '#fef2f2' : '#fffbeb';
                            const statusBorder = isConfirmed ? '#a7f3d0' : isDeclined ? '#fecaca' : '#fef3c7';
                            return (
                              <tr key={idx}>
                                <td style={{ padding: '3px 0' }}>
                                  <table width="100%" cellpadding="0" cellspacing="0" border={0} style={{ backgroundColor: '#f8fafc', border: '1px solid #f1f5f9', borderRadius: 8 }}>
                                    <tr>
                                      <td style={{ padding: '6px 10px', verticalAlign: 'middle' }}>
                                        <div style={{ fontSize: 11, fontWeight: 750, color: '#334155' }}>{m.name}</div>
                                        <div style={{ fontSize: 9, color: '#64748b', marginTop: 1 }}>{m.teamPositionName || 'Volunteer'}</div>
                                      </td>
                                      <td align="right" style={{ padding: '6px 10px', verticalAlign: 'middle' }}>
                                        <span style={{ 
                                          fontSize: 8, 
                                          fontWeight: 800, 
                                          color: statusColor, 
                                          textTransform: 'uppercase',
                                          border: `1px solid ${statusBorder}`,
                                          padding: '2px 6px',
                                          borderRadius: 4,
                                          backgroundColor: statusBg
                                        }}>
                                          {isConfirmed ? 'Confirmed' : isDeclined ? 'Declined' : 'Pending'}
                                        </span>
                                      </td>
                                    </tr>
                                  </table>
                                </td>
                              </tr>
                            );
                          })}
                        </table>
                      </td>
                    </tr>
                  ))}
                </table>
              );
            })()
          ) : (
            <div style={{ fontSize: 11, color: '#94a3b8', fontStyle: 'italic' }}>No roster members scheduled.</div>
          )}
        </div>

        {/* 3. OPEN POSITIONS */}
        <div>
          <h5 style={{ fontSize: 11, fontWeight: 900, textTransform: 'uppercase', color: '#64748b', letterSpacing: '0.5px', margin: '0 0 10px 0', borderBottom: '2px solid #f1f5f9', paddingBottom: 4 }}>
            ⚠️ Open Positions
          </h5>
          {plan.neededPositions && plan.neededPositions.length > 0 ? (
            <table width="100%" cellpadding="0" cellspacing="0" border={0} style={{ borderCollapse: 'collapse' }}>
              <tr>
                <td style={{ padding: '4px 0' }}>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: 8 }}>
                    {plan.neededPositions.map((np, idx) => (
                      <div key={idx} style={{ 
                        padding: '10px 12px', 
                        backgroundColor: '#fff5f5', 
                        border: '1px solid #fee2e2', 
                        borderRadius: 8,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'between'
                      }}>
                        <div style={{ flex: 1, minWidth: 0, textAlign: 'left' }}>
                          <div style={{ fontSize: 10, fontWeight: 800, color: '#991b1b' }}>{np.teamName}</div>
                          <div style={{ fontSize: 8, color: '#ef4444', fontWeight: 600, marginTop: 1 }}>Unfilled Slot</div>
                        </div>
                        <span style={{ fontSize: 9, fontWeight: 900, backgroundColor: '#fee2e2', color: '#991b1b', padding: '2px 6px', borderRadius: 4 }}>
                          {np.quantity} Needed
                        </span>
                      </div>
                    ))}
                  </div>
                </td>
              </tr>
            </table>
          ) : (
            <table width="100%" cellpadding="0" cellspacing="0" border={0}>
              <tr>
                <td>
                  <div style={{ padding: '10px 12px', borderRadius: 8, backgroundColor: '#f0fdf4', border: '1px solid #bbf7d0', color: '#15803d', fontSize: 10, fontWeight: 700 }}>
                    🎉 Fully Staffed! All positions confirmed.
                  </div>
                </td>
              </tr>
            </table>
          )}
        </div>
      </div>
    </div>
  );
};

// Rich card for PCO Registration / Group / Calendar event blocks
const PcoContentCard = ({ block, primaryColor }: { block: EmailBlock; primaryColor: string }) => {
  const c = block.content || {};
  const isEventLike = block.type === 'pco_event' || block.type === 'pco_registration';
  const Icon = block.type === 'pco_group' ? Users : (block.type === 'pco_registration' || block.type === 'pco_form') ? ClipboardList : block.type === 'pco_announcement' ? Megaphone : CalendarDays;
  const accent = primaryColor || '#4f46e5';
  const btnText = c.buttonText || (block.type === 'pco_group' ? 'Join Group' : (block.type === 'pco_registration' ? 'Register Now' : 'Learn More'));

  if (isEventLike) {
    const layout: PcoEventCardLayout = c.cardLayout || 'featured';
    const showImage = c.showImage !== false;
    const buttonStyle: PcoEventButtonStyle = c.buttonStyle || 'solid';
    const location = getEffectiveEventLocation(c, block.type);
    const showDirections = c.showDirections !== undefined ? Boolean(c.showDirections && location) : Boolean(location && block.type === 'pco_event');
    const badge = parseEventDateBadge(c.date, c.startsAt);
    const dateLine = [c.date, c.time].filter(Boolean).join(' · ');

    const btnBg = buttonStyle === 'tinted' ? hexToRgba(accent, 0.12) : accent;
    const btnColor = buttonStyle === 'tinted' ? accent : '#ffffff';
    const softTint = hexToRgba(accent, 0.09);
    const softBorder = hexToRgba(accent, 0.22);

    const directionsFooter = showDirections && location ? (
      <div
        style={{
          padding: '10px 18px',
          background: '#f8fafc',
          borderTop: '1px solid #f1f5f9',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          fontSize: 12,
        }}
      >
        <span style={{ color: '#64748b', display: 'inline-flex', alignItems: 'center', gap: 5, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          <MapPin size={13} style={{ flexShrink: 0, color: '#94a3b8' }} />
          {location}
        </span>
        <a
          href={buildDirectionsUrl(location)}
          target="_blank"
          rel="noopener noreferrer"
          style={{ color: accent, fontWeight: 600, textDecoration: 'none', flexShrink: 0 }}
        >
          Get directions ›
        </a>
      </div>
    ) : null;

    if (layout === 'date_badge') {
      return (
        <div style={{ border: '1px solid #e5e7eb', borderRadius: 16, overflow: 'hidden', background: '#ffffff', marginBottom: 4, boxShadow: '0 1px 3px rgba(15,23,42,0.04)' }}>
          <div style={{ padding: '18px', display: 'flex', alignItems: 'flex-start', gap: 16 }}>
            <div
              style={{
                width: 56,
                flexShrink: 0,
                borderRadius: 12,
                background: softTint,
                border: `1px solid ${softBorder}`,
                padding: '8px 4px',
                textAlign: 'center',
              }}
            >
              <div style={{ fontSize: 10, fontWeight: 800, letterSpacing: '0.08em', color: accent, textTransform: 'uppercase', lineHeight: 1.2 }}>
                {badge ? badge.month : 'EVENT'}
              </div>
              <div style={{ fontSize: 22, fontWeight: 900, color: '#0f172a', lineHeight: 1.15, marginTop: 2 }}>
                {badge ? badge.day : '•'}
              </div>
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 17, fontWeight: 800, color: '#0f172a', letterSpacing: '-0.015em', lineHeight: 1.25 }}>
                {c.name || 'Untitled Event'}
              </div>
              {(c.time || location) && (
                <div style={{ fontSize: 13, color: '#64748b', marginTop: 5, display: 'flex', flexWrap: 'wrap', gap: '4px 12px', alignItems: 'center' }}>
                  {c.time && (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <Clock size={12} style={{ color: '#94a3b8' }} /> {c.time}
                    </span>
                  )}
                  {location && (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <MapPin size={12} style={{ color: '#94a3b8' }} /> {location}
                    </span>
                  )}
                </div>
              )}
              {c.description && (
                <div
                  style={{ fontSize: 13.5, color: '#475569', lineHeight: 1.55, marginTop: 8 }}
                  dangerouslySetInnerHTML={{ __html: sanitizeHtml(c.description) }}
                />
              )}
              {c.url && (
                <a
                  href={c.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{
                    display: 'inline-block',
                    marginTop: 12,
                    padding: '9px 18px',
                    background: btnBg,
                    color: btnColor,
                    borderRadius: 10,
                    textDecoration: 'none',
                    fontSize: 13,
                    fontWeight: 700,
                  }}
                >
                  {btnText} ›
                </a>
              )}
            </div>
          </div>
          {directionsFooter}
        </div>
      );
    }

    if (layout === 'side_photo') {
      return (
        <div style={{ border: '1px solid #e5e7eb', borderRadius: 16, overflow: 'hidden', background: '#ffffff', marginBottom: 4, boxShadow: '0 1px 3px rgba(15,23,42,0.04)' }}>
          <div style={{ padding: '18px', display: 'flex', alignItems: 'flex-start', gap: 16 }}>
            {showImage && (
              c.imageUrl ? (
                <img
                  src={c.imageUrl}
                  alt={c.name}
                  style={{ width: 120, height: 120, objectFit: 'cover', borderRadius: 12, flexShrink: 0, display: 'block', background: '#f1f5f9' }}
                  onError={e => { (e.target as HTMLImageElement).style.display = 'none'; }}
                />
              ) : (
                <div style={{ width: 120, height: 120, borderRadius: 12, flexShrink: 0, background: softTint, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <Icon size={28} color={accent} />
                </div>
              )
            )}
            <div style={{ flex: 1, minWidth: 0 }}>
              {dateLine && (
                <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.05em', textTransform: 'uppercase', color: accent }}>
                  {dateLine}
                </div>
              )}
              <div style={{ fontSize: 17, fontWeight: 800, color: '#0f172a', letterSpacing: '-0.015em', lineHeight: 1.25, marginTop: dateLine ? 3 : 0 }}>
                {c.name || 'Untitled Event'}
              </div>
              {location && (
                <div style={{ fontSize: 12.5, color: '#64748b', marginTop: 4, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <MapPin size={12} style={{ color: '#94a3b8' }} /> {location}
                </div>
              )}
              {c.description && (
                <div
                  style={{ fontSize: 13.5, color: '#475569', lineHeight: 1.5, marginTop: 6 }}
                  dangerouslySetInnerHTML={{ __html: sanitizeHtml(c.description) }}
                />
              )}
              {c.url && (
                <a
                  href={c.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{
                    display: 'inline-block',
                    marginTop: 12,
                    padding: '9px 18px',
                    background: btnBg,
                    color: btnColor,
                    borderRadius: 10,
                    textDecoration: 'none',
                    fontSize: 13,
                    fontWeight: 700,
                  }}
                >
                  {btnText} ›
                </a>
              )}
            </div>
          </div>
          {directionsFooter}
        </div>
      );
    }

    if (layout === 'compact') {
      return (
        <div style={{ border: '1px solid #e5e7eb', borderRadius: 14, overflow: 'hidden', background: '#ffffff', marginBottom: 4, boxShadow: '0 1px 2px rgba(15,23,42,0.03)' }}>
          <div style={{ padding: '14px 18px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 14 }}>
            <div style={{ minWidth: 0 }}>
              {dateLine && (
                <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.05em', textTransform: 'uppercase', color: accent }}>
                  {dateLine}
                </div>
              )}
              <div style={{ fontSize: 15.5, fontWeight: 700, color: '#0f172a', marginTop: 2 }}>
                {c.name || 'Untitled Event'}
              </div>
              {location && (
                <div style={{ fontSize: 12.5, color: '#64748b', marginTop: 2 }}>
                  {location}
                </div>
              )}
            </div>
            {c.url && (
              <a
                href={c.url}
                target="_blank"
                rel="noopener noreferrer"
                style={{
                  flexShrink: 0,
                  display: 'inline-block',
                  padding: '8px 16px',
                  background: btnBg,
                  color: btnColor,
                  borderRadius: 999,
                  textDecoration: 'none',
                  fontSize: 12.5,
                  fontWeight: 700,
                }}
              >
                {btnText} ›
              </a>
            )}
          </div>
          {directionsFooter}
        </div>
      );
    }

    // Default: 'featured' (Butter-inspired modern card)
    return (
      <div style={{ border: '1px solid #e5e7eb', borderRadius: 16, overflow: 'hidden', background: '#ffffff', marginBottom: 4, boxShadow: '0 1px 3px rgba(15,23,42,0.04)' }}>
        {showImage && (
          c.imageUrl ? (
            <img
              src={c.imageUrl}
              alt={c.name}
              style={{ width: '100%', height: 'auto', display: 'block' }}
              onError={e => { (e.target as HTMLImageElement).style.display = 'none'; }}
            />
          ) : (
            <div style={{ background: softTint, height: 84, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Icon size={30} color={accent} />
            </div>
          )
        )}
        <div style={{ padding: '20px 20px 18px' }}>
          {dateLine && (
            <div style={{ marginBottom: 8 }}>
              <span style={{ display: 'inline-block', fontSize: 11, fontWeight: 700, letterSpacing: '0.05em', textTransform: 'uppercase', color: accent, background: softTint, padding: '4px 10px', borderRadius: 999 }}>
                {dateLine}
              </span>
            </div>
          )}
          <div style={{ fontSize: 19, fontWeight: 800, color: '#0f172a', letterSpacing: '-0.02em', lineHeight: 1.25 }}>
            {c.name || 'Untitled Event'}
          </div>
          {location && (
            <div style={{ fontSize: 13, color: '#64748b', marginTop: 6, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <MapPin size={13} style={{ color: '#94a3b8' }} /> {location}
            </div>
          )}
          {c.description && (
            <div
              style={{ fontSize: 14, color: '#475569', lineHeight: 1.6, marginTop: 10 }}
              dangerouslySetInnerHTML={{ __html: sanitizeHtml(c.description) }}
            />
          )}
          {c.url && (
            <a
              href={c.url}
              target="_blank"
              rel="noopener noreferrer"
              style={{
                display: 'block',
                textAlign: 'center',
                marginTop: 16,
                padding: '11px 20px',
                background: btnBg,
                color: btnColor,
                borderRadius: 12,
                textDecoration: 'none',
                fontSize: 14,
                fontWeight: 700,
              }}
            >
              {btnText}
            </a>
          )}
        </div>
        {directionsFooter}
      </div>
    );
  }

  return (
    <div style={{ border: '1px solid #e2e8f0', borderRadius: 12, overflow: 'hidden', background: '#fff', marginBottom: 4 }}>
      {c.imageUrl ? (
        <img
          src={c.imageUrl}
          alt={c.name}
          style={{ width: '100%', height: 'auto', display: 'block' }}
          onError={e => { (e.target as HTMLImageElement).style.display = 'none'; }}
        />
      ) : (
        <div style={{ background: 'linear-gradient(135deg,#e0e7ff,#c7d2fe)', height: 80, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <Icon size={32} color="#818cf8" />
        </div>
      )}
      <div style={{ padding: '12px 16px' }}>
        {c.date && <div style={{ fontSize: 12, color: accent, fontWeight: 600, marginBottom: 4 }}>{c.date}</div>}
        <div style={{ fontSize: 16, fontWeight: 700, color: '#1e293b', marginBottom: 4 }}>{c.name}</div>
        {c.description && (
          <div
            style={{ fontSize: 13, color: '#64748b', lineHeight: 1.5, marginBottom: 8 }}
            dangerouslySetInnerHTML={{ __html: sanitizeHtml(c.description) }}
          />
        )}
        {c.meta && <div style={{ fontSize: 11, color: '#94a3b8' }}>{stripHtmlTags(c.meta)}</div>}
        {c.url && (
          <a href={c.url} target="_blank" rel="noopener noreferrer" style={{ display: 'inline-block', marginTop: 10, padding: '8px 18px', background: accent, color: '#fff', borderRadius: 8, textDecoration: 'none', fontSize: 13, fontWeight: 600 }}>{btnText}</a>
        )}
      </div>
    </div>
  );
};

// Rich card for PCO Pledge Campaign widget
const PledgeCampaignCard = ({ block, primaryColor }: { block: EmailBlock; primaryColor?: string }) => {
  const c = block.content || {};
  const goal = (c.goalCents || 0) / 100;
  const received = (c.totalReceivedCents || 0) / 100;
  const pledged = (c.totalPledgedCents || 0) / 100;
  const receivedPct = goal > 0 ? Math.min(100, Math.round((received / goal) * 100)) : 0;
  const pledgedPct = goal > 0 ? Math.min(100, Math.round((pledged / goal) * 100)) : 0;

  return (
    <div style={{ border: '1px solid #e2e8f0', borderRadius: 14, overflow: 'hidden', background: '#fff', marginBottom: 12, boxShadow: '0 2px 8px rgba(0,0,0,0.04)' }}>
      {c.imageUrl ? (
        <img
          src={c.imageUrl}
          alt={c.name || 'Campaign'}
          style={{ width: '100%', height: 'auto', display: 'block' }}
          onError={e => { (e.target as HTMLImageElement).style.display = 'none'; }}
        />
      ) : (
        <div style={{ background: 'linear-gradient(135deg, #0f172a, #1e1b4b)', padding: '20px 16px', textAlign: 'center', color: '#fff' }}>
          <div style={{ fontSize: 10, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '1px', color: '#a5b4fc' }}>Pledge Campaign</div>
          <div style={{ fontSize: 18, fontWeight: 900, marginTop: 4 }}>{c.headline || c.name || 'Campaign'}</div>
        </div>
      )}
      <div style={{ padding: '16px' }}>
        {c.imageUrl && (
          <div style={{ fontSize: 17, fontWeight: 800, color: '#0f172a', marginBottom: 4 }}>{c.headline || c.name || 'Campaign'}</div>
        )}
        {c.description && (
          <div
            style={{ fontSize: 13, color: '#475569', lineHeight: 1.5, marginBottom: 12 }}
            dangerouslySetInnerHTML={{ __html: sanitizeHtml(c.description) }}
          />
        )}

        {/* Progress Bar Header */}
        <table width="100%" cellPadding={0} cellSpacing={0} style={{ marginBottom: 6 }}>
          <tbody>
            <tr>
              <td align="left">
                <span style={{ fontSize: 11, fontWeight: 800, color: '#059669', textTransform: 'uppercase' }}>
                  ${Math.round(received).toLocaleString()} ({receivedPct}% Given)
                </span>
              </td>
              <td align="right">
                <span style={{ fontSize: 11, fontWeight: 800, color: '#64748b', textTransform: 'uppercase' }}>
                  Goal: ${Math.round(goal).toLocaleString()}
                </span>
              </td>
            </tr>
          </tbody>
        </table>

        {/* Dual-Track Progress Bar */}
        <div style={{ height: 12, borderRadius: 999, background: '#f1f5f9', overflow: 'hidden', display: 'flex', marginBottom: 12 }}>
          <div style={{ width: `${receivedPct}%`, background: '#10b981', height: '100%' }} />
          <div style={{ width: `${pledgedPct}%`, background: '#6366f1', height: '100%', opacity: 0.8 }} />
        </div>

        {/* Metric Boxes */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, background: '#f8fafc', padding: '10px 8px', borderRadius: 10, border: '1px solid #f1f5f9', textAlign: 'center', marginBottom: 14 }}>
          <div>
            <div style={{ fontSize: 9, fontWeight: 800, color: '#64748b', textTransform: 'uppercase' }}>Given</div>
            <div style={{ fontSize: 13, fontWeight: 900, color: '#059669', marginTop: 1 }}>${Math.round(received).toLocaleString()}</div>
          </div>
          <div>
            <div style={{ fontSize: 9, fontWeight: 800, color: '#64748b', textTransform: 'uppercase' }}>Pledged</div>
            <div style={{ fontSize: 13, fontWeight: 900, color: '#4f46e5', marginTop: 1 }}>${Math.round(pledged).toLocaleString()}</div>
          </div>
          <div>
            <div style={{ fontSize: 9, fontWeight: 800, color: '#64748b', textTransform: 'uppercase' }}>Goal</div>
            <div style={{ fontSize: 13, fontWeight: 900, color: '#0f172a', marginTop: 1 }}>${Math.round(goal).toLocaleString()}</div>
          </div>
        </div>

        {/* Action Buttons */}
        <div style={{ display: 'flex', gap: 8 }}>
          <a
            href={c.url || c.churchCenterUrl || '#'}
            target="_blank"
            rel="noopener noreferrer"
            style={{ flex: 1, padding: '10px 14px', background: primaryColor || '#4f46e5', color: '#fff', borderRadius: 8, textDecoration: 'none', fontSize: 13, fontWeight: 700, textAlign: 'center', display: 'block' }}
          >
            ❤️ {c.pledgeButtonText || 'Pledge Now'}
          </a>
          <a
            href={c.churchCenterUrl || c.url || '#'}
            target="_blank"
            rel="noopener noreferrer"
            style={{ flex: 1, padding: '10px 14px', background: '#0f172a', color: '#fff', borderRadius: 8, textDecoration: 'none', fontSize: 13, fontWeight: 700, textAlign: 'center', display: 'block' }}
          >
            💰 {c.givingButtonText || 'Give Online'}
          </a>
        </div>
      </div>
    </div>
  );
};


// ─── Social icon SVG paths ────────────────────────────────────────────────────

const SOCIAL_LINKS: { key: keyof TemplateSettings; label: string; color: string; path: string }[] = [
  {
    key: 'facebookUrl', label: 'Facebook', color: '#1877F2',
    path: 'M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z',
  },
  {
    key: 'youtubeUrl', label: 'YouTube', color: '#FF0000',
    path: 'M22.54 6.42a2.78 2.78 0 0 0-1.95-1.96C18.88 4 12 4 12 4s-6.88 0-8.59.46A2.78 2.78 0 0 0 1.46 6.42 29 29 0 0 0 1 12a29 29 0 0 0 .46 5.58 2.78 2.78 0 0 0 1.95 1.96C5.12 20 12 20 12 20s6.88 0 8.59-.46a2.78 2.78 0 0 0 1.96-1.96A29 29 0 0 0 23 12a29 29 0 0 0-.46-5.58z',
  },
  {
    key: 'instagramUrl', label: 'Instagram', color: '#E1306C',
    path: 'M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zM12 0C8.741 0 8.333.014 7.053.072 2.695.272.273 2.69.073 7.052.014 8.333 0 8.741 0 12c0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98C8.333 23.986 8.741 24 12 24c3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98C15.668.014 15.259 0 12 0zm0 5.838a6.162 6.162 0 1 0 0 12.324 6.162 6.162 0 0 0 0-12.324zM12 16a4 4 0 1 1 0-8 4 4 0 0 1 0 8zm6.406-11.845a1.44 1.44 0 1 0 0 2.881 1.44 1.44 0 0 0 0-2.881z',
  },
  {
    key: 'twitterUrl', label: 'X / Twitter', color: '#000000',
    path: 'M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z',
  },
];

// ─── Collapsible Section Preview Component ─────────────────────────────────────

const InteractiveCollapsibleSection: React.FC<{
  block: EmailBlock;
  settings: TemplateSettings;
}> = ({ block, settings }) => {
  const c = block.content || {};
  const [isExpanded, setIsExpanded] = useState<boolean>(!!c.defaultExpanded);

  useEffect(() => {
    setIsExpanded(!!c.defaultExpanded);
  }, [c.defaultExpanded]);

  const innerBlocks: EmailBlock[] = c.blocks || [];
  const title = c.title || 'Groups';
  const subtitle = c.subtitle;
  const primaryColor = settings.primaryColor || '#4f46e5';

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-800 shadow-sm overflow-hidden my-3 transition-all text-left">
      <button
        type="button"
        onClick={() => setIsExpanded(p => !p)}
        className="w-full flex items-center justify-between p-4 text-left hover:bg-slate-50 dark:hover:bg-slate-700/40 transition-colors"
        aria-expanded={isExpanded}
      >
        <div className="flex items-center gap-3 min-w-0 pr-2">
          <div
            className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 text-white font-bold shadow-sm"
            style={{ backgroundColor: primaryColor }}
          >
            <Folder size={18} />
          </div>
          <div className="min-w-0">
            <div className="text-base font-bold text-slate-900 dark:text-white truncate">
              {title}
            </div>
            {subtitle && (
              <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                {subtitle}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300">
            {innerBlocks.length} {innerBlocks.length === 1 ? 'item' : 'items'}
          </span>
          <div
            className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-transform duration-200"
            style={{ transform: isExpanded ? 'rotate(180deg)' : 'rotate(0deg)' }}
          >
            <ChevronDown size={18} />
          </div>
        </div>
      </button>

      {isExpanded && (
        <div className="p-4 border-t border-slate-100 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-900/30 space-y-4 animate-in fade-in duration-200">
          {innerBlocks.length === 0 ? (
            <div className="text-center py-6 text-slate-400 text-xs italic">
              No items in this section.
            </div>
          ) : (
            innerBlocks.map((subBlock) => (
              <div key={subBlock.id} className="w-full">
                <RenderPreviewBlock block={subBlock} settings={settings} />
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
};

// ─── Single Block Preview Renderer ───────────────────────────────────────────

const RenderPreviewBlock: React.FC<{ block: EmailBlock; settings: TemplateSettings }> = ({ block, settings }) => {
  if (block.type === 'text') {
    return (
      <div
        className="ep-prose"
        style={{ fontSize: 15, lineHeight: 1.65, color: settings.textColor || '#1f2937' }}
        dangerouslySetInnerHTML={{ __html: sanitizeHtml(resolveMergeTags(block.content?.text || '')) }}
      />
    );
  }
  if (block.type === 'header') {
    return (
      <div
        className="ep-prose"
        style={{ color: settings.primaryColor || '#4f46e5' }}
        dangerouslySetInnerHTML={{ __html: sanitizeHtml(resolveMergeTags(block.content?.text || '')) }}
      />
    );
  }
  if (block.type === 'image') {
    return block.content?.link ? (
      <a href={block.content.link} target="_blank" rel="noopener noreferrer" style={{ display: 'block' }}>
        <img src={block.content.src} alt={block.content.alt || ''} className="max-w-full rounded-lg" style={{ display: 'block' }} />
      </a>
    ) : (
      <img src={block.content?.src} alt={block.content?.alt || ''} className="max-w-full rounded-lg" />
    );
  }
  if (block.type === 'video') {
    const src: string = block.content?.src || '';
    const ytId = extractYouTubeId(src);
    if (ytId) {
      return (
        <div className="rounded-xl overflow-hidden" style={{ position: 'relative' }}>
          <YouTubeThumbnail url={src} videoId={ytId} />
          <p style={{ fontSize: 11, color: '#9ca3af', marginTop: 6, fontFamily: 'sans-serif' }}>
            ℹ️ Email recipients will see this thumbnail — clicking opens YouTube.
          </p>
        </div>
      );
    }
    return (
      <div className="rounded-xl overflow-hidden">
        <video src={src} controls className="w-full" />
      </div>
    );
  }
  if (block.type === 'divider') {
    return <hr className="border-t-2 border-slate-200 dark:border-slate-600 my-4" />;
  }
  if (block.type === 'file') {
    return (
      <div className="p-3 bg-slate-50 dark:bg-slate-700/50 rounded-xl border border-slate-200 dark:border-slate-600 flex items-center justify-between gap-3">
        <span className="text-sm font-semibold text-slate-700 dark:text-slate-200 truncate">{block.content?.name || 'Download File'}</span>
        <a href={block.content?.url || '#'} target="_blank" rel="noopener noreferrer" className="px-3 py-1.5 bg-indigo-600 text-white rounded-lg text-xs font-bold hover:bg-indigo-700">
          Download
        </a>
      </div>
    );
  }
  if (block.type === 'collapsible_section') {
    return <InteractiveCollapsibleSection block={block} settings={settings} />;
  }
  if (CHURCH_SECTION_BLOCK_TYPES.has(block.type)) {
    return <ChurchSectionPreview type={block.type} content={block.content} settings={settings} />;
  }
  if (block.type === 'pco_registration' || block.type === 'pco_group' || block.type === 'pco_event' || block.type === 'pco_announcement') {
    return <PcoContentCard block={block} primaryColor={settings.primaryColor} />;
  }
  if (block.type === 'pco_form') {
    if (block.content?.displayMode === 'link') {
      return <PcoContentCard block={block} primaryColor={settings.primaryColor} />;
    }
    return (
      <>
        <div className="block md:hidden">
          <PcoContentCard block={block} primaryColor={settings.primaryColor} />
        </div>
        <div className="hidden md:block" style={{ borderRadius: 12, overflow: 'hidden', marginBottom: 4, background: '#f8fafc', border: '1px solid #e2e8f0' }}>
          {block.content?.url ? (
            <iframe
              src={block.content.url + (block.content.url.includes('?') ? '&modal=true' : '?modal=true')}
              style={{ width: '100%', height: 750, border: 'none' }}
              title="Planning Center Form"
              sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-top-navigation-by-user-activation"
            />
          ) : (
            <div style={{ padding: '40px 20px', textAlign: 'center', color: '#64748b' }}>
              Please select a form in the builder.
            </div>
          )}
        </div>
      </>
    );
  }
  if (block.type === 'pco_giving_form') {
    return (
      <>
        <div className="block md:hidden mb-4">
          <a href={block.content?.url || '#'} target="_blank" rel="noopener noreferrer" style={{ display: 'block', textDecoration: 'none' }}>
            <div style={{ border: '1px solid #e2e8f0', borderRadius: 12, overflow: 'hidden', background: '#fff', padding: '16px', textAlign: 'center' }}>
              <div style={{ marginBottom: 12 }}>
                <span style={{ fontSize: 32 }}>💝</span>
              </div>
              <div style={{ fontSize: 16, fontWeight: 700, color: '#1e293b', marginBottom: 8 }}>Give Online</div>
              <div style={{ display: 'inline-block', padding: '10px 24px', background: settings.primaryColor || '#4f46e5', color: '#fff', borderRadius: 8, fontSize: 14, fontWeight: 600 }}>
                {block.content?.text || 'Give Now'}
              </div>
            </div>
          </a>
        </div>
        <div className="hidden md:block" style={{ borderRadius: 12, overflow: 'hidden', marginBottom: 4, background: '#f8fafc', border: '1px solid #e2e8f0' }}>
          {block.content?.url ? (
            <iframe
              src={block.content.url + (block.content.url.includes('?') ? '&modal=true' : '?modal=true')}
              style={{ width: '100%', height: 750, border: 'none' }}
              title="Giving Form"
              sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-top-navigation-by-user-activation"
            />
          ) : (
            <div style={{ padding: '40px 20px', textAlign: 'center', color: '#64748b' }}>
              Please configure the Giving URL in the builder.
            </div>
          )}
        </div>
      </>
    );
  }
  if (block.type === 'pco_service_plan') {
    return <PcoServicePlanCard block={block} primaryColor={settings.primaryColor} textColor={settings.textColor} />;
  }
  if (block.type === 'pco_pledge_campaign') {
    return <PledgeCampaignCard block={block} primaryColor={settings.primaryColor} />;
  }
  if (block.type === 'pco_groups_widget') {
    return (
      <div className="p-4 bg-white border rounded-lg">
        <div
          data-pcoplus-widget="groups" data-church-center-url="vbcrowlett"
          data-caption-join="Request to join" data-caption-more-information="Learn more"
          data-caption-close="Close" data-pcoplus-key="oVRle6Z"
          data-show-filters="true" data-hide-location="true" data-use-modals="true"
          data-corner-radius="4" data-image-shape="cinematic"
          data-brand-color="#FF7461" data-button-color="#4EA0CF"
          data-modal-color="#FFFFFF" data-text-color="#333333"
          style={{ textAlign: 'center', color: 'rgba(90, 90, 90, 0.5)' }}>
          Events Loading
        </div>
      </div>
    );
  }
  if (block.type === 'pco_registrations_widget') {
    return (
      <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg text-center space-y-1">
        <div className="text-xs font-semibold text-slate-700">PCO Registrations Widget</div>
        <div className="text-xs text-slate-500">Live third-party widget scripts are disabled in preview for security.</div>
      </div>
    );
  }
  if (block.type === 'html') {
    return <div dangerouslySetInnerHTML={{ __html: sanitizeHtml(block.content?.html || '') }} />;
  }
  if (block.type === 'columns') {
    const layout: ColumnLayout = block.content?.layout || '2';
    const cells: { id: string; blocks: { id: string; type: string; content: any }[] }[] = block.content?.cells || [];
    const widths = columnWidths(layout);
    return (
      <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
        {cells.map((cell, idx) => (
          <div key={cell.id} style={{ flex: `0 0 calc(${widths[idx] ?? '50%'} - 6px)`, minWidth: 0 }}>
            {cell.blocks.length === 0 ? (
              <div style={{ border: '1px dashed #e2e8f0', borderRadius: 8, height: 48, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#94a3b8', fontSize: 12 }}>
                Empty column
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {cell.blocks.map(b => (
                  <MiniBlockPreview key={b.id} b={b} primaryColor={settings.primaryColor} />
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
    );
  }
  if (block.type === 'button') {
    const bc = block.content || {};
    const bg = bc.color || settings.primaryColor || '#6366f1';
    const tc = bc.textColor || '#ffffff';
    const rad = bc.borderRadius === 'pill' ? 999 : bc.borderRadius === 'square' ? 4 : 8;
    const pad = bc.size === 'small' ? '6px 16px' : bc.size === 'large' ? '14px 36px' : '10px 24px';
    const fs = bc.size === 'small' ? 13 : bc.size === 'large' ? 17 : 15;
    const alignStyle: React.CSSProperties = { display: 'flex', justifyContent: bc.align === 'left' ? 'flex-start' : bc.align === 'right' ? 'flex-end' : 'center', margin: '4px 0' };
    return (
      <div style={alignStyle}>
        <a href={bc.url || '#'} style={{ background: bg, color: tc, borderRadius: rad, padding: pad, fontSize: fs, fontWeight: 700, display: 'inline-block', textDecoration: 'none' }}>
          {bc.text || 'Click Here'}
        </a>
      </div>
    );
  }
  if (block.type === 'pastoral_care_chart') {
    const area = block.content?.area || 'Visits';
    const data = block.content?.data || {};
    const period = data.period || 'Last 30 Days';
    const count1Text = area.toLowerCase().includes('prayer') ? 'Recent Requests' : 'Recent Visits / Care';
    const count2Text = area.toLowerCase().includes('prayer') ? 'Answered' : 'Active / Total';
    const val1 = data.recentCount !== undefined ? data.recentCount : '—';
    const val2 = area.toLowerCase().includes('prayer') ? (data.answeredCount !== undefined ? data.answeredCount : '—') : (data.totalCount !== undefined ? data.totalCount : '—');
    return (
      <div className="rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden bg-white dark:bg-slate-800 shadow-sm text-left my-2">
        <div className="bg-gradient-to-r from-indigo-600 to-indigo-500 px-4 py-2.5 flex justify-between items-center text-white">
          <span className="text-[11px] font-bold tracking-wider uppercase">Pastoral Care: {area}</span>
          <span className="text-[10px] text-indigo-100">{period}</span>
        </div>
        <div className="grid grid-cols-2 divide-x divide-slate-100 dark:divide-slate-700 p-4">
          <div className="pr-4">
            <div className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">{count1Text}</div>
            <div className="text-2xl font-black text-slate-800 dark:text-slate-100 mt-1">{val1}</div>
          </div>
          <div className="pl-4">
            <div className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">{count2Text}</div>
            <div className="text-2xl font-black text-slate-800 dark:text-slate-100 mt-1">{val2}</div>
          </div>
        </div>
      </div>
    );
  }
  if (block.type === 'data_chart') {
    return (
      <AnalyticsWidgetBlock
        widgetId={block.content?.widgetId as AnalyticsWidgetId}
        label={block.content?.label || 'Analytics'}
        data={block.content?.data || {}}
      />
    );
  }
  return null;
};

// ─── Main Preview Component ───────────────────────────────────────────────────

export const EmailPreview: React.FC<Props> = ({
  blocks = [],
  settings,
  churchLogoUrl,
  churchName,
  contentType = 'blocks',
  content,
  showViewportToggle = false,
  subject,
  previewText,
  fromName,
}) => {
  const [viewport, setViewport] = useState<'desktop' | 'mobile'>('desktop');

  useEffect(() => {
    ensureProseStyles();
  }, []);

  const activeSocial = settings.showSocialLinks
    ? SOCIAL_LINKS.filter(s => (settings as any)[s.key]?.trim())
    : [];

  // Effective logo & church name
  const effectiveLogo = settings.logoUrl || churchLogoUrl;
  const showLogo = settings.showLogo !== false && !!effectiveLogo;
  const effectiveChurchName = settings.churchName || churchName || '';
  const cardStyle = settings.cardStyle || 'flat';
  const headerStyle = settings.headerStyle || 'centered';
  const canvasColor = settings.canvasColor || '#f4f4f5';
  const primaryColor = settings.primaryColor || '#4f46e5';

  const renderHeader = () => {
    if (headerStyle === 'minimal') {
      if (!showLogo && !effectiveChurchName) return null;
      return (
        <header
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            padding: cardStyle === 'cards' ? '4px 4px 16px' : '0 0 18px',
            marginBottom: cardStyle === 'cards' ? 4 : 20,
            borderBottom: cardStyle === 'cards' ? 'none' : '1px solid #e5e7eb',
          }}
        >
          {showLogo && (
            <img
              src={effectiveLogo}
              alt={effectiveChurchName || 'Church logo'}
              style={{ width: 32, height: 32, borderRadius: 999, objectFit: 'cover', display: 'block', border: '1px solid rgba(15,23,42,0.08)' }}
              onError={e => { (e.target as HTMLImageElement).style.display = 'none'; }}
            />
          )}
          {effectiveChurchName && (
            <span style={{ fontSize: 15, fontWeight: 700, color: '#0f172a', letterSpacing: '-0.01em' }}>
              {effectiveChurchName}
            </span>
          )}
        </header>
      );
    }

    if (headerStyle === 'banner') {
      if (!showLogo && !effectiveChurchName) return null;
      return (
        <header
          style={{
            background: primaryColor,
            color: '#ffffff',
            borderRadius: cardStyle === 'cards' ? 16 : 12,
            padding: '20px 24px',
            marginBottom: cardStyle === 'cards' ? 16 : 24,
            textAlign: 'center',
          }}
        >
          {showLogo && (
            <div style={{ display: 'flex', justifyContent: 'center', marginBottom: effectiveChurchName ? 10 : 0 }}>
              <img
                src={effectiveLogo}
                alt={effectiveChurchName || 'Church logo'}
                style={{ maxHeight: 48, maxWidth: 200, objectFit: 'contain', display: 'block' }}
                onError={e => { (e.target as HTMLImageElement).style.display = 'none'; }}
              />
            </div>
          )}
          {effectiveChurchName && (
            <div style={{ fontSize: 18, fontWeight: 800, letterSpacing: '-0.015em' }}>
              {effectiveChurchName}
            </div>
          )}
        </header>
      );
    }

    // Default: 'centered'
    if (!showLogo) return null;
    return (
      <header
        style={{
          marginBottom: cardStyle === 'cards' ? 16 : 24,
          paddingBottom: cardStyle === 'cards' ? 8 : 16,
          borderBottom: cardStyle === 'cards' ? 'none' : '1px solid #e2e8f0',
          textAlign: 'center',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'center' }}>
          <img
            src={effectiveLogo}
            alt="Church logo"
            style={{ maxHeight: 60, maxWidth: 240, objectFit: 'contain', display: 'block' }}
            onError={e => { (e.target as HTMLImageElement).style.display = 'none'; }}
          />
        </div>
      </header>
    );
  };

  const renderBody = () => {
    if (contentType === 'html') {
      const inner = <div className="ep-prose" dangerouslySetInnerHTML={{ __html: sanitizeHtml(resolveMergeTags(content || '')) }} />;
      return cardStyle === 'cards' ? (
        <div style={{ background: settings.backgroundColor || '#ffffff', borderRadius: 16, padding: '22px 24px', border: '1px solid #e5e7eb', boxShadow: '0 1px 3px rgba(15,23,42,0.04)' }}>
          {inner}
        </div>
      ) : inner;
    }
    if (contentType === 'text') {
      const inner = <div style={{ whiteSpace: 'pre-wrap', fontSize: 15, lineHeight: 1.65 }}>{resolveMergeTags(content || '')}</div>;
      return cardStyle === 'cards' ? (
        <div style={{ background: settings.backgroundColor || '#ffffff', borderRadius: 16, padding: '22px 24px', border: '1px solid #e5e7eb', boxShadow: '0 1px 3px rgba(15,23,42,0.04)' }}>
          {inner}
        </div>
      ) : inner;
    }

    if (cardStyle === 'cards') {
      return (
        <div className="space-y-3.5">
          {blocks.map(block => {
            if (SELF_CARD_BLOCK_TYPES.has(block.type)) {
              return (
                <div key={block.id}>
                  <RenderPreviewBlock block={block} settings={settings} />
                </div>
              );
            }
            if (block.type === 'divider') {
              return (
                <div key={block.id} style={{ padding: '4px 0' }}>
                  <RenderPreviewBlock block={block} settings={settings} />
                </div>
              );
            }
            return (
              <div
                key={block.id}
                style={{
                  background: settings.backgroundColor || '#ffffff',
                  borderRadius: 16,
                  padding: block.type === 'image' ? 12 : '20px 22px',
                  border: '1px solid #e5e7eb',
                  boxShadow: '0 1px 3px rgba(15,23,42,0.04)',
                }}
              >
                <RenderPreviewBlock block={block} settings={settings} />
              </div>
            );
          })}
        </div>
      );
    }

    return (
      <div className="space-y-4">
        {blocks.map(block => (
          <div key={block.id}>
            <RenderPreviewBlock block={block} settings={settings} />
          </div>
        ))}
      </div>
    );
  };

  const emailCanvas = (
    <div
      className={cardStyle === 'cards' ? 'p-5 sm:p-6 rounded-2xl shadow-lg min-h-[520px]' : 'p-6 rounded-2xl shadow-lg min-h-[520px]'}
      style={{
        backgroundColor: cardStyle === 'cards' ? canvasColor : (settings.backgroundColor || '#ffffff'),
        color: settings.textColor || '#1f2937',
        fontFamily: settings.fontFamily || 'sans-serif',
      }}
    >
      {renderHeader()}
      {renderBody()}

      {/* ── Footer ─────────────────────────────────────────────────── */}
      <footer
        className="mt-8 pt-5 text-xs text-slate-500 text-center space-y-3"
        style={{ borderTop: cardStyle === 'cards' ? 'none' : '1px solid #e2e8f0' }}
      >
        {activeSocial.length > 0 && (
          <div className="flex justify-center items-center gap-3">
            {activeSocial.map(({ key, label, color, path }) => (
              <a
                key={key}
                href={(settings as any)[key]}
                target="_blank"
                rel="noopener noreferrer"
                title={label}
                style={{
                  color: '#fff',
                  backgroundColor: color,
                  borderRadius: 8,
                  width: 34,
                  height: 34,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  textDecoration: 'none',
                  flexShrink: 0,
                }}
              >
                <svg width={16} height={16} viewBox="0 0 24 24" fill="currentColor">
                  <path d={path} />
                </svg>
              </a>
            ))}
          </div>
        )}
        {settings.churchAddress && (
          <p style={{ margin: 0, color: '#64748b', fontSize: 12 }}>{settings.churchAddress}</p>
        )}
        {settings.footer && (
          <p style={{ margin: 0, color: '#94a3b8', fontSize: 12 }}>{settings.footer}</p>
        )}
      </footer>
    </div>
  );

  if (!showViewportToggle) {
    return emailCanvas;
  }

  return (
    <div className="space-y-3">
      {/* Desktop / Mobile Viewport Toggle Bar */}
      <div className="flex items-center justify-between gap-3">
        <div className="inline-flex rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 p-0.5 shadow-xs">
          <button
            type="button"
            onClick={() => setViewport('desktop')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
              viewport === 'desktop'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Monitor size={13} /> Desktop
          </button>
          <button
            type="button"
            onClick={() => setViewport('mobile')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
              viewport === 'mobile'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Smartphone size={13} /> Mobile
          </button>
        </div>
        <span className="text-[11px] text-slate-400 dark:text-slate-500 font-medium">
          {viewport === 'mobile' ? '375px phone view' : '600px inbox view'}
        </span>
      </div>

      {/* Inbox Snippet Preview (From · Subject · Preheader) */}
      {(subject || previewText) && (
        <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-2.5 shadow-xs">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-bold text-slate-900 dark:text-white truncate">
              {fromName || effectiveChurchName || 'Your Church'}
            </span>
            <span className="text-[10px] text-slate-400 shrink-0">Inbox preview</span>
          </div>
          <div className="text-xs text-slate-800 dark:text-slate-200 font-semibold truncate mt-0.5">
            {subject || '(No subject)'}
          </div>
          {previewText && (
            <div className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
              {previewText}
            </div>
          )}
        </div>
      )}

      {/* Viewport Frame */}
      <div
        className={`mx-auto transition-all duration-200 ${
          viewport === 'mobile'
            ? 'max-w-[375px] ring-4 ring-slate-800/10 dark:ring-white/10 rounded-[28px] overflow-hidden'
            : 'w-full'
        }`}
      >
        {emailCanvas}
      </div>
    </div>
  );
};
