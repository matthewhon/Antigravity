/**
 * AI Build Page Modal for Barnabas Website Studio.
 *
 * Dedicated single-page builder (completely separate from AI Review Site):
 * - Import From URL: faithfully recreates ONLY what exists on a single external URL
 *   (or optionally modernizes matching links into live Barnabas widgets)
 * - Describe a Page: builds a single page from a natural-language prompt or starter blueprint
 * - Optional multi-select picker for all 24 live Barnabas Website Tool widgets
 */
import React, { useEffect, useMemo, useState } from 'react';
import {
  Sparkles,
  Globe,
  Loader2,
  CheckCircle2,
  AlertCircle,
  X,
  ArrowRight,
  ArrowLeft,
  RefreshCw,
  Wand2,
  Layers,
  Check,
  FilePlus2,
} from 'lucide-react';
import { getAuthJsonHeaders } from '../../services/authHeaders';
import { BARNABAS_TOOL_GROUPS, MINISTRIES_LIST_LAYOUTS, SITE_BLOCK_CATALOG } from '../../constants/siteThemes';
import type {
  AiPageBlueprintSuggestion,
  NativeToolBlockType,
  SiteBlock,
  SiteBlockType,
  SiteNavItem,
  SitePage,
} from '../../types/siteBuilder';
import type { StudioToolsInventory } from './BlockInspectorPanel';

interface AiPageBuilderModalProps {
  churchId: string;
  churchName: string;
  pages: SitePage[];
  activePage: SitePage | null;
  tools: StudioToolsInventory;
  initialMode?: 'create' | 'append' | 'replace';
  initialUrl?: string;
  onClose: () => void;
  onCommitted: (result: {
    page: SitePage;
    navigation?: SiteNavItem[];
    mode: 'create' | 'append' | 'replace';
  }) => void;
}

interface GeneratedResult {
  page: SitePage;
  summary: string;
  toolsBound: string[];
  imagesImported: number;
  crawledSourceUrl?: string;
  importMode?: 'faithful' | 'modernize';
  usedFallback?: boolean;
}

function getWidgetReadyStatus(type: NativeToolBlockType, tools: StudioToolsInventory): boolean {
  switch (type) {
    case 'tool_events':
      return Boolean(tools.hasPcoEvents);
    case 'tool_featured_event':
      return Boolean(tools.featuredEvent?.eventId || tools.hasPcoEvents);
    case 'tool_registrations':
      return Boolean(tools.hasPcoRegistrations);
    case 'tool_groups':
      return Boolean(tools.hasPcoGroups);
    case 'tool_form':
      return tools.forms.length > 0;
    case 'tool_forms_directory':
      return tools.forms.length + (tools.pcoForms?.length || 0) > 0;
    case 'tool_bulletin':
      return (tools.bulletins || []).some(b => b.status === 'published');
    case 'tool_sermon_notes':
      return (tools.notes || []).some(n => n.status === 'published');
    case 'tool_poll':
      return (tools.polls || []).some(p => p.status === 'active');
    case 'tool_pledge_campaign':
      return tools.pledgeCampaigns.length > 0;
    case 'tool_newsletter':
      return tools.newsletterWidgets.length > 0;
    case 'tool_photo_gallery':
      return tools.photoAlbums.length > 0;
    case 'tool_photo_upload':
      return (tools.uploadAlbums || []).length > 0;
    case 'tool_giving':
      return Boolean(tools.churchGivingUrl);
    case 'tool_prayer_request':
    case 'tool_assessment':
    case 'tool_youtube_live':
    case 'tool_livestream_banner':
    case 'tool_custom_html':
      return true;
    default:
      return false;
  }
}

function describeBlockBinding(block: SiteBlock, tools: StudioToolsInventory): string | null {
  if (!block.type.startsWith('tool_')) return null;
  const d = block.data || {};
  switch (block.type) {
    case 'tool_bulletin':
      return d.bulletinId ? 'Pinned Digital Bulletin' : 'Auto-latest published Digital Bulletin';
    case 'tool_sermon_notes':
      return d.noteId ? 'Pinned Sermon Notes' : 'Auto-latest published Sermon Notes';
    case 'tool_form': {
      const f = tools.forms.find(x => x.id === d.formId);
      return f ? `Bound Form: ${f.title}` : 'Built-in visitor inquiry form';
    }
    case 'tool_forms_directory':
      return 'Live Barnabas + PCO Forms Hub';
    case 'tool_pledge_campaign': {
      const c = tools.pledgeCampaigns.find(x => x.id === d.campaignId);
      return c ? `Live Campaign: ${c.title}` : 'Live PCO Pledge Campaign';
    }
    case 'tool_poll': {
      const p = (tools.polls || []).find(x => x.id === d.pollId);
      return p ? `Live Poll: ${p.title}` : 'Interactive Church Poll';
    }
    case 'tool_newsletter': {
      const n = tools.newsletterWidgets.find(x => x.id === d.widgetId);
      return n ? `Bound List: ${n.title}` : 'Barnabas Newsletter Signup';
    }
    case 'tool_photo_gallery': {
      const a = tools.photoAlbums.find(x => x.id === d.albumId || x.publicGalleryToken === d.galleryToken);
      return a ? `Album: ${a.title}` : 'Live Photo Gallery';
    }
    case 'tool_photo_upload': {
      const a = (tools.uploadAlbums || []).find(x => x.id === d.albumId || x.guestUploadToken === d.uploadToken);
      return a ? `Upload Album: ${a.title}` : 'Guest Photo Uploader';
    }
    case 'tool_featured_event':
      return d.eventId ? 'Pinned Featured Event + Countdown' : 'Auto Featured PCO Event + Countdown';
    case 'tool_events':
      return `Live PCO Events (${d.layout || 'cards'})`;
    case 'tool_registrations':
      return 'Live PCO Registrations';
    case 'tool_groups':
      return 'Live PCO Groups Directory';
    case 'tool_assessment':
      return `Assessment: ${String(d.assessmentType || 'gifts').toUpperCase()}`;
    case 'tool_prayer_request':
      return d.showPrayerWall ? 'Prayer Intake + Live Prayer Wall' : 'Private Pastoral Prayer Form';
    case 'tool_youtube_live':
      return d.offlineBehavior === 'hide' || !d.offlineBehavior
        ? 'YouTube Live Player (Auto-shows when live)'
        : `YouTube Live Player (Offline: ${d.offlineBehavior})`;
    case 'tool_livestream_banner':
      return d.streamUrl ? 'Live Stream + Service Countdown' : 'YouTube Live + Service Countdown';
    case 'tool_podcast':
      return d.rssFeedUrl ? 'Connected Podcast RSS Audio Player' : 'Podcast Audio Player & Subscribe Links';
    case 'tool_youtube_featured':
      return d.videoId ? `Pinned Video (${d.videoId})` : 'Featured YouTube Video';
    case 'tool_youtube_playlists':
      return `YouTube Playlists (${d.displayMode || 'series_grid'})`;
    case 'tool_youtube_shorts':
      return 'YouTube Shorts Shelf';
    case 'tool_sermons':
      return `YouTube Sermons (${d.layout || 'archive'})`;
    case 'tool_giving':
      return d.givingUrl ? 'Connected Online Giving Portal' : 'Online Giving Banner';
    case 'tool_custom_html':
      return d.label || 'Sandboxed HTML Embed';
    default:
      return null;
  }
}

export const AiPageBuilderModal: React.FC<AiPageBuilderModalProps> = ({
  churchId,
  churchName,
  activePage,
  tools,
  initialMode = 'create',
  initialUrl = '',
  onClose,
  onCommitted,
}) => {
  const [suggestions, setSuggestions] = useState<AiPageBlueprintSuggestion[]>([]);
  const [loadingSuggestions, setLoadingSuggestions] = useState(true);

  const [mode, setMode] = useState<'create' | 'append' | 'replace'>(initialMode);
  const [sourceTab, setSourceTab] = useState<'url' | 'prompt'>(
    initialUrl.trim() ? 'url' : 'prompt'
  );

  // Separate state per tab so blueprint prompts/widgets never leak into a URL import
  const [prompt, setPrompt] = useState('');
  const [promptWidgets, setPromptWidgets] = useState<SiteBlockType[]>([]);
  const [showBlueprints, setShowBlueprints] = useState(false);

  const [sourceUrl, setSourceUrl] = useState(initialUrl);
  const [urlNotes, setUrlNotes] = useState('');
  const [importMode, setImportMode] = useState<'faithful' | 'modernize'>('faithful');
  const [urlWidgets, setUrlWidgets] = useState<SiteBlockType[]>([]);

  const [titleInput, setTitleInput] = useState('');
  const [slugInput, setSlugInput] = useState('');
  const [showInNav, setShowInNav] = useState(true);
  const [showAllWidgets, setShowAllWidgets] = useState(false);

  const selectedWidgets = sourceTab === 'url' ? urlWidgets : promptWidgets;
  const setSelectedWidgets = sourceTab === 'url' ? setUrlWidgets : setPromptWidgets;

  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<GeneratedResult | null>(null);

  // Editable review state for Step 2
  const [reviewTitle, setReviewTitle] = useState('');
  const [reviewNavLabel, setReviewNavLabel] = useState('');
  const [reviewSlug, setReviewSlug] = useState('');
  const [reviewMeta, setReviewMeta] = useState('');
  const [includedBlockIds, setIncludedBlockIds] = useState<Record<string, boolean>>({});

  // Close on Escape when idle
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !generating && !saving) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [generating, saving, onClose]);

  // Fetch tenant-specific page suggestions
  useEffect(() => {
    let active = true;
    setLoadingSuggestions(true);
    getAuthJsonHeaders()
      .then(headers =>
        fetch(`/api/site-builder/ai-page-suggestions?churchId=${encodeURIComponent(churchId)}`, { headers })
      )
      .then(r => (r.ok ? r.json() : null))
      .then(data => {
        if (active && Array.isArray(data?.suggestions)) {
          setSuggestions(data.suggestions);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoadingSuggestions(false);
      });
    return () => {
      active = false;
    };
  }, [churchId]);

  const toolGroupsWithItems = useMemo(() => {
    const toolItems = SITE_BLOCK_CATALOG.filter(b => b.category === 'barnabas_tool');
    return BARNABAS_TOOL_GROUPS.map(group => ({
      group,
      items: toolItems.filter(b => (b.toolGroup || 'photos_embeds') === group.id),
    })).filter(g => g.items.length > 0);
  }, []);

  const toggleWidget = (type: SiteBlockType) => {
    setSelectedWidgets(prev =>
      prev.includes(type) ? prev.filter(w => w !== type) : [...prev, type]
    );
  };

  const applySuggestion = (s: AiPageBlueprintSuggestion) => {
    setSourceTab('prompt');
    setPrompt(s.prompt);
    setTitleInput(s.title);
    setSlugInput(s.slug);
    setPromptWidgets(s.recommendedWidgets);
    setError('');
  };

  const handleGenerate = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const isUrlMode = sourceTab === 'url';
    const activePrompt = isUrlMode ? urlNotes.trim() : prompt.trim();
    const activeUrl = isUrlMode ? sourceUrl.trim() : '';
    const activeWidgets = isUrlMode ? urlWidgets : promptWidgets;

    if (isUrlMode && !activeUrl) {
      setError('Paste the exact page URL you want to import.');
      return;
    }
    if (!isUrlMode && !activePrompt && activeWidgets.length === 0) {
      setError('Describe the page you want AI to build or choose a starter template.');
      return;
    }
    setGenerating(true);
    setError('');
    try {
      const headers = await getAuthJsonHeaders();
      const resp = await fetch('/api/site-builder/ai-build-page', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          churchId,
          prompt: activePrompt,
          sourceUrl: activeUrl || undefined,
          importMode: isUrlMode ? importMode : undefined,
          title: titleInput.trim() || undefined,
          slug: slugInput.trim() || undefined,
          preferredWidgets: activeWidgets,
          targetMode: mode,
        }),
      });
      const json = await resp.json();
      if (!resp.ok || !json.page) {
        throw new Error(json.error || 'AI page generation failed');
      }
      setResult(json);
      setReviewTitle(json.page.title || '');
      setReviewNavLabel(json.page.navLabel || '');
      setReviewSlug(json.page.slug || '');
      setReviewMeta(json.page.metaDescription || '');
      const checks: Record<string, boolean> = {};
      for (const blk of json.page.draftBlocks || []) checks[blk.id] = true;
      setIncludedBlockIds(checks);
    } catch (err: any) {
      setError(err?.message || 'Unable to generate page.');
    } finally {
      setGenerating(false);
    }
  };

  const handleCommit = async () => {
    if (!result) return;
    const chosenBlocks = result.page.draftBlocks.filter(b => includedBlockIds[b.id] !== false);
    if (chosenBlocks.length === 0) {
      setError('Keep at least one section selected before saving.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const headers = await getAuthJsonHeaders();
      const resp = await fetch('/api/site-builder/ai-build-page/commit', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          churchId,
          mode,
          targetPageId: mode === 'create' ? undefined : activePage?.id,
          showInNav,
          page: {
            ...result.page,
            title: reviewTitle.trim() || result.page.title,
            navLabel: reviewNavLabel.trim() || result.page.navLabel,
            slug: reviewSlug.trim() || result.page.slug,
            metaDescription: reviewMeta.trim(),
            draftBlocks: chosenBlocks,
          },
        }),
      });
      const json = await resp.json();
      if (!resp.ok || !json.page) {
        throw new Error(json.error || 'Failed to save generated page');
      }
      onCommitted({ page: json.page, navigation: json.navigation, mode });
    } catch (err: any) {
      setError(err?.message || 'Could not save page.');
    } finally {
      setSaving(false);
    }
  };

  const selectedCount = result
    ? result.page.draftBlocks.filter(b => includedBlockIds[b.id] !== false).length
    : 0;

  const updateGeneratedBlockData = (blockId: string, patch: Record<string, any>) => {
    setResult(prev => {
      if (!prev) return prev;
      return {
        ...prev,
        page: {
          ...prev.page,
          draftBlocks: prev.page.draftBlocks.map(b =>
            b.id === blockId ? { ...b, data: { ...(b.data || {}), ...patch } } : b
          ),
        },
      };
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="ai-page-builder-title"
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
      onClick={() => {
        if (!generating && !saving) onClose();
      }}
    >
      <div
        className="w-full max-w-4xl bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden my-auto max-h-[92dvh] flex flex-col"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="shrink-0 px-6 py-5 bg-gradient-to-r from-indigo-600 via-violet-600 to-slate-900 text-white relative">
          {!generating && !saving && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close AI Page Builder"
              className="absolute top-4 right-4 p-1.5 rounded-lg bg-white/10 hover:bg-white/20 transition"
            >
              <X size={18} />
            </button>
          )}
          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/15 text-[11px] font-bold mb-2">
            <Wand2 size={12} /> AI Build Page · Single-Page Builder
          </div>
          <h2 id="ai-page-builder-title" className="text-xl sm:text-2xl font-bold tracking-tight">
            {result ? 'Review & Customize Your AI-Built Page' : `Build a Single Page for ${churchName}`}
          </h2>
          <p className="text-xs sm:text-sm text-indigo-100 mt-1 max-w-2xl">
            {result
              ? 'Toggle sections on/off, adjust the title or URL slug, then open it straight in the WYSIWYG Studio.'
              : 'Import an existing page URL faithfully or describe a new page from scratch — focused strictly on this page, separate from AI Review Site.'}
          </p>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5">
          {!result ? (
            <form onSubmit={handleGenerate} className="space-y-5">
              {/* Destination selector */}
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 mr-1">
                  Action:
                </span>
                <button
                  type="button"
                  onClick={() => setMode('create')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition inline-flex items-center gap-1.5 ${
                    mode === 'create'
                      ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <FilePlus2 size={13} /> Create New Page
                </button>
                {activePage && (
                  <>
                    <button
                      type="button"
                      onClick={() => setMode('append')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition ${
                        mode === 'append'
                          ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      + Add to &ldquo;{activePage.navLabel || activePage.title}&rdquo;
                    </button>
                    <button
                      type="button"
                      onClick={() => setMode('replace')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition ${
                        mode === 'replace'
                          ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300'
                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      Rebuild &ldquo;{activePage.navLabel || activePage.title}&rdquo;
                    </button>
                  </>
                )}
              </div>

              {/* Source Switcher: Import From URL vs Describe a Page */}
              <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700">
                <button
                  type="button"
                  aria-pressed={sourceTab === 'url'}
                  onClick={() => {
                    setSourceTab('url');
                    setShowAllWidgets(false);
                    setError('');
                  }}
                  className={`px-3 py-2.5 rounded-lg text-xs font-bold transition flex items-center justify-center gap-2 ${
                    sourceTab === 'url'
                      ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 shadow-xs ring-1 ring-indigo-500/25'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Globe size={14} /> Import From Existing URL
                </button>
                <button
                  type="button"
                  aria-pressed={sourceTab === 'prompt'}
                  onClick={() => {
                    setSourceTab('prompt');
                    setShowAllWidgets(false);
                    setError('');
                  }}
                  className={`px-3 py-2.5 rounded-lg text-xs font-bold transition flex items-center justify-center gap-2 ${
                    sourceTab === 'prompt'
                      ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 shadow-xs ring-1 ring-indigo-500/25'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Sparkles size={14} /> Describe a New Page
                </button>
              </div>

              {sourceTab === 'url' ? (
                <div className="space-y-4">
                  <div>
                    <label className="block text-[11px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
                      Single Page URL to Import
                    </label>
                    <div className="relative">
                      <Globe size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                      <input
                        type="text"
                        value={sourceUrl}
                        onChange={e => setSourceUrl(e.target.value)}
                        placeholder="https://oldchurch.org/links or https://churchfunnels..."
                        className="w-full pl-10 pr-3.5 py-2.5 text-xs sm:text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:ring-2 focus:ring-indigo-500 outline-none"
                      />
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1">
                      Scans only this single page, hosts its real photos, and builds matching Studio sections without auditing or adding unrelated site content.
                    </p>
                  </div>

                  {/* Fidelity Selector */}
                  <div className="grid sm:grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      aria-pressed={importMode === 'faithful'}
                      onClick={() => setImportMode('faithful')}
                      className={`p-3.5 rounded-xl border text-left transition ${
                        importMode === 'faithful'
                          ? 'border-indigo-500 bg-indigo-50/80 dark:bg-indigo-950/50 ring-2 ring-indigo-500/20'
                          : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/30 hover:border-indigo-300'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-900 dark:text-white">
                          Match Source Page Only
                        </span>
                        <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300">
                          Recommended
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-1 leading-snug">
                        Recreates only the headings, copy, buttons, links, photos &amp; embeds actually on this URL. Keeps outbound link buttons as links — no extra sections added.
                      </p>
                    </button>

                    <button
                      type="button"
                      aria-pressed={importMode === 'modernize'}
                      onClick={() => setImportMode('modernize')}
                      className={`p-3.5 rounded-xl border text-left transition ${
                        importMode === 'modernize'
                          ? 'border-indigo-500 bg-indigo-50/80 dark:bg-indigo-950/50 ring-2 ring-indigo-500/20'
                          : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/30 hover:border-indigo-300'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-900 dark:text-white">
                          Modernize With Live Widgets
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-1 leading-snug">
                        Stays scoped to this page&rsquo;s topics, while upgrading matching giving, form, prayer, or media links into interactive Barnabas widgets.
                      </p>
                    </button>
                  </div>

                  <div className="grid md:grid-cols-12 gap-4">
                    <div className={mode === 'create' ? 'md:col-span-7 space-y-1.5' : 'md:col-span-12 space-y-1.5'}>
                      <label className="block text-[11px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Optional Adjustments (Optional)
                      </label>
                      <textarea
                        rows={2}
                        value={urlNotes}
                        onChange={e => setUrlNotes(e.target.value)}
                        placeholder="e.g. Keep mobile stacked button layout, skip placeholder graphics, or rename the heading..."
                        className="w-full px-3.5 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:ring-2 focus:ring-indigo-500 outline-none"
                      />
                    </div>
                    {mode === 'create' && (
                      <div className="md:col-span-5 grid grid-cols-2 gap-2 content-start">
                        <div>
                          <label className="block text-[10px] font-bold text-slate-500 mb-1">
                            Page Title (Optional)
                          </label>
                          <input
                            type="text"
                            value={titleInput}
                            onChange={e => setTitleInput(e.target.value)}
                            placeholder="e.g. Quick Links"
                            className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-slate-500 mb-1">
                            URL Slug (Optional)
                          </label>
                          <input
                            type="text"
                            value={slugInput}
                            onChange={e => setSlugInput(e.target.value)}
                            placeholder="/links"
                            className="w-full px-2.5 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="grid md:grid-cols-12 gap-4">
                    <div className={mode === 'create' ? 'md:col-span-8 space-y-1.5' : 'md:col-span-12 space-y-1.5'}>
                      <label className="block text-[11px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        What Page Should AI Build?
                      </label>
                      <textarea
                        rows={4}
                        value={prompt}
                        onChange={e => setPrompt(e.target.value)}
                        placeholder="e.g. Build a simple mobile Quick Links page with Give, Connect Card, and Prayer Request buttons — or a Sunday Hub with our livestream, bulletin, and sermon notes..."
                        className="w-full px-3.5 py-2.5 text-xs sm:text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:ring-2 focus:ring-indigo-500 outline-none"
                      />
                    </div>
                    {mode === 'create' && (
                      <div className="md:col-span-4 space-y-2.5">
                        <div>
                          <label className="block text-[10px] font-bold text-slate-500 mb-1">
                            Page Title (Optional)
                          </label>
                          <input
                            type="text"
                            value={titleInput}
                            onChange={e => setTitleInput(e.target.value)}
                            placeholder="e.g. Sunday Hub"
                            className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-slate-500 mb-1">
                            URL Slug (Optional)
                          </label>
                          <input
                            type="text"
                            value={slugInput}
                            onChange={e => setSlugInput(e.target.value)}
                            placeholder="/sunday"
                            className="w-full px-2.5 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Optional Starter Page Blueprints (collapsed by default so AI Build Page stays distinct from AI Review Site) */}
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 bg-slate-50/50 dark:bg-slate-800/25">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                          Starter Page Templates (Optional)
                        </span>
                        {loadingSuggestions && <Loader2 size={12} className="animate-spin text-indigo-500" />}
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowBlueprints(v => !v)}
                        className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline shrink-0"
                      >
                        {showBlueprints ? 'Hide templates' : 'Browse quick templates'}
                      </button>
                    </div>
                    {showBlueprints && (
                      <div className="grid sm:grid-cols-3 gap-2 mt-2.5">
                        {suggestions.slice(0, 6).map(s => {
                          const active = prompt === s.prompt;
                          return (
                            <button
                              key={s.id}
                              type="button"
                              onClick={() => applySuggestion(s)}
                              className={`p-2.5 rounded-xl border text-left transition flex flex-col justify-between gap-1 ${
                                active
                                  ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/50 ring-2 ring-indigo-500/20'
                                  : 'border-slate-200 dark:border-slate-800 hover:border-indigo-300 dark:hover:border-indigo-700 bg-white dark:bg-slate-900'
                              }`}
                            >
                              <div>
                                <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                                  {s.title}
                                </div>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug line-clamp-2">
                                  {s.tagline}
                                </p>
                              </div>
                              <div className="text-[10px] font-mono text-indigo-600 dark:text-indigo-400">
                                {s.slug} · {s.recommendedWidgets.length} blocks
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Pin Specific Live Barnabas Widgets */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 bg-slate-50/60 dark:bg-slate-800/30 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <span className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                      ⚡ {sourceTab === 'url' ? 'Pin Extra Live Widgets (Optional)' : 'Pin Specific Live Barnabas Widgets'} ({selectedWidgets.length} selected)
                    </span>
                    <p className="text-[10px] text-slate-500">
                      {sourceTab === 'url'
                        ? 'Leave empty to import only what exists on the URL. Select widgets here only if you want them added too.'
                        : 'Optional — green dots show tools already active for this tenant. AI auto-connects real IDs & tokens.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowAllWidgets(v => !v)}
                    className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline shrink-0"
                  >
                    {showAllWidgets ? 'Hide widgets' : 'Choose from all 24 widgets'}
                  </button>
                </div>

                {selectedWidgets.length > 0 && !showAllWidgets && (
                  <div className="flex flex-wrap gap-1.5">
                    {selectedWidgets.map(w => {
                      const item = SITE_BLOCK_CATALOG.find(c => c.type === w);
                      return (
                        <button
                          key={w}
                          type="button"
                          onClick={() => toggleWidget(w)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-indigo-600 text-white text-[11px] font-semibold"
                        >
                          {item?.label || w}
                          <X size={11} />
                        </button>
                      );
                    })}
                  </div>
                )}

                {showAllWidgets && (
                  <div className="space-y-3 pt-1">
                    {toolGroupsWithItems.map(({ group, items }) => (
                      <div key={group.id}>
                        <div className="text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">
                          {group.label}
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {items.map(item => {
                            const active = selectedWidgets.includes(item.type);
                            const ready = getWidgetReadyStatus(item.type as NativeToolBlockType, tools);
                            return (
                              <button
                                key={item.type}
                                type="button"
                                onClick={() => toggleWidget(item.type)}
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border transition ${
                                  active
                                    ? 'border-indigo-600 bg-indigo-600 text-white'
                                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-indigo-400'
                                }`}
                              >
                                <span
                                  className={`w-1.5 h-1.5 rounded-full ${
                                    active ? 'bg-white' : ready ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-600'
                                  }`}
                                />
                                {item.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {error && (
                <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300 text-xs font-medium flex items-start gap-2">
                  <AlertCircle size={15} className="shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                {mode === 'create' ? (
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showInNav}
                      onChange={e => setShowInNav(e.target.checked)}
                    />
                    Add page to top navigation menu
                  </label>
                ) : (
                  <span className="text-xs text-slate-500">
                    {mode === 'append'
                      ? `Will append AI sections to the bottom of "${activePage?.navLabel || activePage?.title}".`
                      : `Will replace draft sections on "${activePage?.navLabel || activePage?.title}".`}
                  </span>
                )}

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onClose}
                    disabled={generating}
                    className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={generating}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs sm:text-sm font-bold shadow-md transition disabled:opacity-50"
                  >
                    {generating ? (
                      <>
                        <Loader2 size={15} className="animate-spin" />
                        {sourceTab === 'url' ? 'Importing URL & Building Page...' : 'Designing Page...'}
                      </>
                    ) : (
                      <>
                        <Sparkles size={15} /> {sourceTab === 'url' ? 'Import Page Plan' : 'Generate Page Plan'}
                      </>
                    )}
                  </button>
                </div>
              </div>
            </form>
          ) : (
            /* Step 2: Review Generated Page Plan */
            <div className="space-y-5">
              <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/35 border border-emerald-200 dark:border-emerald-800 flex items-start gap-3">
                <CheckCircle2 size={20} className="text-emerald-600 shrink-0 mt-0.5" />
                <div className="space-y-1.5 flex-1">
                  <p className="text-sm font-bold text-emerald-900 dark:text-emerald-200">{result.summary}</p>
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-emerald-700 dark:text-emerald-300">
                    {result.crawledSourceUrl && (
                      <span className="px-2 py-0.5 rounded-full bg-white/70 dark:bg-emerald-900/60 font-medium">
                        {result.importMode === 'faithful' ? 'Exact import' : 'Modernized import'} from {result.crawledSourceUrl}
                      </span>
                    )}
                    {result.imagesImported > 0 && (
                      <span className="px-2 py-0.5 rounded-full bg-white/70 dark:bg-emerald-900/60 font-medium">
                        {result.imagesImported} photo{result.imagesImported === 1 ? '' : 's'} hosted
                      </span>
                    )}
                    {result.toolsBound.map(t => (
                      <span
                        key={t}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-100 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 font-semibold"
                      >
                        ⚡ {t}
                      </span>
                    ))}
                  </div>
                </div>
              </div>

              {mode === 'create' && (
                <div className="grid sm:grid-cols-3 gap-3 p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40">
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Page Title</label>
                    <input
                      type="text"
                      value={reviewTitle}
                      onChange={e => setReviewTitle(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Menu Label</label>
                    <input
                      type="text"
                      value={reviewNavLabel}
                      onChange={e => setReviewNavLabel(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">URL Slug</label>
                    <input
                      type="text"
                      value={reviewSlug}
                      onChange={e => setReviewSlug(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>
                  <div className="sm:col-span-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1">
                    <input
                      type="text"
                      value={reviewMeta}
                      onChange={e => setReviewMeta(e.target.value)}
                      placeholder="SEO meta description..."
                      className="flex-1 px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                    <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer shrink-0">
                      <input
                        type="checkbox"
                        checked={showInNav}
                        onChange={e => setShowInNav(e.target.checked)}
                      />
                      Show in top menu
                    </label>
                  </div>
                </div>
              )}

              {/* Proposed Sections Checklist */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                    <Layers size={13} /> Proposed Sections ({selectedCount} of {result.page.draftBlocks.length} included)
                  </span>
                </div>
                <div className="space-y-2">
                  {result.page.draftBlocks.map((blk, idx) => {
                    const checked = includedBlockIds[blk.id] !== false;
                    const catalogItem = SITE_BLOCK_CATALOG.find(c => c.type === blk.type);
                    const bindingNote = describeBlockBinding(blk, tools);
                    const isTool = blk.type.startsWith('tool_');
                    const isMinistriesList = blk.type === 'ministries_grid';
                    const listItems: any[] = isMinistriesList && Array.isArray(blk.data?.items) ? blk.data.items : [];
                    const isButtonLinks = blk.type === 'button_links';
                    const buttonLinkItems: any[] = isButtonLinks && Array.isArray(blk.data?.buttons) ? blk.data.buttons : [];
                    const activeListLayout = String(blk.data?.layout || 'theme_auto');
                    return (
                      <div
                        key={blk.id}
                        className={`flex items-start gap-3 p-3.5 rounded-xl border transition ${
                          checked
                            ? 'border-indigo-300 dark:border-indigo-800 bg-white dark:bg-slate-900'
                            : 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40 opacity-55'
                        }`}
                      >
                        <input
                          type="checkbox"
                          aria-label={`Include section ${blk.heading || catalogItem?.label || blk.type}`}
                          checked={checked}
                          onChange={e =>
                            setIncludedBlockIds(prev => ({ ...prev, [blk.id]: e.target.checked }))
                          }
                          className="mt-1 cursor-pointer"
                        />
                        <div className="flex-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[10px] font-mono text-slate-400">#{idx + 1}</span>
                            <span
                              className={`text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-full ${
                                isTool
                                  ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300'
                                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                              }`}
                            >
                              {isTool ? '⚡ ' : ''}
                              {catalogItem?.label || blk.type}
                            </span>
                            {isMinistriesList && listItems.length > 0 && (
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300">
                                {listItems.length} item{listItems.length === 1 ? '' : 's'}
                              </span>
                            )}
                            {isButtonLinks && buttonLinkItems.length > 0 && (
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300">
                                {buttonLinkItems.length} button{buttonLinkItems.length === 1 ? '' : 's'}
                              </span>
                            )}
                            {bindingNote && (
                              <span className="text-[10px] font-semibold text-indigo-600 dark:text-indigo-400">
                                {bindingNote}
                              </span>
                            )}
                          </div>
                          <div className="text-sm font-bold text-slate-900 dark:text-white mt-1">
                            {blk.heading || catalogItem?.label || blk.type}
                          </div>
                          {blk.subheading && (
                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-2">
                              {blk.subheading}
                            </p>
                          )}
                          {isButtonLinks && buttonLinkItems.length > 0 && (
                            <div className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap gap-1.5">
                              {buttonLinkItems.map((btn, bIdx) => (
                                <span
                                  key={btn.id || bIdx}
                                  title={btn.href || ''}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-[11px] font-semibold text-slate-700 dark:text-slate-200"
                                >
                                  {btn.label || 'Button'}
                                </span>
                              ))}
                            </div>
                          )}
                          {isMinistriesList && listItems.length > 0 && (
                            <div className="mt-2.5 pt-2.5 border-t border-slate-100 dark:border-slate-800 space-y-2">
                              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                                <span className="font-semibold text-slate-700 dark:text-slate-300">Items: </span>
                                {listItems.map(it => it.name).filter(Boolean).join(' · ')}
                              </p>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mr-0.5">
                                  Display as:
                                </span>
                                {MINISTRIES_LIST_LAYOUTS.map(opt => {
                                  const selected = activeListLayout === opt.id;
                                  return (
                                    <button
                                      key={opt.id}
                                      type="button"
                                      onClick={() => updateGeneratedBlockData(blk.id, { layout: opt.id })}
                                      className={`px-2 py-0.5 rounded-md text-[10px] font-bold border transition ${
                                        selected
                                          ? 'border-indigo-600 bg-indigo-600 text-white'
                                          : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:border-indigo-400'
                                      }`}
                                    >
                                      {opt.label}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {error && (
                <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300 text-xs font-medium flex items-start gap-2">
                  <AlertCircle size={15} className="shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={saving || generating}
                    onClick={() => {
                      setResult(null);
                      setError('');
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <ArrowLeft size={13} /> Edit Prompt
                  </button>
                  <button
                    type="button"
                    disabled={saving || generating}
                    onClick={() => handleGenerate()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <RefreshCw size={13} className={generating ? 'animate-spin' : ''} /> Regenerate
                  </button>
                </div>

                <button
                  type="button"
                  disabled={saving || selectedCount === 0}
                  onClick={handleCommit}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold shadow-md transition disabled:opacity-50"
                >
                  {saving ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />}
                  {mode === 'create'
                    ? 'Create Page in Studio'
                    : mode === 'append'
                    ? `Add ${selectedCount} Sections to Page`
                    : `Replace Page With ${selectedCount} Sections`}
                  <ArrowRight size={14} />
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
