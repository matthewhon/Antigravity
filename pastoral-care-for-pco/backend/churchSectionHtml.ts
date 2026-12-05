// Email-client-safe HTML renderers for modular church section blocks.
// Uses table-based layouts and inline styles for Gmail, Apple Mail, and Outlook parity.

import {
  parseEventDateBadge,
  hexToRgba,
  buildDirectionsUrl,
} from '../services/pcoEventCard';

function extractYouTubeId(url: string): string | null {
  if (!url) return null;
  const m = url.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/|youtube\.com\/shorts\/)([A-Za-z0-9_-]{11})/);
  return m ? m[1] : null;
}

function getThumb(videoUrl?: string, explicitThumb?: string): string {
  if (explicitThumb?.trim()) return explicitThumb.trim();
  const id = extractYouTubeId(videoUrl || '');
  return id ? `https://img.youtube.com/vi/${id}/hqdefault.jpg` : '';
}

export function renderChurchSectionHtml(
  type: string,
  content: any,
  opts: { primaryColor: string; fontFamily: string; textColor: string; cardBg: string }
): string | null {
  const c = content || {};
  const accent = opts.primaryColor || '#4f46e5';
  const ff = opts.fontFamily || 'sans-serif';
  const bg = opts.cardBg || '#ffffff';
  const softTint = hexToRgba(accent, 0.09);
  const softBorder = hexToRgba(accent, 0.22);
  const btnTint = hexToRgba(accent, 0.12);

  const cardWrap = (inner: string) =>
    `<div style="border:1px solid #e5e7eb;border-radius:16px;overflow:hidden;margin-bottom:14px;background:${bg};">${inner}</div>`;

  switch (type) {
    case 'dated_event_list': {
      const items: any[] = c.items || [];
      const rows = items.map((item, idx) => {
        const badge = parseEventDateBadge(item.date, item.startsAt);
        const borderTop = idx > 0 ? 'border-top:1px solid #f1f5f9;padding-top:12px;' : '';
        return `<tr>
          <td style="${borderTop}padding-bottom:12px;">
            <table width="100%" cellpadding="0" cellspacing="0">
              <tr>
                <td width="60" valign="top">
                  <table width="48" cellpadding="0" cellspacing="0" style="background:${softTint};border:1px solid ${softBorder};border-radius:11px;">
                    <tr><td align="center" style="padding:5px 2px 1px;font-family:${ff};font-size:9px;font-weight:800;letter-spacing:0.07em;color:${accent};text-transform:uppercase;">${badge ? badge.month : 'DATE'}</td></tr>
                    <tr><td align="center" style="padding:0 2px 5px;font-family:${ff};font-size:17px;font-weight:900;color:#0f172a;">${badge ? badge.day : '&bull;'}</td></tr>
                  </table>
                </td>
                <td valign="middle" style="padding-left:6px;">
                  <div style="font-family:${ff};font-size:14.5px;font-weight:700;color:#0f172a;line-height:1.3;">${item.title || 'Event'}</div>
                  ${item.meta ? `<div style="font-family:${ff};font-size:12.5px;color:#64748b;margin-top:2px;">${item.meta}</div>` : ''}
                </td>
                ${item.url ? `<td align="right" valign="middle" style="white-space:nowrap;padding-left:8px;"><a href="${item.url}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:6px 12px;border-radius:999px;background:${btnTint};color:${accent};font-family:${ff};font-size:12px;font-weight:700;text-decoration:none;">${item.linkText || 'Details'} &rsaquo;</a></td>` : ''}
              </tr>
            </table>
          </td>
        </tr>`;
      }).join('');
      return cardWrap(`<div style="padding:18px 20px 6px;">
        ${c.heading ? `<div style="font-family:${ff};font-size:17px;font-weight:800;color:#0f172a;margin-bottom:14px;">${c.heading}</div>` : ''}
        <table width="100%" cellpadding="0" cellspacing="0">${rows}</table>
      </div>`);
    }

    case 'event_schedule': {
      const slots: any[] = c.slots || [];
      const rows = slots.map((slot, idx) => {
        const borderTop = idx > 0 ? 'border-top:1px solid #f1f5f9;padding-top:10px;' : '';
        return `<tr>
          <td width="82" valign="top" style="${borderTop}padding-bottom:10px;font-family:${ff};font-size:12.5px;font-weight:700;color:${accent};">${slot.time || ''}</td>
          <td valign="top" style="${borderTop}padding-bottom:10px;padding-left:8px;">
            <div style="font-family:${ff};font-size:14px;font-weight:700;color:#0f172a;">${slot.title || ''}</div>
            ${slot.subtitle ? `<div style="font-family:${ff};font-size:12.5px;color:#64748b;margin-top:2px;">${slot.subtitle}</div>` : ''}
          </td>
        </tr>`;
      }).join('');
      return cardWrap(`<div style="padding:18px 20px 8px;">
        ${c.eyebrow ? `<div style="font-family:${ff};font-size:10.5px;font-weight:800;letter-spacing:0.08em;text-transform:uppercase;color:${accent};margin-bottom:4px;">${c.eyebrow}</div>` : ''}
        ${c.heading ? `<div style="font-family:${ff};font-size:17px;font-weight:800;color:#0f172a;margin-bottom:14px;">${c.heading}</div>` : ''}
        <table width="100%" cellpadding="0" cellspacing="0">${rows}</table>
      </div>`);
    }

    case 'map_card': {
      const addr = c.address || '';
      const footer = addr
        ? `<table width="100%" cellpadding="0" cellspacing="0" style="background:#f8fafc;border-top:1px solid #f1f5f9;">
             <tr>
               <td style="padding:11px 20px;font-family:${ff};font-size:12.5px;color:#64748b;">Open in Google Maps</td>
               <td align="right" style="padding:11px 20px;white-space:nowrap;">
                 <a href="${buildDirectionsUrl(addr)}" target="_blank" rel="noopener noreferrer" style="font-family:${ff};font-size:12.5px;font-weight:700;color:${accent};text-decoration:none;">${c.ctaText || 'Get directions'} &rsaquo;</a>
               </td>
             </tr>
           </table>`
        : '';
      return cardWrap(`<div style="padding:18px 20px;">
        ${c.eyebrow ? `<div style="font-family:${ff};font-size:10.5px;font-weight:800;letter-spacing:0.08em;text-transform:uppercase;color:${accent};margin-bottom:6px;">${c.eyebrow}</div>` : ''}
        <div style="font-family:${ff};font-size:16px;font-weight:800;color:#0f172a;">&#128205; ${c.venueName || 'Location'}</div>
        ${addr ? `<div style="font-family:${ff};font-size:13.5px;color:#475569;margin-top:3px;">${addr}</div>` : ''}
        ${c.notes ? `<div style="font-family:${ff};font-size:12.5px;color:#64748b;margin-top:6px;line-height:1.5;">${c.notes}</div>` : ''}
      </div>${footer}`);
    }

    case 'featured_card': {
      const isTinted = c.buttonStyle === 'tinted';
      return cardWrap(`
        ${c.imageUrl ? `<img src="${c.imageUrl}" alt="${c.title || ''}" style="width:100%;height:auto;display:block;" />` : ''}
        <div style="padding:20px 22px;">
          ${c.eyebrow ? `<div style="margin-bottom:8px;"><span style="display:inline-block;font-family:${ff};font-size:10.5px;font-weight:800;letter-spacing:0.07em;text-transform:uppercase;color:${accent};background:${softTint};padding:3px 10px;border-radius:999px;">${c.eyebrow}</span></div>` : ''}
          <div style="font-family:${ff};font-size:20px;font-weight:800;color:#0f172a;line-height:1.25;">${c.title || ''}</div>
          ${c.body ? `<div style="font-family:${ff};font-size:14.5px;color:#475569;line-height:1.6;margin-top:8px;white-space:pre-wrap;">${c.body}</div>` : ''}
          ${c.buttonText && c.buttonUrl ? `<div style="margin-top:16px;"><a href="${c.buttonUrl}" target="_blank" rel="noopener noreferrer" style="display:block;text-align:center;padding:11px 20px;border-radius:12px;background:${isTinted ? btnTint : accent};color:${isTinted ? accent : '#ffffff'};font-family:${ff};font-size:14px;font-weight:700;text-decoration:none;">${c.buttonText}</a></div>` : ''}
        </div>
      `);
    }

    case 'side_photo_card': {
      const isTinted = c.buttonStyle === 'tinted';
      return cardWrap(`<table width="100%" cellpadding="0" cellspacing="0">
        <tr>
          ${c.imageUrl ? `<td width="128" valign="top" style="padding:18px 0 18px 18px;"><img src="${c.imageUrl}" alt="${c.title || ''}" width="112" style="width:112px;height:112px;object-fit:cover;border-radius:12px;display:block;" /></td>` : ''}
          <td valign="top" style="padding:18px ${c.imageUrl ? '18px 18px 14px' : '20px'};">
            ${c.eyebrow ? `<div style="font-family:${ff};font-size:10.5px;font-weight:800;letter-spacing:0.07em;text-transform:uppercase;color:${accent};">${c.eyebrow}</div>` : ''}
            <div style="font-family:${ff};font-size:16.5px;font-weight:800;color:#0f172a;margin-top:2px;line-height:1.25;">${c.title || ''}</div>
            ${c.body ? `<div style="font-family:${ff};font-size:13.5px;color:#475569;line-height:1.55;margin-top:6px;">${c.body}</div>` : ''}
            ${c.buttonText && c.buttonUrl ? `<div style="margin-top:12px;"><a href="${c.buttonUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:8px 16px;border-radius:10px;background:${isTinted ? btnTint : accent};color:${isTinted ? accent : '#ffffff'};font-family:${ff};font-size:13px;font-weight:700;text-decoration:none;">${c.buttonText} &rsaquo;</a></div>` : ''}
          </td>
        </tr>
      </table>`);
    }

    case 'notice_list': {
      const items: any[] = c.items || [];
      const rows = items.map((item, idx) => `
        <div style="${idx > 0 ? 'border-top:1px solid #f1f5f9;padding-top:12px;margin-top:12px;' : ''}">
          <div style="font-family:${ff};font-size:14.5px;font-weight:700;color:#0f172a;">${item.title || ''}</div>
          ${item.body ? `<div style="font-family:${ff};font-size:13.5px;color:#475569;line-height:1.55;margin-top:3px;">${item.body}</div>` : ''}
          ${item.linkText && item.url ? `<div style="margin-top:5px;"><a href="${item.url}" target="_blank" rel="noopener noreferrer" style="font-family:${ff};font-size:13px;font-weight:700;color:${accent};text-decoration:none;">${item.linkText} &rsaquo;</a></div>` : ''}
        </div>
      `).join('');
      return cardWrap(`<div style="padding:18px 20px;">
        ${c.heading ? `<div style="font-family:${ff};font-size:17px;font-weight:800;color:#0f172a;margin-bottom:12px;">${c.heading}</div>` : ''}
        ${rows}
      </div>`);
    }

    case 'pastor_letter': {
      const sig = (c.signoff || c.authorName)
        ? `<table width="100%" cellpadding="0" cellspacing="0" style="margin-top:18px;border-top:1px solid #f1f5f9;padding-top:14px;">
             <tr>
               ${c.avatarUrl ? `<td width="52" valign="middle" style="padding-top:14px;"><img src="${c.avatarUrl}" alt="${c.authorName || ''}" width="42" height="42" style="width:42px;height:42px;border-radius:999px;object-fit:cover;display:block;" /></td>` : ''}
               <td valign="middle" style="padding-top:14px;">
                 ${c.signoff ? `<div style="font-family:${ff};font-size:12.5px;color:#64748b;">${c.signoff}</div>` : ''}
                 ${c.authorName ? `<div style="font-family:${ff};font-size:14.5px;font-weight:800;color:#0f172a;">${c.authorName}</div>` : ''}
                 ${c.authorTitle ? `<div style="font-family:${ff};font-size:12px;color:#64748b;">${c.authorTitle}</div>` : ''}
               </td>
             </tr>
           </table>`
        : '';
      return cardWrap(`<div style="padding:22px 24px;">
        ${c.greeting ? `<div style="font-family:${ff};font-size:15.5px;font-weight:700;color:#0f172a;margin-bottom:10px;">${c.greeting}</div>` : ''}
        ${c.body ? `<div style="font-family:${ff};font-size:15px;color:#334155;line-height:1.7;white-space:pre-wrap;">${c.body}</div>` : ''}
        ${sig}
      </div>`);
    }

    case 'sermon_card': {
      const thumb = getThumb(c.videoUrl, c.thumbnailUrl);
      const meta = [c.speaker, c.date].filter(Boolean).join(' &middot; ');
      return cardWrap(`
        ${thumb ? `<a href="${c.videoUrl || '#'}" target="_blank" rel="noopener noreferrer" style="display:block;text-decoration:none;"><img src="${thumb}" alt="${c.title || 'Sermon'}" style="width:100%;height:auto;display:block;" /></a>` : ''}
        <div style="padding:18px 20px;">
          ${c.series ? `<div style="font-family:${ff};font-size:10.5px;font-weight:800;letter-spacing:0.07em;text-transform:uppercase;color:${accent};">${c.series}</div>` : ''}
          <div style="font-family:${ff};font-size:18px;font-weight:800;color:#0f172a;margin-top:3px;line-height:1.25;">${c.title || 'Sunday Message'}</div>
          ${meta ? `<div style="font-family:${ff};font-size:12.5px;color:#64748b;margin-top:4px;">${meta}</div>` : ''}
          ${c.summary ? `<div style="font-family:${ff};font-size:13.5px;color:#475569;line-height:1.55;margin-top:8px;">${c.summary}</div>` : ''}
          ${c.videoUrl ? `<div style="margin-top:14px;"><a href="${c.videoUrl}" target="_blank" rel="noopener noreferrer" style="display:block;text-align:center;padding:10px 18px;border-radius:11px;background:${btnTint};color:${accent};font-family:${ff};font-size:13.5px;font-weight:700;text-decoration:none;">&#9654; ${c.buttonText || 'Watch Message'}</a></div>` : ''}
        </div>
      `);
    }

    case 'sermons_list': {
      const items: any[] = c.items || [];
      const rows = items.map((item, idx) => {
        const thumb = getThumb(item.videoUrl, item.thumbnailUrl);
        const borderTop = idx > 0 ? 'border-top:1px solid #f1f5f9;padding-top:12px;' : '';
        return `<tr>
          <td style="${borderTop}padding-bottom:12px;">
            <table width="100%" cellpadding="0" cellspacing="0">
              <tr>
                ${thumb ? `<td width="92" valign="middle"><a href="${item.videoUrl || '#'}" target="_blank" rel="noopener noreferrer"><img src="${thumb}" alt="${item.title || ''}" width="84" style="width:84px;height:50px;object-fit:cover;border-radius:8px;display:block;" /></a></td>` : ''}
                <td valign="middle" style="${thumb ? 'padding-left:10px;' : ''}">
                  <a href="${item.videoUrl || '#'}" target="_blank" rel="noopener noreferrer" style="font-family:${ff};font-size:14px;font-weight:700;color:#0f172a;text-decoration:none;">${item.title || ''}</a>
                  ${item.meta ? `<div style="font-family:${ff};font-size:12px;color:#64748b;margin-top:2px;">${item.meta}</div>` : ''}
                </td>
                <td align="right" valign="middle" style="white-space:nowrap;padding-left:8px;">
                  <a href="${item.videoUrl || '#'}" target="_blank" rel="noopener noreferrer" style="font-family:${ff};font-size:12px;font-weight:700;color:${accent};text-decoration:none;">Watch &rsaquo;</a>
                </td>
              </tr>
            </table>
          </td>
        </tr>`;
      }).join('');
      return cardWrap(`<div style="padding:18px 20px 6px;">
        ${c.heading ? `<div style="font-family:${ff};font-size:17px;font-weight:800;color:#0f172a;margin-bottom:12px;">${c.heading}</div>` : ''}
        <table width="100%" cellpadding="0" cellspacing="0">${rows}</table>
      </div>`);
    }

    case 'what_to_expect': {
      const items: any[] = c.items || [];
      const iconChar = (k?: string) => k === 'car' ? '&#128663;' : k === 'kids' ? '&#129528;' : k === 'coffee' ? '&#9749;' : '&#128338;';
      const rows = items.map(item => `<tr>
        <td width="42" valign="top" style="padding-bottom:12px;">
          <div style="width:34px;height:34px;border-radius:10px;background:${softTint};text-align:center;line-height:34px;font-size:16px;">${iconChar(item.icon)}</div>
        </td>
        <td valign="top" style="padding-bottom:12px;padding-left:6px;">
          <div style="font-family:${ff};font-size:14px;font-weight:700;color:#0f172a;">${item.label || ''}</div>
          ${item.detail ? `<div style="font-family:${ff};font-size:13px;color:#475569;line-height:1.5;margin-top:1px;">${item.detail}</div>` : ''}
        </td>
      </tr>`).join('');
      return cardWrap(`<div style="padding:18px 20px 6px;">
        ${c.heading ? `<div style="font-family:${ff};font-size:17px;font-weight:800;color:#0f172a;">${c.heading}</div>` : ''}
        ${c.subtitle ? `<div style="font-family:${ff};font-size:13.5px;color:#64748b;margin-top:4px;margin-bottom:14px;">${c.subtitle}</div>` : ''}
        <table width="100%" cellpadding="0" cellspacing="0">${rows}</table>
      </div>`);
    }

    case 'ways_to_give': {
      const options: any[] = c.options || [];
      const rows = options.map(opt => `<div style="padding:12px 14px;border-radius:12px;background:#f8fafc;border:1px solid #f1f5f9;margin-bottom:10px;">
        <table width="100%" cellpadding="0" cellspacing="0">
          <tr>
            <td valign="middle">
              <div style="font-family:${ff};font-size:14px;font-weight:700;color:#0f172a;">${opt.title || ''}</div>
              ${opt.detail ? `<div style="font-family:${ff};font-size:12.5px;color:#64748b;margin-top:2px;">${opt.detail}</div>` : ''}
            </td>
            ${opt.url && opt.linkText ? `<td align="right" valign="middle" style="white-space:nowrap;padding-left:10px;"><a href="${opt.url}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:7px 14px;border-radius:999px;background:${accent};color:#ffffff;font-family:${ff};font-size:12px;font-weight:700;text-decoration:none;">${opt.linkText} &rsaquo;</a></td>` : ''}
          </tr>
        </table>
      </div>`).join('');
      return cardWrap(`<div style="padding:18px 20px 8px;">
        ${c.heading ? `<div style="font-family:${ff};font-size:17px;font-weight:800;color:#0f172a;">${c.heading}</div>` : ''}
        ${c.subtitle ? `<div style="font-family:${ff};font-size:13.5px;color:#64748b;margin-top:4px;margin-bottom:14px;">${c.subtitle}</div>` : ''}
        ${rows}
      </div>`);
    }

    case 'budget_update': {
      const cur = Number(c.currentAmount || 0);
      const goal = Number(c.goalAmount || 0);
      const pct = goal > 0 ? Math.min(100, Math.round((cur / goal) * 100)) : 0;
      return cardWrap(`<div style="padding:20px 22px;">
        ${c.eyebrow ? `<div style="font-family:${ff};font-size:10.5px;font-weight:800;letter-spacing:0.07em;text-transform:uppercase;color:${accent};">${c.eyebrow}</div>` : ''}
        <div style="font-family:${ff};font-size:18px;font-weight:800;color:#0f172a;margin-top:3px;">${c.heading || 'Budget Update'}</div>
        <table width="100%" cellpadding="0" cellspacing="0" style="margin-top:14px;margin-bottom:8px;">
          <tr>
            <td style="font-family:${ff};font-size:22px;font-weight:900;color:#0f172a;">$${cur.toLocaleString()}</td>
            <td align="right" style="font-family:${ff};font-size:12.5px;font-weight:700;color:${accent};">${pct}% of $${goal.toLocaleString()} goal</td>
          </tr>
        </table>
        <div style="height:10px;border-radius:999px;background:#e2e8f0;overflow:hidden;">
          <div style="width:${pct}%;height:10px;border-radius:999px;background:${accent};"></div>
        </div>
        ${c.note ? `<div style="font-family:${ff};font-size:13.5px;color:#475569;line-height:1.55;margin-top:12px;">${c.note}</div>` : ''}
        ${c.buttonText && c.buttonUrl ? `<div style="margin-top:14px;"><a href="${c.buttonUrl}" target="_blank" rel="noopener noreferrer" style="display:block;text-align:center;padding:10px 18px;border-radius:11px;background:${btnTint};color:${accent};font-family:${ff};font-size:13.5px;font-weight:700;text-decoration:none;">${c.buttonText}</a></div>` : ''}
      </div>`);
    }

    case 'resource_list': {
      const items: any[] = c.items || [];
      const rows = items.map((item, idx) => {
        const borderTop = idx > 0 ? 'border-top:1px solid #f1f5f9;padding-top:10px;' : '';
        return `<tr>
          <td style="${borderTop}padding-bottom:10px;">
            <table width="100%" cellpadding="0" cellspacing="0">
              <tr>
                <td valign="middle">
                  ${item.badge ? `<span style="display:inline-block;font-family:${ff};font-size:9.5px;font-weight:800;letter-spacing:0.07em;text-transform:uppercase;color:${accent};background:${softTint};padding:2px 7px;border-radius:999px;margin-bottom:3px;">${item.badge}</span>` : ''}
                  <div style="font-family:${ff};font-size:14.5px;font-weight:700;color:#0f172a;">${item.title || ''}</div>
                  ${item.subtitle ? `<div style="font-family:${ff};font-size:12.5px;color:#64748b;margin-top:1px;">${item.subtitle}</div>` : ''}
                </td>
                ${item.url ? `<td align="right" valign="middle" style="white-space:nowrap;padding-left:10px;"><a href="${item.url}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:7px 13px;border-radius:999px;background:${btnTint};color:${accent};font-family:${ff};font-size:12px;font-weight:700;text-decoration:none;">${item.linkText || 'Open'} &rsaquo;</a></td>` : ''}
              </tr>
            </table>
          </td>
        </tr>`;
      }).join('');
      return cardWrap(`<div style="padding:18px 20px 8px;">
        ${c.heading ? `<div style="font-family:${ff};font-size:17px;font-weight:800;color:#0f172a;margin-bottom:12px;">${c.heading}</div>` : ''}
        <table width="100%" cellpadding="0" cellspacing="0">${rows}</table>
      </div>`);
    }

    case 'photo_gallery': {
      const photos: any[] = (c.photos || []).filter((p: any) => p?.url);
      if (photos.length === 0) return '';
      const cols = Math.max(1, Math.min(3, Number(c.columns || 2)));
      const cellWidth = Math.floor(100 / cols);
      const rowsHtml: string[] = [];
      for (let i = 0; i < photos.length; i += cols) {
        const slice = photos.slice(i, i + cols);
        const cells = slice.map((p: any, idx: number) =>
          `<td width="${cellWidth}%" valign="top" style="padding:${idx > 0 ? '0 0 8px 8px' : '0 0 8px 0'};"><img src="${p.url}" alt="${p.alt || ''}" style="width:100%;height:auto;border-radius:10px;display:block;" /></td>`
        ).join('');
        rowsHtml.push(`<tr>${cells}</tr>`);
      }
      return cardWrap(`<div style="padding:16px 18px;">
        ${c.heading ? `<div style="font-family:${ff};font-size:16px;font-weight:800;color:#0f172a;margin-bottom:10px;">${c.heading}</div>` : ''}
        <table width="100%" cellpadding="0" cellspacing="0">${rowsHtml.join('')}</table>
        ${c.caption ? `<div style="font-family:${ff};font-size:12.5px;color:#64748b;margin-top:6px;line-height:1.5;">${c.caption}</div>` : ''}
      </div>`);
    }

    default:
      return null;
  }
}
