// Shared helpers for rendering Planning Center Event & Registration cards
// across EmailBuilder, EmailPreview, PcoImportModal, and backend/sendEmail.ts.

export type PcoEventCardLayout = 'featured' | 'date_badge' | 'side_photo' | 'compact';
export type PcoEventButtonStyle = 'solid' | 'tinted';

export const PCO_EVENT_CARD_LAYOUTS: {
  value: PcoEventCardLayout;
  label: string;
  description: string;
}[] = [
  { value: 'featured', label: 'Featured', description: 'Hero image card' },
  { value: 'date_badge', label: 'Date Badge', description: 'SEP 07 calendar tile' },
  { value: 'side_photo', label: 'Side Photo', description: 'Thumbnail + details' },
  { value: 'compact', label: 'Compact', description: 'Clean text row' },
];

const MONTHS_SHORT = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

/**
 * Extracts a 2-line calendar badge ({ month: 'SEP', day: '07' }) from an ISO startsAt
 * string or human-readable date string (e.g. "Sep 7, 2026").
 */
export function parseEventDateBadge(
  dateStr?: string,
  startsAt?: string
): { month: string; day: string } | null {
  const tryDate = (raw?: string): { month: string; day: string } | null => {
    if (!raw || typeof raw !== 'string') return null;
    const trimmed = raw.trim();
    if (!trimmed) return null;

    // 1. Try native Date parsing
    const d = new Date(trimmed);
    if (!isNaN(d.getTime())) {
      const month = MONTHS_SHORT[d.getMonth()];
      const day = String(d.getDate()).padStart(2, '0');
      return { month, day };
    }

    // 2. Fallback regex for strings like "Sep 7", "September 14", "Oct 3rd"
    const m = trimmed.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})\b/i);
    if (m) {
      const month = m[1].slice(0, 3).toUpperCase();
      const day = String(parseInt(m[2], 10)).padStart(2, '0');
      return { month, day };
    }
    return null;
  };

  return tryDate(startsAt) || tryDate(dateStr);
}

/**
 * Formats an optional time string (e.g. "9:00 AM") from an ISO startsAt timestamp.
 * Returns empty string if timestamp is midnight (often all-day events) or invalid.
 */
export function formatPcoEventTime(startsAt?: string): string {
  if (!startsAt) return '';
  const d = new Date(startsAt);
  if (isNaN(d.getTime())) return '';
  if (d.getHours() === 0 && d.getMinutes() === 0) return '';
  return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

/**
 * Converts a hex color (#4f46e5 or #fff) to an rgba() string for soft-tinted
 * Butter-style pills, buttons, and date-badge tiles.
 */
export function hexToRgba(hex: string | undefined, alpha: number): string {
  const fallback = `rgba(79, 70, 229, ${alpha})`;
  if (!hex || typeof hex !== 'string') return fallback;
  let clean = hex.trim().replace(/^#/, '');
  if (clean.length === 3) {
    clean = clean.split('').map(ch => ch + ch).join('');
  }
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return fallback;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * Builds a Google Maps search link for an event location or address.
 */
export function buildDirectionsUrl(location: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(location.trim())}`;
}

/**
 * Resolves the effective location for a PCO event/registration block.
 * Falls back to `meta` for legacy `pco_event` blocks where location was stored in `meta`.
 */
export function getEffectiveEventLocation(content: any, blockType: string): string {
  if (!content) return '';
  if (typeof content.location === 'string' && content.location.trim()) {
    return content.location.trim();
  }
  if (blockType === 'pco_event' && typeof content.meta === 'string' && content.meta.trim()) {
    return content.meta.trim();
  }
  return '';
}

/**
 * Strips HTML tags for clean plain-text email summaries & metadata.
 */
export function stripHtmlTags(html?: string): string {
  if (!html || typeof html !== 'string') return '';
  return html.replace(/<[^>]*>/g, '').trim();
}
