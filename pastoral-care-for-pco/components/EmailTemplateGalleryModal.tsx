import React, { useState, useMemo } from 'react';
import { X, Search, Sparkles, Clock, Trash2, FileText, Bookmark, CheckCircle2, Plus } from 'lucide-react';
import {
  ALL_EMAIL_TEMPLATES,
  EMAIL_TEMPLATE_CATEGORIES,
  EmailTemplateDefinition,
} from '../constants/emailTemplates';
import { Church, SavedEmailTemplate, TemplateSettings } from '../types';
import { EmailPreview } from './EmailPreview';
import type { EmailBlock } from './EmailBuilder';

export interface SelectedEmailTemplatePayload {
  name: string;
  subject: string;
  previewText?: string;
  blocks: EmailBlock[];
  templateSettings?: TemplateSettings;
}

interface Props {
  church?: Church;
  savedTemplates: SavedEmailTemplate[];
  onUseTemplate: (payload: SelectedEmailTemplatePayload) => void;
  onStartBlank: () => void;
  onDeleteSaved?: (templateId: string) => Promise<void>;
  onClose: () => void;
  defaultSettings: TemplateSettings;
}

type GalleryItem =
  | { source: 'builtin'; def: EmailTemplateDefinition }
  | { source: 'saved'; saved: SavedEmailTemplate };

export const EmailTemplateGalleryModal: React.FC<Props> = ({
  church,
  savedTemplates,
  onUseTemplate,
  onStartBlank,
  onDeleteSaved,
  onClose,
  defaultSettings,
}) => {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<string>('all');
  const [selectedKey, setSelectedKey] = useState<string>('builtin:nl_weekly_update');

  const baseSettings: TemplateSettings = useMemo(() => ({
    ...defaultSettings,
    churchName: church?.name || '',
    footer: `© ${new Date().getFullYear()} ${church?.name || 'Church Name'}`,
    ...(church?.emailBrandKit || {}),
  }), [defaultSettings, church]);

  const items: GalleryItem[] = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list: GalleryItem[] = [];

    if (category === 'all' || category === 'saved') {
      savedTemplates.forEach(s => {
        if (!q || s.name.toLowerCase().includes(q) || (s.subject || '').toLowerCase().includes(q) || (s.description || '').toLowerCase().includes(q)) {
          list.push({ source: 'saved', saved: s });
        }
      });
    }

    if (category !== 'saved') {
      ALL_EMAIL_TEMPLATES.forEach(def => {
        if (category !== 'all' && def.category !== category) return;
        if (
          !q ||
          def.name.toLowerCase().includes(q) ||
          def.description.toLowerCase().includes(q) ||
          def.subject.toLowerCase().includes(q) ||
          (def.sequenceName || '').toLowerCase().includes(q) ||
          (def.recommendedTiming || '').toLowerCase().includes(q)
        ) {
          list.push({ source: 'builtin', def });
        }
      });
    }
    return list;
  }, [search, category, savedTemplates]);

  const selectedItem: GalleryItem | null = useMemo(() => {
    const found = items.find(it =>
      it.source === 'builtin'
        ? `builtin:${it.def.id}` === selectedKey
        : `saved:${it.saved.id}` === selectedKey
    );
    return found || items[0] || null;
  }, [items, selectedKey]);

  const previewBlocks: EmailBlock[] = useMemo(() => {
    if (!selectedItem) return [];
    if (selectedItem.source === 'saved') return (selectedItem.saved.blocks || []) as EmailBlock[];
    return selectedItem.def.buildBlocks(church?.name);
  }, [selectedItem, church?.name]);

  const previewSettings: TemplateSettings = useMemo(() => {
    if (selectedItem?.source === 'saved' && selectedItem.saved.templateSettings) {
      return { ...baseSettings, ...selectedItem.saved.templateSettings };
    }
    return baseSettings;
  }, [selectedItem, baseSettings]);

  const handleApplySelected = () => {
    if (!selectedItem) return;
    if (selectedItem.source === 'saved') {
      const s = selectedItem.saved;
      onUseTemplate({
        name: s.name,
        subject: s.subject || s.name,
        previewText: s.previewText || '',
        blocks: JSON.parse(JSON.stringify(s.blocks || [])),
        templateSettings: s.templateSettings ? { ...baseSettings, ...s.templateSettings } : baseSettings,
      });
    } else {
      const d = selectedItem.def;
      onUseTemplate({
        name: d.name,
        subject: d.subject.replace(/\{churchName\}/g, church?.name || 'Our Church'),
        previewText: d.previewText,
        blocks: d.buildBlocks(church?.name),
        templateSettings: baseSettings,
      });
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-3 sm:p-6" onClick={onClose}>
      <div
        className="w-full max-w-6xl h-[90vh] bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 flex flex-col overflow-hidden"
        onClick={e => e.stopPropagation()}
      >
        {/* Top Bar */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Sparkles size={16} className="text-indigo-500" />
              Church Email Template Gallery
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Start from a proven newsletter layout, a pastoral sequence, your saved templates, or a blank canvas.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onStartBlank}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition"
            >
              <Plus size={13} /> Start Blank
            </button>
            <button
              type="button"
              onClick={onClose}
              title="Close gallery"
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Search & Category Pills */}
        <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 space-y-2.5 shrink-0">
          <div className="relative max-w-md">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search newsletters, welcome, giving, volunteers, holiday…"
              className="w-full pl-9 pr-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {EMAIL_TEMPLATE_CATEGORIES.map(c => {
              const count = c.id === 'saved'
                ? savedTemplates.length
                : c.id === 'all'
                  ? ALL_EMAIL_TEMPLATES.length + savedTemplates.length
                  : ALL_EMAIL_TEMPLATES.filter(t => t.category === c.id).length;
              const active = category === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setCategory(c.id)}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-semibold transition ${
                    active
                      ? 'bg-indigo-600 text-white shadow-xs'
                      : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:border-indigo-300'
                  }`}
                >
                  {c.label} <span className="opacity-70">({count})</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Split Body: Template List (left) + Live Brand-Kit Preview (right) */}
        <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden">
          {/* Left list */}
          <div className="w-full md:w-[360px] shrink-0 border-r border-slate-200 dark:border-slate-800 overflow-y-auto p-3 space-y-2">
            {items.length === 0 ? (
              <div className="text-center py-12 px-4 text-slate-400">
                <FileText size={28} className="mx-auto mb-2 opacity-40" />
                <p className="text-xs font-semibold text-slate-500">No templates match your filter</p>
                {category === 'saved' && (
                  <p className="text-[11px] mt-1">Open any campaign and click “Save as Template” to reuse it here.</p>
                )}
              </div>
            ) : (
              items.map(item => {
                const key = item.source === 'builtin' ? `builtin:${item.def.id}` : `saved:${item.saved.id}`;
                const isSelected = selectedItem && (
                  (selectedItem.source === 'builtin' && item.source === 'builtin' && selectedItem.def.id === item.def.id) ||
                  (selectedItem.source === 'saved' && item.source === 'saved' && selectedItem.saved.id === item.saved.id)
                );

                if (item.source === 'saved') {
                  const s = item.saved;
                  return (
                    <div
                      key={key}
                      onClick={() => setSelectedKey(key)}
                      className={`p-3 rounded-xl border cursor-pointer transition group ${
                        isSelected
                          ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/40'
                          : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:border-indigo-300'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/50 px-1.5 py-0.5 rounded">
                            <Bookmark size={9} /> Saved Template
                          </span>
                          <div className="text-xs font-bold text-slate-900 dark:text-white mt-1 truncate">{s.name}</div>
                          {s.subject && <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">{s.subject}</div>}
                        </div>
                        {onDeleteSaved && (
                          <button
                            type="button"
                            onClick={e => {
                              e.stopPropagation();
                              if (confirm(`Delete saved template "${s.name}"?`)) onDeleteSaved(s.id);
                            }}
                            title="Delete saved template"
                            className="p-1 text-slate-400 hover:text-red-500 rounded opacity-0 group-hover:opacity-100 transition"
                          >
                            <Trash2 size={13} />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                }

                const d = item.def;
                return (
                  <div
                    key={key}
                    onClick={() => setSelectedKey(key)}
                    className={`p-3 rounded-xl border cursor-pointer transition ${
                      isSelected
                        ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/40'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:border-indigo-300'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className={`text-[10px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded ${
                        d.kind === 'newsletter'
                          ? 'bg-indigo-100 dark:bg-indigo-900/50 text-indigo-700 dark:text-indigo-300'
                          : 'bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                      }`}>
                        {d.kind === 'newsletter' ? 'Full Newsletter' : d.sequenceName || d.category}
                      </span>
                      {d.recommendedTiming && (
                        <span className="text-[10px] text-slate-400 inline-flex items-center gap-0.5">
                          <Clock size={9} /> {d.recommendedTiming}
                        </span>
                      )}
                    </div>
                    <div className="text-xs font-bold text-slate-900 dark:text-white mt-1">{d.name}</div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2 mt-0.5">{d.description}</div>
                  </div>
                );
              })
            )}
          </div>

          {/* Right live preview */}
          <div className="flex-1 min-w-0 flex flex-col bg-slate-100 dark:bg-slate-950 overflow-hidden">
            {selectedItem ? (
              <>
                <div className="px-5 py-3 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0">
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-bold text-slate-900 dark:text-white truncate">
                      {selectedItem.source === 'builtin' ? selectedItem.def.name : selectedItem.saved.name}
                    </div>
                    {selectedItem.source === 'builtin' && (
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        <strong className="text-slate-700 dark:text-slate-300">Why it works:</strong> {selectedItem.def.whyItWorks}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={handleApplySelected}
                    className="shrink-0 flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-sm transition"
                  >
                    <CheckCircle2 size={14} /> Use This Template
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto p-5">
                  <div className="max-w-xl mx-auto">
                    <EmailPreview
                      blocks={previewBlocks}
                      settings={previewSettings}
                      churchLogoUrl={church?.logoUrl}
                      churchName={church?.name}
                      showViewportToggle
                      subject={selectedItem.source === 'builtin'
                        ? selectedItem.def.subject.replace(/\{churchName\}/g, church?.name || 'Our Church')
                        : selectedItem.saved.subject}
                      previewText={selectedItem.source === 'builtin' ? selectedItem.def.previewText : selectedItem.saved.previewText}
                      fromName={church?.emailSettings?.fromName || church?.name}
                    />
                  </div>
                </div>
              </>
            ) : (
              <div className="flex-1 flex items-center justify-center text-slate-400 text-sm">
                Select a template to preview
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
