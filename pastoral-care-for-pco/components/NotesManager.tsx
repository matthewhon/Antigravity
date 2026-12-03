import React, { useState, useEffect, useCallback, useRef } from 'react';
import { ChurchNote, NoteStatus, Church, User } from '../types';
import { firestore } from '../services/firestoreService';
import { sanitizeHtml } from '../services/sanitizeHtml';
import { storage } from '../services/firebase';
import { ref as storageRef, uploadBytesResumable, getDownloadURL } from 'firebase/storage';
import { pcoService } from '../services/pcoService';
import { SimpleRichTextEditor, SimpleRichTextEditorRef } from './SimpleRichTextEditor';
import { PCO_CARD_STYLE, upgradeLegacyPcoCards } from './notes/pcoCard';
import {
  Plus, ArrowLeft, Trash2, Pencil, FileText,
  CheckCircle, Globe, Lock, Clock, Loader2, Link, Eye,
  Image, CalendarDays, Users, ClipboardList, Search, X,
  CheckSquare, Square, Lightbulb, ChevronRight, CircleAlert,
} from 'lucide-react';
import { ToolPage, ToolHeader, ToolTabs, ToolButton, ToolEmptyState } from './tool-shell';

// ─── Helpers ──────────────────────────────────────────────────────────────────

function newNoteId(): string {
  return `note_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function formatRelative(ts: number): string {
  const diff = Date.now() - ts;
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(ts).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function publicUrl(noteId: string): string {
  return `${window.location.origin}/note/${noteId}`;
}

function stripHtml(html: string): string {
  return html.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ');
}

// ─── Toast ────────────────────────────────────────────────────────────────────

interface ToastMsg { msg: string; type: 'success' | 'error' }

// ─── PCO Item Types ────────────────────────────────────────────────────────────

type PcoTab = 'registrations' | 'groups' | 'calendar';

interface PcoItem {
  id: string;
  name: string;
  description?: string;
  date?: string;
  imageUrl?: string;
  meta?: string;
  raw: any;
}

const formatPcoDate = (iso?: string): string => {
  if (!iso) return '';
  try { return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }); }
  catch { return ''; }
};

const mapPcoRegistration = (item: any): PcoItem => ({
  id: item.id,
  name: item.attributes?.name || 'Unnamed Event',
  description: item.attributes?.description || '',
  date: formatPcoDate(item.attributes?.starts_at || item.attributes?.open_at || item.attributes?.close_at),
  imageUrl: item.attributes?.logo_url || item.attributes?.image_url,
  meta: item.attributes?.archived ? 'Archived' : 'Active registration',
  raw: item,
});

const mapPcoGroup = (item: any): PcoItem => ({
  id: item.id,
  name: item.attributes?.name || 'Unnamed Group',
  description: item.attributes?.description || '',
  // PCO Groups v2 API returns header_image as a plain URL string (not a nested object)
  imageUrl: typeof item.attributes?.header_image === 'string'
    ? item.attributes.header_image
    : item.attributes?.header_image?.medium || item.attributes?.header_image?.thumbnail || undefined,
  meta: `${item.attributes?.memberships_count ?? '?'} members`,
  raw: item,
});


const mapPcoCalendar = (item: any): PcoItem => ({
  id: item.id,
  name: item.attributes?.name || 'Unnamed Event',
  description: item.attributes?.description || '',
  date: formatPcoDate(item.attributes?.starts_at || item.attributes?.start_time),
  imageUrl: item.attributes?.image_url,
  meta: item.attributes?.location || '',
  raw: item,
});

/** Escape text/attribute values coming from Planning Center before embedding them in HTML. */
const escapeHtml = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/** Convert a selected PCO item into an HTML snippet to inject into the note content */
function buildPcoHtml(tab: PcoTab, item: PcoItem): string {
  const typeLabel = tab === 'registrations' ? 'Registration' : tab === 'groups' ? 'Group' : 'Event';
  // PCO descriptions are HTML: strip tags and decode basic entities, then re-escape below.
  const description = item.description
    ? stripHtml(item.description)
        .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
        .trim()
    : '';
  // Built as a single line: PublicNoteView converts "\n" to <br/>, which would
  // otherwise inject blank lines inside the card.
  return [
    `<div data-pco-card="${tab}" style="${PCO_CARD_STYLE}">`,
    item.imageUrl ? `<img src="${escapeHtml(item.imageUrl)}" alt="${escapeHtml(item.name)}" style="width:100%;height:auto;display:block;" />` : '',
    `<div style="padding:16px 20px;">`,
    `<div style="font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;color:#4f46e5;margin-bottom:6px;">${typeLabel}</div>`,
    `<div style="font-size:18px;font-weight:800;color:#0f172a;margin-bottom:6px;">${escapeHtml(item.name)}</div>`,
    item.date ? `<div style="font-size:12px;color:#4f46e5;font-weight:600;margin-bottom:6px;">📅 ${escapeHtml(item.date)}</div>` : '',
    item.meta ? `<div style="font-size:12px;color:#64748b;margin-bottom:8px;">${escapeHtml(item.meta)}</div>` : '',
    description ? `<div style="font-size:14px;color:#334155;line-height:1.6;">${escapeHtml(description.slice(0, 200))}${description.length > 200 ? '…' : ''}</div>` : '',
    `</div>`,
    `</div>`,
  ].join('');
}

// ─── PCO Import Modal ─────────────────────────────────────────────────────────

const PcoNoteModal: React.FC<{
  churchId: string;
  onInsert: (html: string) => void;
  onClose: () => void;
}> = ({ churchId, onInsert, onClose }) => {
  const [tab, setTab] = useState<PcoTab>('registrations');
  const [items, setItems] = useState<Record<PcoTab, PcoItem[]>>({ registrations: [], groups: [], calendar: [] });
  const [loading, setLoading] = useState<Record<PcoTab, boolean>>({ registrations: false, groups: false, calendar: false });
  const [errors, setErrors] = useState<Record<PcoTab, string>>({ registrations: '', groups: '', calendar: '' });
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState('');

  useEffect(() => {
    if (items[tab].length > 0 || loading[tab]) return;
    setLoading(p => ({ ...p, [tab]: true }));
    setErrors(p => ({ ...p, [tab]: '' }));

    const load = async () => {
      try {
        let raw: any[] = [];
        if (tab === 'registrations') {
          raw = await pcoService.getRegistrations(churchId);
          const active = (raw || []).filter((i: any) => !i.attributes?.archived);
          setItems(p => ({ ...p, registrations: active.map(mapPcoRegistration) }));
        } else if (tab === 'groups') {
          raw = await pcoService.getGroups(churchId);
          setItems(p => ({ ...p, groups: (raw || []).map(mapPcoGroup) }));
        } else {
          raw = await pcoService.getEvents(churchId);
          setItems(p => ({ ...p, calendar: (raw || []).map(mapPcoCalendar) }));
        }
      } catch (e: any) {
        setErrors(p => ({ ...p, [tab]: e?.message || 'Failed to load PCO data.' }));
      } finally {
        setLoading(p => ({ ...p, [tab]: false }));
      }
    };
    load();
  }, [tab, churchId]);

  const toggleSelected = (id: string) => {
    setSelected(prev => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  const handleInsert = () => {
    const html = (['registrations', 'groups', 'calendar'] as PcoTab[])
      .flatMap(t => items[t].filter(i => selected.has(i.id)).map(i => buildPcoHtml(t, i)))
      .join('\n');
    onInsert(html);
  };

  const filtered = (items[tab] || []).filter(i =>
    !search.trim() || i.name.toLowerCase().includes(search.toLowerCase())
  );

  const TAB_INFO: Record<PcoTab, { label: string; icon: React.ReactNode }> = {
    registrations: { label: 'Registrations', icon: <ClipboardList size={14} /> },
    groups: { label: 'Groups', icon: <Users size={14} /> },
    calendar: { label: 'Calendar', icon: <CalendarDays size={14} /> },
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-2xl w-full max-w-2xl flex flex-col max-h-[85vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-700 shrink-0">
          <div className="flex items-center gap-2">
            <img src="https://planningcenter.com/favicon.ico" alt="PCO" className="w-4 h-4" />
            <h2 className="text-base font-bold text-slate-900 dark:text-white">Insert from Planning Center</h2>
          </div>
          <button
            onClick={onClose}
            title="Close"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition"
          >
            <X size={18} />
          </button>
        </div>

        <p className="text-xs text-slate-500 dark:text-slate-400 px-5 pt-3 pb-0 shrink-0">
          Select items to insert as cards into your note.
        </p>

        {/* Tabs */}
        <div className="flex gap-1 px-5 pt-3 shrink-0">
          {(Object.keys(TAB_INFO) as PcoTab[]).map(t => (
            <button
              key={t}
              onClick={() => { setTab(t); setSearch(''); }}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-t-lg text-sm font-semibold border-b-2 transition ${
                tab === t
                  ? 'border-indigo-600 text-indigo-700 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-900/20'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-300'
              }`}
            >
              {TAB_INFO[t].icon} {TAB_INFO[t].label}
            </button>
          ))}
        </div>

        {/* Search */}
        <div className="px-5 py-3 border-t border-b border-slate-100 dark:border-slate-700 shrink-0">
          <div className="relative">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              title={`Search ${TAB_INFO[tab].label.toLowerCase()}`}
              placeholder={`Search ${TAB_INFO[tab].label.toLowerCase()}…`}
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="w-full pl-8 pr-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
        </div>

        {/* List */}
        <div className="flex-1 overflow-y-auto px-5 py-4 min-h-0">
          {loading[tab] ? (
            <div className="flex items-center justify-center h-40 text-slate-400 gap-2">
              <Loader2 size={20} className="animate-spin" /> Loading from Planning Center…
            </div>
          ) : errors[tab] ? (
            <div className="flex flex-col items-center justify-center h-40 text-center">
              <p className="text-red-500 text-sm font-medium">{errors[tab]}</p>
              <button
                onClick={() => { setErrors(p => ({ ...p, [tab]: '' })); setItems(p => ({ ...p, [tab]: [] })); }}
                className="mt-3 px-4 py-1.5 text-xs font-semibold text-indigo-600 dark:text-indigo-400 border border-indigo-300 dark:border-indigo-700 rounded-lg hover:bg-indigo-50 dark:hover:bg-indigo-900/20 transition"
              >
                Retry
              </button>
            </div>
          ) : filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-40 text-slate-400 dark:text-slate-500">
              <CalendarDays size={36} className="mb-2 text-slate-300 dark:text-slate-600" aria-hidden="true" />
              <p className="text-sm">No {TAB_INFO[tab].label.toLowerCase()} found</p>
            </div>
          ) : (
            filtered.map(item => (
              <button
                key={item.id}
                onClick={() => toggleSelected(item.id)}
                className={`w-full flex items-start gap-3 p-3 rounded-xl border transition text-left mb-2 ${
                  selected.has(item.id)
                    ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-900/30 dark:border-indigo-500'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:border-indigo-300 dark:hover:border-indigo-600'
                }`}
              >
                {item.imageUrl ? (
                  <img src={item.imageUrl} alt={item.name} className="w-14 h-14 rounded-lg object-cover shrink-0 bg-slate-100 dark:bg-slate-700" onError={e => { (e.target as HTMLImageElement).style.display = 'none'; }} />
                ) : (
                  <div className="w-14 h-14 rounded-lg bg-gradient-to-br from-indigo-100 to-indigo-200 dark:from-indigo-900/40 dark:to-indigo-800/40 flex items-center justify-center shrink-0">
                    <CalendarDays size={22} className="text-indigo-400" />
                  </div>
                )}
                <div className="flex-grow min-w-0">
                  <div className="font-semibold text-sm text-slate-900 dark:text-white truncate">{item.name}</div>
                  {item.date && <div className="text-xs text-indigo-600 dark:text-indigo-400 font-medium mt-0.5">{item.date}</div>}
                  {item.description && <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 line-clamp-2">{stripHtml(item.description)}</div>}
                  {item.meta && <div className="text-xs text-slate-400 dark:text-slate-500 mt-1">{item.meta}</div>}
                </div>
                <div className="shrink-0 mt-0.5">
                  {selected.has(item.id)
                    ? <CheckSquare size={18} className="text-indigo-600 dark:text-indigo-400" />
                    : <Square size={18} className="text-slate-300 dark:text-slate-600" />
                  }
                </div>
              </button>
            ))
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-5 py-4 border-t border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 rounded-b-2xl shrink-0">
          <span className="text-sm text-slate-500 dark:text-slate-400">
            {selected.size > 0 ? `${selected.size} item${selected.size !== 1 ? 's' : ''} selected` : 'Select items to insert'}
          </span>
          <div className="flex gap-2">
            <button onClick={onClose} className="px-4 py-2 text-sm text-slate-600 dark:text-slate-400 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-600 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-xl transition font-medium">
              Cancel
            </button>
            <button
              onClick={handleInsert}
              disabled={selected.size === 0}
              className="px-4 py-2 text-sm text-white bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-200 dark:disabled:bg-slate-700 disabled:text-slate-400 dark:disabled:text-slate-500 rounded-xl transition font-semibold"
            >
              Insert {selected.size > 0 ? `(${selected.size})` : ''}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

// ─── Note Card (list view) ────────────────────────────────────────────────────

const NoteCard: React.FC<{
  note: ChurchNote;
  onEdit: () => void;
  onDelete: () => void;
  onCopyLink: () => void;
}> = ({ note, onEdit, onDelete, onCopyLink }) => {
  const preview = stripHtml(note.content).slice(0, 140).trim();
  const isPublished = note.status === 'published';

  return (
    <div
      onClick={onEdit}
      className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl px-5 py-5 cursor-pointer relative overflow-hidden transition-[border-color,box-shadow,transform] duration-200 hover:-translate-y-px hover:border-indigo-200 hover:shadow-lg hover:shadow-indigo-500/10 dark:hover:border-indigo-500/70 dark:hover:shadow-indigo-500/20"
    >
      {/* Coloured left accent */}
      <div className={`absolute left-0 top-0 bottom-0 w-1 rounded-l-2xl ${isPublished ? 'bg-emerald-500' : 'bg-slate-400 dark:bg-slate-500'}`} />

      <div className="flex items-start justify-between gap-3">
        <div className="flex-1 min-w-0">
          {/* Status + timestamp */}
          <div className="flex items-center gap-2 mb-2">
            <span className={`inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full border ${
              isPublished
                ? 'bg-emerald-100 dark:bg-emerald-900/30 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-700'
                : 'bg-slate-100 dark:bg-slate-700 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-600'
            }`}>
              {isPublished ? <Globe size={9} aria-hidden="true" /> : <Lock size={9} aria-hidden="true" />}
              {isPublished ? 'Published' : 'Draft'}
            </span>
            <span className="text-xs text-slate-400 dark:text-slate-500">
              {formatRelative(note.updatedAt || note.createdAt)}
            </span>
          </div>

          {/* Title */}
          <h3 className="text-base font-bold text-slate-900 dark:text-white mb-1.5 leading-snug truncate">
            {note.title || 'Untitled Note'}
          </h3>

          {/* Preview */}
          {preview && (
            <p className="text-sm text-slate-500 dark:text-slate-400 leading-relaxed line-clamp-2 mb-2.5">
              {preview}
            </p>
          )}

          {/* Author */}
          <div className="flex items-center gap-1.5 text-xs text-slate-400 dark:text-slate-500">
            <div className="bg-indigo-600 dark:bg-indigo-500 w-5 h-5 rounded-full flex items-center justify-center text-white text-[10px] font-bold shrink-0">
              {(note.authorName || 'A').charAt(0).toUpperCase()}
            </div>
            {note.authorName || 'Unknown'}
          </div>
        </div>

        {/* Action buttons */}
        <div className="flex flex-col gap-1 shrink-0" onClick={e => e.stopPropagation()}>
          <ActionBtn title="Edit"      onClick={onEdit}      icon={<Pencil size={13} />} />
          {isPublished && (
            <ActionBtn title="Copy link" onClick={onCopyLink}  icon={<Link size={13} />} />
          )}
          <ActionBtn title="Delete"    onClick={onDelete}    icon={<Trash2 size={13} />} danger />
        </div>
      </div>
    </div>
  );
};

const ActionBtn: React.FC<{
  onClick: () => void;
  icon: React.ReactNode;
  title: string;
  danger?: boolean;
}> = ({ onClick, icon, title, danger }) => (
  <button
    onClick={onClick}
    title={title}
    className={`w-8 h-8 rounded-lg flex items-center justify-center border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 cursor-pointer transition-colors ${
      danger
        ? 'text-red-500 dark:text-red-400 hover:bg-red-50 hover:border-red-200 dark:hover:bg-red-950/50 dark:hover:border-red-800'
        : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 hover:text-slate-800 hover:border-indigo-200 dark:hover:bg-slate-600 dark:hover:text-slate-100 dark:hover:border-indigo-500'
    }`}
  >
    {icon}
  </button>
);

// ─── Editor Toolbar ───────────────────────────────────────────────────────────

interface ToolbarProps {
  churchId: string;
  onImageInsert: (url: string) => void;
  onPcoInsert: (html: string) => void;
}

const EditorToolbar: React.FC<ToolbarProps> = ({ churchId, onImageInsert, onPcoInsert }) => {
  const imgInputRef = useRef<HTMLInputElement>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [showPco, setShowPco] = useState(false);

  const handleImageFile = useCallback(async (file: File) => {
    if (!file.type.startsWith('image/')) return;
    setIsUploading(true);
    try {
      const ext = file.name.split('.').pop() || 'jpg';
      const path = `note_images/${churchId}/${Date.now()}_${Math.random().toString(36).slice(2)}.${ext}`;
      const sRef = storageRef(storage, path);
      await new Promise<void>((resolve, reject) => {
        const task = uploadBytesResumable(sRef, file);
        task.on('state_changed', () => {}, reject, () => resolve());
      });
      const url = await getDownloadURL(sRef);
      onImageInsert(url);
    } catch (e) {
      console.error('[NotesManager] Image upload failed:', e);
      alert('Image upload failed. Please try again.');
    } finally {
      setIsUploading(false);
    }
  }, [churchId, onImageInsert]);

  return (
    <>
      <div className="flex items-center gap-1.5 px-4 py-2 bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 shrink-0">
        <span className="text-xs font-semibold text-slate-400 dark:text-slate-500 mr-1">Insert</span>

        {/* Image upload */}
        <button
          onClick={() => imgInputRef.current?.click()}
          disabled={isUploading}
          title="Upload and insert image"
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 disabled:opacity-60 disabled:cursor-wait cursor-pointer transition-colors hover:bg-slate-100 hover:border-indigo-200 hover:text-indigo-700 dark:hover:bg-slate-600 dark:hover:border-indigo-500 dark:hover:text-indigo-300"
        >
          {isUploading
            ? <Loader2 size={13} className="animate-spin" aria-hidden="true" />
            : <Image size={13} aria-hidden="true" />
          }
          {isUploading ? 'Uploading…' : 'Image'}
        </button>
        <input
          ref={imgInputRef}
          type="file"
          aria-label="Upload image"
          accept="image/*"
          className="hidden"
          onChange={e => {
            const file = e.target.files?.[0];
            if (file) handleImageFile(file);
            e.target.value = '';
          }}
        />

        {/* PCO insert */}
        <button
          onClick={() => setShowPco(true)}
          title="Insert Planning Center event, group, or registration"
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer transition-colors hover:bg-slate-100 hover:border-indigo-200 hover:text-indigo-700 dark:hover:bg-slate-600 dark:hover:border-indigo-500 dark:hover:text-indigo-300"
        >
          <img src="https://planningcenter.com/favicon.ico" alt="PCO" className="w-3.5 h-3.5" />
          Planning Center
        </button>

        <div className="ml-auto text-xs text-slate-400 dark:text-slate-500">
          Plain text or HTML · images supported
        </div>
      </div>

      {showPco && (
        <PcoNoteModal
          churchId={churchId}
          onInsert={html => { onPcoInsert(html); setShowPco(false); }}
          onClose={() => setShowPco(false)}
        />
      )}
    </>
  );
};

// ─── Editor ───────────────────────────────────────────────────────────────────

const NoteEditor: React.FC<{
  note: ChurchNote;
  church?: Church;
  onBack: () => void;
  onSaved: (note: ChurchNote) => void;
  showToast: (msg: string, type?: 'success' | 'error') => void;
}> = ({ note: initialNote, church, onBack, onSaved, showToast }) => {
  const [note, setNote] = useState<ChurchNote>(initialNote);
  const [isSaving, setIsSaving] = useState(false);
  const [lastSaved, setLastSaved] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);
  const [editorMode, setEditorMode] = useState<'edit' | 'preview'>('edit');
  const editorRef = useRef<SimpleRichTextEditorRef>(null);

  const update = (patch: Partial<ChurchNote>) => {
    setNote(prev => ({ ...prev, ...patch, updatedAt: Date.now() }));
  };

  /** Insert text/HTML at the current cursor position in the textarea */
  const insertAtCursor = useCallback((insertion: string) => {
    if (editorRef.current) {
        editorRef.current.insertHtml(insertion);
    } else {
        update({ content: note.content + '\n' + insertion });
    }
  }, [note.content]);

  const handleImageInsert = useCallback((url: string) => {
    insertAtCursor(`\n<img src="${url}" alt="Image" style="max-width:100%;border-radius:8px;margin:8px 0;" />\n`);
    showToast('Image inserted');
  }, [insertAtCursor, showToast]);

  const handlePcoInsert = useCallback((html: string) => {
    insertAtCursor('\n' + html + '\n');
    showToast('Planning Center content inserted');
    setEditorMode('preview');
  }, [insertAtCursor, showToast]);

  const save = useCallback(async (overrideStatus?: NoteStatus) => {
    setIsSaving(true);
    try {
      const toSave: ChurchNote = {
        ...note,
        status: overrideStatus ?? note.status,
        updatedAt: Date.now(),
      };
      await firestore.saveNote(toSave);
      setNote(toSave);
      setLastSaved(Date.now());
      onSaved(toSave);
      showToast(overrideStatus === 'published' ? 'Note published!' : 'Saved');
      return toSave;
    } catch (e: any) {
      showToast(e?.message || 'Save failed', 'error');
    } finally {
      setIsSaving(false);
    }
  }, [note, onSaved, showToast]);

  const handlePublishAndCopy = async () => {
    const saved = await save('published');
    if (saved) {
      try {
        await navigator.clipboard.writeText(publicUrl(saved.id));
        setCopied(true);
        setTimeout(() => setCopied(false), 3000);
        showToast('Link copied! Ready to send via SMS');
      } catch { /* ignore */ }
    }
  };

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(publicUrl(note.id));
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
      showToast('Link copied to clipboard!');
    } catch { /* ignore */ }
  };

  const isPublished = note.status === 'published';

  return (
    <div className="flex flex-col h-full">

      {/* ── Editor Header ── */}
      <div className="flex items-center justify-between px-6 py-3.5 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-700 shrink-0 flex-wrap gap-3">
        <div className="flex items-center gap-2.5">
          <button
            onClick={onBack}
            title="Back to notes"
            className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 flex items-center justify-center cursor-pointer text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-700 transition"
          >
            <ArrowLeft size={16} aria-hidden="true" />
          </button>
          <div className="flex items-center text-sm text-slate-500 dark:text-slate-400">
            <span className="cursor-pointer font-medium hover:text-slate-700 dark:hover:text-slate-200 transition" onClick={onBack}>Notes</span>
            <ChevronRight size={14} className="mx-1 text-slate-400 dark:text-slate-500" aria-hidden="true" />
            <span className="font-bold text-slate-800 dark:text-slate-100">{note.title || 'New Note'}</span>
          </div>
          {lastSaved && (
            <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-bold flex items-center gap-1">
              <CheckCircle size={10} aria-hidden="true" /> Saved
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {/* Status pill */}
          <div className={`flex items-center gap-1 text-xs font-bold px-3 py-1 rounded-full border ${
            isPublished
              ? 'bg-emerald-100 dark:bg-emerald-900/30 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-700'
              : 'bg-slate-100 dark:bg-slate-700 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-600'
          }`}>
            {isPublished ? <Globe size={11} aria-hidden="true" /> : <Lock size={11} aria-hidden="true" />}
            {isPublished ? 'Published' : 'Draft'}
          </div>

          {isPublished && (
            <button
              onClick={handleCopyLink}
              title="Copy public link"
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-indigo-200 dark:border-indigo-700 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-xs font-semibold cursor-pointer transition-colors"
            >
              {copied ? <CheckCircle size={13} aria-hidden="true" /> : <Link size={13} aria-hidden="true" />}
              {copied ? 'Copied!' : 'Copy Link'}
            </button>
          )}

          <button
            onClick={() => save('draft')}
            disabled={isSaving}
            className="flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-xs font-semibold cursor-pointer disabled:opacity-70 hover:bg-slate-50 dark:hover:bg-slate-700 transition"
          >
            {isSaving ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : <Clock size={13} aria-hidden="true" />}
            Save Draft
          </button>

          <button
            onClick={handlePublishAndCopy}
            disabled={isSaving}
            className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:hover:bg-indigo-600 shadow-sm text-white text-xs font-bold cursor-pointer disabled:opacity-70 transition-colors"
          >
            {isSaving ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : <Globe size={13} aria-hidden="true" />}
            Publish &amp; Copy Link
          </button>
        </div>
      </div>

      {/* ── Edit / Preview Toggle + Toolbar ── */}
      <div className="flex items-center bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 shrink-0">
        <div className="flex gap-0.5 p-1.5 bg-slate-100 dark:bg-slate-700 rounded-lg mx-4 my-2">
          <button
            onClick={() => setEditorMode('edit')}
            className={`px-3 py-1 rounded-md text-xs font-semibold transition ${
              editorMode === 'edit'
                ? 'bg-white dark:bg-slate-600 text-slate-800 dark:text-white shadow-sm'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
            }`}
          >
            Edit
          </button>
          <button
            onClick={() => setEditorMode('preview')}
            className={`px-3 py-1 rounded-md text-xs font-semibold transition ${
              editorMode === 'preview'
                ? 'bg-white dark:bg-slate-600 text-slate-800 dark:text-white shadow-sm'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
            }`}
          >
            <Eye size={11} className="inline mr-1 -mt-0.5" aria-hidden="true" />
            Preview
          </button>
        </div>
        {editorMode === 'edit' && (
          <EditorToolbar
            churchId={initialNote.churchId}
            onImageInsert={handleImageInsert}
            onPcoInsert={handlePcoInsert}
          />
        )}
      </div>

      {/* ── Editor Body ── */}
      <div className="flex-1 overflow-y-auto bg-slate-50 dark:bg-slate-950 flex justify-center px-4 py-8">
        <div className="w-full max-w-[720px]">

          {/* Church/author strip */}
          <div className="flex items-center gap-3 mb-5 px-4 py-2.5 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 text-sm text-slate-500 dark:text-slate-400">
            <div className="bg-indigo-600 dark:bg-indigo-500 w-8 h-8 rounded-full flex items-center justify-center text-white text-xs font-bold shrink-0">
              {(note.authorName || 'A').charAt(0).toUpperCase()}
            </div>
            <div className="flex-1">
              <input
                type="text"
                value={note.authorName}
                onChange={e => update({ authorName: e.target.value })}
                placeholder="Author name…"
                title="Author name"
                className="border-none outline-none text-sm font-bold text-slate-800 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 bg-transparent w-full"
              />
              <div className="text-xs text-slate-400 dark:text-slate-500 mt-px">
                {church?.name || 'Your Church'}
              </div>
            </div>
            <a
              href={publicUrl(note.id)}
              target="_blank"
              rel="noopener noreferrer"
              title="Preview public view"
              className="flex items-center gap-1 text-xs text-indigo-600 dark:text-indigo-400 font-semibold no-underline shrink-0 hover:underline"
            >
              <Eye size={12} aria-hidden="true" /> Preview
            </a>
          </div>

          {/* Title */}
          <textarea
            value={note.title}
            onChange={e => update({ title: e.target.value })}
            placeholder="Note title…"
            title="Note title"
            rows={2}
            className="w-full box-border text-[clamp(24px,4vw,34px)] font-extrabold text-slate-900 dark:text-white border-none outline-none bg-transparent resize-none leading-snug tracking-tight mb-5 font-[inherit] placeholder:text-slate-300 dark:placeholder:text-slate-600"
          />

          {/* Divider */}
          <div className="h-px mb-7 bg-gradient-to-r from-indigo-500/30 via-indigo-500/15 to-transparent dark:from-indigo-400/40 dark:via-indigo-400/15" />

          {/* Content — Edit or Preview */}
          {editorMode === 'edit' ? (
            <div className="min-h-[360px] flex flex-col">
              <SimpleRichTextEditor
                  ref={editorRef}
                  value={note.content}
                  onChange={content => update({ content })}
                  placeholder={`Write your note here…\n\nUse the toolbar above to insert images or Planning Center events.`}
                  minHeight="360px"
              />
            </div>
          ) : note.content ? (
            <div
              className="w-full min-h-[360px] text-base leading-[1.8] text-slate-600 dark:text-slate-300"
              dangerouslySetInnerHTML={{ __html: sanitizeHtml(upgradeLegacyPcoCards(note.content)) }}
            />
          ) : (
            <p className="w-full min-h-[360px] text-base text-slate-400 dark:text-slate-500">Nothing to preview yet.</p>
          )}

          {/* Tip */}
          {editorMode === 'edit' && (
            <div className="mt-5 px-3.5 py-2.5 bg-blue-50 dark:bg-blue-950/40 rounded-lg border border-blue-200 dark:border-blue-800 text-xs text-blue-700 dark:text-blue-300 flex items-start gap-2">
              <Lightbulb size={14} className="shrink-0 mt-px" aria-hidden="true" />
              <span>
                Click <strong>Publish &amp; Copy Link</strong> to make this note public and copy the URL for SMS.
                Use the toolbar above to insert images or Planning Center content cards.
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

// ─── Main Notes Manager ────────────────────────────────────────────────────────

interface NotesManagerProps {
  churchId: string;
  currentUser?: User;
  church?: Church;
}

export const NotesManager: React.FC<NotesManagerProps> = ({ churchId, currentUser, church }) => {
  const [notes, setNotes] = useState<ChurchNote[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [activeNote, setActiveNote] = useState<ChurchNote | null>(null);
  const [tab, setTab] = useState<'all' | 'draft' | 'published'>('all');
  const [toast, setToast] = useState<ToastMsg | null>(null);

  const showToast = (msg: string, type: 'success' | 'error' = 'success') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 4000);
  };

  useEffect(() => {
    setIsLoading(true);
    firestore.getNotes(churchId)
      .then(data => { setNotes(data); setIsLoading(false); })
      .catch(() => setIsLoading(false));
  }, [churchId]);

  const handleCreate = () => {
    const note: ChurchNote = {
      id: newNoteId(),
      churchId,
      title: '',
      content: '',
      authorId: currentUser?.id || '',
      authorName: currentUser?.name || '',
      status: 'draft',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    setNotes(prev => [note, ...prev]);
    setActiveNote(note);
  };

  const handleSaved = (updated: ChurchNote) => {
    setNotes(prev => prev.map(n => n.id === updated.id ? updated : n));
  };

  const handleDelete = async (note: ChurchNote) => {
    if (!confirm(`Delete "${note.title || 'this note'}"? This cannot be undone.`)) return;
    await firestore.deleteNote(note.id);
    setNotes(prev => prev.filter(n => n.id !== note.id));
    if (activeNote?.id === note.id) setActiveNote(null);
    showToast('Note deleted');
  };

  const handleCopyLink = async (note: ChurchNote, e?: React.MouseEvent) => {
    e?.stopPropagation();
    try {
      await navigator.clipboard.writeText(publicUrl(note.id));
      showToast('Link copied! Ready to send via SMS');
    } catch {
      showToast('Could not copy link', 'error');
    }
  };

  const filtered = notes.filter(n => {
    if (tab === 'draft') return n.status === 'draft';
    if (tab === 'published') return n.status === 'published';
    return true;
  });

  const counts = {
    all: notes.length,
    draft: notes.filter(n => n.status === 'draft').length,
    published: notes.filter(n => n.status === 'published').length,
  };

  if (activeNote) {
    return (
      <>
        <NoteEditor
          note={activeNote}
          church={church}
          onBack={() => setActiveNote(null)}
          onSaved={handleSaved}
          showToast={showToast}
        />
        {toast && <ToastBar toast={toast} />}
      </>
    );
  }

  return (
    <>
      <ToolPage>

        {/* Header */}
        <ToolHeader
          tool="notes"
          description="Create shareable notes — send public links via SMS"
          actions={
            <ToolButton variant="primary" icon={Plus} onClick={handleCreate}>
              Create Note
            </ToolButton>
          }
        />

        {/* Tabs */}
        <ToolTabs
          ariaLabel="Filter notes by status"
          value={tab}
          onChange={setTab}
          className="mb-5"
          tabs={[
            { value: 'all', label: 'All', icon: FileText, count: counts.all },
            { value: 'draft', label: 'Drafts', icon: Lock, count: counts.draft },
            { value: 'published', label: 'Published', icon: Globe, count: counts.published },
          ]}
        />

        {/* Content */}
        {isLoading ? (
          <div className="text-center py-16 text-slate-400 dark:text-slate-500">
            <Loader2 size={28} className="animate-spin mx-auto mb-3 block" aria-hidden="true" />
            <p className="text-sm">Loading notes…</p>
          </div>
        ) : filtered.length === 0 ? (
          <ToolEmptyState
            icon={FileText}
            title={tab === 'published' ? 'No published notes yet' : tab === 'draft' ? 'No drafts' : 'No notes yet'}
            description="Create your first note to start sharing with your congregation"
            action={tab !== 'published' && (
              <ToolButton variant="primary" icon={Plus} onClick={handleCreate}>
                Create Note
              </ToolButton>
            )}
          />
        ) : (
          <div className="flex flex-col gap-3">
            {filtered.map(note => (
              <NoteCard
                key={note.id}
                note={note}
                onEdit={() => setActiveNote(note)}
                onDelete={() => handleDelete(note)}
                onCopyLink={e => handleCopyLink(note, e)}
              />
            ))}
          </div>
        )}
      </ToolPage>

      {toast && <ToastBar toast={toast} />}
    </>
  );
};

// ─── Toast ────────────────────────────────────────────────────────────────────

const ToastBar: React.FC<{ toast: ToastMsg }> = ({ toast }) => (
  <div
    role="status"
    className={`fixed top-5 left-1/2 -translate-x-1/2 z-[9999] flex items-center gap-2 px-5 py-3 rounded-2xl text-white text-sm font-bold shadow-2xl whitespace-nowrap ${
      toast.type === 'error' ? 'bg-red-600 dark:bg-red-500' : 'bg-emerald-600 dark:bg-emerald-500'
    }`}
  >
    {toast.type === 'error'
      ? <CircleAlert size={16} aria-hidden="true" />
      : <CheckCircle size={16} aria-hidden="true" />}
    {toast.msg}
  </div>
);
