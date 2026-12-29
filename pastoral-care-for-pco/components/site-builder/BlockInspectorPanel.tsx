/**
 * Right-hand Contextual Inspector Panel for editing any selected Content Block or
 * Native Barnabas Website Tool Block (with Gemini AI Copy Polish & Media Picker).
 */
import React, { useState } from 'react';
import {
  Sparkles,
  Trash2,
  Plus,
  Image as ImageIcon,
  Eye,
  EyeOff,
  Loader2,
  RefreshCw,
  X,
} from 'lucide-react';
import { getAuthJsonHeaders } from '../../services/authHeaders';
import type { SiteBlock, SiteSermon, SiteYoutubePlaylist } from '../../types/siteBuilder';

export interface StudioToolsInventory {
  forms: Array<{ id: string; title: string }>;
  pledgeCampaigns: Array<{ id: string; title: string }>;
  newsletterWidgets: Array<{ id: string; title: string }>;
  photoAlbums: Array<{ id: string; title: string; publicGalleryToken: string }>;
}

interface BlockInspectorPanelProps {
  churchId: string;
  churchName: string;
  block: SiteBlock;
  tools: StudioToolsInventory;
  sermons?: SiteSermon[];
  youtubePlaylists?: SiteYoutubePlaylist[];
  onChange: (updated: SiteBlock) => void;
  onDelete: () => void;
  onClose: () => void;
  onOpenMediaPicker: (targetPath: string) => void;
  onSyncSermons?: () => Promise<void>;
  onOpenYoutubePages?: () => void;
  onResolveYoutubeVideo?: (urlOrId: string) => Promise<SiteSermon | null>;
}

export const BlockInspectorPanel: React.FC<BlockInspectorPanelProps> = ({
  churchId,
  churchName,
  block,
  tools,
  sermons = [],
  youtubePlaylists = [],
  onChange,
  onDelete,
  onClose,
  onOpenMediaPicker,
  onSyncSermons,
  onOpenYoutubePages,
  onResolveYoutubeVideo,
}) => {
  const [rewritingField, setRewritingField] = useState<string | null>(null);
  const [syncingSermons, setSyncingSermons] = useState(false);
  const [pinUrlInput, setPinUrlInput] = useState('');
  const [resolvingPin, setResolvingPin] = useState(false);
  const [pinError, setPinError] = useState('');

  const updateField = (key: keyof SiteBlock, value: any) => {
    onChange({ ...block, [key]: value });
  };

  const updateData = (key: string, value: any) => {
    onChange({
      ...block,
      data: { ...(block.data || {}), [key]: value },
    });
  };

  const handleAiRewrite = async (fieldLabel: string, currentText: string, onResult: (text: string) => void) => {
    setRewritingField(fieldLabel);
    try {
      const headers = await getAuthJsonHeaders();
      const resp = await fetch('/api/site-builder/ai-rewrite', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          churchId,
          churchName,
          fieldLabel,
          currentText,
          instruction: 'Make this warmer, clearer, and more inviting for a first-time church guest while keeping it concise.',
        }),
      });
      const json = await resp.json();
      if (resp.ok && json.text) onResult(json.text);
    } finally {
      setRewritingField(null);
    }
  };

  const inputCls =
    'w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-indigo-500';
  const labelCls = 'block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1';

  return (
    <aside className="w-80 shrink-0 border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col h-full overflow-hidden">
      <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-[10px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
            {block.type.startsWith('tool_') ? 'Barnabas Live Tool' : 'Content Section'}
          </div>
          <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
            {block.heading || block.type.replace(/_/g, ' ')}
          </div>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => updateField('visible', !block.visible)}
            className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
            title={block.visible ? 'Hide section' : 'Show section'}
          >
            {block.visible ? <Eye size={14} /> : <EyeOff size={14} />}
          </button>
          <button
            type="button"
            onClick={onDelete}
            className="p-1.5 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/40 text-slate-400 hover:text-red-500"
            title="Delete section"
          >
            <Trash2 size={14} />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
            title="Close inspector"
          >
            <X size={14} />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {/* Common Section Header & Style Controls */}
        <div>
          <label className={labelCls}>Eyebrow Label</label>
          <input
            type="text"
            value={block.eyebrow || ''}
            onChange={e => updateField('eyebrow', e.target.value)}
            placeholder="e.g. COMING UP"
            className={inputCls}
          />
        </div>

        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300">Heading</label>
            <button
              type="button"
              onClick={() =>
                handleAiRewrite('Section Heading', block.heading || '', t => updateField('heading', t))
              }
              disabled={rewritingField === 'Section Heading'}
              className="inline-flex items-center gap-1 text-[10px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline"
            >
              {rewritingField === 'Section Heading' ? <Loader2 size={10} className="animate-spin" /> : <Sparkles size={10} />}
              AI Polish
            </button>
          </div>
          <input
            type="text"
            value={block.heading || ''}
            onChange={e => updateField('heading', e.target.value)}
            className={inputCls}
          />
        </div>

        {block.type !== 'rich_text' && (
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300">Subheading</label>
              <button
                type="button"
                onClick={() =>
                  handleAiRewrite('Section Subheading', block.subheading || '', t => updateField('subheading', t))
                }
                disabled={rewritingField === 'Section Subheading'}
                className="inline-flex items-center gap-1 text-[10px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline"
              >
                {rewritingField === 'Section Subheading' ? <Loader2 size={10} className="animate-spin" /> : <Sparkles size={10} />}
                AI Polish
              </button>
            </div>
            <textarea
              rows={2}
              value={block.subheading || ''}
              onChange={e => updateField('subheading', e.target.value)}
              className={inputCls}
            />
          </div>
        )}

        <div>
          <label className={labelCls}>Section Background Style</label>
          <div className="grid grid-cols-4 gap-1">
            {(['default', 'alt', 'dark', 'accent'] as const).map(v => (
              <button
                key={v}
                type="button"
                onClick={() => updateField('variant', v)}
                className={`py-1.5 rounded-lg text-[10px] font-bold capitalize border transition ${
                  (block.variant || 'default') === v
                    ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                    : 'border-slate-200 dark:border-slate-700 text-slate-500'
                }`}
              >
                {v}
              </button>
            ))}
          </div>
        </div>

        <hr className="border-slate-200 dark:border-slate-800" />

        {/* ── Block-Specific Controls ──────────────────────────────── */}
        {block.type === 'hero' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <label className={labelCls}>Hero Slideshow Photos</label>
              <button
                type="button"
                onClick={() =>
                  onOpenMediaPicker(`images.${Array.isArray(block.data?.images) ? block.data.images.length : 0}`)
                }
                className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-600"
              >
                <Plus size={12} /> Add Photo
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {(block.data?.images || []).map((img: string, idx: number) => (
                <div key={idx} className="relative aspect-video rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 group">
                  <img src={img} alt="" className="w-full h-full object-cover" />
                  <button
                    type="button"
                    onClick={() =>
                      updateData(
                        'images',
                        (block.data?.images || []).filter((_: any, i: number) => i !== idx)
                      )
                    }
                    className="absolute top-1 right-1 p-1 rounded bg-black/70 text-white opacity-0 group-hover:opacity-100"
                  >
                    <X size={10} />
                  </button>
                </div>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className={labelCls}>Primary Button</label>
                <input
                  type="text"
                  value={block.data?.primaryCta?.label || ''}
                  onChange={e =>
                    updateData('primaryCta', { ...(block.data?.primaryCta || {}), label: e.target.value })
                  }
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>Link</label>
                <input
                  type="text"
                  value={block.data?.primaryCta?.href || ''}
                  onChange={e =>
                    updateData('primaryCta', { ...(block.data?.primaryCta || {}), href: e.target.value })
                  }
                  className={inputCls}
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className={labelCls}>Secondary Button</label>
                <input
                  type="text"
                  value={block.data?.secondaryCta?.label || ''}
                  onChange={e =>
                    updateData('secondaryCta', { ...(block.data?.secondaryCta || {}), label: e.target.value })
                  }
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>Link</label>
                <input
                  type="text"
                  value={block.data?.secondaryCta?.href || ''}
                  onChange={e =>
                    updateData('secondaryCta', { ...(block.data?.secondaryCta || {}), href: e.target.value })
                  }
                  className={inputCls}
                />
              </div>
            </div>
          </div>
        )}

        {block.type === 'split_feature' && (
          <div className="space-y-3">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300">Story Body</label>
                <button
                  type="button"
                  onClick={() =>
                    handleAiRewrite('Welcome Story', block.data?.body || '', t => updateData('body', t))
                  }
                  className="inline-flex items-center gap-1 text-[10px] font-bold text-indigo-600"
                >
                  <Sparkles size={10} /> AI Polish
                </button>
              </div>
              <textarea
                rows={4}
                value={block.data?.body || ''}
                onChange={e => updateData('body', e.target.value)}
                className={inputCls}
              />
            </div>
            <button
              type="button"
              onClick={() =>
                onOpenMediaPicker(`images.${Math.min(3, (block.data?.images || []).length)}`)
              }
              className="w-full py-2 rounded-lg border border-dashed border-indigo-300 dark:border-indigo-700 text-xs font-bold text-indigo-600 dark:text-indigo-400 inline-flex items-center justify-center gap-1.5"
            >
              <ImageIcon size={13} /> Add / Swap Collage Photo
            </button>
          </div>
        )}

        {block.type === 'rich_text' && (
          <div>
            <label className={labelCls}>Content (HTML / Text)</label>
            <textarea
              rows={8}
              value={block.data?.html || ''}
              onChange={e => updateData('html', e.target.value)}
              className={`${inputCls} font-mono`}
            />
          </div>
        )}

        {/* ── Native Barnabas Tool Block Configurations ────────────── */}
        {(block.type === 'tool_events' || block.type === 'tool_registrations') && (
          <div className="space-y-3">
            {block.type === 'tool_events' && (
              <>
                <div>
                  <label className={labelCls}>Planning Center Source</label>
                  <select
                    value={block.data?.source || 'calendar'}
                    onChange={e => updateData('source', e.target.value)}
                    className={inputCls}
                  >
                    <option value="calendar">PCO Calendar Events</option>
                    <option value="registrations">PCO Registrations</option>
                  </select>
                </div>
                <div>
                  <label className={labelCls}>Display Layout</label>
                  <select
                    value={block.data?.layout || 'cards'}
                    onChange={e => updateData('layout', e.target.value)}
                    className={inputCls}
                  >
                    <option value="cards">Event Cards Grid</option>
                    <option value="table">Upcoming Events List / Table</option>
                  </select>
                </div>
              </>
            )}
            <div>
              <label className={labelCls}>Max Items to Show</label>
              <input
                type="number"
                min={1}
                max={30}
                value={block.data?.maxItems || 6}
                onChange={e => updateData('maxItems', Number(e.target.value))}
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Action Button Text</label>
              <input
                type="text"
                value={block.data?.ctaText || 'Details'}
                onChange={e => updateData('ctaText', e.target.value)}
                className={inputCls}
              />
            </div>
          </div>
        )}

        {block.type === 'tool_groups' && (
          <div className="space-y-3">
            <div>
              <label className={labelCls}>Filter by Group Type (Optional)</label>
              <input
                type="text"
                value={block.data?.groupType || ''}
                onChange={e => updateData('groupType', e.target.value)}
                placeholder="Leave blank for all open groups"
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Max Groups to Show</label>
              <input
                type="number"
                min={1}
                max={40}
                value={block.data?.maxItems || 12}
                onChange={e => updateData('maxItems', Number(e.target.value))}
                className={inputCls}
              />
            </div>
            <label className="flex items-center gap-2 text-xs font-medium">
              <input
                type="checkbox"
                checked={block.data?.showSearch !== false}
                onChange={e => updateData('showSearch', e.target.checked)}
              />
              Show live search filter
            </label>
          </div>
        )}

        {block.type === 'tool_sermons' && (
          <div className="space-y-3">
            <div>
              <label className={labelCls}>Sermon Layout</label>
              <select
                value={block.data?.layout || 'latest_single'}
                onChange={e => {
                  const nextLayout = e.target.value;
                  onChange({
                    ...block,
                    data: {
                      ...(block.data || {}),
                      layout: nextLayout,
                      maxItems:
                        nextLayout === 'latest_single'
                          ? 1
                          : nextLayout === 'recent_strip'
                          ? 3
                          : nextLayout === 'archive'
                          ? 24
                          : Math.max(4, Number(block.data?.maxItems || 4)),
                    },
                  });
                }}
                className={inputCls}
              >
                <option value="latest_single">Latest Single Sermon (Minimal Home)</option>
                <option value="featured_grid">Featured Latest + Recent Cards</option>
                <option value="recent_strip">Compact Recent Strip (3 Cards)</option>
                <option value="archive">Full Searchable Archive</option>
              </select>
            </div>
            {youtubePlaylists.length > 0 && (
              <div>
                <label className={labelCls}>Filter Source Playlist (Optional)</label>
                <select
                  value={block.data?.playlistId || ''}
                  onChange={e => updateData('playlistId', e.target.value)}
                  className={inputCls}
                >
                  <option value="">All Channel Sermons</option>
                  {youtubePlaylists
                    .filter(p => !p.hidden)
                    .map(pl => (
                      <option key={pl.playlistId} value={pl.playlistId}>
                        {pl.title} ({pl.itemCount})
                      </option>
                    ))}
                </select>
              </div>
            )}
            {block.data?.layout !== 'latest_single' && (
              <div>
                <label className={labelCls}>Max Sermons</label>
                <input
                  type="number"
                  min={1}
                  max={48}
                  value={block.data?.maxItems || 4}
                  onChange={e => updateData('maxItems', Number(e.target.value))}
                  className={inputCls}
                />
              </div>
            )}
            <div>
              <label className={labelCls}>&ldquo;View All&rdquo; Link (Leave blank to hide)</label>
              <input
                type="text"
                value={block.data?.viewAllHref || ''}
                onChange={e => updateData('viewAllHref', e.target.value)}
                placeholder="/sermons or /playlists"
                className={inputCls}
              />
            </div>
            <label className="flex items-center gap-2 text-xs font-medium">
              <input
                type="checkbox"
                checked={block.data?.excludeShorts !== false}
                onChange={e => updateData('excludeShorts', e.target.checked)}
              />
              Automatically hide YouTube Shorts
            </label>
            {block.data?.layout === 'archive' && (
              <label className="flex items-center gap-2 text-xs font-medium">
                <input
                  type="checkbox"
                  checked={block.data?.showSeriesFilter !== false}
                  onChange={e => updateData('showSeriesFilter', e.target.checked)}
                />
                Show Series / Playlist filter pills
              </label>
            )}
            {onOpenYoutubePages && (
              <button
                type="button"
                onClick={onOpenYoutubePages}
                className="w-full py-2 rounded-lg border border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 text-xs font-bold hover:bg-indigo-50 dark:hover:bg-indigo-950/40 transition"
              >
                Manage YouTube &amp; Playlist Pages &rarr;
              </button>
            )}
            {onSyncSermons && (
              <button
                type="button"
                onClick={async () => {
                  setSyncingSermons(true);
                  try {
                    await onSyncSermons();
                  } finally {
                    setSyncingSermons(false);
                  }
                }}
                disabled={syncingSermons}
                className="w-full py-2 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-xs font-bold inline-flex items-center justify-center gap-1.5"
              >
                <RefreshCw size={12} className={syncingSermons ? 'animate-spin' : ''} />
                Sync YouTube Now
              </button>
            )}
          </div>
        )}

        {block.type === 'tool_youtube_featured' && (
          <div className="space-y-3">
            <div>
              <label className={labelCls}>Choose Synced Sermon / Video</label>
              <select
                value={block.data?.videoId || ''}
                onChange={e => updateData('videoId', e.target.value)}
                className={inputCls}
              >
                <option value="">Latest Sermon (Auto)</option>
                {sermons.slice(0, 50).map(s => (
                  <option key={s.videoId} value={s.videoId}>
                    {s.isShort ? '[Short] ' : ''}
                    {s.title}
                  </option>
                ))}
              </select>
            </div>
            {onResolveYoutubeVideo && (
              <div className="space-y-1.5">
                <label className={labelCls}>Or Paste Any YouTube Video URL / ID</label>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={pinUrlInput}
                    onChange={e => {
                      setPinUrlInput(e.target.value);
                      setPinError('');
                    }}
                    placeholder="https://youtu.be/..."
                    className={inputCls}
                  />
                  <button
                    type="button"
                    disabled={resolvingPin || !pinUrlInput.trim()}
                    onClick={async () => {
                      setResolvingPin(true);
                      setPinError('');
                      try {
                        const resolved = await onResolveYoutubeVideo(pinUrlInput.trim());
                        if (resolved) {
                          updateData('videoId', resolved.videoId);
                          setPinUrlInput('');
                        } else {
                          setPinError('Invalid YouTube URL or video ID.');
                        }
                      } catch (err: any) {
                        setPinError(err?.message || 'Could not load video.');
                      } finally {
                        setResolvingPin(false);
                      }
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-bold shrink-0 disabled:opacity-50"
                  >
                    {resolvingPin ? <Loader2 size={12} className="animate-spin" /> : 'Load'}
                  </button>
                </div>
                {pinError && <p className="text-[11px] text-red-500">{pinError}</p>}
              </div>
            )}
            <div>
              <label className={labelCls}>Spotlight Layout</label>
              <select
                value={block.data?.layout || 'split_spotlight'}
                onChange={e => updateData('layout', e.target.value)}
                className={inputCls}
              >
                <option value="split_spotlight">Split Spotlight (Video + Note)</option>
                <option value="cinema_banner">Cinema Banner (Full-Width)</option>
                <option value="centered_card">Centered Highlight Card</option>
              </select>
            </div>
            <div>
              <label className={labelCls}>Highlight Badge Label</label>
              <input
                type="text"
                value={block.data?.badgeLabel || 'Highlighted Sermon'}
                onChange={e => updateData('badgeLabel', e.target.value)}
                placeholder="e.g. Start Here, Easter Message"
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Custom Spotlight Note (Optional)</label>
              <textarea
                rows={3}
                value={block.data?.note || ''}
                onChange={e => updateData('note', e.target.value)}
                placeholder="Leave blank to use the YouTube video description..."
                className={inputCls}
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className={labelCls}>Extra Button Label</label>
                <input
                  type="text"
                  value={block.data?.ctaLabel || ''}
                  onChange={e => updateData('ctaLabel', e.target.value)}
                  placeholder="Plan a Visit"
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>Button Link</label>
                <input
                  type="text"
                  value={block.data?.ctaHref || ''}
                  onChange={e => updateData('ctaHref', e.target.value)}
                  placeholder="/visit"
                  className={inputCls}
                />
              </div>
            </div>
          </div>
        )}

        {block.type === 'tool_youtube_shorts' && (
          <div className="space-y-3">
            <div>
              <label className={labelCls}>Shorts Layout</label>
              <select
                value={block.data?.layout || 'horizontal_rail'}
                onChange={e => updateData('layout', e.target.value)}
                className={inputCls}
              >
                <option value="horizontal_rail">Horizontal Swipeable Rail</option>
                <option value="portrait_grid">Vertical Portrait Grid (9:16)</option>
              </select>
            </div>
            <div>
              <label className={labelCls}>Max Shorts to Show</label>
              <input
                type="number"
                min={2}
                max={24}
                value={block.data?.maxItems || 8}
                onChange={e => updateData('maxItems', Number(e.target.value))}
                className={inputCls}
              />
            </div>
            {youtubePlaylists.length > 0 && (
              <div>
                <label className={labelCls}>Filter by Playlist (Optional)</label>
                <select
                  value={block.data?.playlistId || ''}
                  onChange={e => updateData('playlistId', e.target.value)}
                  className={inputCls}
                >
                  <option value="">All Channel Shorts</option>
                  {youtubePlaylists
                    .filter(p => !p.hidden)
                    .map(pl => (
                      <option key={pl.playlistId} value={pl.playlistId}>
                        {pl.title}
                      </option>
                    ))}
                </select>
              </div>
            )}
            <div>
              <label className={labelCls}>&ldquo;All Shorts&rdquo; Link (Optional)</label>
              <input
                type="text"
                value={block.data?.viewAllHref || ''}
                onChange={e => updateData('viewAllHref', e.target.value)}
                placeholder="/shorts"
                className={inputCls}
              />
            </div>
            {onSyncSermons && (
              <button
                type="button"
                onClick={async () => {
                  setSyncingSermons(true);
                  try {
                    await onSyncSermons();
                  } finally {
                    setSyncingSermons(false);
                  }
                }}
                disabled={syncingSermons}
                className="w-full py-2 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-xs font-bold inline-flex items-center justify-center gap-1.5"
              >
                <RefreshCw size={12} className={syncingSermons ? 'animate-spin' : ''} />
                Sync YouTube Shorts Now
              </button>
            )}
          </div>
        )}

        {block.type === 'tool_youtube_playlists' && (
          <div className="space-y-3">
            <div>
              <label className={labelCls}>Playlist Display Style</label>
              <select
                value={block.data?.displayMode || 'series_grid'}
                onChange={e => updateData('displayMode', e.target.value)}
                className={inputCls}
              >
                <option value="series_grid">Playlist Cover Cards Grid</option>
                <option value="tabbed_browser">Interactive Playlist Tabs</option>
                <option value="stacked_rows">Stacked Playlist Shelves (Rows)</option>
                <option value="single_playlist">Single Playlist Theater + Episode Queue</option>
              </select>
            </div>

            {block.data?.displayMode === 'single_playlist' ? (
              <div>
                <label className={labelCls}>Select Playlist</label>
                <select
                  value={block.data?.playlistId || ''}
                  onChange={e => updateData('playlistId', e.target.value)}
                  className={inputCls}
                >
                  <option value="">First Available Playlist</option>
                  {youtubePlaylists
                    .filter(p => !p.hidden)
                    .map(pl => (
                      <option key={pl.playlistId} value={pl.playlistId}>
                        {pl.title} ({pl.itemCount} videos)
                      </option>
                    ))}
                </select>
              </div>
            ) : (
              youtubePlaylists.length > 0 && (
                <div>
                  <label className={labelCls}>
                    Playlists to Show (Leave none checked for all)
                  </label>
                  <div className="max-h-40 overflow-y-auto space-y-1 p-2 rounded-lg border border-slate-200 dark:border-slate-700">
                    {youtubePlaylists
                      .filter(p => !p.hidden)
                      .map(pl => {
                        const chosen: string[] = Array.isArray(block.data?.playlistIds)
                          ? block.data.playlistIds
                          : [];
                        const checked = chosen.includes(pl.playlistId);
                        return (
                          <label key={pl.playlistId} className="flex items-center gap-2 text-[11px] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={e => {
                                const next = e.target.checked
                                  ? [...chosen, pl.playlistId]
                                  : chosen.filter(id => id !== pl.playlistId);
                                updateData('playlistIds', next);
                              }}
                            />
                            <span className="truncate flex-1">{pl.title}</span>
                            <span className="text-slate-400 shrink-0">{pl.itemCount}</span>
                          </label>
                        );
                      })}
                  </div>
                </div>
              )
            )}

            <div>
              <label className={labelCls}>Max Videos Per Playlist</label>
              <input
                type="number"
                min={2}
                max={30}
                value={block.data?.maxVideosPerPlaylist || 8}
                onChange={e => updateData('maxVideosPerPlaylist', Number(e.target.value))}
                className={inputCls}
              />
            </div>

            <label className="flex items-center gap-2 text-xs font-medium">
              <input
                type="checkbox"
                checked={block.data?.showVideoCount !== false}
                onChange={e => updateData('showVideoCount', e.target.checked)}
              />
              Show video count badges
            </label>
            <label className="flex items-center gap-2 text-xs font-medium">
              <input
                type="checkbox"
                checked={block.data?.showDescription !== false}
                onChange={e => updateData('showDescription', e.target.checked)}
              />
              Show playlist descriptions
            </label>

            {onOpenYoutubePages && (
              <button
                type="button"
                onClick={onOpenYoutubePages}
                className="w-full py-2 rounded-lg border border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 text-xs font-bold hover:bg-indigo-50 dark:hover:bg-indigo-950/40 transition"
              >
                Toggle Dedicated Playlist Pages &rarr;
              </button>
            )}
          </div>
        )}

        {block.type === 'tool_form' && (
          <div className="space-y-3">
            <div>
              <label className={labelCls}>Connected Barnabas Form</label>
              <select
                value={block.data?.formId || ''}
                onChange={e => updateData('formId', e.target.value)}
                className={inputCls}
              >
                <option value="">Built-In Plan a Visit / Contact Form</option>
                {tools.forms.map(f => (
                  <option key={f.id} value={f.id}>
                    {f.title} (PCO Form)
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls}>Form Purpose</label>
              <select
                value={block.data?.formPurpose || 'visit'}
                onChange={e => updateData('formPurpose', e.target.value)}
                className={inputCls}
              >
                <option value="visit">Plan a Visit</option>
                <option value="contact">Contact / Prayer Request</option>
                <option value="custom">Custom</option>
              </select>
            </div>
            <div>
              <label className={labelCls}>Submit Button Label</label>
              <input
                type="text"
                value={block.data?.submitLabel || 'Submit'}
                onChange={e => updateData('submitLabel', e.target.value)}
                className={inputCls}
              />
            </div>
          </div>
        )}

        {block.type === 'tool_pledge_campaign' && (
          <div>
            <label className={labelCls}>Select Pledge Campaign</label>
            <select
              value={block.data?.campaignId || ''}
              onChange={e => updateData('campaignId', e.target.value)}
              className={inputCls}
            >
              <option value="">Auto-select active campaign</option>
              {tools.pledgeCampaigns.map(c => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
          </div>
        )}

        {block.type === 'tool_newsletter' && (
          <div className="space-y-3">
            <div>
              <label className={labelCls}>Newsletter Widget List</label>
              <select
                value={block.data?.widgetId || ''}
                onChange={e => updateData('widgetId', e.target.value)}
                className={inputCls}
              >
                <option value="">Default Church Newsletter</option>
                {tools.newsletterWidgets.map(w => (
                  <option key={w.id} value={w.id}>
                    {w.title}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls}>Button Text</label>
              <input
                type="text"
                value={block.data?.buttonLabel || 'Subscribe'}
                onChange={e => updateData('buttonLabel', e.target.value)}
                className={inputCls}
              />
            </div>
          </div>
        )}

        {block.type === 'tool_photo_gallery' && (
          <div className="space-y-3">
            <div>
              <label className={labelCls}>Public Photo Album</label>
              <select
                value={block.data?.galleryToken || ''}
                onChange={e => {
                  const found = tools.photoAlbums.find(a => a.publicGalleryToken === e.target.value);
                  onChange({
                    ...block,
                    data: {
                      ...(block.data || {}),
                      galleryToken: e.target.value,
                      albumId: found?.id || '',
                    },
                  });
                }}
                className={inputCls}
              >
                <option value="">Choose a public Photo Album...</option>
                {tools.photoAlbums.map(a => (
                  <option key={a.id} value={a.publicGalleryToken}>
                    {a.title}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls}>Max Photos</label>
              <input
                type="number"
                min={4}
                max={48}
                value={block.data?.maxPhotos || 12}
                onChange={e => updateData('maxPhotos', Number(e.target.value))}
                className={inputCls}
              />
            </div>
          </div>
        )}

        {block.type === 'tool_giving' && (
          <div className="space-y-3">
            <div>
              <label className={labelCls}>Giving Portal URL</label>
              <input
                type="url"
                value={block.data?.givingUrl || ''}
                onChange={e => updateData('givingUrl', e.target.value)}
                placeholder="https://yourchurch.churchcenter.com/giving"
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Button Text</label>
              <input
                type="text"
                value={block.data?.ctaLabel || 'Give Online'}
                onChange={e => updateData('ctaLabel', e.target.value)}
                className={inputCls}
              />
            </div>
          </div>
        )}

        {/* List Editors for Ministries, Staff, Beliefs */}
        {(block.type === 'ministries_grid' || block.type === 'staff_grid' || block.type === 'beliefs_accordion') && (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <label className={labelCls}>Items ({(block.data?.items || []).length})</label>
              <button
                type="button"
                onClick={() => {
                  const items = Array.isArray(block.data?.items) ? [...block.data.items] : [];
                  if (block.type === 'ministries_grid') {
                    items.push({ id: `min_${Date.now()}`, name: 'New Ministry', ageGroup: '', description: '' });
                  } else if (block.type === 'staff_grid') {
                    items.push({ id: `stf_${Date.now()}`, name: 'Team Member', role: 'Ministry Leader', bio: '' });
                  } else {
                    items.push({ id: `blf_${Date.now()}`, title: 'New Belief Statement', body: '' });
                  }
                  updateData('items', items);
                }}
                className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-600"
              >
                <Plus size={12} /> Add Item
              </button>
            </div>
            {(block.data?.items || []).map((item: any, idx: number) => (
              <div key={item.id || idx} className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 space-y-1.5">
                <div className="flex items-center justify-between gap-1">
                  <input
                    type="text"
                    value={item.name ?? item.title ?? ''}
                    onChange={e => {
                      const next = [...(block.data?.items || [])];
                      next[idx] = {
                        ...item,
                        ...(block.type === 'beliefs_accordion' ? { title: e.target.value } : { name: e.target.value }),
                      };
                      updateData('items', next);
                    }}
                    className={`${inputCls} font-semibold`}
                  />
                  <button
                    type="button"
                    onClick={() =>
                      updateData(
                        'items',
                        (block.data?.items || []).filter((_: any, i: number) => i !== idx)
                      )
                    }
                    className="p-1 text-slate-400 hover:text-red-500"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
                {block.type === 'staff_grid' && (
                  <input
                    type="text"
                    value={item.role || ''}
                    onChange={e => {
                      const next = [...(block.data?.items || [])];
                      next[idx] = { ...item, role: e.target.value };
                      updateData('items', next);
                    }}
                    placeholder="Role / Title"
                    className={inputCls}
                  />
                )}
                {block.type === 'ministries_grid' && (
                  <input
                    type="text"
                    value={item.ageGroup || ''}
                    onChange={e => {
                      const next = [...(block.data?.items || [])];
                      next[idx] = { ...item, ageGroup: e.target.value };
                      updateData('items', next);
                    }}
                    placeholder="Age / Grade (e.g. 7th–12th Grade)"
                    className={inputCls}
                  />
                )}
                <textarea
                  rows={2}
                  value={item.description ?? item.body ?? item.bio ?? ''}
                  onChange={e => {
                    const next = [...(block.data?.items || [])];
                    const key = block.type === 'beliefs_accordion' ? 'body' : block.type === 'staff_grid' ? 'bio' : 'description';
                    next[idx] = { ...item, [key]: e.target.value };
                    updateData('items', next);
                  }}
                  placeholder="Description..."
                  className={inputCls}
                />
              </div>
            ))}
          </div>
        )}
      </div>
    </aside>
  );
};
