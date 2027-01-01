/**
 * Right-hand Contextual Inspector Panel for editing any selected Content Block or
 * Native Barnabas Website Tool Block (with Gemini AI Copy Polish & Media Picker).
 */
import React, { useEffect, useId, useState } from 'react';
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
  Code2,
  Video,
  Upload,
  Move,
  ChevronLeft,
  ChevronRight,
  ArrowUp,
  ArrowDown,
  ArrowRightLeft,
  BookmarkPlus,
  Radio,
  Link2,
} from 'lucide-react';
import { getAuthJsonHeaders } from '../../services/authHeaders';
import {
  getSiteTheme,
  GIVING_SECTION_LAYOUTS,
  HISTORY_TIMELINE_LAYOUTS,
  MINISTRIES_LIST_LAYOUTS,
  NEXT_STEPS_LAYOUTS,
  PHOTO_CARDS_LAYOUTS,
  SERVICE_TIMES_MAP_LAYOUTS,
  SOCIAL_LINKS_LAYOUTS,
  STAFF_GRID_LAYOUTS,
} from '../../constants/siteThemes';
import { MAX_CUSTOM_HTML_LENGTH } from '../../shared/siteValidation';
import {
  DEFAULT_GIVING_HIGHLIGHTS,
  DEFAULT_GIVING_SCRIPTURE,
  DEFAULT_MINISTRY_ACCENT_PALETTE,
  getBlockImageFocus,
  getBlockVideoConfig,
  isBannerBackgroundBlock,
  isChurchCenterGivingUrl,
  isCustomImageFocus,
  normalizeImageFocus,
  normalizeWidgetPhotoSize,
  resolveChurchSocialLinks,
  resolveHeroPills,
  sanitizeYoutubeChannelInput,
  SITE_BADGE_ICONS,
  SOCIAL_PLATFORM_CATALOG,
  supportsBlockBackgroundImage,
  supportsSectionCta,
} from '../../shared/siteToolHelpers';
import { SocialBrandIcon } from './SocialBrandIcons';
import { ImagePositionEditor } from './ImagePositionEditor';
import type {
  ButtonLinksAlign,
  ButtonLinksLayout,
  ButtonLinksPadding,
  ButtonLinksSize,
  ButtonLinksStyle,
  ButtonLinksTextPosition,
  ButtonLinksWidth,
  PhotoCardStyle,
  SiteBadgeIconKey,
  SiteBlock,
  SiteButtonLinkItem,
  SiteChurchInfo,
  SiteImageFocus,
  SiteNextStepItem,
  SitePage,
  SitePhotoCardItem,
  SiteSectionCta,
  SiteSectionCtaAlign,
  SiteSectionCtaStyle,
  SiteSermon,
  SiteThemeId,
  SiteYoutubeLiveStatus,
  SiteYoutubePlaylist,
} from '../../types/siteBuilder';

export interface StudioToolsInventory {
  forms: Array<{ id: string; title: string; workflowNames?: string[] }>;
  workflows?: Array<{
    id: string;
    name: string;
    trigger: string;
    triggerFormId?: string | null;
    isActive: boolean;
  }>;
  pcoForms?: Array<{ id: string; title: string }>;
  pledgeCampaigns: Array<{ id: string; title: string }>;
  newsletterWidgets: Array<{ id: string; title: string }>;
  photoAlbums: Array<{ id: string; title: string; publicGalleryToken: string }>;
  uploadAlbums?: Array<{ id: string; title: string; guestUploadToken: string }>;
  bulletins?: Array<{ id: string; title: string; status: string; publishedAt?: number }>;
  polls?: Array<{ id: string; title: string; status: string }>;
  notes?: Array<{ id: string; title: string; status: string; authorName?: string }>;
  featuredEvent?: { eventId: string; eventSource: 'calendar' | 'registrations' };
  hasPcoConnection?: boolean;
  hasPcoEvents?: boolean;
  hasPcoGroups?: boolean;
  hasPcoRegistrations?: boolean;
  hasPrayerWallActivity?: boolean;
  churchGivingUrl?: string;
}

interface BlockInspectorPanelProps {
  churchId: string;
  churchName: string;
  themeId?: SiteThemeId;
  churchInfo?: SiteChurchInfo;
  block: SiteBlock;
  tools: StudioToolsInventory;
  pages?: Array<Pick<SitePage, 'id' | 'slug' | 'title' | 'navLabel' | 'enabled'>>;
  sermons?: SiteSermon[];
  youtubePlaylists?: SiteYoutubePlaylist[];
  onChange: (updated: SiteBlock) => void;
  onDelete: () => void;
  onClose: () => void;
  onSaveSection?: () => void;
  onMoveOrCopySection?: () => void;
  onOpenMediaPicker: (targetPath: string) => void;
  onUploadVideo?: (file: File) => Promise<string | null>;
  onSyncSermons?: () => Promise<void>;
  onOpenYoutubePages?: () => void;
  onResolveYoutubeVideo?: (urlOrId: string) => Promise<SiteSermon | null>;
}

const WidgetPhotoSizeSlider: React.FC<{
  label?: string;
  value?: unknown;
  min: number;
  max: number;
  step?: number;
  defaultDisplay: number;
  helperText?: string;
  onChange: (nextSize: number | undefined) => void;
}> = ({
  label = 'Photo Size (All Photos)',
  value,
  min,
  max,
  step = 10,
  defaultDisplay,
  helperText = 'Scales every photo in this widget at once.',
  onChange,
}) => {
  const sliderId = useId();
  const resolved = normalizeWidgetPhotoSize(value, min, max);
  const displayValue = resolved ?? defaultDisplay;
  return (
    <div className="pt-0.5">
      <div className="flex items-center justify-between gap-2 mb-0.5">
        <label
          htmlFor={sliderId}
          className="block text-[10px] font-bold uppercase tracking-wider text-slate-500"
        >
          {label}
        </label>
        <div className="flex items-center gap-1.5">
          <span className="text-[11px] font-bold tabular-nums text-indigo-600 dark:text-indigo-400">
            {resolved ? `${resolved}px` : 'Auto'}
          </span>
          {resolved !== undefined && (
            <button
              type="button"
              onClick={() => onChange(undefined)}
              className="text-[10px] font-semibold text-slate-500 hover:text-indigo-600 dark:hover:text-indigo-400 underline"
            >
              Reset
            </button>
          )}
        </div>
      </div>
      <input
        id={sliderId}
        type="range"
        min={min}
        max={max}
        step={step}
        value={displayValue}
        aria-valuetext={resolved ? `${resolved} pixels` : `Auto (${defaultDisplay} pixels)`}
        onChange={e => onChange(Number(e.target.value))}
        className="studio-range-slider"
        style={
          {
            '--attr-min': min,
            '--attr-max': max,
            '--control-value': displayValue,
          } as React.CSSProperties
        }
      />
      <div className="flex items-center justify-between text-[9px] font-semibold text-slate-400 -mt-1">
        <span>Smaller</span>
        <span>Larger</span>
      </div>
      {helperText && <p className="text-[10px] text-slate-500 mt-1">{helperText}</p>}
    </div>
  );
};

export const BlockInspectorPanel: React.FC<BlockInspectorPanelProps> = ({
  churchId,
  churchName,
  themeId,
  churchInfo,
  block,
  tools,
  pages = [],
  sermons = [],
  youtubePlaylists = [],
  onChange,
  onDelete,
  onClose,
  onSaveSection,
  onMoveOrCopySection,
  onOpenMediaPicker,
  onUploadVideo,
  onSyncSermons,
  onOpenYoutubePages,
  onResolveYoutubeVideo,
}) => {
  const inspectorUid = useId();
  const [rewritingField, setRewritingField] = useState<string | null>(null);
  const [syncingSermons, setSyncingSermons] = useState(false);
  const [pinUrlInput, setPinUrlInput] = useState('');
  const [resolvingPin, setResolvingPin] = useState(false);
  const [pinError, setPinError] = useState('');
  const [pickerEvents, setPickerEvents] = useState<Array<{ id: string; name: string; startsAt?: string }>>([]);
  const [loadingPickerEvents, setLoadingPickerEvents] = useState(false);
  const [hubForms, setHubForms] = useState<Array<{ id: string; name: string; source: string }>>([]);
  const [loadingHubForms, setLoadingHubForms] = useState(false);
  const [uploadingVideo, setUploadingVideo] = useState(false);
  const [activePhotoIdx, setActivePhotoIdx] = useState(0);
  const [activeItemFocusIdx, setActiveItemFocusIdx] = useState<number | null>(null);
  const [activeExtraFocus, setActiveExtraFocus] = useState<'banner' | 'feature' | null>(null);
  const [liveCheckStatus, setLiveCheckStatus] = useState<SiteYoutubeLiveStatus | null>(null);
  const [checkingLiveNow, setCheckingLiveNow] = useState(false);

  useEffect(() => {
    setActivePhotoIdx(0);
    setActiveItemFocusIdx(null);
    setActiveExtraFocus(null);
    setLiveCheckStatus(null);
  }, [block.id]);

  const runLiveStatusTest = async (refresh = true) => {
    setCheckingLiveNow(true);
    try {
      const qs = new URLSearchParams();
      const ch = sanitizeYoutubeChannelInput(block.data?.channelUrl);
      if (ch) qs.set('channel', ch);
      if (refresh) qs.set('refresh', '1');
      const queryStr = qs.toString();
      const resp = await fetch(
        `/api/public/site/${encodeURIComponent(churchId)}/live-status${queryStr ? `?${queryStr}` : ''}`
      );
      if (resp.ok) {
        const data: SiteYoutubeLiveStatus = await resp.json();
        setLiveCheckStatus(data);
      }
    } catch {
      // ignore transient errors
    } finally {
      setCheckingLiveNow(false);
    }
  };

  useEffect(() => {
    if (block.type !== 'tool_youtube_live') return;
    runLiveStatusTest(false);
  }, [block.id, block.type, churchId]);

  useEffect(() => {
    if (block.type !== 'tool_featured_event') return;
    let active = true;
    setLoadingPickerEvents(true);
    const ep = block.data?.source === 'registrations' ? 'registrations' : 'events';
    fetch(`/api/public/${ep}/${encodeURIComponent(churchId)}`)
      .then(r => (r.ok ? r.json() : []))
      .then(data => {
        if (!active) return;
        const list = Array.isArray(data) ? data : [];
        setPickerEvents(
          list.slice(0, 60).map((e: any) => ({
            id: String(e.id),
            name: String(e.name || e.title || 'Event'),
            startsAt: e.startsAt || e.starts_at || '',
          }))
        );
      })
      .catch(() => {
        if (active) setPickerEvents([]);
      })
      .finally(() => {
        if (active) setLoadingPickerEvents(false);
      });
    return () => {
      active = false;
    };
  }, [block.type, block.data?.source, churchId]);

  useEffect(() => {
    if (block.type !== 'tool_forms_directory') return;
    let active = true;
    setLoadingHubForms(true);
    fetch(`/api/public/site/${encodeURIComponent(churchId)}/forms-hub`)
      .then(r => (r.ok ? r.json() : { forms: [] }))
      .then(data => {
        if (!active) return;
        setHubForms(Array.isArray(data?.forms) ? data.forms : []);
      })
      .catch(() => {
        if (active) setHubForms([]);
      })
      .finally(() => {
        if (active) setLoadingHubForms(false);
      });
    return () => {
      active = false;
    };
  }, [block.type, churchId]);

  const updateField = (key: keyof SiteBlock, value: any) => {
    onChange({ ...block, [key]: value });
  };

  const updateData = (key: string, value: any) => {
    onChange({
      ...block,
      data: { ...(block.data || {}), [key]: value },
    });
  };

  const updateImageUrlFocus = (imageUrl: string, focus: SiteImageFocus) => {
    const prevMap =
      block.data?.imageFocuses && typeof block.data.imageFocuses === 'object'
        ? block.data.imageFocuses
        : {};
    updateData('imageFocuses', { ...prevMap, [imageUrl]: normalizeImageFocus(focus) });
  };

  const movePhotoInArray = (fromIdx: number, delta: -1 | 1) => {
    const imgs: string[] = Array.isArray(block.data?.images) ? [...block.data.images] : [];
    const toIdx = fromIdx + delta;
    if (toIdx < 0 || toIdx >= imgs.length) return;
    const [moved] = imgs.splice(fromIdx, 1);
    imgs.splice(toIdx, 0, moved);
    updateData('images', imgs);
    setActivePhotoIdx(toIdx);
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

  const parsedBlockVideo = getBlockVideoConfig(block);

  const renderVideoControls = (sectionKind: 'hero' | 'split_feature') => {
    const isHeroSection = sectionKind === 'hero';
    const activeMode =
      block.data?.videoMode === 'ambient' || block.data?.videoMode === 'playable'
        ? block.data.videoMode
        : isHeroSection
        ? 'ambient'
        : 'playable';
    const providerLabel =
      parsedBlockVideo?.provider === 'youtube'
        ? 'YouTube'
        : parsedBlockVideo?.provider === 'vimeo'
        ? 'Vimeo'
        : parsedBlockVideo?.provider === 'direct'
        ? 'Uploaded / Direct Video'
        : null;

    return (
      <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/40 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <label className="text-[11px] font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5">
            <Video size={13} className="text-indigo-500" />
            {isHeroSection ? 'Hero Video (Optional)' : 'Welcome Story Video (Optional)'}
          </label>
          {block.data?.videoUrl && (
            <button
              type="button"
              onClick={() =>
                onChange({
                  ...block,
                  data: { ...(block.data || {}), videoUrl: '', videoPosterUrl: '' },
                })
              }
              className="text-[10px] font-bold text-red-500 hover:underline"
            >
              Remove
            </button>
          )}
        </div>

        <div>
          <div className="flex items-center justify-between mb-1">
            <span className="text-[10px] font-semibold text-slate-500">YouTube, Vimeo, or MP4 / WebM URL</span>
            {providerLabel && (
              <span className="text-[9px] font-extrabold uppercase tracking-wider px-1.5 py-0.5 rounded bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300">
                {providerLabel}
              </span>
            )}
          </div>
          <input
            type="url"
            value={block.data?.videoUrl || ''}
            onChange={e => updateData('videoUrl', e.target.value)}
            placeholder="https://youtu.be/... or https://vimeo.com/... or .mp4"
            className={inputCls}
          />
        </div>

        {onUploadVideo && (
          <label className="w-full py-1.5 px-2.5 rounded-lg border border-dashed border-indigo-300 dark:border-indigo-700 hover:bg-indigo-50/70 dark:hover:bg-indigo-950/40 text-[11px] font-bold text-indigo-600 dark:text-indigo-400 inline-flex items-center justify-center gap-1.5 cursor-pointer transition">
            {uploadingVideo ? <Loader2 size={12} className="animate-spin" /> : <Upload size={12} />}
            {uploadingVideo ? 'Uploading Video...' : 'Upload Video File (MP4 / WebM, max 50 MB)'}
            <input
              type="file"
              accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov"
              className="hidden"
              disabled={uploadingVideo}
              onChange={async e => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file) return;
                setUploadingVideo(true);
                try {
                  const uploadedUrl = await onUploadVideo(file);
                  if (uploadedUrl) updateData('videoUrl', uploadedUrl);
                } finally {
                  setUploadingVideo(false);
                }
              }}
            />
          </label>
        )}

        {sermons.length > 0 && (
          <div>
            <label className="block text-[10px] font-semibold text-slate-500 mb-1">
              Or pick from synced YouTube videos
            </label>
            <select
              value={parsedBlockVideo?.provider === 'youtube' ? parsedBlockVideo.videoId || '' : ''}
              onChange={e => {
                if (e.target.value) {
                  updateData('videoUrl', `https://www.youtube.com/watch?v=${e.target.value}`);
                }
              }}
              className={inputCls}
            >
              <option value="">Choose a church YouTube video...</option>
              {sermons.slice(0, 30).map(s => (
                <option key={s.videoId} value={s.videoId}>
                  {s.title}
                </option>
              ))}
            </select>
          </div>
        )}

        {parsedBlockVideo && (
          <>
            <div>
              <label className={labelCls}>Playback Mode</label>
              <div className="grid grid-cols-2 gap-1">
                <button
                  type="button"
                  onClick={() => updateData('videoMode', 'ambient')}
                  className={`py-1.5 rounded-lg text-[10px] font-bold border transition ${
                    activeMode === 'ambient'
                      ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                      : 'border-slate-200 dark:border-slate-700 text-slate-500'
                  }`}
                >
                  {isHeroSection ? 'Background Loop' : 'Ambient Loop'}
                </button>
                <button
                  type="button"
                  onClick={() => updateData('videoMode', 'playable')}
                  className={`py-1.5 rounded-lg text-[10px] font-bold border transition ${
                    activeMode === 'playable'
                      ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                      : 'border-slate-200 dark:border-slate-700 text-slate-500'
                  }`}
                >
                  Playable (With Sound)
                </button>
              </div>
              <p className="text-[10px] text-slate-500 mt-1 leading-relaxed">
                {activeMode === 'ambient'
                  ? 'Plays muted on a seamless loop. Automatically shows your poster photo for visitors with reduced motion.'
                  : isHeroSection
                  ? 'Plays with sound & full controls (inline on framed heroes, or via a Watch Video button on overlay heroes).'
                  : 'Visitors click play to watch with full sound and video controls right beside your welcome story.'}
              </p>
            </div>

            <div className="flex items-center justify-between gap-2 pt-0.5">
              <button
                type="button"
                onClick={() => onOpenMediaPicker('videoPosterUrl')}
                className="flex-1 py-1.5 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-[10px] font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center justify-center gap-1"
              >
                <ImageIcon size={11} /> {block.data?.videoPosterUrl ? 'Change Poster Photo' : 'Custom Poster Photo'}
              </button>
              {block.data?.videoPosterUrl && (
                <button
                  type="button"
                  onClick={() => updateData('videoPosterUrl', '')}
                  className="text-[10px] font-bold text-slate-400 hover:text-red-500 px-1"
                  title="Reset poster to default"
                >
                  Reset
                </button>
              )}
            </div>
          </>
        )}
      </div>
    );
  };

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

      {(onMoveOrCopySection || onSaveSection) && (
        <div className="px-4 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 flex items-center gap-1.5">
          {onMoveOrCopySection && (
            <button
              type="button"
              onClick={onMoveOrCopySection}
              title="Move or copy this section to another page"
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-indigo-400 hover:text-indigo-600 dark:hover:text-indigo-400 text-[11px] font-bold text-slate-700 dark:text-slate-200 transition"
            >
              <ArrowRightLeft size={12} aria-hidden="true" />
              <span>Move / Copy Page</span>
            </button>
          )}
          {onSaveSection && (
            <button
              type="button"
              onClick={onSaveSection}
              title="Save this section to your reusable Saved Sections library"
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-indigo-400 hover:text-indigo-600 dark:hover:text-indigo-400 text-[11px] font-bold text-slate-700 dark:text-slate-200 transition"
            >
              <BookmarkPlus size={12} aria-hidden="true" />
              <span>Save Section</span>
            </button>
          )}
        </div>
      )}

      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {/* Common Section Header & Style Controls */}
        <div>
          <label className={labelCls}>
            {block.type === 'hero'
              ? getSiteTheme(themeId || 'beacon').layout.heroVariant === 'centered_pills'
                ? 'Eyebrow Label (Theme uses Hero Bubbles below)'
                : 'Eyebrow / Bubble Label'
              : getSiteTheme(themeId || 'beacon').layout.verticalSectionRails
              ? 'Eyebrow / Vertical Side Rail Label'
              : 'Eyebrow Label'}
          </label>
          <input
            type="text"
            value={block.eyebrow || ''}
            onChange={e => updateField('eyebrow', e.target.value)}
            placeholder={
              block.type !== 'hero' && getSiteTheme(themeId || 'beacon').layout.verticalSectionRails
                ? 'Auto-filled on vertical side rail (e.g. UPCOMING EVENTS)'
                : 'e.g. COMING UP'
            }
            className={inputCls}
          />
          {block.type !== 'hero' && getSiteTheme(themeId || 'beacon').layout.verticalSectionRails && (
            <p className="mt-1 text-[10px] text-slate-500 leading-snug">
              Displays vertically along the left rail in Meridian. Leave blank for the automatic section label.
            </p>
          )}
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

        {supportsBlockBackgroundImage(block.type) && (
          <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/40 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                {isBannerBackgroundBlock(block.type) ? 'Banner / Section Photo' : 'Section Background Photo'}
              </label>
              {block.data?.backgroundImageUrl && (
                <button
                  type="button"
                  onClick={() =>
                    onChange({
                      ...block,
                      data: {
                        ...(block.data || {}),
                        backgroundImageUrl: '',
                      },
                    })
                  }
                  className="text-[10px] font-bold text-red-500 hover:underline"
                >
                  Remove
                </button>
              )}
            </div>

            {block.data?.backgroundImageUrl ? (
              <>
                <ImagePositionEditor
                  imageUrl={block.data.backgroundImageUrl}
                  focus={normalizeImageFocus(block.data?.backgroundFocus, block.data?.backgroundPosition)}
                  aspectClass="aspect-[16/7]"
                  label="Drag background photo to move"
                  onChange={next =>
                    onChange({
                      ...block,
                      data: {
                        ...(block.data || {}),
                        backgroundFocus: next,
                        backgroundPosition: next.y <= 30 ? 'top' : next.y >= 70 ? 'bottom' : 'center',
                      },
                    })
                  }
                />

                <button
                  type="button"
                  onClick={() => onOpenMediaPicker('backgroundImageUrl')}
                  className="w-full py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-bold inline-flex items-center justify-center gap-1.5 transition"
                >
                  <ImageIcon size={12} /> Change Background Photo
                </button>

                <div>
                  <label className={labelCls}>Overlay Tint</label>
                  <div className="grid grid-cols-3 gap-1">
                    {(
                      [
                        { id: 'dark', label: 'Dark Scrim' },
                        { id: 'brand', label: 'Brand Tint' },
                        { id: 'light', label: 'Soft Light' },
                      ] as const
                    ).map(opt => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => updateData('backgroundOverlay', opt.id)}
                        className={`py-1 rounded-lg text-[10px] font-bold border transition ${
                          (block.data?.backgroundOverlay || 'dark') === opt.id
                            ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                            : 'border-slate-200 dark:border-slate-700 text-slate-500'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300">Overlay Darkness</label>
                    <span className="text-[10px] font-mono text-slate-500">
                      {Math.max(15, Math.min(90, Number(block.data?.backgroundOverlayOpacity ?? 60)))}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={15}
                    max={90}
                    step={5}
                    value={Math.max(15, Math.min(90, Number(block.data?.backgroundOverlayOpacity ?? 60)))}
                    onChange={e => updateData('backgroundOverlayOpacity', Number(e.target.value))}
                    className="w-full accent-indigo-600 cursor-pointer"
                  />
                </div>

                {isBannerBackgroundBlock(block.type) &&
                  !(block.type === 'tool_assessment' && block.data?.displayMode === 'inline_embed') && (
                    <div>
                      <label className={labelCls}>Photo Area</label>
                      <select
                        value={block.data?.backgroundPlacement || 'card'}
                        onChange={e => updateData('backgroundPlacement', e.target.value)}
                        className={inputCls}
                      >
                        <option value="card">Banner Card</option>
                        <option value="section">Full-Width Band</option>
                      </select>
                    </div>
                  )}
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => onOpenMediaPicker('backgroundImageUrl')}
                  className="w-full py-2 rounded-lg border border-dashed border-indigo-300 dark:border-indigo-700 hover:bg-indigo-50/70 dark:hover:bg-indigo-950/40 text-xs font-bold text-indigo-600 dark:text-indigo-400 inline-flex items-center justify-center gap-1.5 transition"
                >
                  <ImageIcon size={13} /> Choose or Upload Photo
                </button>
                <p className="text-[10px] text-slate-500 leading-relaxed">
                  {isBannerBackgroundBlock(block.type)
                    ? 'Add a photo behind this banner with automatic text readability scrim.'
                    : 'Add a full-width background photo behind this section while keeping cards crisp.'}
                </p>
              </>
            )}
          </div>
        )}

        {supportsSectionCta(block.type) && (() => {
          const sectionCta: SiteSectionCta | undefined =
            block.data?.sectionCta && typeof block.data.sectionCta === 'object'
              ? (block.data.sectionCta as SiteSectionCta)
              : undefined;
          const enabledPages = pages.filter(p => p.enabled !== false);
          const matchingPage = sectionCta?.href
            ? enabledPages.find(p => p.slug === sectionCta.href)
            : undefined;
          const defaultSectionCtaLabel =
            block.type === 'ministries_grid'
              ? 'Explore All Ministries'
              : block.type === 'staff_grid'
              ? 'Contact Our Team'
              : block.type === 'history_timeline'
              ? 'Plan Your Visit'
              : block.type === 'social_links'
              ? 'Plan Your Visit'
              : block.type === 'beliefs_accordion'
              ? 'Plan Your Visit'
              : block.type === 'next_steps'
              ? 'Get Connected'
              : block.type === 'tool_events' || block.type === 'tool_registrations'
              ? 'View All Events'
              : block.type === 'tool_groups'
              ? 'Browse All Groups'
              : block.type === 'tool_photo_gallery'
              ? 'View Full Gallery'
              : 'Learn More';
          const defaultSectionCtaHref =
            enabledPages.find(p => p.slug === '/visit')?.slug ||
            enabledPages.find(p => p.slug === '/about')?.slug ||
            enabledPages.find(p => p.slug !== '/')?.slug ||
            '/visit';

          const patchSectionCta = (patch: Partial<SiteSectionCta>) => {
            updateData('sectionCta', {
              label: sectionCta?.label ?? '',
              href: sectionCta?.href ?? '',
              style: sectionCta?.style ?? 'primary',
              align: sectionCta?.align ?? 'center',
              openInNewTab: sectionCta?.openInNewTab ?? false,
              ...patch,
            });
          };

          return (
            <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/40 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-[11px] font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5">
                  <Link2 size={13} className="text-indigo-500" />
                  Section Button (Optional)
                </label>
                {sectionCta && (
                  <button
                    type="button"
                    onClick={() => updateData('sectionCta', undefined)}
                    className="text-[10px] font-bold text-red-500 hover:underline"
                  >
                    Remove
                  </button>
                )}
              </div>

              {sectionCta ? (
                <>
                  <div>
                    <label className={labelCls}>Button Text</label>
                    <input
                      type="text"
                      value={sectionCta.label || ''}
                      onChange={e => patchSectionCta({ label: e.target.value })}
                      placeholder={defaultSectionCtaLabel}
                      className={inputCls}
                    />
                  </div>

                  {enabledPages.length > 0 && (
                    <div>
                      <label className={labelCls}>Link to Website Page</label>
                      <select
                        value={matchingPage ? matchingPage.slug : '__custom__'}
                        onChange={e => {
                          const val = e.target.value;
                          if (val === '__custom__') return;
                          const picked = enabledPages.find(p => p.slug === val);
                          patchSectionCta({
                            href: val,
                            openInNewTab: false,
                            ...(picked && !sectionCta.label?.trim() ? { label: picked.navLabel || picked.title } : {}),
                          });
                        }}
                        className={inputCls}
                      >
                        <option value="__custom__">Custom URL or path...</option>
                        {enabledPages.map(p => (
                          <option key={p.id} value={p.slug}>
                            {p.navLabel || p.title} ({p.slug})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div>
                    <label className={labelCls}>Destination Path or URL</label>
                    <input
                      type="text"
                      value={sectionCta.href || ''}
                      onChange={e => {
                        const nextHref = e.target.value;
                        const looksExternal = /^https?:\/\//i.test(nextHref.trim());
                        patchSectionCta({
                          href: nextHref,
                          ...(looksExternal ? { openInNewTab: true } : {}),
                        });
                      }}
                      placeholder="/ministries or https://..."
                      className={inputCls}
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className={labelCls}>Button Style</label>
                      <div className="grid grid-cols-3 gap-1">
                        {(
                          [
                            { id: 'primary', label: 'Solid' },
                            { id: 'outline', label: 'Outline' },
                            { id: 'link', label: 'Link' },
                          ] as Array<{ id: SiteSectionCtaStyle; label: string }>
                        ).map(opt => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => patchSectionCta({ style: opt.id })}
                            className={`py-1 rounded-lg text-[10px] font-bold border transition ${
                              (sectionCta.style || 'primary') === opt.id
                                ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                                : 'border-slate-200 dark:border-slate-700 text-slate-500'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <label className={labelCls}>Alignment</label>
                      <div className="grid grid-cols-3 gap-1">
                        {(
                          [
                            { id: 'left', label: 'Left' },
                            { id: 'center', label: 'Center' },
                            { id: 'right', label: 'Right' },
                          ] as Array<{ id: SiteSectionCtaAlign; label: string }>
                        ).map(opt => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => patchSectionCta({ align: opt.id })}
                            className={`py-1 rounded-lg text-[10px] font-bold border transition ${
                              (sectionCta.align || 'center') === opt.id
                                ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                                : 'border-slate-200 dark:border-slate-700 text-slate-500'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <label className="flex items-center justify-between gap-2 text-[11px] font-semibold text-slate-600 dark:text-slate-300 cursor-pointer pt-0.5">
                    <span>Open link in a new tab</span>
                    <input
                      type="checkbox"
                      checked={Boolean(sectionCta.openInNewTab)}
                      onChange={e => patchSectionCta({ openInNewTab: e.target.checked })}
                    />
                  </label>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      updateData('sectionCta', {
                        label: defaultSectionCtaLabel,
                        href: defaultSectionCtaHref,
                        style: 'primary',
                        align: 'center',
                        openInNewTab: false,
                      })
                    }
                    className="w-full py-2 rounded-lg border border-dashed border-indigo-300 dark:border-indigo-700 hover:bg-indigo-50/70 dark:hover:bg-indigo-950/40 text-xs font-bold text-indigo-600 dark:text-indigo-400 inline-flex items-center justify-center gap-1.5 transition"
                  >
                    <Plus size={13} /> Add Section Button
                  </button>
                  <p className="text-[10px] text-slate-500 leading-relaxed">
                    Add a button at the bottom of this whole section to link visitors to another page or URL.
                  </p>
                </>
              )}
            </div>
          );
        })()}

        <hr className="border-slate-200 dark:border-slate-800" />

        {/* ── Block-Specific Controls ──────────────────────────────── */}
        {block.type === 'hero' && (
          <div className="space-y-3">
            {(() => {
              const heroVariant = getSiteTheme(themeId || 'beacon').layout.heroVariant;
              const cityState = [churchInfo?.address?.city, churchInfo?.address?.state]
                .filter(Boolean)
                .join(', ');
              const resolvedPills = resolveHeroPills({
                heroVariant,
                blockData: block.data,
                serviceTimes: churchInfo?.serviceTimes,
                cityState,
              });
              const showPills = block.data?.showPills !== false;
              const supportsPillList = resolvedPills.supportsAutoPills;
              const supportsEyebrowToggle =
                !supportsPillList &&
                (heroVariant === 'framed' ||
                  heroVariant === 'bento_hub' ||
                  heroVariant === 'dark_concert' ||
                  heroVariant === 'fullbleed_heritage');
              if (!supportsPillList && !supportsEyebrowToggle) return null;

              const editablePills: string[] = Array.isArray(block.data?.pills)
                ? block.data.pills
                : resolvedPills.autoPills;

              return (
                <div className="p-3 rounded-xl border border-indigo-200/80 dark:border-indigo-900/50 bg-indigo-50/40 dark:bg-indigo-950/20 space-y-2.5">
                  <label className="flex items-center justify-between text-xs font-bold cursor-pointer">
                    <span>{supportsPillList ? 'Hero Bubbles / Pills' : 'Show Hero Bubble'}</span>
                    <input
                      type="checkbox"
                      checked={showPills}
                      onChange={e => updateData('showPills', e.target.checked)}
                    />
                  </label>
                  {supportsPillList && showPills && (
                    <>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] text-slate-500">
                          {resolvedPills.isCustom
                            ? 'Using custom bubble text'
                            : 'Auto-synced from Service Times'}
                        </span>
                        <div className="flex items-center gap-2 shrink-0">
                          {resolvedPills.isCustom && (
                            <button
                              type="button"
                              onClick={() => updateData('pills', undefined)}
                              className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline"
                            >
                              Reset to Auto
                            </button>
                          )}
                          {editablePills.length < 4 && (
                            <button
                              type="button"
                              onClick={() => {
                                const next = [...editablePills, 'Sundays at 11:00 AM'];
                                updateData('pills', next);
                              }}
                              className="inline-flex items-center gap-0.5 text-[10px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline"
                            >
                              <Plus size={11} /> Add Bubble
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="space-y-1.5">
                        {editablePills.map((pillVal, pIdx) => (
                          <div key={pIdx} className="flex items-center gap-1.5">
                            <input
                              type="text"
                              maxLength={100}
                              value={pillVal}
                              onChange={e => {
                                const next = [...editablePills];
                                next[pIdx] = e.target.value;
                                updateData('pills', next);
                              }}
                              placeholder={`Bubble #${pIdx + 1} text...`}
                              className={inputCls}
                            />
                            <button
                              type="button"
                              title="Remove bubble"
                              aria-label={`Remove bubble ${pIdx + 1}`}
                              onClick={() => {
                                const next = editablePills.filter((_, i) => i !== pIdx);
                                onChange({
                                  ...block,
                                  data: {
                                    ...(block.data || {}),
                                    pills: next,
                                    ...(next.length === 0 ? { showPills: false } : {}),
                                  },
                                });
                              }}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 shrink-0"
                            >
                              <X size={13} />
                            </button>
                          </div>
                        ))}
                      </div>
                      <p className="text-[10px] text-slate-500 leading-snug">
                        Edit here or click any bubble directly on the Hero canvas.
                      </p>
                    </>
                  )}
                </div>
              );
            })()}
            {renderVideoControls('hero')}
            <div className="flex items-center justify-between">
              <label className={labelCls}>Hero Slideshow / Fallback Photos</label>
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
              {(block.data?.images || []).map((img: string, idx: number, arr: string[]) => {
                const isSelected = Math.min(activePhotoIdx, Math.max(0, arr.length - 1)) === idx;
                const focus = getBlockImageFocus(block.data, img, idx);
                return (
                  <div
                    key={`${img}_${idx}`}
                    onClick={() => setActivePhotoIdx(idx)}
                    className={`relative aspect-video rounded-lg overflow-hidden border-2 cursor-pointer group transition ${
                      isSelected
                        ? 'border-indigo-500 ring-2 ring-indigo-500/25'
                        : 'border-slate-200 dark:border-slate-700 hover:border-indigo-300'
                    }`}
                  >
                    <img
                      src={img}
                      alt=""
                      className="w-full h-full object-cover"
                      style={{ objectPosition: `${focus.x}% ${focus.y}%` }}
                    />
                    <span className="absolute bottom-0.5 left-0.5 px-1 py-0.2 rounded bg-black/70 text-white text-[8px] font-bold">
                      #{idx + 1}
                    </span>
                    <div className="absolute top-0.5 right-0.5 flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition">
                      {idx > 0 && (
                        <button
                          type="button"
                          title="Move earlier"
                          onClick={e => {
                            e.stopPropagation();
                            movePhotoInArray(idx, -1);
                          }}
                          className="p-0.5 rounded bg-black/75 text-white hover:bg-indigo-600"
                        >
                          <ChevronLeft size={10} />
                        </button>
                      )}
                      {idx < arr.length - 1 && (
                        <button
                          type="button"
                          title="Move later"
                          onClick={e => {
                            e.stopPropagation();
                            movePhotoInArray(idx, 1);
                          }}
                          className="p-0.5 rounded bg-black/75 text-white hover:bg-indigo-600"
                        >
                          <ChevronRight size={10} />
                        </button>
                      )}
                      <button
                        type="button"
                        title="Remove photo"
                        onClick={e => {
                          e.stopPropagation();
                          updateData(
                            'images',
                            arr.filter((_: any, i: number) => i !== idx)
                          );
                        }}
                        className="p-0.5 rounded bg-black/75 text-white hover:bg-red-600"
                      >
                        <X size={10} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
            {Array.isArray(block.data?.images) && block.data.images.length > 0 && (() => {
              const safeIdx = Math.min(activePhotoIdx, block.data.images.length - 1);
              const selectedUrl = block.data.images[safeIdx];
              if (!selectedUrl) return null;
              return (
                <div className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/40">
                  <ImagePositionEditor
                    imageUrl={selectedUrl}
                    focus={getBlockImageFocus(block.data, selectedUrl, safeIdx)}
                    label={`Position Photo #${safeIdx + 1}`}
                    onChange={next => updateImageUrlFocus(selectedUrl, next)}
                  />
                </div>
              );
            })()}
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

            {renderVideoControls('split_feature')}

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className={labelCls}>
                  {parsedBlockVideo ? 'Fallback / Poster Photos' : 'Story Collage Photos'}
                </label>
                <button
                  type="button"
                  onClick={() =>
                    onOpenMediaPicker(`images.${Math.min(3, (block.data?.images || []).length)}`)
                  }
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-600"
                >
                  <Plus size={12} /> Add Photo
                </button>
              </div>
              {(block.data?.images || []).length > 0 && (
                <>
                  <div className="grid grid-cols-3 gap-2">
                    {(block.data?.images || []).map((img: string, idx: number, arr: string[]) => {
                      const isSelected = Math.min(activePhotoIdx, Math.max(0, arr.length - 1)) === idx;
                      const focus = getBlockImageFocus(block.data, img, idx);
                      return (
                        <div
                          key={`${img}_${idx}`}
                          onClick={() => setActivePhotoIdx(idx)}
                          className={`relative aspect-video rounded-lg overflow-hidden border-2 cursor-pointer group transition ${
                            isSelected
                              ? 'border-indigo-500 ring-2 ring-indigo-500/25'
                              : 'border-slate-200 dark:border-slate-700 hover:border-indigo-300'
                          }`}
                        >
                          <img
                            src={img}
                            alt=""
                            className="w-full h-full object-cover"
                            style={{ objectPosition: `${focus.x}% ${focus.y}%` }}
                          />
                          <span className="absolute bottom-0.5 left-0.5 px-1 py-0.2 rounded bg-black/70 text-white text-[8px] font-bold">
                            #{idx + 1}
                          </span>
                          <div className="absolute top-0.5 right-0.5 flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition">
                            {idx > 0 && (
                              <button
                                type="button"
                                title="Move earlier"
                                onClick={e => {
                                  e.stopPropagation();
                                  movePhotoInArray(idx, -1);
                                }}
                                className="p-0.5 rounded bg-black/75 text-white hover:bg-indigo-600"
                              >
                                <ChevronLeft size={10} />
                              </button>
                            )}
                            {idx < arr.length - 1 && (
                              <button
                                type="button"
                                title="Move later"
                                onClick={e => {
                                  e.stopPropagation();
                                  movePhotoInArray(idx, 1);
                                }}
                                className="p-0.5 rounded bg-black/75 text-white hover:bg-indigo-600"
                              >
                                <ChevronRight size={10} />
                              </button>
                            )}
                            <button
                              type="button"
                              title="Remove photo"
                              onClick={e => {
                                e.stopPropagation();
                                updateData(
                                  'images',
                                  arr.filter((_: any, i: number) => i !== idx)
                                );
                              }}
                              className="p-0.5 rounded bg-black/75 text-white hover:bg-red-600"
                            >
                              <X size={10} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  {(() => {
                    const arr: string[] = block.data?.images || [];
                    const safeIdx = Math.min(activePhotoIdx, arr.length - 1);
                    const selectedUrl = arr[safeIdx];
                    if (!selectedUrl) return null;
                    return (
                      <div className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/40">
                        <ImagePositionEditor
                          imageUrl={selectedUrl}
                          focus={getBlockImageFocus(block.data, selectedUrl, safeIdx)}
                          aspectClass="aspect-[4/3]"
                          label={`Position Story Photo #${safeIdx + 1}`}
                          onChange={next => updateImageUrlFocus(selectedUrl, next)}
                        />
                      </div>
                    );
                  })()}
                </>
              )}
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

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className={labelCls}>Button Text</label>
                <input
                  type="text"
                  value={block.data?.cta?.label || ''}
                  onChange={e => updateData('cta', { ...(block.data?.cta || {}), label: e.target.value })}
                  placeholder="e.g. About Our Church"
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>Button Link</label>
                <input
                  type="text"
                  value={block.data?.cta?.href || ''}
                  onChange={e => updateData('cta', { ...(block.data?.cta || {}), href: e.target.value })}
                  placeholder="/about"
                  className={inputCls}
                />
              </div>
            </div>
          </div>
        )}

        {block.type === 'service_times_map' && (() => {
          const activeLayout = String(block.data?.layout || 'split_cards');
          const showMap = block.data?.showMap !== false;
          const mapHeight =
            block.data?.mapHeight === 'compact' || block.data?.mapHeight === 'tall'
              ? block.data.mapHeight
              : 'standard';
          const supportsSideSwap =
            activeLayout === 'split_cards' ||
            activeLayout === 'map_backdrop' ||
            activeLayout === 'dark_spotlight' ||
            activeLayout === 'editorial_rows';

          const renderMiniPreview = (id: string) => {
            if (id === 'map_backdrop') {
              return (
                <div className="w-full h-8 rounded bg-slate-200 dark:bg-slate-700/80 relative overflow-hidden p-1">
                  <div className="w-1/2 h-full rounded-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 shadow-2xs" />
                </div>
              );
            }
            if (id === 'stacked_banner') {
              return (
                <div className="w-full h-8 flex flex-col gap-1">
                  <div className="grid grid-cols-3 gap-0.5 h-3">
                    <div className="rounded-xs bg-indigo-500/35" />
                    <div className="rounded-xs bg-indigo-500/35" />
                    <div className="rounded-xs bg-indigo-500/35" />
                  </div>
                  <div className="flex-1 rounded-xs bg-slate-200 dark:bg-slate-700/80" />
                </div>
              );
            }
            if (id === 'dark_spotlight') {
              return (
                <div className="w-full h-8 rounded bg-slate-900 dark:bg-slate-950 p-1 grid grid-cols-2 gap-1">
                  <div className="flex flex-col justify-center gap-0.5">
                    <div className="h-1.5 w-3/4 rounded-xs bg-amber-400/80" />
                    <div className="h-1.5 w-full rounded-xs bg-white/25" />
                  </div>
                  <div className="rounded-xs bg-slate-600/80" />
                </div>
              );
            }
            if (id === 'editorial_rows') {
              return (
                <div className="w-full h-8 grid grid-cols-12 gap-1 items-stretch">
                  <div className="col-span-7 flex flex-col justify-between py-0.5">
                    <div className="h-px bg-slate-400 dark:bg-slate-500" />
                    <div className="h-px bg-slate-400 dark:bg-slate-500" />
                    <div className="h-px bg-slate-400 dark:bg-slate-500" />
                  </div>
                  <div className="col-span-5 rounded-xs bg-slate-200 dark:bg-slate-700/80" />
                </div>
              );
            }
            if (id === 'bento_campus') {
              return (
                <div className="w-full h-8 grid grid-cols-12 gap-1">
                  <div className="col-span-5 rounded-xs bg-indigo-500/75" />
                  <div className="col-span-7 grid grid-rows-2 gap-0.5">
                    <div className="rounded-xs bg-slate-300 dark:bg-slate-600" />
                    <div className="rounded-xs bg-slate-200 dark:bg-slate-700/80" />
                  </div>
                </div>
              );
            }
            return (
              <div className="w-full h-8 grid grid-cols-2 gap-1">
                <div className="rounded-xs bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600" />
                <div className="rounded-xs bg-slate-200 dark:bg-slate-700/80" />
              </div>
            );
          };

          return (
            <div className="space-y-3.5">
              <div>
                <label className={labelCls}>Section Layout</label>
                <div className="grid grid-cols-2 gap-2">
                  {SERVICE_TIMES_MAP_LAYOUTS.map(opt => {
                    const active = activeLayout === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => updateData('layout', opt.id)}
                        className={`p-2 rounded-xl border text-left transition space-y-1.5 ${
                          active
                            ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/50 ring-1 ring-indigo-500/30'
                            : 'border-slate-200 dark:border-slate-700 hover:border-slate-300'
                        }`}
                      >
                        {renderMiniPreview(opt.id)}
                        <div>
                          <div className="text-[11px] font-bold leading-tight">{opt.label}</div>
                          <div className="text-[9px] text-slate-500 leading-tight mt-0.5">{opt.description}</div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/40 space-y-2">
                <label className="flex items-center justify-between gap-2 text-xs font-semibold cursor-pointer">
                  <span>Show Interactive Map</span>
                  <input
                    type="checkbox"
                    checked={showMap}
                    onChange={e => updateData('showMap', e.target.checked)}
                  />
                </label>

                {showMap && (
                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                      Map Height
                    </label>
                    <div className="grid grid-cols-3 gap-1">
                      {([
                        { id: 'compact', label: 'Compact' },
                        { id: 'standard', label: 'Standard' },
                        { id: 'tall', label: 'Tall' },
                      ] as const).map(sz => (
                        <button
                          key={sz.id}
                          type="button"
                          onClick={() => updateData('mapHeight', sz.id)}
                          className={`py-1 rounded-md text-[10px] font-bold border transition ${
                            mapHeight === sz.id
                              ? 'border-indigo-500 bg-indigo-600 text-white'
                              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {sz.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {showMap && supportsSideSwap && (
                  <label className="flex items-center justify-between gap-2 text-xs font-semibold cursor-pointer pt-1 border-t border-slate-200 dark:border-slate-700">
                    <span>
                      {activeLayout === 'map_backdrop' ? 'Anchor Card on Right' : 'Swap Map & Info Sides'}
                    </span>
                    <input
                      type="checkbox"
                      checked={Boolean(block.data?.reverseColumns)}
                      onChange={e => updateData('reverseColumns', e.target.checked)}
                    />
                  </label>
                )}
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
                    placeholder="Plan Your Visit"
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className={labelCls}>Button Link</label>
                  <input
                    type="text"
                    value={block.data?.primaryCta?.href || ''}
                    onChange={e =>
                      updateData('primaryCta', { ...(block.data?.primaryCta || {}), href: e.target.value })
                    }
                    placeholder="/visit"
                    className={inputCls}
                  />
                </div>
              </div>

              <div>
                <label className={labelCls}>Directions Button Text</label>
                <input
                  type="text"
                  value={block.data?.directionsLabel ?? 'Get Directions'}
                  onChange={e => updateData('directionsLabel', e.target.value)}
                  placeholder="Get Directions"
                  className={inputCls}
                />
              </div>

              <div className="space-y-1.5">
                <label className="flex items-center justify-between gap-2 text-[11px] font-bold text-slate-600 dark:text-slate-300 cursor-pointer">
                  <span>Show Kids / Guest Note</span>
                  <input
                    type="checkbox"
                    checked={block.data?.showExpectNote !== false}
                    onChange={e => updateData('showExpectNote', e.target.checked)}
                  />
                </label>
                {block.data?.showExpectNote !== false && (
                  <input
                    type="text"
                    value={block.data?.expectNote || ''}
                    onChange={e => updateData('expectNote', e.target.value)}
                    placeholder="Uses Site Info kids/nursery note by default"
                    className={inputCls}
                  />
                )}
              </div>

              <p className="text-[10px] text-slate-500 leading-snug">
                Weekly service times, street address, and phone sync automatically from your <strong>Info</strong> tab.
              </p>
            </div>
          );
        })()}

        {block.type === 'next_steps' && (() => {
          const steps: SiteNextStepItem[] = Array.isArray(block.data?.steps)
            ? block.data.steps
            : [];
          const activeStepsLayout = String(block.data?.layout || 'cards');
          const enabledPages = pages.filter(p => p.enabled !== false);

          const updateStepsList = (next: SiteNextStepItem[]) => updateData('steps', next);
          const updateStepAt = (idx: number, patch: Partial<SiteNextStepItem>) => {
            updateStepsList(steps.map((st, i) => (i === idx ? { ...st, ...patch } : st)));
          };
          const moveStepAt = (idx: number, delta: -1 | 1) => {
            const target = idx + delta;
            if (target < 0 || target >= steps.length) return;
            const usesPaddedSequential = steps.every(
              (st, i) => (st.stepNumber || '').trim() === String(i + 1).padStart(2, '0')
            );
            const usesPlainSequential =
              !usesPaddedSequential &&
              steps.every((st, i) => (st.stepNumber || '').trim() === String(i + 1));
            const next = [...steps];
            const [moved] = next.splice(idx, 1);
            next.splice(target, 0, moved);
            if (usesPaddedSequential) {
              updateStepsList(
                next.map((st, i) => ({ ...st, stepNumber: String(i + 1).padStart(2, '0') }))
              );
            } else if (usesPlainSequential) {
              updateStepsList(next.map((st, i) => ({ ...st, stepNumber: String(i + 1) })));
            } else {
              updateStepsList(next);
            }
          };
          const addStep = () => {
            if (steps.length >= 12) return;
            const defaultPage = enabledPages.find(p => p.slug !== '/') || enabledPages[0];
            updateStepsList([
              ...steps,
              {
                id: `st_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                stepNumber: String(steps.length + 1).padStart(2, '0'),
                title: 'New Next Step',
                description: 'Describe how guests or members can take this step.',
                ctaLabel: 'Learn More',
                ctaHref: defaultPage?.slug || '/visit',
                openInNewTab: false,
              },
            ]);
          };

          return (
            <div className="space-y-3">
              {/* Next Steps Display Layout */}
              <div className="pb-3 border-b border-slate-200 dark:border-slate-800 space-y-2">
                <label className={labelCls}>Display Layout</label>
                <div className="grid grid-cols-1 gap-1.5">
                  {NEXT_STEPS_LAYOUTS.map(opt => {
                    const active = activeStepsLayout === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => updateData('layout', opt.id)}
                        className={`p-2 rounded-xl border text-left transition ${
                          active
                            ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/50 ring-1 ring-indigo-500/30'
                            : 'border-slate-200 dark:border-slate-700 hover:border-slate-300'
                        }`}
                      >
                        <div className="text-[11px] font-bold leading-tight">{opt.label}</div>
                        <div className="text-[9.5px] text-slate-500 leading-tight mt-0.5">{opt.description}</div>
                      </button>
                    );
                  })}
                </div>

                {activeStepsLayout === 'numbered_split' && (
                  <div className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                        Side Feature Photo
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onOpenMediaPicker('featureImageUrl')}
                          className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline"
                        >
                          {block.data?.featureImageUrl ? 'Swap Photo' : 'Add Photo'}
                        </button>
                        {block.data?.featureImageUrl && (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                setActiveExtraFocus(prev => (prev === 'feature' ? null : 'feature'))
                              }
                              className="px-1.5 py-0.5 rounded text-[10px] font-bold border border-slate-300 dark:border-slate-600"
                            >
                              {activeExtraFocus === 'feature' ? 'Done' : 'Move'}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                onChange({
                                  ...block,
                                  data: { ...(block.data || {}), featureImageUrl: '', featureImageFocus: undefined },
                                })
                              }
                              className="text-slate-400 hover:text-red-500"
                              title="Remove feature photo"
                            >
                              <X size={11} />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                    {block.data?.featureImageUrl && activeExtraFocus === 'feature' && (
                      <ImagePositionEditor
                        imageUrl={block.data.featureImageUrl}
                        focus={block.data.featureImageFocus}
                        aspectClass="aspect-[4/5]"
                        compact
                        label="Drag to frame side photo"
                        onChange={nextFocus => updateData('featureImageFocus', nextFocus)}
                      />
                    )}
                    <label className="flex items-center justify-between gap-2 text-[11px] font-semibold cursor-pointer">
                      <span>Put Feature Photo on Left</span>
                      <input
                        type="checkbox"
                        checked={Boolean(block.data?.reverseColumns)}
                        onChange={e => updateData('reverseColumns', e.target.checked)}
                      />
                    </label>
                    <div className="grid grid-cols-2 gap-1.5 pt-1 border-t border-slate-200 dark:border-slate-700">
                      <input
                        type="text"
                        maxLength={60}
                        value={block.data?.primaryCta?.label || ''}
                        onChange={e =>
                          updateData('primaryCta', {
                            ...(block.data?.primaryCta || {}),
                            label: e.target.value,
                          })
                        }
                        placeholder="Bottom button (e.g. Plan Your Visit)"
                        className={inputCls}
                      />
                      <input
                        type="text"
                        value={block.data?.primaryCta?.href || ''}
                        onChange={e =>
                          updateData('primaryCta', {
                            ...(block.data?.primaryCta || {}),
                            href: e.target.value,
                          })
                        }
                        placeholder="/visit or https://..."
                        className={inputCls}
                      />
                    </div>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                  Steps ({steps.length})
                </span>
                <button
                  type="button"
                  onClick={addStep}
                  disabled={steps.length >= 12}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-[11px] font-bold transition"
                >
                  <Plus size={12} aria-hidden="true" /> Add Step
                </button>
              </div>

              {steps.length === 0 ? (
                <div className="p-3 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 text-center space-y-2">
                  <p className="text-[11px] text-slate-500">
                    No steps yet. Add steps to guide visitors through your church&apos;s growth pathway.
                  </p>
                  <button
                    type="button"
                    onClick={addStep}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-indigo-300 dark:border-indigo-700 text-indigo-600 dark:text-indigo-400 text-[11px] font-bold hover:bg-indigo-50 dark:hover:bg-indigo-950/40 transition"
                  >
                    <Plus size={12} aria-hidden="true" /> Add First Step
                  </button>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {steps.map((step, idx) => {
                    const baseId = `${inspectorUid}-step-${step.id || idx}`;
                    const matchedPage = step.ctaHref
                      ? enabledPages.find(p => p.slug === step.ctaHref)
                      : undefined;
                    return (
                      <fieldset
                        key={step.id || idx}
                        className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/60 space-y-2 min-w-0"
                      >
                        <legend className="sr-only">
                          Step {idx + 1}: {step.title || 'Untitled step'}
                        </legend>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                            Step {idx + 1}
                          </span>
                          <div className="flex items-center gap-0.5">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => moveStepAt(idx, -1)}
                              aria-label={`Move step ${idx + 1} up`}
                              className="min-w-6 min-h-6 flex items-center justify-center rounded hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 text-slate-500"
                              title="Move up"
                            >
                              <ArrowUp size={12} aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === steps.length - 1}
                              onClick={() => moveStepAt(idx, 1)}
                              aria-label={`Move step ${idx + 1} down`}
                              className="min-w-6 min-h-6 flex items-center justify-center rounded hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 text-slate-500"
                              title="Move down"
                            >
                              <ArrowDown size={12} aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => updateStepsList(steps.filter((_, i) => i !== idx))}
                              aria-label={`Remove step ${idx + 1}`}
                              className="min-w-6 min-h-6 flex items-center justify-center rounded hover:bg-red-50 dark:hover:bg-red-950/40 text-slate-400 hover:text-red-500"
                              title="Remove step"
                            >
                              <Trash2 size={12} aria-hidden="true" />
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-[64px_1fr] gap-1.5">
                          <div>
                            <label htmlFor={`${baseId}-num`} className={labelCls}>
                              Step #
                            </label>
                            <input
                              id={`${baseId}-num`}
                              type="text"
                              maxLength={16}
                              value={step.stepNumber ?? ''}
                              onChange={e => updateStepAt(idx, { stepNumber: e.target.value })}
                              placeholder={String(idx + 1).padStart(2, '0')}
                              className={`${inputCls} text-center font-semibold`}
                            />
                          </div>
                          <div>
                            <label htmlFor={`${baseId}-title`} className={labelCls}>
                              Title
                            </label>
                            <input
                              id={`${baseId}-title`}
                              type="text"
                              maxLength={140}
                              value={step.title || ''}
                              onChange={e => updateStepAt(idx, { title: e.target.value })}
                              placeholder="e.g. Plan a Sunday Visit"
                              className={`${inputCls} font-semibold`}
                            />
                          </div>
                        </div>

                        <div>
                          <label htmlFor={`${baseId}-desc`} className={labelCls}>
                            Description
                          </label>
                          <textarea
                            id={`${baseId}-desc`}
                            rows={2}
                            maxLength={1000}
                            value={step.description || ''}
                            onChange={e => updateStepAt(idx, { description: e.target.value })}
                            placeholder="Briefly describe this step..."
                            className={inputCls}
                          />
                        </div>

                        <div>
                          <label htmlFor={`${baseId}-cta-label`} className={labelCls}>
                            Link Text (Optional)
                          </label>
                          <input
                            id={`${baseId}-cta-label`}
                            type="text"
                            maxLength={60}
                            value={step.ctaLabel || ''}
                            onChange={e => updateStepAt(idx, { ctaLabel: e.target.value })}
                            placeholder="e.g. Plan a Visit (leave blank to hide)"
                            className={inputCls}
                          />
                        </div>

                        {enabledPages.length > 0 && (
                          <div>
                            <label htmlFor={`${baseId}-page`} className={labelCls}>
                              Link to Website Page
                            </label>
                            <select
                              id={`${baseId}-page`}
                              value={matchedPage ? matchedPage.slug : '__custom__'}
                              onChange={e => {
                                const val = e.target.value;
                                if (val === '__custom__') return;
                                const picked = enabledPages.find(p => p.slug === val);
                                updateStepAt(idx, {
                                  ctaHref: val,
                                  openInNewTab: false,
                                  ...(picked && (!step.ctaLabel?.trim() || step.ctaLabel === 'Learn More')
                                    ? { ctaLabel: picked.navLabel || picked.title }
                                    : {}),
                                });
                              }}
                              className={inputCls}
                            >
                              <option value="__custom__">Custom URL, phone, or email...</option>
                              {enabledPages.map(p => (
                                <option key={p.id} value={p.slug}>
                                  {p.navLabel || p.title} ({p.slug})
                                </option>
                              ))}
                            </select>
                          </div>
                        )}

                        <div>
                          <label htmlFor={`${baseId}-cta-href`} className={labelCls}>
                            Destination Link
                          </label>
                          <input
                            id={`${baseId}-cta-href`}
                            type="text"
                            autoCorrect="off"
                            autoCapitalize="none"
                            spellCheck={false}
                            value={step.ctaHref || ''}
                            onChange={e => {
                              const nextHref = e.target.value;
                              const looksExt = /^https?:\/\//i.test(nextHref.trim());
                              updateStepAt(idx, {
                                ctaHref: nextHref,
                                ...(looksExt ? { openInNewTab: true } : {}),
                              });
                            }}
                            placeholder="/visit, https://..., mailto:..., or tel:..."
                            className={inputCls}
                          />
                        </div>

                        <div className="flex items-center gap-2 pt-0.5">
                          <input
                            id={`${baseId}-newtab`}
                            type="checkbox"
                            checked={Boolean(step.openInNewTab)}
                            onChange={e => updateStepAt(idx, { openInNewTab: e.target.checked })}
                            className="cursor-pointer"
                          />
                          <label
                            htmlFor={`${baseId}-newtab`}
                            className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 cursor-pointer"
                          >
                            Open link in new tab
                          </label>
                        </div>

                        {(activeStepsLayout === 'bento_mosaic' || activeStepsLayout === 'numbered_split') && (
                          <div className="pt-2 border-t border-slate-200 dark:border-slate-700/80 space-y-2">
                            {activeStepsLayout === 'bento_mosaic' && (
                              <div className="grid grid-cols-[1fr_auto] gap-1.5 items-end">
                                <div>
                                  <label htmlFor={`${baseId}-style`} className={labelCls}>
                                    Bento Card Style
                                  </label>
                                  <select
                                    id={`${baseId}-style`}
                                    value={step.cardStyle || 'auto'}
                                    onChange={e =>
                                      updateStepAt(idx, { cardStyle: e.target.value as PhotoCardStyle })
                                    }
                                    className={inputCls}
                                  >
                                    <option value="auto">Auto Pattern</option>
                                    <option value="tall_photo">Tall Photo (2×)</option>
                                    <option value="short_photo">Short Photo</option>
                                    <option value="tinted_card">Tinted Highlight</option>
                                    <option value="clean_card">Clean White Card</option>
                                  </select>
                                </div>
                                <div className="flex items-center gap-1 pb-0.5">
                                  <input
                                    type="color"
                                    aria-label={`Step ${idx + 1} accent color`}
                                    value={step.accentColor || '#4F46E5'}
                                    onChange={e => updateStepAt(idx, { accentColor: e.target.value.toUpperCase() })}
                                    className="w-7 h-7 rounded-md border border-slate-300 dark:border-slate-700 cursor-pointer bg-transparent p-0.5"
                                  />
                                  {step.accentColor && (
                                    <button
                                      type="button"
                                      onClick={() => updateStepAt(idx, { accentColor: undefined })}
                                      title="Reset to theme primary"
                                      className="p-1 text-slate-400 hover:text-indigo-600"
                                    >
                                      <X size={11} />
                                    </button>
                                  )}
                                </div>
                              </div>
                            )}

                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2 min-w-0">
                                {step.imageUrl ? (
                                  <img
                                    src={step.imageUrl}
                                    alt=""
                                    className="w-8 h-8 rounded-md object-cover shrink-0 border border-slate-200 dark:border-slate-700"
                                    style={{
                                      objectPosition: step.imageFocus
                                        ? `${normalizeImageFocus(step.imageFocus).x}% ${normalizeImageFocus(step.imageFocus).y}%`
                                        : '50% 50%',
                                    }}
                                  />
                                ) : (
                                  <span className="w-8 h-8 rounded-md bg-slate-100 dark:bg-slate-800 border border-dashed border-slate-300 dark:border-slate-600 flex items-center justify-center text-slate-400 shrink-0">
                                    <ImageIcon size={12} />
                                  </span>
                                )}
                                <button
                                  type="button"
                                  onClick={() => onOpenMediaPicker(`steps.${idx}.imageUrl`)}
                                  className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline truncate"
                                >
                                  {step.imageUrl ? 'Swap Photo' : 'Add Step Photo'}
                                </button>
                              </div>
                              {step.imageUrl && (
                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setActiveItemFocusIdx(prev => (prev === idx ? null : idx))
                                    }
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border border-slate-200 dark:border-slate-700"
                                  >
                                    <Move size={10} /> {activeItemFocusIdx === idx ? 'Done' : 'Move'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      updateStepAt(idx, { imageUrl: undefined, imageFocus: undefined });
                                      if (activeItemFocusIdx === idx) setActiveItemFocusIdx(null);
                                    }}
                                    title="Remove step photo"
                                    className="p-1 text-slate-400 hover:text-red-500"
                                  >
                                    <X size={11} />
                                  </button>
                                </div>
                              )}
                            </div>

                            {step.imageUrl && activeItemFocusIdx === idx && (
                              <ImagePositionEditor
                                imageUrl={step.imageUrl}
                                focus={step.imageFocus}
                                aspectClass={activeStepsLayout === 'numbered_split' ? 'aspect-square' : 'aspect-[4/3]'}
                                compact
                                label="Drag to frame photo"
                                onChange={nextFocus => updateStepAt(idx, { imageFocus: nextFocus })}
                              />
                            )}
                          </div>
                        )}
                      </fieldset>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })()}

        {/* ── Image Cards & Bento Widget Inspector ────────────────── */}
        {block.type === 'photo_cards' && (() => {
          const activeLayout = String(block.data?.layout || 'bento_mosaic');
          const columns = String(block.data?.columns || '3');
          const cards: SitePhotoCardItem[] = Array.isArray(block.data?.items) ? block.data.items : [];
          const enabledPages = pages.filter(p => p.enabled !== false);

          const updateCards = (next: SitePhotoCardItem[]) => updateData('items', next);
          const updateCardAt = (idx: number, patch: Partial<SitePhotoCardItem>) => {
            updateCards(cards.map((c, i) => (i === idx ? { ...c, ...patch } : c)));
          };
          const moveCardAt = (idx: number, delta: -1 | 1) => {
            const target = idx + delta;
            if (target < 0 || target >= cards.length) return;
            const next = [...cards];
            const [moved] = next.splice(idx, 1);
            next.splice(target, 0, moved);
            updateCards(next);
          };
          const addCard = () => {
            if (cards.length >= 24) return;
            const defaultPage = enabledPages.find(p => p.slug !== '/') || enabledPages[0];
            updateCards([
              ...cards,
              {
                id: `pc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                title: 'New Card',
                subtitle: 'Add a short tagline or schedule.',
                description: 'Share a brief description and link visitors to learn more.',
                ctaLabel: 'Learn More',
                ctaHref: defaultPage?.slug || '/visit',
                cardStyle: 'auto',
                accentColor: DEFAULT_MINISTRY_ACCENT_PALETTE[cards.length % DEFAULT_MINISTRY_ACCENT_PALETTE.length],
              },
            ]);
          };

          const renderPhotoCardsMini = (id: string) => {
            if (id === 'bento_mosaic') {
              return (
                <div className="w-full h-8 grid grid-cols-2 grid-rows-2 gap-1">
                  <div className="row-span-2 rounded-xs bg-indigo-500/55" />
                  <div className="rounded-xs bg-rose-400/40" />
                  <div className="rounded-xs bg-indigo-400/45" />
                </div>
              );
            }
            if (id === 'portrait_overlay') {
              return (
                <div className="w-full h-8 grid grid-cols-3 gap-1">
                  {[0, 1, 2].map(n => (
                    <div key={n} className="rounded-xs bg-gradient-to-b from-indigo-400/45 to-slate-800/80 flex items-end p-0.5">
                      <div className="w-2 h-2 rounded-full bg-amber-400" />
                    </div>
                  ))}
                </div>
              );
            }
            if (id === 'flip_rail') {
              return (
                <div className="w-full h-8 flex gap-1 overflow-hidden">
                  <div className="w-6 rounded-xs bg-indigo-500/60 shrink-0" />
                  <div className="w-6 rounded-xs bg-emerald-500/55 shrink-0" />
                  <div className="w-6 rounded-xs bg-rose-500/55 shrink-0" />
                  <div className="flex-1 rounded-xs bg-slate-300 dark:bg-slate-600" />
                </div>
              );
            }
            if (id === 'numbered_split') {
              return (
                <div className="w-full h-8 grid grid-cols-12 gap-1">
                  <div className="col-span-7 flex flex-col justify-between py-0.5">
                    <div className="flex items-center gap-1">
                      <div className="w-2.5 h-2 rounded-xs bg-indigo-500/55" />
                      <div className="flex-1 h-1.5 rounded-xs bg-slate-300 dark:bg-slate-600" />
                    </div>
                    <div className="flex items-center gap-1">
                      <div className="w-2.5 h-2 rounded-xs bg-indigo-500/55" />
                      <div className="flex-1 h-1.5 rounded-xs bg-slate-300 dark:bg-slate-600" />
                    </div>
                  </div>
                  <div className="col-span-5 rounded-xs bg-indigo-500/45" />
                </div>
              );
            }
            return (
              <div className="w-full h-8 flex items-stretch gap-1 overflow-hidden">
                <div className="w-9 rounded-xs bg-indigo-500/50 shrink-0" />
                <div className="w-5 rounded-xs bg-slate-400/60 shrink-0" />
                <div className="flex-1 rounded-xs bg-indigo-400/45" />
              </div>
            );
          };

          return (
            <div className="space-y-3">
              {/* Layout Picker */}
              <div className="space-y-2 pb-3 border-b border-slate-200 dark:border-slate-800">
                <label className={labelCls}>Card Widget Layout</label>
                <div className="grid grid-cols-2 gap-1.5">
                  {PHOTO_CARDS_LAYOUTS.map(opt => {
                    const active = activeLayout === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => updateData('layout', opt.id)}
                        className={`p-2 rounded-xl border text-left transition space-y-1.5 ${
                          active
                            ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/50 ring-1 ring-indigo-500/30'
                            : 'border-slate-200 dark:border-slate-700 hover:border-slate-300'
                        }`}
                      >
                        {renderPhotoCardsMini(opt.id)}
                        <div>
                          <div className="text-[11px] font-bold leading-tight">{opt.label}</div>
                          <div className="text-[9px] text-slate-500 leading-tight mt-0.5">{opt.description}</div>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Layout-Specific Settings */}
                <div className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/40 space-y-2.5">
                  {activeLayout === 'portrait_overlay' && (
                    <>
                      <div>
                        <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                          Desktop Columns
                        </label>
                        <div className="grid grid-cols-3 gap-1">
                          {(['2', '3', '4'] as const).map(col => (
                            <button
                              key={col}
                              type="button"
                              onClick={() => updateData('columns', col)}
                              className={`py-1 rounded-md text-[11px] font-bold border transition ${
                                columns === col
                                  ? 'border-indigo-500 bg-indigo-600 text-white'
                                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                              }`}
                            >
                              {col} col
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="pt-2 border-t border-slate-200 dark:border-slate-700 space-y-2">
                        <label className="flex items-center justify-between gap-2 text-xs font-semibold cursor-pointer">
                          <span>Wide Bottom Banner Tile</span>
                          <input
                            type="checkbox"
                            checked={Boolean(block.data?.showBannerTile)}
                            onChange={e => updateData('showBannerTile', e.target.checked)}
                          />
                        </label>
                        {block.data?.showBannerTile && (
                          <div className="space-y-1.5">
                            <input
                              type="text"
                              value={block.data?.bannerTitle || ''}
                              onChange={e => updateData('bannerTitle', e.target.value)}
                              placeholder="Banner Title (e.g. All Ministries)"
                              className={inputCls}
                            />
                            <input
                              type="text"
                              value={block.data?.bannerSubtitle || ''}
                              onChange={e => updateData('bannerSubtitle', e.target.value)}
                              placeholder="Banner Subtitle (e.g. Every age and stage)"
                              className={inputCls}
                            />
                            <input
                              type="text"
                              value={block.data?.bannerHref || ''}
                              onChange={e => updateData('bannerHref', e.target.value)}
                              placeholder="Banner Link (e.g. /ministries)"
                              className={inputCls}
                            />
                            <div className="flex items-center justify-between gap-2 pt-0.5">
                              <button
                                type="button"
                                onClick={() => onOpenMediaPicker('bannerImageUrl')}
                                className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline"
                              >
                                {block.data?.bannerImageUrl ? 'Swap Banner Photo' : 'Add Banner Photo'}
                              </button>
                              {block.data?.bannerImageUrl && (
                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setActiveExtraFocus(prev => (prev === 'banner' ? null : 'banner'))
                                    }
                                    className="px-1.5 py-0.5 rounded text-[10px] font-bold border border-slate-300 dark:border-slate-600"
                                  >
                                    {activeExtraFocus === 'banner' ? 'Done' : 'Move'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onChange({
                                        ...block,
                                        data: { ...(block.data || {}), bannerImageUrl: '', bannerImageFocus: undefined },
                                      })
                                    }
                                    className="text-slate-400 hover:text-red-500"
                                  >
                                    <X size={11} />
                                  </button>
                                </div>
                              )}
                            </div>
                            {block.data?.bannerImageUrl && activeExtraFocus === 'banner' && (
                              <ImagePositionEditor
                                imageUrl={block.data.bannerImageUrl}
                                focus={block.data.bannerImageFocus}
                                aspectClass="aspect-[3/1]"
                                compact
                                label="Drag to frame banner photo"
                                onChange={nextFocus => updateData('bannerImageFocus', nextFocus)}
                              />
                            )}
                          </div>
                        )}
                      </div>
                    </>
                  )}

                  {activeLayout === 'numbered_split' && (
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                          Side Feature Photo
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onOpenMediaPicker('featureImageUrl')}
                            className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline"
                          >
                            {block.data?.featureImageUrl ? 'Swap Photo' : 'Add Photo'}
                          </button>
                          {block.data?.featureImageUrl && (
                            <>
                              <button
                                type="button"
                                onClick={() =>
                                  setActiveExtraFocus(prev => (prev === 'feature' ? null : 'feature'))
                                }
                                className="px-1.5 py-0.5 rounded text-[10px] font-bold border border-slate-300 dark:border-slate-600"
                              >
                                {activeExtraFocus === 'feature' ? 'Done' : 'Move'}
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  onChange({
                                    ...block,
                                    data: { ...(block.data || {}), featureImageUrl: '', featureImageFocus: undefined },
                                  })
                                }
                                className="text-slate-400 hover:text-red-500"
                              >
                                <X size={11} />
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                      {block.data?.featureImageUrl && activeExtraFocus === 'feature' && (
                        <ImagePositionEditor
                          imageUrl={block.data.featureImageUrl}
                          focus={block.data.featureImageFocus}
                          aspectClass="aspect-[4/5]"
                          compact
                          label="Drag to frame feature photo"
                          onChange={nextFocus => updateData('featureImageFocus', nextFocus)}
                        />
                      )}
                      <label className="flex items-center justify-between gap-2 text-[11px] font-semibold cursor-pointer">
                        <span>Put Feature Photo on Left</span>
                        <input
                          type="checkbox"
                          checked={Boolean(block.data?.reverseColumns)}
                          onChange={e => updateData('reverseColumns', e.target.checked)}
                        />
                      </label>
                      <div className="grid grid-cols-2 gap-1.5 pt-1 border-t border-slate-200 dark:border-slate-700">
                        <input
                          type="text"
                          maxLength={60}
                          value={block.data?.primaryCta?.label || ''}
                          onChange={e =>
                            updateData('primaryCta', {
                              ...(block.data?.primaryCta || {}),
                              label: e.target.value,
                            })
                          }
                          placeholder="Bottom CTA (e.g. Plan Your Visit)"
                          className={inputCls}
                        />
                        <input
                          type="text"
                          value={block.data?.primaryCta?.href || ''}
                          onChange={e =>
                            updateData('primaryCta', {
                              ...(block.data?.primaryCta || {}),
                              href: e.target.value,
                            })
                          }
                          placeholder="/visit or https://..."
                          className={inputCls}
                        />
                      </div>
                    </div>
                  )}

                  {activeLayout !== 'numbered_split' && (
                    <div className="grid grid-cols-2 gap-1.5">
                      <input
                        type="text"
                        value={block.data?.viewAllLabel || ''}
                        onChange={e => updateData('viewAllLabel', e.target.value)}
                        placeholder="Header link label (optional)"
                        className={inputCls}
                      />
                      <input
                        type="text"
                        value={block.data?.viewAllHref || ''}
                        onChange={e => updateData('viewAllHref', e.target.value)}
                        placeholder="Header link URL (/ministries)"
                        className={inputCls}
                      />
                    </div>
                  )}
                </div>
              </div>

              {/* Cards Editor */}
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                  Cards ({cards.length})
                </span>
                <button
                  type="button"
                  onClick={addCard}
                  disabled={cards.length >= 24}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-[11px] font-bold transition"
                >
                  <Plus size={12} aria-hidden="true" /> Add Card
                </button>
              </div>

              <div className="space-y-2.5">
                {cards.map((card, idx) => {
                  const matchedPage = card.ctaHref
                    ? enabledPages.find(p => p.slug === card.ctaHref)
                    : undefined;
                  return (
                    <div
                      key={card.id || idx}
                      className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/60 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                          Card {idx + 1}
                        </span>
                        <div className="flex items-center gap-0.5">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => moveCardAt(idx, -1)}
                            title="Move up"
                            className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 text-slate-500"
                          >
                            <ArrowUp size={11} />
                          </button>
                          <button
                            type="button"
                            disabled={idx === cards.length - 1}
                            onClick={() => moveCardAt(idx, 1)}
                            title="Move down"
                            className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 text-slate-500"
                          >
                            <ArrowDown size={11} />
                          </button>
                          <button
                            type="button"
                            onClick={() => updateCards(cards.filter((_, i) => i !== idx))}
                            title="Delete card"
                            className="p-1 rounded hover:bg-red-50 dark:hover:bg-red-950/40 text-slate-400 hover:text-red-500"
                          >
                            <Trash2 size={11} />
                          </button>
                        </div>
                      </div>

                      <input
                        type="text"
                        maxLength={140}
                        value={card.title || ''}
                        onChange={e => updateCardAt(idx, { title: e.target.value })}
                        placeholder="Card Title (e.g. Get Baptized)"
                        className={`${inputCls} font-semibold`}
                      />

                      <div className="grid grid-cols-2 gap-1.5">
                        <input
                          type="text"
                          maxLength={60}
                          value={card.eyebrow || ''}
                          onChange={e => updateCardAt(idx, { eyebrow: e.target.value })}
                          placeholder="Badge / Eyebrow (opt.)"
                          className={inputCls}
                        />
                        <input
                          type="text"
                          maxLength={220}
                          value={card.subtitle || ''}
                          onChange={e => updateCardAt(idx, { subtitle: e.target.value })}
                          placeholder="Subtitle / Schedule"
                          className={inputCls}
                        />
                      </div>

                      {(activeLayout === 'flip_rail' || activeLayout === 'numbered_split') && (
                        <textarea
                          rows={2}
                          maxLength={800}
                          value={card.description || ''}
                          onChange={e => updateCardAt(idx, { description: e.target.value })}
                          placeholder={
                            activeLayout === 'flip_rail'
                              ? 'Back-of-card description...'
                              : 'Step description...'
                          }
                          className={inputCls}
                        />
                      )}

                      {activeLayout === 'bento_mosaic' && (
                        <select
                          value={card.cardStyle || 'auto'}
                          onChange={e =>
                            updateCardAt(idx, { cardStyle: e.target.value as PhotoCardStyle })
                          }
                          aria-label={`Card ${idx + 1} bento style`}
                          className={inputCls}
                        >
                          <option value="auto">Bento Style: Auto Pattern</option>
                          <option value="tall_photo">Tall Photo Card (2× Height)</option>
                          <option value="short_photo">Short Photo Card</option>
                          <option value="tinted_card">Soft-Tinted Highlight Card</option>
                          <option value="clean_card">Clean White Accent Card</option>
                        </select>
                      )}

                      <div className="grid grid-cols-[1fr_auto] gap-1.5 items-center">
                        <select
                          value={card.icon || ''}
                          onChange={e =>
                            updateCardAt(idx, {
                              icon: (e.target.value || undefined) as SiteBadgeIconKey | undefined,
                            })
                          }
                          aria-label={`Card ${idx + 1} badge icon`}
                          className={inputCls}
                        >
                          <option value="">No Circle Icon Badge</option>
                          {SITE_BADGE_ICONS.map(ic => (
                            <option key={ic.key} value={ic.key}>
                              Icon: {ic.label}
                            </option>
                          ))}
                        </select>
                        <div className="flex items-center gap-1">
                          <input
                            type="color"
                            aria-label={`Card ${idx + 1} accent color`}
                            value={
                              card.accentColor ||
                              DEFAULT_MINISTRY_ACCENT_PALETTE[idx % DEFAULT_MINISTRY_ACCENT_PALETTE.length]
                            }
                            onChange={e => updateCardAt(idx, { accentColor: e.target.value.toUpperCase() })}
                            className="w-7 h-7 rounded-md border border-slate-300 dark:border-slate-700 cursor-pointer bg-transparent p-0.5"
                          />
                          {card.accentColor && (
                            <button
                              type="button"
                              onClick={() => updateCardAt(idx, { accentColor: undefined })}
                              title="Use automatic accent color"
                              className="p-0.5 text-slate-400 hover:text-indigo-600"
                            >
                              <X size={11} />
                            </button>
                          )}
                        </div>
                      </div>

                      {enabledPages.length > 0 && (
                        <select
                          value={matchedPage ? matchedPage.slug : '__custom__'}
                          onChange={e => {
                            if (e.target.value === '__custom__') return;
                            updateCardAt(idx, { ctaHref: e.target.value, openInNewTab: false });
                          }}
                          aria-label={`Card ${idx + 1} link page`}
                          className={inputCls}
                        >
                          <option value="__custom__">Link to custom URL or choose page...</option>
                          {enabledPages.map(p => (
                            <option key={p.id} value={p.slug}>
                              Page: {p.navLabel || p.title} ({p.slug})
                            </option>
                          ))}
                        </select>
                      )}

                      <div className="grid grid-cols-2 gap-1.5">
                        <input
                          type="text"
                          value={card.ctaLabel || ''}
                          onChange={e => updateCardAt(idx, { ctaLabel: e.target.value })}
                          placeholder="CTA Label (optional)"
                          className={inputCls}
                        />
                        <input
                          type="text"
                          value={card.ctaHref || ''}
                          onChange={e => updateCardAt(idx, { ctaHref: e.target.value })}
                          placeholder="/visit or https://..."
                          className={inputCls}
                        />
                      </div>

                      {/* Card Photo Picker & Framing */}
                      <div className="pt-1.5 border-t border-slate-200 dark:border-slate-700/80 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            {card.imageUrl ? (
                              <img
                                src={card.imageUrl}
                                alt=""
                                className="w-8 h-8 rounded-md object-cover shrink-0 border border-slate-200 dark:border-slate-700"
                                style={{
                                  objectPosition: card.imageFocus
                                    ? `${normalizeImageFocus(card.imageFocus).x}% ${normalizeImageFocus(card.imageFocus).y}%`
                                    : '50% 50%',
                                }}
                              />
                            ) : (
                              <span className="w-8 h-8 rounded-md bg-slate-100 dark:bg-slate-800 border border-dashed border-slate-300 dark:border-slate-600 flex items-center justify-center text-slate-400 shrink-0">
                                <ImageIcon size={12} />
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() => onOpenMediaPicker(`items.${idx}.imageUrl`)}
                              className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline truncate"
                            >
                              {card.imageUrl ? 'Swap Photo' : 'Add Photo'}
                            </button>
                          </div>
                          {card.imageUrl && (
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() =>
                                  setActiveItemFocusIdx(prev => (prev === idx ? null : idx))
                                }
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border border-slate-200 dark:border-slate-700"
                              >
                                <Move size={10} /> {activeItemFocusIdx === idx ? 'Done' : 'Move'}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  updateCardAt(idx, { imageUrl: undefined, imageFocus: undefined });
                                  if (activeItemFocusIdx === idx) setActiveItemFocusIdx(null);
                                }}
                                title="Remove photo"
                                className="p-1 text-slate-400 hover:text-red-500"
                              >
                                <X size={11} />
                              </button>
                            </div>
                          )}
                        </div>
                        {card.imageUrl && activeItemFocusIdx === idx && (
                          <ImagePositionEditor
                            imageUrl={card.imageUrl}
                            focus={card.imageFocus}
                            aspectClass={
                              activeLayout === 'portrait_overlay'
                                ? 'aspect-[3/4]'
                                : activeLayout === 'flip_rail'
                                ? 'aspect-[2/3]'
                                : activeLayout === 'numbered_split'
                                ? 'aspect-square'
                                : 'aspect-[4/3]'
                            }
                            compact
                            label="Drag to frame photo"
                            onChange={nextFocus => updateCardAt(idx, { imageFocus: nextFocus })}
                          />
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })()}

        {block.type === 'cta_banner' && (
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className={labelCls}>Button Text</label>
              <input
                type="text"
                value={block.data?.primaryCta?.label || ''}
                onChange={e =>
                  updateData('primaryCta', { ...(block.data?.primaryCta || {}), label: e.target.value })
                }
                placeholder="e.g. Plan a Visit"
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Button Link</label>
              <input
                type="text"
                value={block.data?.primaryCta?.href || ''}
                onChange={e =>
                  updateData('primaryCta', { ...(block.data?.primaryCta || {}), href: e.target.value })
                }
                placeholder="/contact or https://..."
                className={inputCls}
              />
            </div>
          </div>
        )}

        {block.type === 'button_links' && (() => {
          const buttons: SiteButtonLinkItem[] = Array.isArray(block.data?.buttons)
            ? block.data.buttons
            : [];
          const enabledPages = pages.filter(p => p.enabled !== false);
          const layout: ButtonLinksLayout =
            block.data?.layout === 'grid_2' || block.data?.layout === 'inline'
              ? block.data.layout
              : 'stack';
          const buttonSize: ButtonLinksSize =
            block.data?.buttonSize === 'compact' || block.data?.buttonSize === 'large'
              ? block.data.buttonSize
              : 'comfortable';
          const align: ButtonLinksAlign =
            block.data?.align === 'left' || block.data?.align === 'right'
              ? block.data.align
              : 'center';
          const containerWidth: ButtonLinksWidth =
            block.data?.containerWidth === 'medium' || block.data?.containerWidth === 'wide'
              ? block.data.containerWidth
              : 'mobile';
          const padding: ButtonLinksPadding =
            block.data?.padding === 'standard' ? 'standard' : 'compact';
          const textPosition: ButtonLinksTextPosition =
            block.data?.textPosition === 'below' ? 'below' : 'above';
          const showArrows = block.data?.showArrows !== false;
          const quickIcons = ['👋', '📅', '❤️', '🎥', '🙏', '📍', '👥', '📖', '📞', '✉️', '🔗'];

          const updateButtons = (next: SiteButtonLinkItem[]) => updateData('buttons', next);
          const updateButtonAt = (idx: number, patch: Partial<SiteButtonLinkItem>) => {
            const next = buttons.map((b, i) => (i === idx ? { ...b, ...patch } : b));
            updateButtons(next);
          };
          const moveButtonAt = (idx: number, delta: -1 | 1) => {
            const target = idx + delta;
            if (target < 0 || target >= buttons.length) return;
            const next = [...buttons];
            const [moved] = next.splice(idx, 1);
            next.splice(target, 0, moved);
            updateButtons(next);
          };
          const addButton = () => {
            if (buttons.length >= 24) return;
            const defaultPage = enabledPages.find(p => p.slug !== '/') || enabledPages[0];
            updateButtons([
              ...buttons,
              {
                id: `btn_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                label: 'New Button',
                href: defaultPage?.slug || '/visit',
                style: buttons.length === 0 ? 'primary' : 'card',
                openInNewTab: false,
              },
            ]);
          };

          const applyQuickPreset = (mode: 'mobile_hub' | 'buttons_only' | 'text_only') => {
            const starterButtons: SiteButtonLinkItem[] =
              buttons.length > 0
                ? buttons
                : [
                    {
                      id: `btn_${Date.now()}_1`,
                      label: 'Plan a Visit',
                      subtitle: 'Service times & directions',
                      href: '/visit',
                      icon: '👋',
                      style: 'primary',
                      openInNewTab: false,
                    },
                    {
                      id: `btn_${Date.now()}_2`,
                      label: 'Upcoming Events',
                      subtitle: 'See what is happening this week',
                      href: '/events',
                      icon: '📅',
                      style: 'card',
                      openInNewTab: false,
                    },
                  ];

            if (mode === 'buttons_only') {
              onChange({
                ...block,
                eyebrow: '',
                heading: '',
                subheading: '',
                data: {
                  ...(block.data || {}),
                  body: '',
                  layout: layout === 'inline' ? 'inline' : 'stack',
                  containerWidth: 'mobile',
                  padding: 'compact',
                  align: 'center',
                  buttons: starterButtons,
                },
              });
            } else if (mode === 'text_only') {
              onChange({
                ...block,
                heading: block.heading || 'Welcome',
                data: {
                  ...(block.data || {}),
                  body:
                    block.data?.body ||
                    'Write your custom announcement, welcome note, or mobile info here.',
                  padding: 'compact',
                  buttons: [],
                },
              });
            } else {
              onChange({
                ...block,
                heading: block.heading || 'Quick Links',
                data: {
                  ...(block.data || {}),
                  layout: 'stack',
                  containerWidth: 'mobile',
                  padding: 'compact',
                  align: 'center',
                  buttonSize: 'comfortable',
                  showArrows: true,
                  buttons: starterButtons,
                },
              });
            }
          };

          return (
            <div className="space-y-3.5">
              <div className="p-3 rounded-xl border border-indigo-200/80 dark:border-indigo-900/60 bg-indigo-50/40 dark:bg-indigo-950/20 space-y-2">
                <div className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                  Quick Presets
                </div>
                <div className="grid grid-cols-3 gap-1">
                  <button
                    type="button"
                    onClick={() => applyQuickPreset('mobile_hub')}
                    className="py-1.5 px-1.5 rounded-lg text-[10px] font-bold border border-indigo-200 dark:border-indigo-800 bg-white dark:bg-slate-900 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 transition"
                  >
                    Mobile Hub
                  </button>
                  <button
                    type="button"
                    onClick={() => applyQuickPreset('buttons_only')}
                    className="py-1.5 px-1.5 rounded-lg text-[10px] font-bold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 transition"
                  >
                    Buttons Only
                  </button>
                  <button
                    type="button"
                    onClick={() => applyQuickPreset('text_only')}
                    className="py-1.5 px-1.5 rounded-lg text-[10px] font-bold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 transition"
                  >
                    Text Only
                  </button>
                </div>
                <p className="text-[10px] text-slate-500 leading-snug">
                  Leave Heading/Text blank for buttons only, or remove all buttons for a custom text section.
                </p>
              </div>

              <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/40 space-y-2.5">
                <div>
                  <label className={labelCls}>Button Layout</label>
                  <div className="grid grid-cols-3 gap-1">
                    {(
                      [
                        { id: 'stack', label: 'Stacked' },
                        { id: 'grid_2', label: '2-Col Grid' },
                        { id: 'inline', label: 'Inline Row' },
                      ] as Array<{ id: ButtonLinksLayout; label: string }>
                    ).map(opt => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => updateData('layout', opt.id)}
                        className={`py-1.5 rounded-lg text-[10px] font-bold border transition ${
                          layout === opt.id
                            ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                            : 'border-slate-200 dark:border-slate-700 text-slate-500'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className={labelCls}>Section Width</label>
                    <div className="grid grid-cols-3 gap-1">
                      {(
                        [
                          { id: 'mobile', label: 'Mobile' },
                          { id: 'medium', label: 'Med' },
                          { id: 'wide', label: 'Wide' },
                        ] as Array<{ id: ButtonLinksWidth; label: string }>
                      ).map(opt => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => updateData('containerWidth', opt.id)}
                          className={`py-1 rounded-lg text-[10px] font-bold border transition ${
                            containerWidth === opt.id
                              ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                              : 'border-slate-200 dark:border-slate-700 text-slate-500'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className={labelCls}>Alignment</label>
                    <div className="grid grid-cols-3 gap-1">
                      {(
                        [
                          { id: 'left', label: 'Left' },
                          { id: 'center', label: 'Center' },
                          { id: 'right', label: 'Right' },
                        ] as Array<{ id: ButtonLinksAlign; label: string }>
                      ).map(opt => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => updateData('align', opt.id)}
                          className={`py-1 rounded-lg text-[10px] font-bold border transition ${
                            align === opt.id
                              ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                              : 'border-slate-200 dark:border-slate-700 text-slate-500'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className={labelCls}>Button Size</label>
                    <div className="grid grid-cols-3 gap-1">
                      {(
                        [
                          { id: 'compact', label: 'Sm' },
                          { id: 'comfortable', label: 'Md' },
                          { id: 'large', label: 'Lg' },
                        ] as Array<{ id: ButtonLinksSize; label: string }>
                      ).map(opt => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => updateData('buttonSize', opt.id)}
                          className={`py-1 rounded-lg text-[10px] font-bold border transition ${
                            buttonSize === opt.id
                              ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                              : 'border-slate-200 dark:border-slate-700 text-slate-500'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className={labelCls}>Spacing</label>
                    <div className="grid grid-cols-2 gap-1">
                      {(
                        [
                          { id: 'compact', label: 'Compact' },
                          { id: 'standard', label: 'Standard' },
                        ] as Array<{ id: ButtonLinksPadding; label: string }>
                      ).map(opt => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => updateData('padding', opt.id)}
                          className={`py-1 rounded-lg text-[10px] font-bold border transition ${
                            padding === opt.id
                              ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                              : 'border-slate-200 dark:border-slate-700 text-slate-500'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <label className="flex items-center justify-between gap-2 text-[11px] font-semibold text-slate-600 dark:text-slate-300 cursor-pointer pt-0.5">
                  <span>Show arrow icons on buttons</span>
                  <input
                    type="checkbox"
                    checked={showArrows}
                    onChange={e => updateData('showArrows', e.target.checked)}
                  />
                </label>
              </div>

              <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/40 space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                    Custom Text (Optional)
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      handleAiRewrite('Custom Section Text', block.data?.body || '', t =>
                        updateData('body', t)
                      )
                    }
                    disabled={rewritingField === 'Custom Section Text'}
                    className="inline-flex items-center gap-1 text-[10px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline"
                  >
                    {rewritingField === 'Custom Section Text' ? (
                      <Loader2 size={10} className="animate-spin" />
                    ) : (
                      <Sparkles size={10} />
                    )}
                    AI Polish
                  </button>
                </div>
                <textarea
                  rows={4}
                  value={block.data?.body || ''}
                  onChange={e => updateData('body', e.target.value)}
                  placeholder="Write custom text, welcome notes, or leave blank for buttons only..."
                  className={inputCls}
                />
                {Boolean(block.data?.body?.trim()) && buttons.length > 0 && (
                  <div>
                    <label className={labelCls}>Text Placement</label>
                    <div className="grid grid-cols-2 gap-1">
                      {(
                        [
                          { id: 'above', label: 'Above Buttons' },
                          { id: 'below', label: 'Below Buttons' },
                        ] as Array<{ id: ButtonLinksTextPosition; label: string }>
                      ).map(opt => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => updateData('textPosition', opt.id)}
                          className={`py-1 rounded-lg text-[10px] font-bold border transition ${
                            textPosition === opt.id
                              ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                              : 'border-slate-200 dark:border-slate-700 text-slate-500'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                    Buttons ({buttons.length})
                  </span>
                  <button
                    type="button"
                    onClick={addButton}
                    disabled={buttons.length >= 24}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-[11px] font-bold transition"
                  >
                    <Plus size={12} /> Add Button
                  </button>
                </div>

                {buttons.length === 0 ? (
                  <div className="p-3 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 text-center space-y-2">
                    <p className="text-[11px] text-slate-500">
                      No buttons yet. This section will display as custom text only until you add buttons.
                    </p>
                    <button
                      type="button"
                      onClick={addButton}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-indigo-300 dark:border-indigo-700 text-indigo-600 dark:text-indigo-400 text-[11px] font-bold hover:bg-indigo-50 dark:hover:bg-indigo-950/40 transition"
                    >
                      <Plus size={12} /> Add First Button
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {buttons.map((btn, idx) => {
                      const matchedPage = btn.href
                        ? enabledPages.find(p => p.slug === btn.href)
                        : undefined;
                      return (
                        <div
                          key={btn.id || idx}
                          className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/60 space-y-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                              Button {idx + 1}
                            </span>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() => moveButtonAt(idx, -1)}
                                className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 text-slate-500"
                                title="Move up"
                              >
                                <ArrowUp size={12} />
                              </button>
                              <button
                                type="button"
                                disabled={idx === buttons.length - 1}
                                onClick={() => moveButtonAt(idx, 1)}
                                className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 text-slate-500"
                                title="Move down"
                              >
                                <ArrowDown size={12} />
                              </button>
                              <button
                                type="button"
                                onClick={() => updateButtons(buttons.filter((_, i) => i !== idx))}
                                className="p-1 rounded hover:bg-red-50 dark:hover:bg-red-950/40 text-slate-400 hover:text-red-500"
                                title="Remove button"
                              >
                                <Trash2 size={12} />
                              </button>
                            </div>
                          </div>

                          <div className="grid grid-cols-[1fr_64px] gap-1.5">
                            <div>
                              <label className={labelCls}>Button Text</label>
                              <input
                                type="text"
                                value={btn.label || ''}
                                onChange={e => updateButtonAt(idx, { label: e.target.value })}
                                placeholder="e.g. Plan a Visit"
                                className={inputCls}
                              />
                            </div>
                            <div>
                              <label className={labelCls}>Icon</label>
                              <input
                                type="text"
                                value={btn.icon || ''}
                                onChange={e => updateButtonAt(idx, { icon: e.target.value.slice(0, 8) })}
                                placeholder="👋"
                                className={`${inputCls} text-center`}
                              />
                            </div>
                          </div>

                          <div className="flex flex-wrap gap-1">
                            <button
                              type="button"
                              onClick={() => updateButtonAt(idx, { icon: '' })}
                              className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border transition ${
                                !btn.icon
                                  ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                                  : 'border-slate-200 dark:border-slate-700 text-slate-500'
                              }`}
                            >
                              None
                            </button>
                            {quickIcons.map(em => (
                              <button
                                key={em}
                                type="button"
                                onClick={() => updateButtonAt(idx, { icon: em })}
                                className={`w-6 h-6 rounded text-xs border flex items-center justify-center transition ${
                                  btn.icon === em
                                    ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/60'
                                    : 'border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                                }`}
                                title={`Use ${em}`}
                              >
                                {em}
                              </button>
                            ))}
                          </div>

                          <div>
                            <label className={labelCls}>Subtitle (Optional)</label>
                            <input
                              type="text"
                              value={btn.subtitle || ''}
                              onChange={e => updateButtonAt(idx, { subtitle: e.target.value })}
                              placeholder="Short helper text under the label"
                              className={inputCls}
                            />
                          </div>

                          {enabledPages.length > 0 && (
                            <div>
                              <label className={labelCls}>Link to Website Page</label>
                              <select
                                value={matchedPage ? matchedPage.slug : '__custom__'}
                                onChange={e => {
                                  const val = e.target.value;
                                  if (val === '__custom__') return;
                                  const picked = enabledPages.find(p => p.slug === val);
                                  updateButtonAt(idx, {
                                    href: val,
                                    openInNewTab: false,
                                    ...(picked && (!btn.label?.trim() || btn.label === 'New Button')
                                      ? { label: picked.navLabel || picked.title }
                                      : {}),
                                  });
                                }}
                                className={inputCls}
                              >
                                <option value="__custom__">Custom URL, phone, or email...</option>
                                {enabledPages.map(p => (
                                  <option key={p.id} value={p.slug}>
                                    {p.navLabel || p.title} ({p.slug})
                                  </option>
                                ))}
                              </select>
                            </div>
                          )}

                          <div>
                            <label className={labelCls}>Destination Link</label>
                            <input
                              type="text"
                              value={btn.href || ''}
                              onChange={e => {
                                const nextHref = e.target.value;
                                const looksExt = /^https?:\/\//i.test(nextHref.trim());
                                updateButtonAt(idx, {
                                  href: nextHref,
                                  ...(looksExt ? { openInNewTab: true } : {}),
                                });
                              }}
                              placeholder="/events, https://..., tel:..., or mailto:..."
                              className={inputCls}
                            />
                          </div>

                          <div>
                            <label className={labelCls}>Style</label>
                            <div className="grid grid-cols-5 gap-1">
                              {(
                                [
                                  { id: 'primary', label: 'Solid' },
                                  { id: 'secondary', label: 'Accent' },
                                  { id: 'card', label: 'Card' },
                                  { id: 'outline', label: 'Outline' },
                                  { id: 'link', label: 'Link' },
                                ] as Array<{ id: ButtonLinksStyle; label: string }>
                              ).map(st => (
                                <button
                                  key={st.id}
                                  type="button"
                                  onClick={() => updateButtonAt(idx, { style: st.id })}
                                  className={`py-1 rounded-lg text-[10px] font-bold border transition ${
                                    (btn.style || 'primary') === st.id
                                      ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                                      : 'border-slate-200 dark:border-slate-700 text-slate-500'
                                  }`}
                                >
                                  {st.label}
                                </button>
                              ))}
                            </div>
                          </div>

                          <label className="flex items-center justify-between gap-2 text-[11px] font-semibold text-slate-600 dark:text-slate-300 cursor-pointer">
                            <span>Open in new tab</span>
                            <input
                              type="checkbox"
                              checked={Boolean(btn.openInNewTab)}
                              onChange={e => updateButtonAt(idx, { openInNewTab: e.target.checked })}
                            />
                          </label>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          );
        })()}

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
        {block.type === 'tool_events' && (
          <div className="space-y-3">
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
              <label className={labelCls}>Display View / Layout</label>
              <select
                value={block.data?.layout || 'cards'}
                onChange={e => updateData('layout', e.target.value)}
                className={inputCls}
              >
                <option value="featured_strip">Featured Split + 3-Col Strip</option>
                <option value="cards">Tiles / Event Cards Grid</option>
                <option value="poster">Poster Gallery (Date &amp; Register Pills)</option>
                <option value="list">Detailed Horizontal List</option>
                <option value="table">Upcoming Events Table</option>
                <option value="month">Interactive Month Calendar</option>
              </select>
            </div>

            {(block.data?.layout === 'cards' || block.data?.layout === 'poster' || !block.data?.layout) && (
              <div>
                <label className={labelCls}>Grid Columns</label>
                <div className="grid grid-cols-3 gap-1">
                  {(['2', '3', '4'] as const).map(cols => (
                    <button
                      key={cols}
                      type="button"
                      onClick={() => updateData('gridCols', cols)}
                      className={`py-1.5 rounded-lg text-[11px] font-bold border transition ${
                        String(block.data?.gridCols || '3') === cols
                          ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                          : 'border-slate-200 dark:border-slate-700 text-slate-500'
                      }`}
                    >
                      {cols} Cols
                    </button>
                  ))}
                </div>
              </div>
            )}

            {(block.data?.layout === 'cards' || block.data?.layout === 'poster' || block.data?.layout === 'list' || block.data?.layout === 'featured_strip' || !block.data?.layout) && (
              <div className="space-y-2.5">
                <div>
                  <label className={labelCls}>Image Fit</label>
                  <div className="grid grid-cols-2 gap-1">
                    {([
                      { id: 'contain', label: 'Fit Whole Image' },
                      { id: 'cover', label: 'Fill & Crop' },
                    ] as const).map(opt => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => updateData('imageFit', opt.id)}
                        className={`py-1.5 rounded-lg text-[10px] font-bold border transition ${
                          (block.data?.imageFit || 'contain') === opt.id
                            ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                            : 'border-slate-200 dark:border-slate-700 text-slate-500'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  <p className="text-[10px] text-slate-500 mt-1">
                    Fit Whole Image keeps Planning Center banners &amp; text graphics uncropped.
                  </p>
                </div>
                <div>
                  <label className={labelCls}>Image Frame Ratio</label>
                  <div className="grid grid-cols-3 gap-1">
                    {([
                      { id: '16:9', label: '16:9' },
                      { id: '1:1', label: '1:1' },
                      { id: 'auto', label: 'Original' },
                    ] as const).map(opt => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => updateData('imageRatio', opt.id)}
                        className={`py-1.5 rounded-lg text-[10px] font-bold border transition ${
                          (block.data?.imageRatio || '16:9') === opt.id
                            ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                            : 'border-slate-200 dark:border-slate-700 text-slate-500'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
                <WidgetPhotoSizeSlider
                  label="Photo Size (All Events)"
                  value={block.data?.photoSize}
                  min={120}
                  max={420}
                  step={10}
                  defaultDisplay={220}
                  helperText="Resizes every event photo in this widget at once."
                  onChange={next => updateData('photoSize', next)}
                />
              </div>
            )}

            {block.data?.layout === 'poster' && (
              <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 space-y-2">
                <div>
                  <label className={labelCls}>Poster Register Pill Label</label>
                  <input
                    type="text"
                    value={block.data?.posterCtaText || 'Register'}
                    onChange={e => updateData('posterCtaText', e.target.value)}
                    className={inputCls}
                  />
                </div>
                <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(block.data?.posterCtaAccent)}
                    onChange={e => updateData('posterCtaAccent', e.target.checked)}
                  />
                  Use Brand Accent for Register Pill
                </label>
              </div>
            )}

            {block.data?.layout === 'table' && (
              <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 space-y-2.5">
                <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                  Table Styling &amp; Columns
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <div>
                    <label className={labelCls}>Table Style</label>
                    <select
                      value={block.data?.tableStyle || 'clean'}
                      onChange={e => updateData('tableStyle', e.target.value)}
                      className={inputCls}
                    >
                      <option value="clean">Clean</option>
                      <option value="striped">Striped</option>
                      <option value="bordered">Bordered</option>
                      <option value="card">Card Rows</option>
                    </select>
                  </div>
                  <div>
                    <label className={labelCls}>Header Style</label>
                    <select
                      value={block.data?.tableHeaderStyle || 'accent'}
                      onChange={e => updateData('tableHeaderStyle', e.target.value)}
                      className={inputCls}
                    >
                      <option value="accent">Solid Accent</option>
                      <option value="tinted">Soft Tinted</option>
                      <option value="minimal">Minimal</option>
                      <option value="hidden">Hidden</option>
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <div>
                    <label className={labelCls}>Row Density</label>
                    <select
                      value={block.data?.tableDensity || 'comfortable'}
                      onChange={e => updateData('tableDensity', e.target.value)}
                      className={inputCls}
                    >
                      <option value="compact">Compact</option>
                      <option value="comfortable">Normal</option>
                      <option value="spacious">Spacious</option>
                    </select>
                  </div>
                  <div>
                    <label className={labelCls}>Date Format</label>
                    <select
                      value={block.data?.tableDateFormat || 'badge'}
                      onChange={e => updateData('tableDateFormat', e.target.value)}
                      className={inputCls}
                    >
                      <option value="badge">Calendar Badge</option>
                      <option value="short">Short Text</option>
                      <option value="numeric">Numeric (12/29/26)</option>
                    </select>
                  </div>
                </div>
                <div className="space-y-1.5 pt-1">
                  <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                    <input type="checkbox" checked={block.data?.showTime !== false} onChange={e => updateData('showTime', e.target.checked)} />
                    Show Event Time
                  </label>
                  <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                    <input type="checkbox" checked={block.data?.showLocation !== false} onChange={e => updateData('showLocation', e.target.checked)} />
                    Show Location
                  </label>
                  <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                    <input type="checkbox" checked={Boolean(block.data?.showDescription)} onChange={e => updateData('showDescription', e.target.checked)} />
                    Show Description Snippet
                  </label>
                  <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                    <input type="checkbox" checked={block.data?.showAction !== false} onChange={e => updateData('showAction', e.target.checked)} />
                    Show Action Button
                  </label>
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className={labelCls}>Max Items (0 = All)</label>
                <input
                  type="number"
                  min={0}
                  max={50}
                  value={block.data?.maxItems ?? 6}
                  onChange={e => updateData('maxItems', Number(e.target.value))}
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>Button Text</label>
                <input
                  type="text"
                  value={block.data?.ctaText || 'Details'}
                  onChange={e => updateData('ctaText', e.target.value)}
                  className={inputCls}
                />
              </div>
            </div>

            <div>
              <label className={labelCls}>Pre-Filter by Ministry / Tag</label>
              <input
                type="text"
                value={block.data?.tagFilter || ''}
                onChange={e => updateData('tagFilter', e.target.value)}
                placeholder="e.g. Youth, Women (optional)"
                className={inputCls}
              />
            </div>

            <div className="space-y-1.5 pt-2 border-t border-slate-200 dark:border-slate-700">
              <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                Directory Features
              </div>
              <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(block.data?.showSearch || block.data?.showFilters)}
                  onChange={e => updateData('showSearch', e.target.checked)}
                />
                Show Search &amp; Month Filter Bar
              </label>
              {(block.data?.showSearch || block.data?.showFilters) && (
                <div className="pl-5 space-y-1">
                  <label className="flex items-center gap-2 text-[11px] font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(block.data?.showTagFilters)}
                      onChange={e => updateData('showTagFilters', e.target.checked)}
                    />
                    Show Ministry / Tag Pills
                  </label>
                  <label className="flex items-center gap-2 text-[11px] font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(block.data?.showLocationFilters)}
                      onChange={e => updateData('showLocationFilters', e.target.checked)}
                    />
                    Show Campus / Location Pills
                  </label>
                </div>
              )}
              <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(block.data?.allowViewSwitch)}
                  onChange={e => updateData('allowViewSwitch', e.target.checked)}
                />
                Allow Visitor View Switcher
              </label>
              <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(block.data?.showFeaturedHero)}
                  onChange={e => updateData('showFeaturedHero', e.target.checked)}
                />
                Show Featured Event Hero Banner
              </label>
              <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(block.data?.showCalendarLink)}
                  onChange={e => updateData('showCalendarLink', e.target.checked)}
                />
                Show &ldquo;Open Live Calendar&rdquo; Link
              </label>
              <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(block.data?.showWeeklyRhythm)}
                  onChange={e => updateData('showWeeklyRhythm', e.target.checked)}
                />
                Show Weekly Rhythm / Service Times
              </label>
              {block.data?.showWeeklyRhythm && (
                <div className="pl-5 space-y-1.5 pt-1">
                  <input
                    type="text"
                    value={block.data?.weeklyRhythmText || ''}
                    onChange={e => updateData('weeklyRhythmText', e.target.value)}
                    placeholder="Sundays: 9 & 11 AM | Wednesdays: 6 PM"
                    className={inputCls}
                  />
                  <input
                    type="text"
                    value={block.data?.planVisitUrl || ''}
                    onChange={e => updateData('planVisitUrl', e.target.value)}
                    placeholder="Plan a Visit URL (e.g. /visit)"
                    className={inputCls}
                  />
                </div>
              )}
            </div>
          </div>
        )}

        {block.type === 'tool_registrations' && (
          <div className="space-y-3">
            <div>
              <label className={labelCls}>Display View / Layout</label>
              <select
                value={block.data?.layout || 'cards'}
                onChange={e => updateData('layout', e.target.value)}
                className={inputCls}
              >
                <option value="cards">Tiles / Cards Grid</option>
                <option value="list">Detailed Horizontal List</option>
                <option value="simplified_list">Simplified Compact List</option>
              </select>
            </div>
            {(block.data?.layout === 'cards' || !block.data?.layout) && (
              <div>
                <label className={labelCls}>Grid Columns</label>
                <div className="grid grid-cols-3 gap-1">
                  {(['2', '3', '4'] as const).map(cols => (
                    <button
                      key={cols}
                      type="button"
                      onClick={() => updateData('gridCols', cols)}
                      className={`py-1.5 rounded-lg text-[11px] font-bold border transition ${
                        String(block.data?.gridCols || '3') === cols
                          ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                          : 'border-slate-200 dark:border-slate-700 text-slate-500'
                      }`}
                    >
                      {cols} Cols
                    </button>
                  ))}
                </div>
              </div>
            )}
            {block.data?.layout !== 'simplified_list' && (
              <div className="space-y-2.5">
                <div>
                  <label className={labelCls}>Image Fit</label>
                  <div className="grid grid-cols-2 gap-1">
                    {([
                      { id: 'contain', label: 'Fit Whole Image' },
                      { id: 'cover', label: 'Fill & Crop' },
                    ] as const).map(opt => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => updateData('imageFit', opt.id)}
                        className={`py-1.5 rounded-lg text-[10px] font-bold border transition ${
                          (block.data?.imageFit || 'contain') === opt.id
                            ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                            : 'border-slate-200 dark:border-slate-700 text-slate-500'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  <p className="text-[10px] text-slate-500 mt-1">
                    Fit Whole Image keeps Planning Center banners &amp; text graphics uncropped.
                  </p>
                </div>
                <div>
                  <label className={labelCls}>Image Frame Ratio</label>
                  <div className="grid grid-cols-3 gap-1">
                    {([
                      { id: '16:9', label: '16:9' },
                      { id: '1:1', label: '1:1' },
                      { id: 'auto', label: 'Original' },
                    ] as const).map(opt => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => updateData('imageRatio', opt.id)}
                        className={`py-1.5 rounded-lg text-[10px] font-bold border transition ${
                          (block.data?.imageRatio || '16:9') === opt.id
                            ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                            : 'border-slate-200 dark:border-slate-700 text-slate-500'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
                <WidgetPhotoSizeSlider
                  label="Photo Size (All Registrations)"
                  value={block.data?.photoSize}
                  min={120}
                  max={420}
                  step={10}
                  defaultDisplay={220}
                  helperText="Resizes every registration photo in this widget at once."
                  onChange={next => updateData('photoSize', next)}
                />
              </div>
            )}
            <div>
              <label className={labelCls}>Date Filter</label>
              <select
                value={block.data?.dateFilter || 'future'}
                onChange={e => updateData('dateFilter', e.target.value)}
                className={inputCls}
              >
                <option value="future">Future Signups Only</option>
                <option value="month">This Month Only</option>
                <option value="all">All Registrations</option>
              </select>
            </div>
            <div>
              <label className={labelCls}>Filter by Keyword / Tag</label>
              <input
                type="text"
                value={block.data?.tagFilter || ''}
                onChange={e => updateData('tagFilter', e.target.value)}
                placeholder="e.g. Women, Men, Kids (optional)"
                className={inputCls}
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className={labelCls}>Max Items (0 = All)</label>
                <input
                  type="number"
                  min={0}
                  max={50}
                  value={block.data?.maxItems ?? 6}
                  onChange={e => updateData('maxItems', Number(e.target.value))}
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>Button Text</label>
                <input
                  type="text"
                  value={block.data?.ctaText || 'Register Now'}
                  onChange={e => updateData('ctaText', e.target.value)}
                  className={inputCls}
                />
              </div>
            </div>
            <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={block.data?.showSearch !== false}
                onChange={e => updateData('showSearch', e.target.checked)}
              />
              Show Search &amp; Month Filter Bar
            </label>
            <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(block.data?.includeArchived)}
                onChange={e => updateData('includeArchived', e.target.checked)}
              />
              Include Archived Registrations
            </label>
          </div>
        )}

        {block.type === 'tool_groups' && (
          <div className="space-y-3">
            <div>
              <label className={labelCls}>Display View / Layout</label>
              <div className="grid grid-cols-2 gap-1">
                {([
                  { id: 'grid', label: 'Grid / Cards' },
                  { id: 'list', label: 'Horizontal List' },
                ] as const).map(opt => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => updateData('layout', opt.id)}
                    className={`py-1.5 rounded-lg text-[11px] font-bold border transition ${
                      (block.data?.layout || 'grid') === opt.id
                        ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                        : 'border-slate-200 dark:border-slate-700 text-slate-500'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
            {(block.data?.layout || 'grid') === 'grid' && (
              <div>
                <label className={labelCls}>Grid Columns</label>
                <div className="grid grid-cols-3 gap-1">
                  {(['2', '3', '4'] as const).map(cols => (
                    <button
                      key={cols}
                      type="button"
                      onClick={() => updateData('gridCols', cols)}
                      className={`py-1.5 rounded-lg text-[11px] font-bold border transition ${
                        String(block.data?.gridCols || '3') === cols
                          ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                          : 'border-slate-200 dark:border-slate-700 text-slate-500'
                      }`}
                    >
                      {cols} Cols
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div>
              <label className={labelCls}>Group Photo Ratio</label>
              <div className="grid grid-cols-2 gap-1">
                {([
                  { id: '16:9', label: '16:9 Widescreen' },
                  { id: '1:1', label: '1:1 Square' },
                ] as const).map(opt => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => updateData('imageRatio', opt.id)}
                    className={`py-1.5 rounded-lg text-[10px] font-bold border transition ${
                      (block.data?.imageRatio || '16:9') === opt.id
                        ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                        : 'border-slate-200 dark:border-slate-700 text-slate-500'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
            <WidgetPhotoSizeSlider
              label="Photo Size (All Groups)"
              value={block.data?.photoSize}
              min={120}
              max={400}
              step={10}
              defaultDisplay={200}
              helperText="Resizes every group photo in this widget at once."
              onChange={next => updateData('photoSize', next)}
            />
            <div>
              <label className={labelCls}>Filter by Group Type (Optional)</label>
              <input
                type="text"
                value={block.data?.groupType || ''}
                onChange={e => updateData('groupType', e.target.value)}
                placeholder="e.g. Adult, Youth (blank = all)"
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Max Groups to Show (0 = All)</label>
              <input
                type="number"
                min={0}
                max={60}
                value={block.data?.maxItems ?? 12}
                onChange={e => updateData('maxItems', Number(e.target.value))}
                className={inputCls}
              />
            </div>
            <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={block.data?.showTags !== false}
                onChange={e => updateData('showTags', e.target.checked)}
              />
              Show Group Type &amp; Online/In-Person Tags
            </label>
            <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={block.data?.showSchedule !== false}
                onChange={e => updateData('showSchedule', e.target.checked)}
              />
              Show Meeting Schedule
            </label>
            <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={block.data?.showSearch !== false}
                onChange={e => updateData('showSearch', e.target.checked)}
              />
              Show Search &amp; Type Filter Bar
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

        {block.type === 'tool_youtube_live' && (
          <div className="space-y-3.5">
            {/* Live Channel Detection Status & Test Button */}
            <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                  <Radio size={13} className={liveCheckStatus?.isLive ? 'text-red-600' : 'text-slate-400'} />
                  Live Status
                </span>
                <button
                  type="button"
                  disabled={checkingLiveNow}
                  onClick={() => runLiveStatusTest(true)}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-bold hover:border-indigo-400 transition disabled:opacity-50"
                >
                  <RefreshCw size={11} className={checkingLiveNow ? 'animate-spin' : ''} />
                  {checkingLiveNow ? 'Checking…' : 'Check Now'}
                </button>
              </div>
              {liveCheckStatus ? (
                liveCheckStatus.isLive ? (
                  <p className="text-xs font-semibold text-red-600 dark:text-red-400">
                    ● LIVE NOW: {liveCheckStatus.liveTitle || 'Active Stream'}
                  </p>
                ) : liveCheckStatus.isUpcoming ? (
                  <p className="text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                    Upcoming stream detected: {liveCheckStatus.upcomingTitle || 'Scheduled Broadcast'}
                  </p>
                ) : liveCheckStatus.channelId ? (
                  <p className="text-[11px] text-slate-600 dark:text-slate-400">
                    Connected ({liveCheckStatus.channelId.slice(0, 12)}…) · Currently offline. Automatically refreshes every {block.data?.pollIntervalSec || 60}s.
                  </p>
                ) : (
                  <p className="text-[11px] text-amber-700 dark:text-amber-400 font-medium">
                    No YouTube channel connected yet. Add your channel in Site Settings or enter one below.
                  </p>
                )
              ) : (
                <p className="text-[11px] text-slate-500">Checking your connected YouTube channel…</p>
              )}
            </div>

            {/* Editor-only Preview Toggle */}
            <label className="flex items-start gap-2 p-2.5 rounded-xl border border-amber-200 dark:border-amber-800/60 bg-amber-50/70 dark:bg-amber-950/30 text-xs font-semibold cursor-pointer text-amber-900 dark:text-amber-200">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={Boolean(block.data?.previewForceLive)}
                onChange={e => updateData('previewForceLive', e.target.checked)}
              />
              <span>
                Preview &ldquo;LIVE NOW&rdquo; player in Studio
                <span className="block text-[10px] font-normal opacity-80">
                  Editor preview only — never forces live on your published website.
                </span>
              </span>
            </label>

            <div>
              <label className={labelCls}>When Channel Is Not Live</label>
              <select
                value={block.data?.offlineBehavior || 'hide'}
                onChange={e => updateData('offlineBehavior', e.target.value)}
                className={inputCls}
              >
                <option value="hide">Hide section completely until live (Recommended)</option>
                <option value="latest_sermon">Show latest sermon replay instead</option>
                <option value="countdown">Show countdown to next service time</option>
                <option value="offline_message">Show custom offline message card</option>
              </select>
            </div>

            <div>
              <label className={labelCls}>Live Player Layout</label>
              <select
                value={block.data?.layout || 'cinema_player'}
                onChange={e => updateData('layout', e.target.value)}
                className={inputCls}
              >
                <option value="cinema_player">Cinema Player (Full-Width 16:9)</option>
                <option value="player_with_chat">Player + YouTube Live Chat Sidebar</option>
                <option value="split_live">Split Player + Welcome &amp; Action Card</option>
              </select>
            </div>

            <div className="space-y-2 pt-1">
              <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={block.data?.autoplayMuted !== false}
                  onChange={e => updateData('autoplayMuted', e.target.checked)}
                />
                Autoplay muted as soon as stream is live
              </label>
              <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(block.data?.showUpcoming)}
                  onChange={e => updateData('showUpcoming', e.target.checked)}
                />
                Also show scheduled / upcoming streams before going live
              </label>
              <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={block.data?.showLiveChatButton !== false}
                  onChange={e => updateData('showLiveChatButton', e.target.checked)}
                />
                Show &ldquo;Watch on YouTube&rdquo; &amp; Live Chat buttons
              </label>
              <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={block.data?.showViewerCount !== false}
                  onChange={e => updateData('showViewerCount', e.target.checked)}
                />
                Show live viewer count (when available)
              </label>
            </div>

            <div>
              <label className={labelCls}>YouTube Channel Override (Optional)</label>
              <input
                type="text"
                value={block.data?.channelUrl || ''}
                onChange={e => updateData('channelUrl', e.target.value)}
                placeholder="Blank = uses your connected church YouTube channel"
                className={inputCls}
              />
              <p className="text-[10px] text-slate-500 mt-1">
                Accepts a YouTube channel URL, <code>@handle</code>, or <code>UC...</code> ID.
              </p>
            </div>

            <div>
              <label className={labelCls}>Live Badge Label</label>
              <input
                type="text"
                value={block.data?.liveBadgeLabel || 'LIVE NOW'}
                onChange={e => updateData('liveBadgeLabel', e.target.value)}
                className={inputCls}
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className={labelCls}>Live Action Button</label>
                <input
                  type="text"
                  value={block.data?.actionCtaLabel || ''}
                  onChange={e => updateData('actionCtaLabel', e.target.value)}
                  placeholder="e.g. Give Online"
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>Button Link</label>
                <input
                  type="text"
                  value={block.data?.actionCtaHref || ''}
                  onChange={e => updateData('actionCtaHref', e.target.value)}
                  placeholder="/give"
                  className={inputCls}
                />
              </div>
            </div>

            {(block.data?.offlineBehavior === 'countdown' ||
              block.data?.offlineBehavior === 'offline_message' ||
              block.data?.offlineBehavior === 'latest_sermon') && (
              <div className="space-y-2.5 pt-2 border-t border-slate-200 dark:border-slate-700">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  Offline Display Options
                </p>
                {block.data?.offlineBehavior !== 'latest_sermon' && (
                  <>
                    <div>
                      <label className={labelCls}>Offline Heading</label>
                      <input
                        type="text"
                        value={block.data?.offlineHeading || 'We’re Not Live Right Now'}
                        onChange={e => updateData('offlineHeading', e.target.value)}
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Offline Message</label>
                      <textarea
                        rows={2}
                        value={block.data?.offlineMessage || ''}
                        onChange={e => updateData('offlineMessage', e.target.value)}
                        className={inputCls}
                      />
                    </div>
                  </>
                )}
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className={labelCls}>Offline Button</label>
                    <input
                      type="text"
                      value={block.data?.offlineCtaLabel || 'Watch Recent Sermons'}
                      onChange={e => updateData('offlineCtaLabel', e.target.value)}
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Offline Link</label>
                    <input
                      type="text"
                      value={block.data?.offlineCtaHref || '/sermons'}
                      onChange={e => updateData('offlineCtaHref', e.target.value)}
                      className={inputCls}
                    />
                  </div>
                </div>
              </div>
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

        {block.type === 'tool_form' && (() => {
          const selectedForm = tools.forms.find(f => f.id === block.data?.formId);
          return (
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
                      {f.title}{f.workflowNames?.length ? ' ⚡ Workflow' : ''}
                    </option>
                  ))}
                </select>
                {selectedForm && (
                  selectedForm.workflowNames?.length ? (
                    <p className="mt-1.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 rounded-lg px-2.5 py-1.5">
                      ⚡ Starts workflow on submit: {selectedForm.workflowNames.join(', ')}
                    </p>
                  ) : (
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      Link a Barnabas Workflow to this form in <strong>Workflows</strong> or <strong>Forms</strong> to automate follow-ups on submit.
                    </p>
                  )
                )}
              </div>
              {!block.data?.formId && (
                <div>
                  <label className={labelCls}>Start Barnabas Workflow (optional)</label>
                  <select
                    value={block.data?.workflowId || ''}
                    onChange={e => updateData('workflowId', e.target.value)}
                    className={inputCls}
                  >
                    <option value="">— No workflow triggered —</option>
                    {(tools.workflows || []).map(w => (
                      <option key={w.id} value={w.id}>
                        {w.name}{!w.isActive ? ' (Paused)' : ''}
                      </option>
                    ))}
                  </select>
                  <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                    Automatically enroll visitors who submit this website form into a Barnabas SMS/Email workflow.
                  </p>
                </div>
              )}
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
          );
        })()}

        {block.type === 'tool_pledge_campaign' && (() => {
          const customBtns: Array<{ id: string; label: string; href: string; style?: string; openInNewTab?: boolean }> =
            Array.isArray(block.data?.customButtons) ? block.data.customButtons : [];
          const updateBtns = (next: typeof customBtns) => updateData('customButtons', next);
          return (
            <div className="space-y-3.5">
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

              <div>
                <label className={labelCls}>Layout / View Style</label>
                <select
                  value={block.data?.viewMode || 'campaign_card'}
                  onChange={e => updateData('viewMode', e.target.value)}
                  className={inputCls}
                >
                  <option value="campaign_card">Designed Campaign Card (Banner + Countdown + Milestones)</option>
                  <option value="studio_native">Theme-Native Website Card (Supports Background Photo)</option>
                  <option value="embed_widget">Exact Campaign Pledges Embed Widget</option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className={labelCls}>Visual Graphic Style</label>
                  <select
                    value={block.data?.graphicStyle || 'auto'}
                    onChange={e => updateData('graphicStyle', e.target.value)}
                    className={inputCls}
                  >
                    <option value="auto">Auto (Campaign Default)</option>
                    <option value="progress_bar">Progress Bar</option>
                    <option value="thermometer">Thermometer</option>
                    <option value="radial_gauge">Radial Gauge</option>
                    <option value="card_hero">Hero Card</option>
                    <option value="minimal">Minimal Bar</option>
                  </select>
                </div>
                <div>
                  <label className={labelCls}>Progress Focus</label>
                  <select
                    value={block.data?.progressBasis || 'auto'}
                    onChange={e => updateData('progressBasis', e.target.value)}
                    className={inputCls}
                  >
                    <option value="auto">Auto (Campaign Default)</option>
                    <option value="both">Combined (Given &amp; Pledged)</option>
                    <option value="received">Money Given Only</option>
                    <option value="pledged">Pledges Only</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className={labelCls}>Color Accent</label>
                  <select
                    value={block.data?.colorTheme || 'auto'}
                    onChange={e => updateData('colorTheme', e.target.value)}
                    className={inputCls}
                  >
                    <option value="auto">Auto (Campaign Color)</option>
                    <option value="site">Match Site Theme</option>
                    <option value="indigo">Indigo</option>
                    <option value="blue">Blue</option>
                    <option value="emerald">Emerald</option>
                    <option value="amber">Amber</option>
                    <option value="rose">Rose</option>
                    <option value="violet">Violet</option>
                  </select>
                </div>
                <div>
                  <label className={labelCls}>Card Surface Theme</label>
                  <select
                    value={block.data?.themeMode || 'auto'}
                    onChange={e => updateData('themeMode', e.target.value)}
                    className={inputCls}
                  >
                    <option value="auto">Auto (Campaign Default)</option>
                    <option value="site">Match Site Theme</option>
                    <option value="light">Light Card</option>
                    <option value="dark">Dark Card</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-1">
                <label className="flex items-center gap-1.5 text-[11px] font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={block.data?.showBanner !== false}
                    onChange={e => updateData('showBanner', e.target.checked)}
                  />
                  Hero Banner
                </label>
                <label className="flex items-center gap-1.5 text-[11px] font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={block.data?.showCountdown !== false}
                    onChange={e => updateData('showCountdown', e.target.checked)}
                  />
                  Live Countdown
                </label>
                <label className="flex items-center gap-1.5 text-[11px] font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={block.data?.showDates !== false}
                    onChange={e => updateData('showDates', e.target.checked)}
                  />
                  Campaign Dates
                </label>
                <label className="flex items-center gap-1.5 text-[11px] font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={block.data?.showMilestones !== false}
                    onChange={e => updateData('showMilestones', e.target.checked)}
                  />
                  Milestones
                </label>
              </div>

              {/* Giving & Pledge Action Controls */}
              <div className="pt-2.5 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
                <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                  Built-In Action Buttons
                </div>
                <div className="flex items-center justify-between gap-2">
                  <label className="flex items-center gap-1.5 text-xs font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={block.data?.showGivingButton !== false}
                      onChange={e => updateData('showGivingButton', e.target.checked)}
                    />
                    Show Give Button
                  </label>
                  <label className="flex items-center gap-1.5 text-xs font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={block.data?.allowOnlinePledging !== false}
                      onChange={e => updateData('allowOnlinePledging', e.target.checked)}
                    />
                    Online Pledges
                  </label>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className={labelCls}>Give Button Text</label>
                    <input
                      type="text"
                      value={block.data?.givingButtonText || ''}
                      onChange={e => updateData('givingButtonText', e.target.value)}
                      placeholder="Campaign default"
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Pledge Button Text</label>
                    <input
                      type="text"
                      value={block.data?.pledgeButtonText || ''}
                      onChange={e => updateData('pledgeButtonText', e.target.value)}
                      placeholder="Campaign default"
                      className={inputCls}
                    />
                  </div>
                </div>
                {block.data?.showGivingButton !== false && (
                  <div className="space-y-2">
                    <div>
                      <label className={labelCls}>Custom Give Link (Optional)</label>
                      <input
                        type="text"
                        value={block.data?.givingButtonUrl || ''}
                        onChange={e => updateData('givingButtonUrl', e.target.value)}
                        placeholder="Blank = PCO Church Center Giving"
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Give Button Behavior</label>
                      <select
                        value={block.data?.givingEmbedMode || 'auto'}
                        onChange={e => updateData('givingEmbedMode', e.target.value)}
                        className={inputCls}
                      >
                        <option value="auto">Auto (Campaign Setting)</option>
                        <option value="modal">Church Center Modal Popup</option>
                        <option value="direct_link">Open Direct Link</option>
                      </select>
                    </div>
                  </div>
                )}
              </div>

              {/* Custom Buttons & Links Builder */}
              <div className="pt-2.5 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-extrabold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                    Custom Buttons &amp; Links ({customBtns.length})
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      updateBtns([
                        ...customBtns,
                        {
                          id: `pbtn_${Date.now()}`,
                          label: 'Learn More',
                          href: '/about',
                          style: 'outline',
                          openInNewTab: false,
                        },
                      ])
                    }
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline"
                  >
                    <Plus size={12} /> Add Button
                  </button>
                </div>

                {customBtns.length === 0 ? (
                  <div className="space-y-1.5">
                    <p className="text-[10px] text-slate-500 leading-snug">
                      Add custom buttons or links (e.g., Vision Video, Brochure PDF, Campaign FAQ, or internal pages). When empty, any buttons configured in Campaign Pledges appear automatically.
                    </p>
                    <label className="flex items-center gap-1.5 text-[11px] text-slate-500 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(block.data?.hideCampaignCustomButtons)}
                        onChange={e => updateData('hideCampaignCustomButtons', e.target.checked)}
                      />
                      Hide campaign-level custom buttons
                    </label>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {customBtns.map((btn, idx) => (
                      <div
                        key={btn.id || idx}
                        className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 space-y-1.5"
                      >
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={btn.label || ''}
                            onChange={e =>
                              updateBtns(customBtns.map((b, i) => (i === idx ? { ...b, label: e.target.value } : b)))
                            }
                            placeholder="Label (e.g. Watch Vision Video)"
                            className={inputCls}
                          />
                          <button
                            type="button"
                            onClick={() => updateBtns(customBtns.filter((_, i) => i !== idx))}
                            className="p-1.5 text-slate-400 hover:text-red-500 shrink-0"
                            title="Remove button"
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                        <input
                          type="text"
                          value={btn.href || ''}
                          onChange={e =>
                            updateBtns(customBtns.map((b, i) => (i === idx ? { ...b, href: e.target.value } : b)))
                          }
                          placeholder="/visit, https://..., mailto:..."
                          className={inputCls}
                        />
                        <div className="flex items-center justify-between gap-2">
                          <select
                            value={btn.style || 'outline'}
                            onChange={e =>
                              updateBtns(customBtns.map((b, i) => (i === idx ? { ...b, style: e.target.value } : b)))
                            }
                            className="px-2 py-1 text-[11px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                          >
                            <option value="primary">Primary Button</option>
                            <option value="secondary">Secondary Button</option>
                            <option value="outline">Outline Button</option>
                            <option value="link">Text Link</option>
                          </select>
                          <label className="inline-flex items-center gap-1 text-[11px] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={Boolean(btn.openInNewTab)}
                              onChange={e =>
                                updateBtns(
                                  customBtns.map((b, i) => (i === idx ? { ...b, openInNewTab: e.target.checked } : b))
                                )
                              }
                            />
                            New tab
                          </label>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          );
        })()}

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
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className={labelCls}>Photo Frame</label>
                <select
                  value={block.data?.photoCrop || 'square'}
                  onChange={e => updateData('photoCrop', e.target.value)}
                  className={inputCls}
                >
                  <option value="square">Square (1:1)</option>
                  <option value="landscape">Landscape (4:3)</option>
                  <option value="portrait">Portrait (4:5)</option>
                  <option value="natural">Full Photo (No Crop)</option>
                </select>
              </div>
              <div>
                <label className={labelCls}>Default Focus</label>
                <select
                  value={block.data?.photoFocusY || 'center'}
                  onChange={e => updateData('photoFocusY', e.target.value)}
                  className={inputCls}
                >
                  <option value="top">Faces / Top</option>
                  <option value="center">Center</option>
                  <option value="bottom">Bottom</option>
                </select>
              </div>
            </div>
            <WidgetPhotoSizeSlider
              label="Photo Size (All Gallery Photos)"
              value={block.data?.photoSize}
              min={120}
              max={420}
              step={10}
              defaultDisplay={210}
              helperText="Adjusts tile size for every photo in the gallery at once."
              onChange={next => updateData('photoSize', next)}
            />
            <p className="text-[10px] text-slate-500 leading-snug">
              Tip: Hover any photo in the gallery on the live canvas and click <strong>Move</strong> to drag and zoom its exact crop.
            </p>
          </div>
        )}

        {block.type === 'tool_giving' && (() => {
          const activeLayout = String(block.data?.layout || 'accent_banner');
          const supportsSideSwap =
            activeLayout === 'split_story' ||
            activeLayout === 'dark_spotlight' ||
            activeLayout === 'editorial_scripture' ||
            activeLayout === 'bento_impact';
          const effectiveGivingUrl = String(block.data?.givingUrl || '').trim();
          const showScripture =
            typeof block.data?.showScripture === 'boolean'
              ? block.data.showScripture
              : activeLayout === 'editorial_scripture' || Boolean(block.data?.scriptureQuote);
          const customHighlights = Array.isArray(block.data?.highlights)
            ? block.data.highlights
            : [];
          const activeHighlights =
            customHighlights.length > 0 ? customHighlights : DEFAULT_GIVING_HIGHLIGHTS;

          const renderGivingPreview = (id: string) => {
            if (id === 'split_story') {
              return (
                <div className="w-full h-9 grid grid-cols-12 gap-1 items-center p-1 rounded bg-slate-100/80 dark:bg-slate-800/70">
                  <div className="col-span-7 space-y-1 px-0.5">
                    <div className="h-1 w-1/3 rounded-xs bg-indigo-500/70" />
                    <div className="h-1.5 w-5/6 rounded-xs bg-slate-500/70 dark:bg-slate-300/70" />
                    <div className="h-1 w-2/3 rounded-xs bg-slate-400/50" />
                  </div>
                  <div className="col-span-5 h-full rounded-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 flex flex-col justify-between overflow-hidden">
                    <div className="h-1 bg-indigo-500" />
                    <div className="px-1 pb-1">
                      <div className="h-2 rounded-xs bg-indigo-600/85" />
                    </div>
                  </div>
                </div>
              );
            }
            if (id === 'ways_to_give') {
              return (
                <div className="w-full h-9 grid grid-cols-3 gap-1 p-1 rounded bg-slate-100/80 dark:bg-slate-800/70">
                  <div className="rounded-xs bg-indigo-600/85 p-1 flex flex-col justify-between">
                    <div className="h-1 w-2/3 rounded-xs bg-white/80" />
                    <div className="h-1.5 rounded-xs bg-white" />
                  </div>
                  <div className="rounded-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 p-1 flex flex-col justify-between">
                    <div className="h-1 w-1/2 rounded-xs bg-slate-400/70" />
                    <div className="h-1 w-full rounded-xs bg-slate-300/70" />
                  </div>
                  <div className="rounded-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 p-1 flex flex-col justify-between">
                    <div className="h-1 w-1/2 rounded-xs bg-slate-400/70" />
                    <div className="h-1 w-full rounded-xs bg-slate-300/70" />
                  </div>
                </div>
              );
            }
            if (id === 'dark_spotlight') {
              return (
                <div className="w-full h-9 rounded bg-slate-900 dark:bg-slate-950 p-1.5 grid grid-cols-12 gap-1.5 items-center">
                  <div className="col-span-7 space-y-1">
                    <div className="h-1 w-1/3 rounded-xs bg-amber-400/80" />
                    <div className="h-1.5 w-5/6 rounded-xs bg-white/85" />
                    <div className="h-1 w-3/4 rounded-xs bg-white/30" />
                  </div>
                  <div className="col-span-5 h-full rounded-xs bg-white/10 border border-white/20 p-1 flex items-center">
                    <div className="h-2 w-full rounded-xs bg-white" />
                  </div>
                </div>
              );
            }
            if (id === 'editorial_scripture') {
              return (
                <div className="w-full h-9 rounded bg-white dark:bg-slate-900 border-y border-slate-300 dark:border-slate-600 px-1.5 py-1 grid grid-cols-12 gap-1.5 items-center">
                  <div className="col-span-7 space-y-1">
                    <div className="h-1.5 w-4/5 rounded-xs bg-slate-700 dark:bg-slate-200" />
                    <div className="h-1 w-full rounded-xs bg-slate-400/60" />
                    <div className="h-1 w-2/3 rounded-xs bg-indigo-500/60" />
                  </div>
                  <div className="col-span-5 h-full border-l border-slate-300 dark:border-slate-700 pl-1.5 flex flex-col justify-between py-0.5">
                    <div className="h-2 w-4/5 rounded-xs bg-indigo-600/85" />
                    <div className="h-px bg-slate-300 dark:bg-slate-700" />
                    <div className="h-px bg-slate-300 dark:bg-slate-700" />
                  </div>
                </div>
              );
            }
            if (id === 'bento_impact') {
              return (
                <div className="w-full h-9 grid grid-cols-12 gap-1 p-1 rounded bg-slate-100/80 dark:bg-slate-800/70">
                  <div className="col-span-7 rounded-xs bg-indigo-600/85 p-1 flex flex-col justify-between">
                    <div className="h-1.5 w-3/4 rounded-xs bg-white/85" />
                    <div className="h-2 w-1/2 rounded-xs bg-white" />
                  </div>
                  <div className="col-span-5 grid grid-rows-2 gap-0.5">
                    <div className="rounded-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600" />
                    <div className="rounded-xs bg-slate-200 dark:bg-slate-700/80" />
                  </div>
                </div>
              );
            }
            return (
              <div className="w-full h-9 rounded bg-indigo-600/85 flex flex-col items-center justify-center gap-1 p-1">
                <div className="w-2 h-2 rounded-full bg-white/40" />
                <div className="h-1.5 w-1/2 rounded-xs bg-white/90" />
                <div className="h-2 w-1/3 rounded-full bg-white" />
              </div>
            );
          };

          return (
            <div className="space-y-3.5">
              {/* Visual 6-Design Selector */}
              <div>
                <label className={labelCls}>Section Design</label>
                <div className="grid grid-cols-2 gap-2">
                  {GIVING_SECTION_LAYOUTS.map(opt => {
                    const active = activeLayout === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => updateData('layout', opt.id)}
                        className={`p-2 rounded-xl border text-left transition space-y-1.5 ${
                          active
                            ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/50 ring-1 ring-indigo-500/30'
                            : 'border-slate-200 dark:border-slate-700 hover:border-slate-300'
                        }`}
                      >
                        {renderGivingPreview(opt.id)}
                        <div>
                          <div className="text-[11px] font-bold leading-tight">{opt.label}</div>
                          <div className="text-[9px] text-slate-500 leading-tight mt-0.5">
                            {opt.description}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Giving Portal & CTA */}
              <div className="space-y-2.5">
                <div>
                  <label className={labelCls}>Giving Portal URL</label>
                  <input
                    type="url"
                    value={block.data?.givingUrl || ''}
                    onChange={e => updateData('givingUrl', e.target.value)}
                    placeholder="https://yourchurch.churchcenter.com/giving"
                    className={inputCls}
                  />
                  {(!effectiveGivingUrl || isChurchCenterGivingUrl(effectiveGivingUrl)) && (
                    <label className="mt-1.5 flex items-center gap-2 text-[11px] font-medium text-slate-600 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(block.data?.openInModal)}
                        onChange={e => updateData('openInModal', e.target.checked)}
                      />
                      Open in Church Center modal popup
                    </label>
                  )}
                </div>

                <div>
                  <label className={labelCls}>Primary Button Text</label>
                  <input
                    type="text"
                    value={block.data?.ctaLabel || 'Give Online'}
                    onChange={e => updateData('ctaLabel', e.target.value)}
                    className={inputCls}
                  />
                </div>

                <div>
                  <label className={labelCls}>Footnote / Tax-Deductible Note</label>
                  <input
                    type="text"
                    value={block.data?.secondaryNote || ''}
                    onChange={e => updateData('secondaryNote', e.target.value)}
                    placeholder="e.g. Safe, secure online giving. One-time or recurring gifts."
                    className={inputCls}
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className={labelCls}>Secondary Button (Opt.)</label>
                    <input
                      type="text"
                      value={block.data?.secondaryCtaLabel || ''}
                      onChange={e => updateData('secondaryCtaLabel', e.target.value)}
                      placeholder="e.g. Giving FAQ"
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Secondary Link</label>
                    <input
                      type="text"
                      value={block.data?.secondaryCtaHref || ''}
                      onChange={e => updateData('secondaryCtaHref', e.target.value)}
                      placeholder="/about or https://..."
                      className={inputCls}
                    />
                  </div>
                </div>
              </div>

              {/* Layout Toggles */}
              <div className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/40 space-y-2">
                <label className="flex items-center justify-between gap-2 text-xs font-semibold cursor-pointer">
                  <span>Show Security &amp; Trust Badges</span>
                  <input
                    type="checkbox"
                    checked={block.data?.showTrustBadges !== false}
                    onChange={e => updateData('showTrustBadges', e.target.checked)}
                  />
                </label>

                {supportsSideSwap && (
                  <label className="flex items-center justify-between gap-2 text-xs font-semibold cursor-pointer pt-1.5 border-t border-slate-200 dark:border-slate-700">
                    <span>Swap Left &amp; Right Columns</span>
                    <input
                      type="checkbox"
                      checked={Boolean(block.data?.reverseColumns)}
                      onChange={e => updateData('reverseColumns', e.target.checked)}
                    />
                  </label>
                )}

                <label className="flex items-center justify-between gap-2 text-xs font-semibold cursor-pointer pt-1.5 border-t border-slate-200 dark:border-slate-700">
                  <span>Show Scripture Verse</span>
                  <input
                    type="checkbox"
                    checked={showScripture}
                    onChange={e => updateData('showScripture', e.target.checked)}
                  />
                </label>
              </div>

              {/* Optional Scripture Quote */}
              {showScripture && (
                <div className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/40 space-y-2">
                  <div className="text-[10px] font-extrabold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                    Scripture Callout
                  </div>
                  <div>
                    <label className={labelCls}>Verse Text</label>
                    <textarea
                      rows={3}
                      value={block.data?.scriptureQuote ?? ''}
                      onChange={e => updateData('scriptureQuote', e.target.value)}
                      placeholder={DEFAULT_GIVING_SCRIPTURE.quote}
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Reference</label>
                    <input
                      type="text"
                      value={block.data?.scriptureRef ?? ''}
                      onChange={e => updateData('scriptureRef', e.target.value)}
                      placeholder={DEFAULT_GIVING_SCRIPTURE.ref}
                      className={inputCls}
                    />
                  </div>
                </div>
              )}

              {/* Additional Giving Channels (Text, In-Person, Mail) */}
              <div className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/40 space-y-2.5">
                <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                  Additional Ways to Give
                </div>
                <div>
                  <label className={labelCls}>Text-to-Give Prompt (Optional)</label>
                  <input
                    type="text"
                    value={block.data?.textToGive || ''}
                    onChange={e => updateData('textToGive', e.target.value)}
                    placeholder='e.g. Text "GIVE" to 84321'
                    className={inputCls}
                  />
                </div>
                {activeLayout === 'ways_to_give' && Boolean(block.data?.textToGive) && (
                  <div>
                    <label className={labelCls}>Text-to-Give Note</label>
                    <input
                      type="text"
                      value={block.data?.textToGiveNote || ''}
                      onChange={e => updateData('textToGiveNote', e.target.value)}
                      placeholder="Fast, secure mobile giving from your phone."
                      className={inputCls}
                    />
                  </div>
                )}

                {(activeLayout === 'ways_to_give' ||
                  activeLayout === 'editorial_scripture' ||
                  activeLayout === 'bento_impact') && (
                  <div className="pt-1.5 border-t border-slate-200 dark:border-slate-700 space-y-2">
                    <label className="flex items-center justify-between gap-2 text-xs font-semibold cursor-pointer">
                      <span>Show In-Person Giving</span>
                      <input
                        type="checkbox"
                        checked={block.data?.showInPerson !== false}
                        onChange={e => updateData('showInPerson', e.target.checked)}
                      />
                    </label>
                    {activeLayout === 'ways_to_give' && block.data?.showInPerson !== false && (
                      <>
                        <input
                          type="text"
                          value={block.data?.inPersonTitle || ''}
                          onChange={e => updateData('inPersonTitle', e.target.value)}
                          placeholder="Card title (default: In Person)"
                          className={inputCls}
                        />
                        <textarea
                          rows={2}
                          value={block.data?.inPersonNote || ''}
                          onChange={e => updateData('inPersonNote', e.target.value)}
                          placeholder="Blank auto-uses your Sunday service times."
                          className={inputCls}
                        />
                      </>
                    )}
                  </div>
                )}

                {activeLayout !== 'accent_banner' && (
                  <div className="pt-1.5 border-t border-slate-200 dark:border-slate-700 space-y-2">
                    <label className="flex items-center justify-between gap-2 text-xs font-semibold cursor-pointer">
                      <span>Show By Mail Address</span>
                      <input
                        type="checkbox"
                        checked={block.data?.showMail !== false}
                        onChange={e => updateData('showMail', e.target.checked)}
                      />
                    </label>
                    {block.data?.showMail !== false && (
                      <>
                        {activeLayout === 'ways_to_give' && (
                          <input
                            type="text"
                            value={block.data?.mailPayableTo || ''}
                            onChange={e => updateData('mailPayableTo', e.target.value)}
                            placeholder="Make checks payable to... (optional)"
                            className={inputCls}
                          />
                        )}
                        <input
                          type="text"
                          value={block.data?.mailAddress || ''}
                          onChange={e => updateData('mailAddress', e.target.value)}
                          placeholder="Blank auto-uses your church street address"
                          className={inputCls}
                        />
                      </>
                    )}
                  </div>
                )}
              </div>

              {/* Impact Highlights Editor for Bento Hub */}
              {activeLayout === 'bento_impact' && (
                <div className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/40 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-extrabold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                      Impact Highlights ({activeHighlights.length})
                    </span>
                    <div className="flex items-center gap-2">
                      {customHighlights.length > 0 && (
                        <button
                          type="button"
                          onClick={() => updateData('highlights', [])}
                          className="text-[10px] font-semibold text-slate-400 hover:text-slate-600"
                        >
                          Reset
                        </button>
                      )}
                      {activeHighlights.length < 4 && (
                        <button
                          type="button"
                          onClick={() =>
                            updateData('highlights', [
                              ...activeHighlights,
                              {
                                id: `impact_${Date.now()}`,
                                title: 'Ministry Partner',
                                description: 'Describe how generosity fuels this area of ministry.',
                              },
                            ])
                          }
                          className="inline-flex items-center gap-0.5 text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline"
                        >
                          <Plus size={12} /> Add
                        </button>
                      )}
                    </div>
                  </div>
                  <div>
                    <label className={labelCls}>Impact Card Heading</label>
                    <input
                      type="text"
                      value={block.data?.impactHeading || ''}
                      onChange={e => updateData('impactHeading', e.target.value)}
                      placeholder="Where Your Generosity Goes"
                      className={inputCls}
                    />
                  </div>
                  <div className="space-y-2">
                    {activeHighlights.map((item: any, idx: number) => (
                      <div
                        key={item.id || idx}
                        className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 space-y-1.5"
                      >
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={item.title || ''}
                            onChange={e =>
                              updateData(
                                'highlights',
                                activeHighlights.map((h: any, i: number) =>
                                  i === idx ? { ...h, title: e.target.value } : h
                                )
                              )
                            }
                            placeholder="Area title"
                            className={inputCls}
                          />
                          {activeHighlights.length > 1 && (
                            <button
                              type="button"
                              onClick={() =>
                                updateData(
                                  'highlights',
                                  activeHighlights.filter((_: any, i: number) => i !== idx)
                                )
                              }
                              className="p-1 text-slate-400 hover:text-red-500 shrink-0"
                              title="Remove highlight"
                            >
                              <Trash2 size={12} />
                            </button>
                          )}
                        </div>
                        <input
                          type="text"
                          value={item.description || ''}
                          onChange={e =>
                            updateData(
                              'highlights',
                              activeHighlights.map((h: any, i: number) =>
                                i === idx ? { ...h, description: e.target.value } : h
                              )
                            )
                          }
                          placeholder="Short impact description"
                          className={inputCls}
                        />
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          );
        })()}

        {block.type === 'tool_custom_html' && (
          <div className="space-y-3">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 inline-flex items-center gap-1">
                  <Code2 size={12} /> Custom HTML / Embed Code
                </label>
                <span className="text-[10px] font-mono text-slate-400">
                  {(block.data?.html || '').length.toLocaleString()} / {MAX_CUSTOM_HTML_LENGTH.toLocaleString()}
                </span>
              </div>
              <textarea
                rows={10}
                spellCheck={false}
                maxLength={MAX_CUSTOM_HTML_LENGTH}
                value={block.data?.html || ''}
                onChange={e => updateData('html', e.target.value)}
                placeholder={'<!-- Paste HTML, <iframe>, <style>, or <script> embed code -->\n<div style="text-align:center;padding:16px;">\n  ...\n</div>'}
                className={`${inputCls} font-mono text-[11px] leading-relaxed`}
              />
              <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                <button
                  type="button"
                  onClick={() =>
                    updateData(
                      'html',
                      `${block.data?.html ? `${block.data.html}\n` : ''}<div style="position:relative;padding-bottom:56.25%;height:0;overflow:hidden;border-radius:12px;">\n  <iframe src="https://example.com/embed" style="position:absolute;top:0;left:0;width:100%;height:100%;border:0;" loading="lazy" allowfullscreen></iframe>\n</div>`
                    )
                  }
                  className="px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-[10px] font-semibold text-slate-600 dark:text-slate-300 hover:border-indigo-400"
                >
                  + 16:9 Iframe
                </button>
                <button
                  type="button"
                  onClick={() =>
                    updateData(
                      'html',
                      `${block.data?.html ? `${block.data.html}\n` : ''}<div style="text-align:center;padding:24px;">\n  <a href="https://example.com" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:12px 24px;border-radius:10px;background:var(--site-primary,#2F6FED);color:#fff;font-weight:700;text-decoration:none;">Open Resource</a>\n</div>`
                    )
                  }
                  className="px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-[10px] font-semibold text-slate-600 dark:text-slate-300 hover:border-indigo-400"
                >
                  + CTA Button
                </button>
                {Boolean(block.data?.html) && (
                  <button
                    type="button"
                    onClick={() => updateData('html', '')}
                    className="ml-auto px-2 py-1 rounded-md text-[10px] font-semibold text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>

            <div>
              <label className={labelCls}>Render Mode</label>
              <select
                value={block.data?.renderMode || 'sandboxed'}
                onChange={e => updateData('renderMode', e.target.value)}
                className={inputCls}
              >
                <option value="sandboxed">Isolated Embed Frame (Recommended)</option>
                <option value="inline">Inline HTML (Live Site Only)</option>
              </select>
              <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-1 leading-snug">
                {block.data?.renderMode === 'inline'
                  ? 'Renders directly in your published church site DOM (use for script-based popup modals like Church Center, Tithe.ly, or Barnabas widget.js). Custom scripts stay safely sandboxed inside Studio preview.'
                  : 'Runs custom HTML and scripts inside an isolated frame so third-party CSS or scripts cannot break your layout. Standalone external HTTPS <iframe> embeds (like BreezeChMS or Google Calendar) render directly in their own cross-origin frame so cookies and scripts work.'}
              </p>
            </div>

            <div>
              <label className={labelCls}>Container Width</label>
              <div className="grid grid-cols-3 gap-1">
                {([
                  { id: 'narrow', label: 'Narrow' },
                  { id: 'contained', label: 'Standard' },
                  { id: 'full', label: 'Full Width' },
                ] as const).map(opt => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => updateData('containerWidth', opt.id)}
                    className={`py-1.5 rounded-lg text-[10px] font-bold border transition ${
                      (block.data?.containerWidth || 'contained') === opt.id
                        ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                        : 'border-slate-200 dark:border-slate-700 text-slate-500'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 items-end">
              <div>
                <label className={labelCls}>
                  {block.data?.autoHeight !== false ? 'Initial Height (px)' : 'Fixed Height (px)'}
                </label>
                <input
                  type="number"
                  min={100}
                  max={2400}
                  step={20}
                  value={block.data?.height || 360}
                  onChange={e => updateData('height', Number(e.target.value))}
                  className={inputCls}
                />
              </div>
              <label className="flex items-center gap-2 text-xs font-medium pb-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={block.data?.autoHeight !== false}
                  onChange={e => updateData('autoHeight', e.target.checked)}
                />
                Auto-fit height
              </label>
            </div>

            <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(block.data?.framed)}
                onChange={e => updateData('framed', e.target.checked)}
              />
              Wrap inside theme card frame
            </label>

            <div>
              <label className={labelCls}>Embed Title (Accessibility)</label>
              <input
                type="text"
                maxLength={80}
                value={block.data?.label || ''}
                onChange={e => updateData('label', e.target.value)}
                placeholder="e.g. Online Giving Form or Spotify Player"
                className={inputCls}
              />
            </div>
          </div>
        )}

        {block.type === 'tool_featured_event' && (
          <div className="space-y-3">
            <div>
              <label className={labelCls}>Event Source</label>
              <select
                value={block.data?.source || 'auto'}
                onChange={e => updateData('source', e.target.value)}
                className={inputCls}
              >
                <option value="auto">Auto (Dynamic Featured Event / Next Upcoming)</option>
                <option value="calendar">PCO Calendar Events</option>
                <option value="registrations">PCO Registrations</option>
              </select>
            </div>
            <div>
              <label className={labelCls}>Select Event {loadingPickerEvents ? '(Loading...)' : ''}</label>
              <select
                value={block.data?.eventId || ''}
                onChange={e => updateData('eventId', e.target.value)}
                className={inputCls}
              >
                <option value="">Auto — Dynamic Featured / Next Event</option>
                {pickerEvents.map(ev => (
                  <option key={ev.id} value={ev.id}>
                    {ev.name}{ev.startsAt ? ` (${new Date(ev.startsAt).toLocaleDateString()})` : ''}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls}>Card Style</label>
              <div className="grid grid-cols-3 gap-1">
                {([
                  { id: 'hero', label: 'Hero' },
                  { id: 'card', label: 'Card' },
                  { id: 'compact', label: 'Compact' },
                ] as const).map(st => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => updateData('eventStyle', st.id)}
                    className={`py-1.5 rounded-lg text-[11px] font-bold border transition ${
                      (block.data?.eventStyle || 'card') === st.id
                        ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                        : 'border-slate-200 dark:border-slate-700 text-slate-500'
                    }`}
                  >
                    {st.label}
                  </button>
                ))}
              </div>
            </div>
            {(block.data?.eventStyle || 'card') !== 'hero' && (
              <div className="space-y-2.5">
                <div>
                  <label className={labelCls}>Image Fit</label>
                  <div className="grid grid-cols-2 gap-1">
                    {([
                      { id: 'contain', label: 'Fit Whole Image' },
                      { id: 'cover', label: 'Fill & Crop' },
                    ] as const).map(opt => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => updateData('imageFit', opt.id)}
                        className={`py-1.5 rounded-lg text-[10px] font-bold border transition ${
                          (block.data?.imageFit || 'contain') === opt.id
                            ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                            : 'border-slate-200 dark:border-slate-700 text-slate-500'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
                {(block.data?.eventStyle || 'card') === 'card' && (
                  <div>
                    <label className={labelCls}>Image Frame Ratio</label>
                    <div className="grid grid-cols-3 gap-1">
                      {([
                        { id: '16:9', label: '16:9' },
                        { id: '1:1', label: '1:1' },
                        { id: 'auto', label: 'Original' },
                      ] as const).map(opt => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => updateData('imageRatio', opt.id)}
                          className={`py-1.5 rounded-lg text-[10px] font-bold border transition ${
                            (block.data?.imageRatio || '16:9') === opt.id
                              ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                              : 'border-slate-200 dark:border-slate-700 text-slate-500'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
            <WidgetPhotoSizeSlider
              label="Event Photo Size"
              value={block.data?.photoSize}
              min={140}
              max={460}
              step={10}
              defaultDisplay={260}
              helperText="Adjusts the featured event image height or thumbnail size."
              onChange={next => updateData('photoSize', next)}
            />
            <div>
              <label className={labelCls}>Action Button Label</label>
              <input
                type="text"
                value={block.data?.ctaText || 'Register Now'}
                onChange={e => updateData('ctaText', e.target.value)}
                className={inputCls}
              />
            </div>
            <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={block.data?.showCountdown !== false}
                onChange={e => updateData('showCountdown', e.target.checked)}
              />
              Show Live Countdown Ticker
            </label>
            <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={block.data?.showLocation !== false}
                onChange={e => updateData('showLocation', e.target.checked)}
              />
              Show Location / Address
            </label>
          </div>
        )}

        {block.type === 'tool_bulletin' && (
          <div className="space-y-3">
            <div>
              <label className={labelCls}>Connected Digital Bulletin</label>
              <select
                value={block.data?.bulletinId || ''}
                onChange={e => updateData('bulletinId', e.target.value)}
                className={inputCls}
              >
                <option value="">Auto — Latest Published Bulletin</option>
                {(tools.bulletins || []).map(b => (
                  <option key={b.id} value={b.id}>
                    {b.title} ({b.status})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls}>Display Style</label>
              <select
                value={block.data?.displayMode || 'inline'}
                onChange={e => updateData('displayMode', e.target.value)}
                className={inputCls}
              >
                <option value="inline">Inline Embedded Bulletin</option>
                <option value="card_link">Summary Card + Open Button</option>
              </select>
            </div>
            {block.data?.displayMode !== 'card_link' && (
              <div>
                <label className={labelCls}>Embed Height (px)</label>
                <input
                  type="number"
                  min={360}
                  max={1800}
                  step={40}
                  value={block.data?.height || 760}
                  onChange={e => updateData('height', Number(e.target.value))}
                  className={inputCls}
                />
              </div>
            )}
          </div>
        )}

        {block.type === 'tool_poll' && (
          <div className="space-y-3">
            <div>
              <label className={labelCls}>Connected Barnabas Poll</label>
              <select
                value={block.data?.pollId || ''}
                onChange={e => updateData('pollId', e.target.value)}
                className={inputCls}
              >
                <option value="">Choose a church poll...</option>
                {(tools.polls || []).map(p => (
                  <option key={p.id} value={p.id}>
                    {p.title} ({p.status})
                  </option>
                ))}
              </select>
            </div>
            <p className="text-[10px] text-slate-500">
              Create or activate polls under Tools &rarr; Polls. Only active polls accept public votes.
            </p>
          </div>
        )}

        {block.type === 'tool_assessment' && (
          <div className="space-y-3">
            <div>
              <label className={labelCls}>Assessment Type</label>
              <select
                value={block.data?.assessmentType || 'gifts'}
                onChange={e => updateData('assessmentType', e.target.value)}
                className={inputCls}
              >
                <option value="gifts">Spiritual Gifts Assessment</option>
                <option value="disc">Faith-Based DISC Assessment</option>
                <option value="mbti">Myers-Briggs (MBTI) Assessment</option>
                <option value="life_check">Life Season &amp; Care Check-In</option>
              </select>
            </div>
            <div>
              <label className={labelCls}>Display Mode</label>
              <select
                value={block.data?.displayMode || 'card'}
                onChange={e => updateData('displayMode', e.target.value)}
                className={inputCls}
              >
                <option value="card">Invitation Card + Modal Launcher</option>
                <option value="inline_embed">Embedded Directly on Page</option>
              </select>
            </div>
            <div>
              <label className={labelCls}>Button Label</label>
              <input
                type="text"
                value={block.data?.ctaLabel || 'Start Assessment'}
                onChange={e => updateData('ctaLabel', e.target.value)}
                className={inputCls}
              />
            </div>
            {block.data?.displayMode === 'inline_embed' && (
              <div>
                <label className={labelCls}>Embed Height (px)</label>
                <input
                  type="number"
                  min={480}
                  max={1800}
                  step={40}
                  value={block.data?.height || 760}
                  onChange={e => updateData('height', Number(e.target.value))}
                  className={inputCls}
                />
              </div>
            )}
          </div>
        )}

        {block.type === 'tool_sermon_notes' && (
          <div className="space-y-3">
            <div>
              <label className={labelCls}>Published Church Note</label>
              <select
                value={block.data?.noteId || ''}
                onChange={e => updateData('noteId', e.target.value)}
                className={inputCls}
              >
                <option value="">Auto — Latest Published Note</option>
                {(tools.notes || []).map(n => (
                  <option key={n.id} value={n.id}>
                    {n.title} ({n.status})
                  </option>
                ))}
              </select>
            </div>
            <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={block.data?.allowPersonalNotes !== false}
                onChange={e => updateData('allowPersonalNotes', e.target.checked)}
              />
              Show personal takeaway scratchpad
            </label>
          </div>
        )}

        {block.type === 'tool_photo_upload' && (
          <div className="space-y-3">
            <div>
              <label className={labelCls}>Guest Upload Photo Album</label>
              <select
                value={block.data?.uploadToken || ''}
                onChange={e => {
                  const found = (tools.uploadAlbums || []).find(a => a.guestUploadToken === e.target.value);
                  onChange({
                    ...block,
                    data: {
                      ...(block.data || {}),
                      uploadToken: e.target.value,
                      albumId: found?.id || '',
                    },
                  });
                }}
                className={inputCls}
              >
                <option value="">Choose an album with Guest Upload enabled...</option>
                {(tools.uploadAlbums || []).map(a => (
                  <option key={a.id} value={a.guestUploadToken}>
                    {a.title}
                  </option>
                ))}
              </select>
            </div>
            <p className="text-[10px] text-slate-500">
              Enable Guest Upload on any album in Barnabas File Manager to let members upload photos here.
            </p>
          </div>
        )}

        {block.type === 'tool_forms_directory' && (
          <div className="space-y-3">
            <div>
              <label className={labelCls}>Display View / Layout</label>
              <div className="grid grid-cols-2 gap-1">
                {([
                  { id: 'grid', label: 'Tiles / Grid' },
                  { id: 'list', label: 'Detailed List' },
                ] as const).map(opt => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => updateData('layout', opt.id)}
                    className={`py-1.5 rounded-lg text-[11px] font-bold border transition ${
                      (block.data?.layout || 'grid') === opt.id
                        ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                        : 'border-slate-200 dark:border-slate-700 text-slate-500'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
            {(block.data?.layout || 'grid') === 'grid' && (
              <div>
                <label className={labelCls}>Grid Columns</label>
                <div className="grid grid-cols-3 gap-1">
                  {(['2', '3', '4'] as const).map(cols => (
                    <button
                      key={cols}
                      type="button"
                      onClick={() => updateData('gridCols', cols)}
                      className={`py-1.5 rounded-lg text-[11px] font-bold border transition ${
                        String(block.data?.gridCols || '3') === cols
                          ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                          : 'border-slate-200 dark:border-slate-700 text-slate-500'
                      }`}
                    >
                      {cols} Cols
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className={labelCls}>Max Forms (0 = All)</label>
                <input
                  type="number"
                  min={0}
                  max={40}
                  value={block.data?.maxItems ?? 12}
                  onChange={e => updateData('maxItems', Number(e.target.value))}
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>Button Text</label>
                <input
                  type="text"
                  value={block.data?.ctaLabel || 'Open Form'}
                  onChange={e => updateData('ctaLabel', e.target.value)}
                  className={inputCls}
                />
              </div>
            </div>
            <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={block.data?.showSearch !== false}
                onChange={e => updateData('showSearch', e.target.checked)}
              />
              Show Search Bar
            </label>
            <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={block.data?.openInModal !== false}
                onChange={e => updateData('openInModal', e.target.checked)}
              />
              Open Forms in Modal Popup
            </label>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                  Show / Hide Specific Forms {loadingHubForms ? '...' : ''}
                </label>
                {hubForms.length > 0 && (
                  <button
                    type="button"
                    onClick={() => updateData('visibleFormIds', [])}
                    className="text-[10px] font-bold text-indigo-600 hover:underline"
                  >
                    Show All
                  </button>
                )}
              </div>
              {hubForms.length > 0 ? (
                <div className="max-h-40 overflow-y-auto space-y-1 p-2 rounded-lg border border-slate-200 dark:border-slate-700">
                  {hubForms.map(f => {
                    const selected: string[] = Array.isArray(block.data?.visibleFormIds) ? block.data.visibleFormIds : [];
                    const isAllMode = selected.length === 0;
                    const checked = isAllMode || selected.includes(f.id);
                    return (
                      <label key={f.id} className="flex items-center gap-2 text-[11px] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={e => {
                            const base = isAllMode ? hubForms.map(x => x.id) : selected;
                            const next = e.target.checked
                              ? Array.from(new Set([...base, f.id]))
                              : base.filter(id => id !== f.id);
                            updateData('visibleFormIds', next.length === hubForms.length ? [] : next);
                          }}
                        />
                        <span className="truncate flex-1">{f.name}</span>
                        <span className="text-[9px] uppercase text-slate-400 shrink-0">{f.source}</span>
                      </label>
                    );
                  })}
                </div>
              ) : (
                <p className="text-[10px] text-slate-500">Leave unchecked to show all active forms automatically.</p>
              )}
            </div>
          </div>
        )}

        {block.type === 'tool_livestream_banner' && (
          <div className="space-y-3">
            <div>
              <label className={labelCls}>Custom Livestream URL (Optional)</label>
              <input
                type="url"
                value={block.data?.streamUrl || ''}
                onChange={e => updateData('streamUrl', e.target.value)}
                placeholder="Auto-uses YouTube Live channel if blank"
                className={inputCls}
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className={labelCls}>Live Button</label>
                <input
                  type="text"
                  value={block.data?.liveLabel || 'Watch Live Now'}
                  onChange={e => updateData('liveLabel', e.target.value)}
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>Offline Button</label>
                <input
                  type="text"
                  value={block.data?.offlineLabel || 'Watch Recent Sermons'}
                  onChange={e => updateData('offlineLabel', e.target.value)}
                  className={inputCls}
                />
              </div>
            </div>
            <div>
              <label className={labelCls}>Offline Button Link</label>
              <input
                type="text"
                value={block.data?.offlineHref || '/sermons'}
                onChange={e => updateData('offlineHref', e.target.value)}
                className={inputCls}
              />
            </div>
            <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={block.data?.showCountdown !== false}
                onChange={e => updateData('showCountdown', e.target.checked)}
              />
              Show countdown to next service time
            </label>
            <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(block.data?.forceLive)}
                onChange={e => updateData('forceLive', e.target.checked)}
              />
              Force &ldquo;LIVE NOW&rdquo; mode manually
            </label>
          </div>
        )}

        {block.type === 'tool_prayer_request' && (
          <div className="space-y-3">
            <div>
              <label className={labelCls}>Submit Button Label</label>
              <input
                type="text"
                value={block.data?.submitLabel || 'Submit Prayer Request'}
                onChange={e => updateData('submitLabel', e.target.value)}
                className={inputCls}
              />
            </div>
            <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={block.data?.showPrayerWall !== false}
                onChange={e => updateData('showPrayerWall', e.target.checked)}
              />
              Display Public Church Prayer Wall
            </label>
            <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={block.data?.allowPublicOption !== false}
                onChange={e => updateData('allowPublicOption', e.target.checked)}
              />
              Let visitors choose &ldquo;Share on Wall&rdquo; vs &ldquo;Pastors Only&rdquo;
            </label>
            <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(block.data?.requireApproval)}
                onChange={e => updateData('requireApproval', e.target.checked)}
              />
              Hold public prayer wall posts for staff approval
            </label>
            {block.data?.showPrayerWall !== false && (
              <div>
                <label className={labelCls}>Max Wall Requests Shown</label>
                <input
                  type="number"
                  min={2}
                  max={30}
                  value={block.data?.maxWallItems || 12}
                  onChange={e => updateData('maxWallItems', Number(e.target.value))}
                  className={inputCls}
                />
              </div>
            )}
          </div>
        )}

        {block.type === 'tool_podcast' && (
          <div className="space-y-3">
            <div>
              <label className={labelCls}>Podcast RSS Feed URL</label>
              <input
                type="url"
                value={block.data?.rssFeedUrl || ''}
                onChange={e => updateData('rssFeedUrl', e.target.value)}
                placeholder="https://feeds.buzzsprout.com/..."
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Apple Podcasts Link (Optional)</label>
              <input
                type="url"
                value={block.data?.applePodcastsUrl || ''}
                onChange={e => updateData('applePodcastsUrl', e.target.value)}
                placeholder="https://podcasts.apple.com/..."
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Spotify Podcast Link (Optional)</label>
              <input
                type="url"
                value={block.data?.spotifyUrl || ''}
                onChange={e => updateData('spotifyUrl', e.target.value)}
                placeholder="https://open.spotify.com/show/..."
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Max Episodes to List</label>
              <input
                type="number"
                min={1}
                max={24}
                value={block.data?.maxEpisodes || 8}
                onChange={e => updateData('maxEpisodes', Number(e.target.value))}
                className={inputCls}
              />
            </div>
          </div>
        )}

        {/* Display Layout Controls for Ministries / Item Showcase */}
        {block.type === 'ministries_grid' && (() => {
          const activeLayout = String(block.data?.layout || 'theme_auto');
          const columns = String(block.data?.columns || 'auto');
          const showImages = block.data?.showImages !== false;
          const imageRatio = String(block.data?.imageRatio || '4:3');
          const alternateSides = block.data?.alternateSides !== false;
          const themeCardVariant = getSiteTheme(themeId).layout.cardVariant;
          const isThemeAutoTextOnly =
            activeLayout === 'theme_auto' &&
            (themeCardVariant === 'color_blocks' ||
              themeCardVariant === 'hairline_editorial' ||
              themeCardVariant === 'swiss_rules' ||
              themeCardVariant === 'airy_unboxed');
          const isThemeAutoCircular =
            activeLayout === 'theme_auto' && themeCardVariant === 'circular_rustic';
          const supportsCols =
            (activeLayout === 'theme_auto' && !isThemeAutoTextOnly && !isThemeAutoCircular) ||
            activeLayout === 'cards_grid' ||
            activeLayout === 'spotlight_grid' ||
            activeLayout === 'accent_cards' ||
            activeLayout === 'portrait_tiles';
          const supportsRatio =
            showImages &&
            !isThemeAutoTextOnly &&
            !isThemeAutoCircular &&
            activeLayout !== 'portrait_tiles' &&
            activeLayout !== 'flip_carousel';

          const renderMiniLayout = (id: string) => {
            if (id === 'alternating_rows') {
              return (
                <div className="w-full h-8 flex flex-col gap-1">
                  <div className="flex-1 grid grid-cols-12 gap-1">
                    <div className="col-span-5 rounded-xs bg-indigo-500/45" />
                    <div className="col-span-7 rounded-xs bg-slate-200 dark:bg-slate-700" />
                  </div>
                  <div className="flex-1 grid grid-cols-12 gap-1">
                    <div className="col-span-7 rounded-xs bg-slate-200 dark:bg-slate-700" />
                    <div className="col-span-5 rounded-xs bg-indigo-500/45" />
                  </div>
                </div>
              );
            }
            if (id === 'cards_grid') {
              return (
                <div className="w-full h-8 grid grid-cols-3 gap-1">
                  {[0, 1, 2].map(n => (
                    <div key={n} className="rounded-xs border border-slate-300 dark:border-slate-600 overflow-hidden flex flex-col">
                      <div className="h-3.5 bg-indigo-500/40" />
                      <div className="flex-1 bg-white dark:bg-slate-800" />
                    </div>
                  ))}
                </div>
              );
            }
            if (id === 'spotlight_grid') {
              return (
                <div className="w-full h-8 flex flex-col gap-1">
                  <div className="h-3.5 rounded-xs bg-indigo-500/60" />
                  <div className="flex-1 grid grid-cols-3 gap-1">
                    <div className="rounded-xs bg-slate-200 dark:bg-slate-700" />
                    <div className="rounded-xs bg-slate-200 dark:bg-slate-700" />
                    <div className="rounded-xs bg-slate-200 dark:bg-slate-700" />
                  </div>
                </div>
              );
            }
            if (id === 'horizontal_cards') {
              return (
                <div className="w-full h-8 grid grid-cols-2 gap-1">
                  {[0, 1].map(n => (
                    <div key={n} className="rounded-xs border border-slate-300 dark:border-slate-600 p-0.5 flex gap-1 items-center bg-white dark:bg-slate-800">
                      <div className="w-3.5 h-full rounded-xs bg-indigo-500/45 shrink-0" />
                      <div className="flex-1 space-y-0.5">
                        <div className="h-1 bg-slate-400/70 rounded-xs" />
                        <div className="h-1 w-2/3 bg-slate-300 dark:bg-slate-600 rounded-xs" />
                      </div>
                    </div>
                  ))}
                </div>
              );
            }
            if (id === 'editorial_list') {
              return (
                <div className="w-full h-8 flex flex-col justify-between py-1">
                  <div className="h-px bg-slate-400 dark:bg-slate-500" />
                  <div className="h-px bg-slate-400 dark:bg-slate-500" />
                  <div className="h-px bg-slate-400 dark:bg-slate-500" />
                  <div className="h-px bg-slate-400 dark:bg-slate-500" />
                </div>
              );
            }
            if (id === 'tabbed_showcase') {
              return (
                <div className="w-full h-8 flex flex-col gap-1">
                  <div className="flex gap-1 h-2">
                    <div className="w-6 rounded-xs bg-indigo-600" />
                    <div className="w-5 rounded-xs bg-slate-300 dark:bg-slate-600" />
                    <div className="w-5 rounded-xs bg-slate-300 dark:bg-slate-600" />
                  </div>
                  <div className="flex-1 rounded-xs border border-slate-300 dark:border-slate-600 grid grid-cols-12 overflow-hidden">
                    <div className="col-span-5 bg-indigo-500/40" />
                    <div className="col-span-7 bg-white dark:bg-slate-800" />
                  </div>
                </div>
              );
            }
            if (id === 'accent_cards') {
              return (
                <div className="w-full h-8 grid grid-cols-2 gap-1">
                  <div className="rounded-xs border border-slate-300 dark:border-slate-600 border-t-2 border-t-sky-500 overflow-hidden flex flex-col">
                    <div className="h-3.5 bg-sky-500/35" />
                    <div className="flex-1 bg-white dark:bg-slate-800 p-0.5">
                      <div className="w-4 h-1 rounded-full bg-sky-500" />
                    </div>
                  </div>
                  <div className="rounded-xs border border-slate-300 dark:border-slate-600 border-t-2 border-t-orange-500 overflow-hidden flex flex-col">
                    <div className="h-3.5 bg-orange-500/35" />
                    <div className="flex-1 bg-white dark:bg-slate-800 p-0.5">
                      <div className="w-4 h-1 rounded-full bg-orange-500" />
                    </div>
                  </div>
                </div>
              );
            }
            if (id === 'portrait_tiles') {
              return (
                <div className="w-full h-8 grid grid-cols-3 gap-1">
                  {[0, 1, 2].map(n => (
                    <div
                      key={n}
                      className="rounded-xs bg-gradient-to-b from-indigo-400/45 to-slate-800/85 flex items-end p-0.5"
                    >
                      <div className="w-2 h-2 rounded-full bg-amber-400" />
                    </div>
                  ))}
                </div>
              );
            }
            if (id === 'flip_carousel') {
              return (
                <div className="w-full h-8 flex gap-1 overflow-hidden">
                  <div className="w-6 rounded-xs bg-rose-500/65 shrink-0" />
                  <div className="w-6 rounded-xs bg-sky-500/60 shrink-0" />
                  <div className="w-6 rounded-xs bg-amber-500/60 shrink-0" />
                  <div className="flex-1 rounded-xs bg-slate-300 dark:bg-slate-600" />
                </div>
              );
            }
            // theme_auto
            return (
              <div className="w-full h-8 rounded bg-slate-100 dark:bg-slate-800/90 border border-dashed border-slate-300 dark:border-slate-600 flex items-center justify-center text-[9px] font-bold text-slate-500 dark:text-slate-400">
                AUTO · THEME
              </div>
            );
          };

          return (
            <div className="space-y-3 pb-3 border-b border-slate-200 dark:border-slate-800">
              <div>
                <label className={labelCls}>Item Display Layout</label>
                <div className="grid grid-cols-2 gap-1.5">
                  {MINISTRIES_LIST_LAYOUTS.map(opt => {
                    const active = activeLayout === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => updateData('layout', opt.id)}
                        className={`p-2 rounded-xl border text-left transition space-y-1.5 ${
                          active
                            ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/50 ring-1 ring-indigo-500/30'
                            : 'border-slate-200 dark:border-slate-700 hover:border-slate-300'
                        }`}
                      >
                        {renderMiniLayout(opt.id)}
                        <div>
                          <div className="text-[11px] font-bold leading-tight">{opt.label}</div>
                          <div className="text-[9px] text-slate-500 leading-tight mt-0.5">{opt.description}</div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/40 space-y-2.5">
                {supportsCols && (
                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                      Desktop Columns
                    </label>
                    <div className="grid grid-cols-4 gap-1">
                      {(['auto', '2', '3', '4'] as const).map(col => (
                        <button
                          key={col}
                          type="button"
                          onClick={() => updateData('columns', col)}
                          className={`py-1 rounded-md text-[11px] font-bold border transition ${
                            columns === col
                              ? 'border-indigo-500 bg-indigo-600 text-white'
                              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {col === 'auto' ? 'Auto' : `${col} col`}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {showImages && (isThemeAutoTextOnly || isThemeAutoCircular) && (
                  <div className="p-2.5 rounded-lg border border-indigo-200/80 dark:border-indigo-800/70 bg-indigo-50/60 dark:bg-indigo-950/30 space-y-2">
                    <p className="text-[10px] leading-snug text-slate-600 dark:text-slate-300">
                      {isThemeAutoCircular
                        ? 'Your active theme uses circular photo thumbnails in Theme Default.'
                        : 'Your active theme hides item photos in Theme Default.'}{' '}
                      Switch to a photo layout to customize Photo Shape.
                    </p>
                    <button
                      type="button"
                      onClick={() => updateData('layout', 'cards_grid')}
                      className="px-2.5 py-1 rounded-md bg-indigo-600 hover:bg-indigo-500 text-white text-[10px] font-bold transition"
                    >
                      Switch to Photo Cards
                    </button>
                  </div>
                )}

                {supportsRatio && (
                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                      Photo Shape
                    </label>
                    <div className="grid grid-cols-3 gap-1">
                      {(['16:9', '4:3', '1:1'] as const).map(r => (
                        <button
                          key={r}
                          type="button"
                          onClick={() => updateData('imageRatio', r)}
                          className={`py-1 rounded-md text-[11px] font-bold border transition ${
                            imageRatio === r
                              ? 'border-indigo-500 bg-indigo-600 text-white'
                              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {r === '16:9' ? 'Wide 16:9' : r === '4:3' ? 'Classic 4:3' : 'Square'}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <label className="flex items-center justify-between gap-2 text-xs font-semibold cursor-pointer">
                  <span>Show Item Photos</span>
                  <input
                    type="checkbox"
                    checked={showImages}
                    onChange={e => updateData('showImages', e.target.checked)}
                  />
                </label>

                {showImages && (
                  <WidgetPhotoSizeSlider
                    label="Photo Size (All Items)"
                    value={block.data?.photoSize}
                    min={140}
                    max={440}
                    step={10}
                    defaultDisplay={220}
                    helperText="Resizes every ministry photo in this section at once."
                    onChange={next => updateData('photoSize', next)}
                  />
                )}

                {activeLayout === 'alternating_rows' && showImages && (
                  <label className="flex items-center justify-between gap-2 text-xs font-semibold cursor-pointer">
                    <span>Alternate Left / Right Photos</span>
                    <input
                      type="checkbox"
                      checked={alternateSides}
                      onChange={e => updateData('alternateSides', e.target.checked)}
                    />
                  </label>
                )}

                {activeLayout === 'accent_cards' && (
                  <div className="pt-2 border-t border-slate-200 dark:border-slate-700 space-y-2">
                    <label className="flex items-center justify-between gap-2 text-xs font-semibold cursor-pointer">
                      <span>Show Audience Filter Chips</span>
                      <input
                        type="checkbox"
                        checked={Boolean(block.data?.showFilterChips)}
                        onChange={e => updateData('showFilterChips', e.target.checked)}
                      />
                    </label>
                    {block.data?.showFilterChips && (
                      <input
                        type="text"
                        maxLength={120}
                        value={block.data?.filterPrompt || ''}
                        onChange={e => updateData('filterPrompt', e.target.value)}
                        placeholder="Prompt (e.g. Who are you looking for a place for?)"
                        className={inputCls}
                      />
                    )}
                  </div>
                )}

                {activeLayout === 'portrait_tiles' && (
                  <div className="pt-2 border-t border-slate-200 dark:border-slate-700 space-y-2">
                    <label className="flex items-center justify-between gap-2 text-xs font-semibold cursor-pointer">
                      <span>Show Wide Bottom Banner Tile</span>
                      <input
                        type="checkbox"
                        checked={Boolean(block.data?.showBannerTile)}
                        onChange={e => updateData('showBannerTile', e.target.checked)}
                      />
                    </label>
                    {block.data?.showBannerTile && (
                      <div className="space-y-1.5">
                        <input
                          type="text"
                          maxLength={120}
                          value={block.data?.bannerTitle || ''}
                          onChange={e => updateData('bannerTitle', e.target.value)}
                          placeholder="Banner Title (e.g. All Ministries)"
                          className={inputCls}
                        />
                        <input
                          type="text"
                          maxLength={200}
                          value={block.data?.bannerSubtitle || ''}
                          onChange={e => updateData('bannerSubtitle', e.target.value)}
                          placeholder="Banner Subtitle (e.g. Every age and stage)"
                          className={inputCls}
                        />
                        <input
                          type="text"
                          value={block.data?.bannerHref || ''}
                          onChange={e => updateData('bannerHref', e.target.value)}
                          placeholder="Banner Link (e.g. /ministries)"
                          className={inputCls}
                        />
                        <div className="flex items-center justify-between gap-2 pt-0.5">
                          <button
                            type="button"
                            onClick={() => onOpenMediaPicker('bannerImageUrl')}
                            className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline"
                          >
                            {block.data?.bannerImageUrl ? 'Swap Banner Photo' : 'Add Banner Photo'}
                          </button>
                          {block.data?.bannerImageUrl && (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() =>
                                  setActiveExtraFocus(prev => (prev === 'banner' ? null : 'banner'))
                                }
                                className="px-1.5 py-0.5 rounded text-[10px] font-bold border border-slate-300 dark:border-slate-600"
                              >
                                {activeExtraFocus === 'banner' ? 'Done' : 'Move'}
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  onChange({
                                    ...block,
                                    data: { ...(block.data || {}), bannerImageUrl: '', bannerImageFocus: undefined },
                                  })
                                }
                                className="text-slate-400 hover:text-red-500"
                              >
                                <X size={11} />
                              </button>
                            </div>
                          )}
                        </div>
                        {block.data?.bannerImageUrl && activeExtraFocus === 'banner' && (
                          <ImagePositionEditor
                            imageUrl={block.data.bannerImageUrl}
                            focus={block.data.bannerImageFocus}
                            aspectClass="aspect-[3/1]"
                            compact
                            label="Drag to frame banner photo"
                            onChange={nextFocus => updateData('bannerImageFocus', nextFocus)}
                          />
                        )}
                      </div>
                    )}
                  </div>
                )}

                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Optional Header Link (View All)
                  </label>
                  <input
                    type="text"
                    value={block.data?.viewAllHref || ''}
                    onChange={e => updateData('viewAllHref', e.target.value)}
                    placeholder="Leave blank or e.g. /groups"
                    className={inputCls}
                  />
                </div>
              </div>
            </div>
          );
        })()}

        {block.type === 'staff_grid' && (() => {
          const activeLayout = String(block.data?.layout || 'avatar_cards');
          const columns = String(block.data?.columns || 'auto');
          const imageRatio = String(block.data?.imageRatio || '3:4');
          const showImages = block.data?.showImages !== false;
          const showBio = block.data?.showBio !== false;
          const showEmail = block.data?.showEmail !== false;
          const alternateSides = block.data?.alternateSides !== false;
          const isCircular = activeLayout === 'avatar_cards' || activeLayout === 'centered_circles';
          const supportsCols = activeLayout !== 'editorial_rows';
          const supportsRatio = !isCircular && showImages;

          const renderMiniStaffLayout = (id: string) => {
            if (id === 'portrait_cards') {
              return (
                <div className="w-full h-9 grid grid-cols-3 gap-1">
                  {[0, 1, 2].map(i => (
                    <div key={i} className="rounded bg-slate-200 dark:bg-slate-700 p-0.5 flex flex-col gap-0.5">
                      <div className="flex-1 rounded-sm bg-indigo-500/45" />
                      <div className="h-1 bg-slate-400/70 rounded" />
                    </div>
                  ))}
                </div>
              );
            }
            if (id === 'pastor_spotlight') {
              return (
                <div className="w-full h-9 flex flex-col gap-1">
                  <div className="h-4.5 rounded bg-slate-200 dark:bg-slate-700 p-0.5 grid grid-cols-3 gap-1">
                    <div className="rounded-sm bg-indigo-500/60" />
                    <div className="col-span-2 flex flex-col justify-center gap-0.5">
                      <div className="h-1 bg-slate-500/70 rounded w-3/4" />
                      <div className="h-1 bg-slate-400/50 rounded w-full" />
                    </div>
                  </div>
                  <div className="flex-1 grid grid-cols-3 gap-1">
                    <div className="rounded bg-slate-200 dark:bg-slate-700" />
                    <div className="rounded bg-slate-200 dark:bg-slate-700" />
                    <div className="rounded bg-slate-200 dark:bg-slate-700" />
                  </div>
                </div>
              );
            }
            if (id === 'centered_circles') {
              return (
                <div className="w-full h-9 grid grid-cols-3 gap-1">
                  {[0, 1, 2].map(i => (
                    <div key={i} className="rounded bg-slate-200 dark:bg-slate-700 p-1 flex flex-col items-center justify-center gap-0.5">
                      <div className="w-3.5 h-3.5 rounded-full bg-indigo-500/55" />
                      <div className="h-1 w-4 bg-slate-400/70 rounded" />
                    </div>
                  ))}
                </div>
              );
            }
            if (id === 'magazine_overlay') {
              return (
                <div className="w-full h-9 grid grid-cols-3 gap-1">
                  {[0, 1, 2].map(i => (
                    <div key={i} className="rounded bg-gradient-to-t from-slate-800 via-indigo-500/50 to-indigo-400/35 p-1 flex items-end">
                      <div className="h-1 w-full bg-white/80 rounded" />
                    </div>
                  ))}
                </div>
              );
            }
            if (id === 'editorial_rows') {
              return (
                <div className="w-full h-9 flex flex-col gap-1">
                  <div className="flex-1 grid grid-cols-3 gap-1 items-center">
                    <div className="h-full rounded bg-indigo-500/50" />
                    <div className="col-span-2 space-y-0.5">
                      <div className="h-1 bg-slate-500/65 rounded w-2/3" />
                      <div className="h-1 bg-slate-400/45 rounded w-full" />
                    </div>
                  </div>
                  <div className="flex-1 grid grid-cols-3 gap-1 items-center">
                    <div className="col-span-2 space-y-0.5">
                      <div className="h-1 bg-slate-500/65 rounded w-2/3" />
                      <div className="h-1 bg-slate-400/45 rounded w-full" />
                    </div>
                    <div className="h-full rounded bg-indigo-500/50" />
                  </div>
                </div>
              );
            }
            return (
              <div className="w-full h-9 grid grid-cols-2 gap-1">
                {[0, 1].map(i => (
                  <div key={i} className="rounded bg-slate-200 dark:bg-slate-700 p-1 flex items-center gap-1">
                    <div className="w-3.5 h-3.5 rounded-full bg-indigo-500/55 shrink-0" />
                    <div className="flex-1 space-y-0.5">
                      <div className="h-1 bg-slate-500/70 rounded w-3/4" />
                      <div className="h-1 bg-slate-400/50 rounded w-full" />
                    </div>
                  </div>
                ))}
              </div>
            );
          };

          return (
            <div className="space-y-3 pb-3 border-b border-slate-200 dark:border-slate-800">
              <div>
                <label className={labelCls}>Staff Display Design</label>
                <div className="grid grid-cols-2 gap-1.5">
                  {STAFF_GRID_LAYOUTS.map(opt => {
                    const active = activeLayout === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          const prevCircular =
                            activeLayout === 'avatar_cards' || activeLayout === 'centered_circles';
                          const nextCircular =
                            opt.id === 'avatar_cards' || opt.id === 'centered_circles';
                          // Reset photoSize when crossing between circular avatar px & rectangular portrait px scales
                          if (prevCircular !== nextCircular && block.data?.photoSize) {
                            onChange({
                              ...block,
                              data: { ...(block.data || {}), layout: opt.id, photoSize: undefined },
                            });
                          } else {
                            updateData('layout', opt.id);
                          }
                        }}
                        className={`p-2 rounded-xl border text-left transition space-y-1.5 ${
                          active
                            ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/50 ring-1 ring-indigo-500/30'
                            : 'border-slate-200 dark:border-slate-700 hover:border-slate-300'
                        }`}
                      >
                        {renderMiniStaffLayout(opt.id)}
                        <div>
                          <div className="text-[11px] font-bold leading-tight">{opt.label}</div>
                          <div className="text-[9px] text-slate-500 leading-tight mt-0.5">{opt.description}</div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/40 space-y-2.5">
                {supportsCols && (
                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                      Desktop Columns
                    </label>
                    <div className="grid grid-cols-4 gap-1">
                      {(['auto', '2', '3', '4'] as const).map(col => (
                        <button
                          key={col}
                          type="button"
                          onClick={() => updateData('columns', col)}
                          className={`py-1 rounded-md text-[11px] font-bold border transition ${
                            columns === col
                              ? 'border-indigo-500 bg-indigo-600 text-white'
                              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {col === 'auto' ? 'Auto' : `${col} col`}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {supportsRatio && (
                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                      Portrait Shape
                    </label>
                    <div className="grid grid-cols-3 gap-1">
                      {(['3:4', '1:1', '4:3'] as const).map(r => (
                        <button
                          key={r}
                          type="button"
                          onClick={() => updateData('imageRatio', r)}
                          className={`py-1 rounded-md text-[11px] font-bold border transition ${
                            imageRatio === r
                              ? 'border-indigo-500 bg-indigo-600 text-white'
                              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {r === '3:4' ? 'Portrait 3:4' : r === '1:1' ? 'Square 1:1' : 'Classic 4:3'}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <label className="flex items-center justify-between gap-2 text-xs font-semibold cursor-pointer">
                  <span>Show Photos / Avatars</span>
                  <input
                    type="checkbox"
                    checked={showImages}
                    onChange={e => updateData('showImages', e.target.checked)}
                  />
                </label>

                <label className="flex items-center justify-between gap-2 text-xs font-semibold cursor-pointer">
                  <span>Show Bios</span>
                  <input
                    type="checkbox"
                    checked={showBio}
                    onChange={e => updateData('showBio', e.target.checked)}
                  />
                </label>

                <label className="flex items-center justify-between gap-2 text-xs font-semibold cursor-pointer">
                  <span>Show Email Links</span>
                  <input
                    type="checkbox"
                    checked={showEmail}
                    onChange={e => updateData('showEmail', e.target.checked)}
                  />
                </label>

                {activeLayout === 'editorial_rows' && showImages && (
                  <label className="flex items-center justify-between gap-2 text-xs font-semibold cursor-pointer">
                    <span>Alternate Left / Right Photos</span>
                    <input
                      type="checkbox"
                      checked={alternateSides}
                      onChange={e => updateData('alternateSides', e.target.checked)}
                    />
                  </label>
                )}

                {showImages && (
                  <WidgetPhotoSizeSlider
                    label={isCircular ? 'Headshot Size' : 'Portrait Height'}
                    value={block.data?.photoSize}
                    min={isCircular ? 48 : 160}
                    max={isCircular ? (activeLayout === 'centered_circles' ? 180 : 160) : 420}
                    step={isCircular ? 4 : 10}
                    defaultDisplay={
                      activeLayout === 'centered_circles' ? 112 : isCircular ? 64 : 240
                    }
                    helperText={
                      isCircular
                        ? 'Resizes every staff headshot circle at once.'
                        : 'Resizes every staff portrait frame at once.'
                    }
                    onChange={next => updateData('photoSize', next)}
                  />
                )}
              </div>
            </div>
          );
        })()}

        {/* History Timeline Design Picker & Milestone Editor */}
        {block.type === 'history_timeline' && (() => {
          const activeLayout =
            block.data?.layout === 'alternating_editorial' || block.data?.layout === 'left_rail'
              ? block.data.layout
              : 'center_spine';
          const sortOrder =
            block.data?.sortOrder === 'chronological' || block.data?.sortOrder === 'reverse'
              ? block.data.sortOrder
              : 'manual';
          const showMedia = block.data?.showMedia !== false;
          const showYearNav = block.data?.showYearNav === true;
          const alternateSingleYears = block.data?.alternateSingleYears !== false;
          const allItems: any[] = Array.isArray(block.data?.items) ? block.data.items : [];

          const renderTimelineThumb = (layoutId: string) => {
            if (layoutId === 'alternating_editorial') {
              return (
                <div className="relative h-10 w-full flex flex-col justify-center gap-1 px-1.5">
                  <div className="absolute top-0.5 bottom-0.5 left-1/2 -translate-x-1/2 w-0.5 bg-indigo-400/70" />
                  <div className="grid grid-cols-2 gap-3 items-center relative">
                    <div className="h-3.5 rounded-[2px] bg-slate-200 dark:bg-slate-700 overflow-hidden flex flex-col">
                      <div className="h-1.5 bg-indigo-400/60" />
                    </div>
                    <div />
                    <div className="absolute left-1/2 -translate-x-1/2 w-1.5 h-1.5 rounded-full bg-indigo-500" />
                  </div>
                  <div className="grid grid-cols-2 gap-3 items-center relative">
                    <div />
                    <div className="h-3.5 rounded-[2px] bg-slate-200 dark:bg-slate-700 overflow-hidden flex flex-col">
                      <div className="h-1.5 bg-indigo-400/60" />
                    </div>
                    <div className="absolute left-1/2 -translate-x-1/2 w-1.5 h-1.5 rounded-full bg-indigo-500" />
                  </div>
                </div>
              );
            }
            if (layoutId === 'left_rail') {
              return (
                <div className="relative h-10 w-full flex flex-col justify-center gap-1.5 px-1.5">
                  <div className="absolute top-0.5 bottom-0.5 left-3 w-0.5 bg-indigo-500" />
                  <div className="flex items-center gap-1.5 relative">
                    <div className="w-3.5 h-3.5 rounded-full bg-indigo-500 shrink-0" />
                    <div className="flex-1 h-3.5 rounded-[2px] bg-slate-200 dark:bg-slate-700" />
                  </div>
                  <div className="flex items-center gap-1.5 relative">
                    <div className="w-3.5 h-3.5 rounded-full bg-indigo-500 shrink-0" />
                    <div className="flex-1 h-3.5 rounded-[2px] bg-slate-200 dark:bg-slate-700" />
                  </div>
                </div>
              );
            }
            // center_spine (Classic Year Spine — Lancaster Baptist style)
            return (
              <div className="relative h-10 w-full flex flex-col justify-center gap-1 px-1">
                <div className="absolute top-0 bottom-0 left-1/2 -translate-x-1/2 w-0.5 bg-indigo-500" />
                <div className="relative grid grid-cols-2 gap-4 items-center">
                  <div className="h-4 rounded-[2px] bg-slate-200 dark:bg-slate-700 flex items-center gap-0.5 px-0.5">
                    <div className="w-1.5 h-2 bg-indigo-400/70 rounded-[1px]" />
                    <div className="flex-1 space-y-0.5">
                      <div className="h-1 bg-slate-400/80 rounded" />
                      <div className="h-0.5 bg-slate-300 dark:bg-slate-600 rounded" />
                    </div>
                  </div>
                  <div className="h-4 rounded-[2px] bg-slate-200 dark:bg-slate-700 flex items-center gap-0.5 px-0.5">
                    <div className="w-1.5 h-2 bg-indigo-400/70 rounded-[1px]" />
                    <div className="flex-1 space-y-0.5">
                      <div className="h-1 bg-slate-400/80 rounded" />
                      <div className="h-0.5 bg-slate-300 dark:bg-slate-600 rounded" />
                    </div>
                  </div>
                  <div className="absolute left-1/2 -translate-x-1/2 w-4 h-4 rounded-full bg-indigo-500 border-2 border-white dark:border-slate-900" />
                </div>
              </div>
            );
          };

          const moveTimelineItem = (fromIdx: number, toIdx: number) => {
            if (toIdx < 0 || toIdx >= allItems.length) return;
            const next = [...allItems];
            const [moved] = next.splice(fromIdx, 1);
            next.splice(toIdx, 0, moved);
            updateData('items', next);
            if (activeItemFocusIdx === fromIdx) setActiveItemFocusIdx(toIdx);
          };

          return (
            <div className="space-y-4">
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-3">
                <div className="flex items-center justify-between">
                  <label className={labelCls}>Timeline Design</label>
                  <span className="text-[10px] font-semibold text-slate-400">3 styles</span>
                </div>

                <div className="space-y-1.5">
                  {HISTORY_TIMELINE_LAYOUTS.map(opt => {
                    const selected = activeLayout === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => updateData('layout', opt.id)}
                        className={`w-full text-left p-2 rounded-lg border transition flex items-center gap-2.5 ${
                          selected
                            ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/40 ring-1 ring-indigo-500'
                            : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-600'
                        }`}
                      >
                        <div className="w-20 shrink-0 rounded bg-slate-50 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700/80">
                          {renderTimelineThumb(opt.id)}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-[11px] font-bold text-slate-800 dark:text-slate-100 leading-tight">
                            {opt.label}
                          </div>
                          <div className="text-[9.5px] text-slate-500 dark:text-slate-400 leading-snug mt-0.5">
                            {opt.description}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>

                <div>
                  <label className={labelCls}>Milestone Order</label>
                  <div className="grid grid-cols-3 gap-1 mt-1">
                    {(
                      [
                        { id: 'manual', label: 'Manual' },
                        { id: 'chronological', label: 'Oldest → New' },
                        { id: 'reverse', label: 'Newest → Old' },
                      ] as const
                    ).map(ord => (
                      <button
                        key={ord.id}
                        type="button"
                        onClick={() => updateData('sortOrder', ord.id)}
                        className={`py-1.5 px-1 text-[10px] font-bold rounded-md border transition ${
                          sortOrder === ord.id
                            ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300'
                            : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {ord.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5 pt-1 border-t border-slate-200/80 dark:border-slate-700/80">
                  <label className="flex items-center justify-between gap-2 text-xs text-slate-700 dark:text-slate-200 cursor-pointer">
                    <span>Show Photos &amp; Videos</span>
                    <input
                      type="checkbox"
                      checked={showMedia}
                      onChange={e => updateData('showMedia', e.target.checked)}
                      className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-2 text-xs text-slate-700 dark:text-slate-200 cursor-pointer">
                    <span>Show Year Jump Bar</span>
                    <input
                      type="checkbox"
                      checked={showYearNav}
                      onChange={e => updateData('showYearNav', e.target.checked)}
                      className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                    />
                  </label>
                  {activeLayout === 'center_spine' && (
                    <label className="flex items-center justify-between gap-2 text-xs text-slate-700 dark:text-slate-200 cursor-pointer">
                      <span>Alternate Single-Entry Years</span>
                      <input
                        type="checkbox"
                        checked={alternateSingleYears}
                        onChange={e => updateData('alternateSingleYears', e.target.checked)}
                        className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                      />
                    </label>
                  )}
                </div>

                {showMedia && (
                  <WidgetPhotoSizeSlider
                    label="Photo Height"
                    value={block.data?.photoSize}
                    min={140}
                    max={420}
                    step={10}
                    defaultDisplay={220}
                    helperText="Sets a consistent height for timeline photos (auto uses 3:2)."
                    onChange={next => updateData('photoSize', next)}
                  />
                )}
              </div>

              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <label className={labelCls}>Milestones ({allItems.length})</label>
                  <button
                    type="button"
                    onClick={() => {
                      const lastYear = allItems[allItems.length - 1]?.year || String(new Date().getFullYear());
                      const next = [
                        ...allItems,
                        {
                          id: `tl_${Date.now()}`,
                          year: lastYear,
                          day: '',
                          month: '',
                          title: 'New Milestone',
                          subtitle: '',
                          description: '',
                        },
                      ];
                      updateData('items', next);
                    }}
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-600 hover:underline"
                  >
                    <Plus size={12} /> Add Milestone
                  </button>
                </div>
                <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-relaxed">
                  Tip: Give multiple milestones the same <strong>Year</strong> to group them side-by-side under one circular year badge.
                </p>

                {allItems.map((item: any, idx: number) => (
                  <div
                    key={item.id || idx}
                    className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="px-1.5 py-0.5 rounded bg-indigo-100 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 text-[10px] font-extrabold tabular-nums">
                          {item.year || 'Year'}
                        </span>
                        {(item.day || item.month) && (
                          <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase truncate">
                            {[item.day, item.month].filter(Boolean).join(' ')}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-0.5 shrink-0">
                        {sortOrder === 'manual' && (
                          <>
                            <button
                              type="button"
                              title="Move up"
                              disabled={idx === 0}
                              onClick={() => moveTimelineItem(idx, idx - 1)}
                              className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 disabled:opacity-30"
                            >
                              <ArrowUp size={11} />
                            </button>
                            <button
                              type="button"
                              title="Move down"
                              disabled={idx === allItems.length - 1}
                              onClick={() => moveTimelineItem(idx, idx + 1)}
                              className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 disabled:opacity-30"
                            >
                              <ArrowDown size={11} />
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          title="Delete milestone"
                          onClick={() =>
                            updateData(
                              'items',
                              allItems.filter((_: any, i: number) => i !== idx)
                            )
                          }
                          className="p-1 text-slate-400 hover:text-red-500"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-1.5">
                      <input
                        type="text"
                        value={item.year || ''}
                        onChange={e => {
                          const next = [...allItems];
                          next[idx] = { ...item, year: e.target.value };
                          updateData('items', next);
                        }}
                        placeholder="Year (1989)"
                        className={inputCls}
                      />
                      <input
                        type="text"
                        value={item.day || ''}
                        onChange={e => {
                          const next = [...allItems];
                          next[idx] = { ...item, day: e.target.value };
                          updateData('items', next);
                        }}
                        placeholder="Day (07)"
                        className={inputCls}
                      />
                      <input
                        type="text"
                        value={item.month || ''}
                        onChange={e => {
                          const next = [...allItems];
                          next[idx] = { ...item, month: e.target.value };
                          updateData('items', next);
                        }}
                        placeholder="Mon (MAY)"
                        className={inputCls}
                      />
                    </div>

                    <input
                      type="text"
                      value={item.title || ''}
                      onChange={e => {
                        const next = [...allItems];
                        next[idx] = { ...item, title: e.target.value };
                        updateData('items', next);
                      }}
                      placeholder="Milestone title"
                      className={inputCls}
                    />

                    <input
                      type="text"
                      value={item.subtitle || ''}
                      onChange={e => {
                        const next = [...allItems];
                        next[idx] = { ...item, subtitle: e.target.value };
                        updateData('items', next);
                      }}
                      placeholder="Subtitle (optional)"
                      className={inputCls}
                    />

                    <textarea
                      rows={3}
                      value={item.description || ''}
                      onChange={e => {
                        const next = [...allItems];
                        next[idx] = { ...item, description: e.target.value };
                        updateData('items', next);
                      }}
                      placeholder="Tell the story of this milestone..."
                      className={inputCls}
                    />

                    <div className="pt-1.5 border-t border-slate-200 dark:border-slate-700/80 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          {item.imageUrl ? (
                            <img
                              src={item.imageUrl}
                              alt=""
                              className="w-9 h-7 rounded object-cover shrink-0 border border-slate-200 dark:border-slate-700"
                              style={{
                                objectPosition: item.imageFocus
                                  ? `${normalizeImageFocus(item.imageFocus).x}% ${normalizeImageFocus(item.imageFocus).y}%`
                                  : '50% 50%',
                              }}
                            />
                          ) : (
                            <span className="w-9 h-7 rounded bg-slate-100 dark:bg-slate-800 border border-dashed border-slate-300 dark:border-slate-600 flex items-center justify-center text-slate-400 shrink-0">
                              <ImageIcon size={12} />
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => onOpenMediaPicker(`items.${idx}.imageUrl`)}
                            className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline truncate"
                          >
                            {item.imageUrl ? 'Swap Photo' : 'Add Photo'}
                          </button>
                        </div>
                        {item.imageUrl && (
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => setActiveItemFocusIdx(prev => (prev === idx ? null : idx))}
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border transition ${
                                activeItemFocusIdx === idx || isCustomImageFocus(item.imageFocus)
                                  ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-slate-300'
                              }`}
                            >
                              <Move size={10} /> {activeItemFocusIdx === idx ? 'Done' : 'Move'}
                            </button>
                            <button
                              type="button"
                              title="Remove photo"
                              onClick={() => {
                                const next = [...allItems];
                                next[idx] = { ...item, imageUrl: '', imageFocus: undefined };
                                updateData('items', next);
                                if (activeItemFocusIdx === idx) setActiveItemFocusIdx(null);
                              }}
                              className="p-1 text-slate-400 hover:text-red-500"
                            >
                              <X size={11} />
                            </button>
                          </div>
                        )}
                      </div>

                      {item.imageUrl && activeItemFocusIdx === idx && (
                        <ImagePositionEditor
                          imageUrl={item.imageUrl}
                          focus={item.imageFocus}
                          aspectClass="aspect-[3/2]"
                          compact
                          label="Drag to frame photo"
                          onChange={nextFocus => {
                            const next = [...allItems];
                            next[idx] = { ...item, imageFocus: nextFocus };
                            updateData('items', next);
                          }}
                        />
                      )}

                      <div className="flex items-center gap-1.5">
                        <Video size={12} className="text-slate-400 shrink-0" />
                        <input
                          type="url"
                          value={item.videoUrl || ''}
                          onChange={e => {
                            const next = [...allItems];
                            next[idx] = { ...item, videoUrl: e.target.value };
                            updateData('items', next);
                          }}
                          placeholder="YouTube video URL (optional)"
                          className={inputCls}
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-1.5">
                        <input
                          type="text"
                          value={item.ctaLabel || ''}
                          onChange={e => {
                            const next = [...allItems];
                            next[idx] = { ...item, ctaLabel: e.target.value };
                            updateData('items', next);
                          }}
                          placeholder="Link text (optional)"
                          className={inputCls}
                        />
                        <input
                          type="text"
                          value={item.ctaHref || ''}
                          onChange={e => {
                            const next = [...allItems];
                            next[idx] = { ...item, ctaHref: e.target.value };
                            updateData('items', next);
                          }}
                          placeholder="Link (/about or https://...)"
                          className={inputCls}
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          );
        })()}

        {/* Social Media & Follow Us Design Picker & Channel Controls */}
        {block.type === 'social_links' && (() => {
          const activeLayout =
            block.data?.layout === 'pill_bar' ||
            block.data?.layout === 'icon_circles' ||
            block.data?.layout === 'split_spotlight' ||
            block.data?.layout === 'brand_tiles' ||
            block.data?.layout === 'compact_banner'
              ? block.data.layout
              : 'icon_cards';
          const colsPref =
            block.data?.columns === '2' || block.data?.columns === '3' || block.data?.columns === '4'
              ? block.data.columns
              : 'auto';
          const align =
            block.data?.align === 'left' || block.data?.align === 'right' ? block.data.align : 'center';
          const size =
            block.data?.size === 'sm' || block.data?.size === 'lg' ? block.data.size : 'md';
          const useChurchInfo = block.data?.useChurchInfo !== false;
          const useBrandColors = block.data?.useBrandColors !== false;
          const showLabels = block.data?.showLabels !== false;
          const showHandles = block.data?.showHandles !== false;
          const hiddenPlatforms: string[] = Array.isArray(block.data?.hiddenPlatforms)
            ? block.data.hiddenPlatforms
            : [];
          const customItems: any[] = Array.isArray(block.data?.customItems) ? block.data.customItems : [];
          const infoSocialLinks = resolveChurchSocialLinks(churchInfo);

          const isGridLayout = activeLayout === 'icon_cards' || activeLayout === 'brand_tiles';
          const supportsAlign =
            activeLayout === 'icon_cards' ||
            activeLayout === 'pill_bar' ||
            activeLayout === 'icon_circles' ||
            activeLayout === 'brand_tiles';
          const supportsSize =
            activeLayout === 'icon_cards' ||
            activeLayout === 'pill_bar' ||
            activeLayout === 'icon_circles' ||
            activeLayout === 'brand_tiles';

          const renderSocialThumb = (layoutId: string) => {
            if (layoutId === 'pill_bar') {
              return (
                <div className="flex items-center justify-center gap-1 h-8 px-1">
                  <div className="h-3 w-7 rounded-full bg-slate-200 dark:bg-slate-700 flex items-center px-0.5 gap-0.5">
                    <div className="w-2 h-2 rounded-full bg-blue-500" />
                    <div className="h-1 flex-1 bg-slate-400 rounded" />
                  </div>
                  <div className="h-3 w-7 rounded-full bg-slate-200 dark:bg-slate-700 flex items-center px-0.5 gap-0.5">
                    <div className="w-2 h-2 rounded-full bg-pink-500" />
                    <div className="h-1 flex-1 bg-slate-400 rounded" />
                  </div>
                  <div className="h-3 w-7 rounded-full bg-slate-200 dark:bg-slate-700 flex items-center px-0.5 gap-0.5">
                    <div className="w-2 h-2 rounded-full bg-red-500" />
                    <div className="h-1 flex-1 bg-slate-400 rounded" />
                  </div>
                </div>
              );
            }
            if (layoutId === 'icon_circles') {
              return (
                <div className="flex items-center justify-center gap-1.5 h-8 px-1">
                  <div className="w-4 h-4 rounded-full bg-blue-500/80" />
                  <div className="w-4 h-4 rounded-full bg-pink-500/80" />
                  <div className="w-4 h-4 rounded-full bg-red-500/80" />
                  <div className="w-4 h-4 rounded-full bg-violet-500/80" />
                </div>
              );
            }
            if (layoutId === 'split_spotlight') {
              return (
                <div className="grid grid-cols-12 gap-1 h-8 items-center px-1">
                  <div className="col-span-5 space-y-1">
                    <div className="h-1.5 w-full bg-slate-400 rounded" />
                    <div className="h-1 w-3/4 bg-slate-300 dark:bg-slate-600 rounded" />
                  </div>
                  <div className="col-span-7 grid grid-cols-2 gap-1">
                    <div className="h-3 rounded bg-slate-200 dark:bg-slate-700" />
                    <div className="h-3 rounded bg-slate-200 dark:bg-slate-700" />
                    <div className="h-3 rounded bg-slate-200 dark:bg-slate-700" />
                    <div className="h-3 rounded bg-slate-200 dark:bg-slate-700" />
                  </div>
                </div>
              );
            }
            if (layoutId === 'brand_tiles') {
              return (
                <div className="grid grid-cols-3 gap-1 h-8 items-center px-1">
                  <div className="h-6 rounded bg-blue-500/85" />
                  <div className="h-6 rounded bg-pink-500/85" />
                  <div className="h-6 rounded bg-red-500/85" />
                </div>
              );
            }
            if (layoutId === 'compact_banner') {
              return (
                <div className="h-8 px-1 flex items-center">
                  <div className="w-full h-6 rounded bg-indigo-600/85 px-1.5 flex items-center justify-between">
                    <div className="h-1.5 w-8 bg-white/80 rounded" />
                    <div className="flex gap-0.5">
                      <div className="w-2.5 h-2.5 rounded-full bg-white/40" />
                      <div className="w-2.5 h-2.5 rounded-full bg-white/40" />
                      <div className="w-2.5 h-2.5 rounded-full bg-white/40" />
                    </div>
                  </div>
                </div>
              );
            }
            // icon_cards
            return (
              <div className="grid grid-cols-2 gap-1 h-8 items-center px-1">
                <div className="h-6 rounded bg-slate-200 dark:bg-slate-700 flex items-center gap-1 px-1">
                  <div className="w-3 h-3 rounded bg-blue-500/80 shrink-0" />
                  <div className="h-1 flex-1 bg-slate-400 rounded" />
                </div>
                <div className="h-6 rounded bg-slate-200 dark:bg-slate-700 flex items-center gap-1 px-1">
                  <div className="w-3 h-3 rounded bg-pink-500/80 shrink-0" />
                  <div className="h-1 flex-1 bg-slate-400 rounded" />
                </div>
              </div>
            );
          };

          const togglePlatformHidden = (key: string) => {
            const exists = hiddenPlatforms.includes(key);
            const next = exists
              ? hiddenPlatforms.filter(k => k !== key)
              : [...hiddenPlatforms, key];
            updateData('hiddenPlatforms', next);
          };

          return (
            <div className="space-y-4">
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-3">
                <div className="flex items-center justify-between">
                  <label className={labelCls}>Social Layout</label>
                  <span className="text-[10px] font-semibold text-slate-400">6 designs</span>
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  {SOCIAL_LINKS_LAYOUTS.map(opt => {
                    const selected = activeLayout === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => updateData('layout', opt.id)}
                        className={`text-left p-2 rounded-lg border transition flex flex-col gap-1.5 ${
                          selected
                            ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/40 ring-1 ring-indigo-500'
                            : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-600'
                        }`}
                      >
                        <div className="w-full rounded bg-slate-50 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700/80">
                          {renderSocialThumb(opt.id)}
                        </div>
                        <div>
                          <div className="text-[11px] font-bold text-slate-800 dark:text-slate-100 leading-tight">
                            {opt.label}
                          </div>
                          <div className="text-[9.5px] text-slate-500 dark:text-slate-400 leading-snug mt-0.5">
                            {opt.description}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {isGridLayout && (
                  <div>
                    <label className={labelCls}>Desktop Columns</label>
                    <div className="grid grid-cols-4 gap-1 mt-1">
                      {(['auto', '2', '3', '4'] as const).map(c => (
                        <button
                          key={c}
                          type="button"
                          onClick={() => updateData('columns', c)}
                          className={`py-1 text-[11px] font-bold rounded-md border transition ${
                            colsPref === c
                              ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300'
                              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {c === 'auto' ? 'Auto' : `${c} Col`}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {supportsAlign && (
                  <div>
                    <label className={labelCls}>Alignment</label>
                    <div className="grid grid-cols-3 gap-1 mt-1">
                      {(['left', 'center', 'right'] as const).map(a => (
                        <button
                          key={a}
                          type="button"
                          onClick={() => updateData('align', a)}
                          className={`py-1 text-[11px] font-bold capitalize rounded-md border transition ${
                            align === a
                              ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300'
                              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {a}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {supportsSize && (
                  <div>
                    <label className={labelCls}>Icon &amp; Button Size</label>
                    <div className="grid grid-cols-3 gap-1 mt-1">
                      {(
                        [
                          { id: 'sm', label: 'Compact' },
                          { id: 'md', label: 'Medium' },
                          { id: 'lg', label: 'Large' },
                        ] as const
                      ).map(sz => (
                        <button
                          key={sz.id}
                          type="button"
                          onClick={() => updateData('size', sz.id)}
                          className={`py-1 text-[11px] font-bold rounded-md border transition ${
                            size === sz.id
                              ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300'
                              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {sz.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="space-y-1.5 pt-1 border-t border-slate-200/80 dark:border-slate-700/80">
                  <label className="flex items-center justify-between gap-2 text-xs text-slate-700 dark:text-slate-200 cursor-pointer">
                    <span>Use Platform Brand Colors</span>
                    <input
                      type="checkbox"
                      checked={useBrandColors}
                      onChange={e => updateData('useBrandColors', e.target.checked)}
                      className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-2 text-xs text-slate-700 dark:text-slate-200 cursor-pointer">
                    <span>Show Platform Names</span>
                    <input
                      type="checkbox"
                      checked={showLabels}
                      onChange={e => updateData('showLabels', e.target.checked)}
                      className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                    />
                  </label>
                  {activeLayout !== 'icon_circles' && activeLayout !== 'compact_banner' && (
                    <label className="flex items-center justify-between gap-2 text-xs text-slate-700 dark:text-slate-200 cursor-pointer">
                      <span>Show Handles / Captions</span>
                      <input
                        type="checkbox"
                        checked={showHandles}
                        onChange={e => updateData('showHandles', e.target.checked)}
                        className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                      />
                    </label>
                  )}
                </div>
              </div>

              {/* Synced Church Info Links */}
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2.5">
                <label className="flex items-center justify-between gap-2 text-xs font-bold text-slate-800 dark:text-slate-100 cursor-pointer">
                  <span>Sync Links from Info Tab</span>
                  <input
                    type="checkbox"
                    checked={useChurchInfo}
                    onChange={e => updateData('useChurchInfo', e.target.checked)}
                    className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                  />
                </label>

                {useChurchInfo && (
                  infoSocialLinks.length === 0 ? (
                    <p className="text-[10.5px] text-slate-500 dark:text-slate-400 leading-relaxed">
                      No social URLs saved yet. Add them in the left <strong>Info → Social Media Links</strong> panel to automatically populate this widget and your site footer.
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      <p className="text-[10px] text-slate-500 dark:text-slate-400">
                        Choose which Info channels appear in this block:
                      </p>
                      {infoSocialLinks.map(item => {
                        const visible = !hiddenPlatforms.includes(item.platform);
                        return (
                          <label
                            key={item.id}
                            className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 cursor-pointer"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className="w-5 h-5 rounded-full inline-flex items-center justify-center text-white shrink-0"
                                style={{ background: item.brandGradient }}
                              >
                                <SocialBrandIcon platform={item.platform} size={11} />
                              </span>
                              <div className="min-w-0">
                                <div className="text-[11px] font-bold text-slate-800 dark:text-slate-100 truncate">
                                  {item.label}
                                </div>
                                {item.handle && (
                                  <div className="text-[9.5px] text-slate-400 truncate">
                                    {item.handle}
                                  </div>
                                )}
                              </div>
                            </div>
                            <input
                              type="checkbox"
                              checked={visible}
                              onChange={() => togglePlatformHidden(item.platform)}
                              className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                            />
                          </label>
                        );
                      })}
                    </div>
                  )
                )}
              </div>

              {/* Optional Custom / Additional Social Links */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className={labelCls}>Custom Links ({customItems.length})</label>
                  <button
                    type="button"
                    onClick={() =>
                      updateData('customItems', [
                        ...customItems,
                        {
                          id: `soc_${Date.now()}`,
                          platform: 'instagram',
                          label: 'Youth Instagram',
                          url: '',
                          handle: '',
                        },
                      ])
                    }
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-600 hover:underline"
                  >
                    <Plus size={12} /> Add Custom Link
                  </button>
                </div>
                {customItems.map((it: any, idx: number) => (
                  <div
                    key={it.id || idx}
                    className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-1.5"
                  >
                    <div className="flex items-center gap-1.5">
                      <select
                        value={it.platform || 'website'}
                        onChange={e => {
                          const next = [...customItems];
                          next[idx] = { ...it, platform: e.target.value };
                          updateData('customItems', next);
                        }}
                        className="px-2 py-1 text-[11px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                      >
                        {SOCIAL_PLATFORM_CATALOG.map(p => (
                          <option key={p.key} value={p.key}>
                            {p.label}
                          </option>
                        ))}
                        <option value="website">Custom / Website</option>
                      </select>
                      <input
                        type="text"
                        value={it.label || ''}
                        onChange={e => {
                          const next = [...customItems];
                          next[idx] = { ...it, label: e.target.value };
                          updateData('customItems', next);
                        }}
                        placeholder="Label"
                        className={inputCls}
                      />
                      <button
                        type="button"
                        onClick={() =>
                          updateData(
                            'customItems',
                            customItems.filter((_: any, i: number) => i !== idx)
                          )
                        }
                        className="p-1 text-slate-400 hover:text-red-500"
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                    <input
                      type="url"
                      value={it.url || ''}
                      onChange={e => {
                        const next = [...customItems];
                        next[idx] = { ...it, url: e.target.value };
                        updateData('customItems', next);
                      }}
                      placeholder="https://..."
                      className={inputCls}
                    />
                    <input
                      type="text"
                      value={it.handle || ''}
                      onChange={e => {
                        const next = [...customItems];
                        next[idx] = { ...it, handle: e.target.value };
                        updateData('customItems', next);
                      }}
                      placeholder="Handle or caption (optional, e.g. @yourchurch)"
                      className={inputCls}
                    />
                  </div>
                ))}
              </div>
            </div>
          );
        })()}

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
                    items.push({ id: `min_${Date.now()}`, name: 'New Item', ageGroup: '', schedule: '', description: '' });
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
            {(block.data?.items || []).map((item: any, idx: number) => {
              const allItems: any[] = block.data?.items || [];
              const isSpotlightLead =
                (block.type === 'ministries_grid' && block.data?.layout === 'spotlight_grid' && idx === 0) ||
                (block.type === 'staff_grid' && block.data?.layout === 'pastor_spotlight' && idx === 0);
              const isCircularStaffThumb =
                block.type === 'staff_grid' &&
                (!block.data?.layout ||
                  block.data.layout === 'avatar_cards' ||
                  block.data.layout === 'centered_circles');
              const moveItem = (dir: -1 | 1) => {
                const target = idx + dir;
                if (target < 0 || target >= allItems.length) return;
                const next = [...allItems];
                const [moved] = next.splice(idx, 1);
                next.splice(target, 0, moved);
                updateData('items', next);
                if (activeItemFocusIdx === idx) setActiveItemFocusIdx(target);
              };
              return (
              <div key={item.id || idx} className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 space-y-1.5">
                {isSpotlightLead && (
                  <div className="text-[9px] font-extrabold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                    {block.type === 'staff_grid' ? '★ Featured Lead Spotlight' : '★ Featured Spotlight Item'}
                  </div>
                )}
                <div className="flex items-center justify-between gap-1">
                  <input
                    type="text"
                    value={item.name ?? item.title ?? ''}
                    onChange={e => {
                      const next = [...allItems];
                      next[idx] = {
                        ...item,
                        ...(block.type === 'beliefs_accordion' ? { title: e.target.value } : { name: e.target.value }),
                      };
                      updateData('items', next);
                    }}
                    className={`${inputCls} font-semibold`}
                  />
                  {allItems.length > 1 && (
                    <div className="flex items-center shrink-0">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveItem(-1)}
                        title="Move up"
                        className="p-1 text-slate-400 hover:text-indigo-500 disabled:opacity-30"
                      >
                        <ArrowUp size={12} />
                      </button>
                      <button
                        type="button"
                        disabled={idx === allItems.length - 1}
                        onClick={() => moveItem(1)}
                        title="Move down"
                        className="p-1 text-slate-400 hover:text-indigo-500 disabled:opacity-30"
                      >
                        <ArrowDown size={12} />
                      </button>
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      updateData(
                        'items',
                        allItems.filter((_: any, i: number) => i !== idx)
                      )
                    }
                    className="p-1 text-slate-400 hover:text-red-500"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
                {block.type === 'staff_grid' && (
                  <div className="grid grid-cols-2 gap-1.5">
                    <input
                      type="text"
                      value={item.role || ''}
                      onChange={e => {
                        const next = [...allItems];
                        next[idx] = { ...item, role: e.target.value };
                        updateData('items', next);
                      }}
                      placeholder="Role / Title"
                      className={inputCls}
                    />
                    <input
                      type="email"
                      value={item.email || ''}
                      onChange={e => {
                        const next = [...allItems];
                        next[idx] = { ...item, email: e.target.value };
                        updateData('items', next);
                      }}
                      placeholder="Email (optional)"
                      className={inputCls}
                    />
                  </div>
                )}
                {block.type === 'ministries_grid' && (
                  <div className="grid grid-cols-2 gap-1.5">
                    <input
                      type="text"
                      value={item.ageGroup || ''}
                      onChange={e => {
                        const next = [...allItems];
                        next[idx] = { ...item, ageGroup: e.target.value };
                        updateData('items', next);
                      }}
                      placeholder="Badge / Group (optional)"
                      className={inputCls}
                    />
                    <input
                      type="text"
                      value={item.schedule || ''}
                      onChange={e => {
                        const next = [...allItems];
                        next[idx] = { ...item, schedule: e.target.value };
                        updateData('items', next);
                      }}
                      placeholder="Schedule / Area (optional)"
                      className={inputCls}
                    />
                  </div>
                )}
                <textarea
                  rows={2}
                  value={item.description ?? item.body ?? item.bio ?? ''}
                  onChange={e => {
                    const next = [...allItems];
                    const key = block.type === 'beliefs_accordion' ? 'body' : block.type === 'staff_grid' ? 'bio' : 'description';
                    next[idx] = { ...item, [key]: e.target.value };
                    updateData('items', next);
                  }}
                  placeholder="Description..."
                  className={inputCls}
                />
                {block.type === 'ministries_grid' && (
                  <>
                    <div className="grid grid-cols-2 gap-1.5">
                      <input
                        type="text"
                        value={item.ctaLabel || ''}
                        onChange={e => {
                          const next = [...allItems];
                          next[idx] = { ...item, ctaLabel: e.target.value };
                          updateData('items', next);
                        }}
                        placeholder="Button label (optional)"
                        className={inputCls}
                      />
                      <input
                        type="text"
                        value={item.ctaHref || ''}
                        onChange={e => {
                          const next = [...allItems];
                          next[idx] = { ...item, ctaHref: e.target.value };
                          updateData('items', next);
                        }}
                        placeholder="Link (/contact or https://...)"
                        className={inputCls}
                      />
                    </div>
                    {(block.data?.layout === 'accent_cards' ||
                      block.data?.layout === 'portrait_tiles' ||
                      block.data?.layout === 'flip_carousel') && (
                      <div className="grid grid-cols-[1fr_1fr_auto] gap-1.5 items-center pt-1">
                        <input
                          type="text"
                          maxLength={40}
                          value={item.category || ''}
                          onChange={e => {
                            const next = [...allItems];
                            next[idx] = { ...item, category: e.target.value };
                            updateData('items', next);
                          }}
                          placeholder="Filter tag (e.g. Kids)"
                          className={inputCls}
                        />
                        <select
                          value={item.icon || ''}
                          onChange={e => {
                            const next = [...allItems];
                            next[idx] = { ...item, icon: e.target.value || undefined };
                            updateData('items', next);
                          }}
                          aria-label={`Ministry ${idx + 1} badge icon`}
                          className={inputCls}
                        >
                          <option value="">No Icon</option>
                          {SITE_BADGE_ICONS.map(ic => (
                            <option key={ic.key} value={ic.key}>
                              {ic.label}
                            </option>
                          ))}
                        </select>
                        <div className="flex items-center gap-0.5">
                          <input
                            type="color"
                            aria-label={`Ministry ${idx + 1} accent color`}
                            value={
                              item.accentColor ||
                              DEFAULT_MINISTRY_ACCENT_PALETTE[idx % DEFAULT_MINISTRY_ACCENT_PALETTE.length]
                            }
                            onChange={e => {
                              const next = [...allItems];
                              next[idx] = { ...item, accentColor: e.target.value.toUpperCase() };
                              updateData('items', next);
                            }}
                            className="w-7 h-7 rounded-md border border-slate-300 dark:border-slate-700 cursor-pointer bg-transparent p-0.5"
                          />
                          {item.accentColor && (
                            <button
                              type="button"
                              onClick={() => {
                                const next = [...allItems];
                                next[idx] = { ...item, accentColor: undefined };
                                updateData('items', next);
                              }}
                              title="Reset to auto accent color"
                              className="p-0.5 text-slate-400 hover:text-indigo-600"
                            >
                              <X size={10} />
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </>
                )}
                {(block.type === 'ministries_grid' || block.type === 'staff_grid') && (
                  <div className="pt-1.5 border-t border-slate-200 dark:border-slate-700/80 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        {item.imageUrl ? (
                          <img
                            src={item.imageUrl}
                            alt=""
                            className={`w-8 h-8 object-cover shrink-0 border border-slate-200 dark:border-slate-700 ${
                              isCircularStaffThumb ? 'rounded-full' : 'rounded-md'
                            }`}
                            style={{
                              objectPosition: item.imageFocus
                                ? `${normalizeImageFocus(item.imageFocus).x}% ${normalizeImageFocus(item.imageFocus).y}%`
                                : '50% 50%',
                            }}
                          />
                        ) : (
                          <span className="w-8 h-8 rounded-md bg-slate-100 dark:bg-slate-800 border border-dashed border-slate-300 dark:border-slate-600 flex items-center justify-center text-slate-400 shrink-0">
                            <ImageIcon size={12} />
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => onOpenMediaPicker(`items.${idx}.imageUrl`)}
                          className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline truncate"
                        >
                          {item.imageUrl ? 'Swap Photo' : 'Add Photo'}
                        </button>
                      </div>
                      {item.imageUrl && (
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              setActiveItemFocusIdx(prev => (prev === idx ? null : idx))
                            }
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border transition ${
                              activeItemFocusIdx === idx || isCustomImageFocus(item.imageFocus)
                                ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                                : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-slate-300'
                            }`}
                          >
                            <Move size={10} /> {activeItemFocusIdx === idx ? 'Done' : 'Move'}
                          </button>
                          <button
                            type="button"
                            title="Remove photo"
                            onClick={() => {
                              const next = [...allItems];
                              next[idx] = { ...item, imageUrl: '', imageFocus: undefined };
                              updateData('items', next);
                              if (activeItemFocusIdx === idx) setActiveItemFocusIdx(null);
                            }}
                            className="p-1 text-slate-400 hover:text-red-500"
                          >
                            <X size={11} />
                          </button>
                        </div>
                      )}
                    </div>
                    {item.imageUrl && activeItemFocusIdx === idx && (
                      <ImagePositionEditor
                        imageUrl={item.imageUrl}
                        focus={item.imageFocus}
                        aspectClass={
                          block.type === 'staff_grid' && !isCircularStaffThumb
                            ? block.data?.imageRatio === '1:1'
                              ? 'aspect-square'
                              : block.data?.imageRatio === '4:3'
                              ? 'aspect-[4/3]'
                              : 'aspect-[3/4]'
                            : 'aspect-[4/3]'
                        }
                        circular={isCircularStaffThumb}
                        compact
                        label="Drag to frame photo"
                        onChange={nextFocus => {
                          const next = [...allItems];
                          next[idx] = { ...item, imageFocus: nextFocus };
                          updateData('items', next);
                        }}
                      />
                    )}
                  </div>
                )}
              </div>
              );
            })}
          </div>
        )}
      </div>
    </aside>
  );
};
