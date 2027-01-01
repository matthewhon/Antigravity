/**
 * Full-Featured WYSIWYG Church Website Studio:
 * - AI Website Scanner onboarding & re-scan
 * - Click-to-edit inline text & click-to-swap images (File Manager + direct upload)
 * - @dnd-kit drag-and-drop section reordering + hover toolbar
 * - Native Barnabas Website Tool Blocks palette (Events, Groups, Forms, Sermons, Pledges, Newsletter, Galleries)
 * - 5 lossless switchable themes + brand tokens + Floating Welcome Mat config
 * - Undo/Redo stack, Desktop/Tablet/Mobile viewport preview, Shareable Preview Link, Immutable Publish & Domains
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  DragEndEvent,
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  Sparkles,
  Layers,
  FileText,
  Palette,
  Building2,
  Globe,
  Monitor,
  Tablet,
  Smartphone,
  Undo2,
  Redo2,
  ExternalLink,
  Rocket,
  Save,
  Loader2,
  Plus,
  GripVertical,
  Copy,
  Trash2,
  ChevronUp,
  ChevronDown,
  ChevronRight,
  CheckCircle2,
  Upload,
  X,
  RefreshCw,
  SlidersHorizontal,
  Eye,
  EyeOff,
  ListVideo,
  Youtube,
  Megaphone,
  Code2,
  Search,
  Menu,
  CalendarDays,
  PlayCircle,
  BookOpen,
  ClipboardCheck,
  ClipboardList,
  Heart,
  Image,
  Wand2,
  MapPin,
  Phone,
  Pencil,
  Clock,
  Bookmark,
  BookmarkPlus,
  ArrowRightLeft,
  Check,
} from 'lucide-react';
import { collection, doc, getDocs, query, setDoc, where } from 'firebase/firestore';
import { getDownloadURL, ref as storageRef, uploadBytesResumable } from 'firebase/storage';
import { auth, db, storage } from '../../services/firebase';
import { getAuthJsonHeaders } from '../../services/authHeaders';
import { MAX_SITE_CUSTOM_CODE_LENGTH, resolveHeaderTopBarText } from '../../shared/siteValidation';
import {
  getBlockBackgroundConfig,
  getBlockSectionContrastVars,
  getSectionVerticalRailLabel,
  isAnnouncementBarActive,
  resolveChurchSocialLinks,
  resolveFooterSocialConfig,
  SOCIAL_PLATFORM_CATALOG,
} from '../../shared/siteToolHelpers';
import { FooterSocialLinksRow, SocialBrandIcon } from './SocialBrandIcons';
import { BlockBackgroundLayers } from './BlockBackgroundLayers';
import {
  hasHomeInNavigation,
  isPageInNavigation,
  setHomeInNavigation,
  setPageInNavigation,
} from '../../shared/siteNavigation';
import type { PageSettingsUpdateInput, PageSettingsUpdateSummary } from '../../shared/sitePageSettings';
import {
  getBlockContentSummary,
  instantiateSavedSectionForPage,
  MAX_SAVED_SECTION_NAME_LENGTH,
} from '../../shared/siteSections';
import { SiteDraftSaveQueue } from '../../shared/siteDraftSaveQueue';
import {
  BARNABAS_TOOL_GROUPS,
  type BarnabasToolGroupId,
  getSiteTheme,
  getSiteThemeCssVars,
  getThemeGoogleFontsUrl,
  hasCustomSiteColors,
  resolveSiteThemeColors,
  resolveSiteThemeId,
  SITE_BLOCK_CATALOG,
  SITE_COLOR_PRESETS,
  SITE_THEME_LIST,
} from '../../constants/siteThemes';
import type {
  ChurchSiteConfig,
  FooterSocialPlacement,
  FooterSocialStyle,
  SiteBlock,
  SiteColorOverrides,
  SiteFooterColumn,
  SiteFooterSocialConfig,
  SiteHeaderTopBar,
  SiteImageFocus,
  SiteNavItem,
  SitePage,
  SiteSavedSection,
  SiteSermon,
  SiteServiceTime,
  SiteSocialLinks,
  SiteThemeId,
  SiteYoutubePlaylist,
  SiteYoutubeSettings,
} from '../../types/siteBuilder';
import { SiteBlockRenderer } from './SiteBlockRenderer';
import { SiteHeader } from './SiteHeader';
import { SiteMenuManager } from './SiteMenuManager';
import { SiteScannerOnboarding } from './SiteScannerOnboarding';
import { AiPageBuilderModal } from './AiPageBuilderModal';
import { AiWebsiteReviewerModal } from './AiWebsiteReviewerModal';
import { PageSettingsModal } from './PageSettingsModal';
import { SaveSectionModal, type SaveSectionFormValues } from './SaveSectionModal';
import { TransferSectionModal, type TransferSectionPayload } from './TransferSectionModal';
import { SiteDomainsPanel } from './SiteDomainsPanel';
import { BlockInspectorPanel, type StudioToolsInventory } from './BlockInspectorPanel';

interface SiteBuilderViewProps {
  churchId: string;
  churchName?: string;
}

type LeftRailTab = 'sections' | 'pages' | 'menu' | 'design' | 'info' | 'domains';

const TOOL_GROUP_ICONS: Record<BarnabasToolGroupId, React.ComponentType<{ size?: number; className?: string }>> = {
  events_groups: CalendarDays,
  media_sermons: PlayCircle,
  sunday_care: BookOpen,
  forms_connect: ClipboardList,
  giving: Heart,
  photos_embeds: Image,
};

const BLOCK_TYPE_LABELS: Record<string, string> = Object.fromEntries(
  SITE_BLOCK_CATALOG.map(item => [item.type, item.label])
);

const getBlockTypeLabel = (type: string): string =>
  BLOCK_TYPE_LABELS[type] || type.replace(/^tool_/, '').replace(/_/g, ' ');

interface SortableBlockWrapperProps {
  block: SiteBlock;
  selected: boolean;
  index: number;
  total: number;
  fullBleedHero?: boolean;
  overlayHeaderOffset?: boolean;
  darkSermonBand?: boolean;
  verticalSectionRails?: boolean;
  onSelect: () => void;
  onMove: (delta: -1 | 1) => void;
  onDuplicate: () => void;
  onSaveSection: () => void;
  onTransferSection: () => void;
  onDelete: () => void;
  children: React.ReactNode;
}

const SortableBlockWrapper: React.FC<SortableBlockWrapperProps> = ({
  block,
  selected,
  index,
  total,
  fullBleedHero = false,
  overlayHeaderOffset = false,
  darkSermonBand = false,
  verticalSectionRails = false,
  onSelect,
  onMove,
  onDuplicate,
  onSaveSection,
  onTransferSection,
  onDelete,
  children,
}) => {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: block.id,
  });

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.55 : block.visible === false ? 0.4 : 1,
  };

  const isHero = block.type === 'hero';
  const heroFullBleed = isHero && fullBleedHero;
  const isFullWidthEmbed = block.type === 'tool_custom_html' && block.data?.containerWidth === 'full';
  const showVerticalRail = Boolean(verticalSectionRails && !isHero && !isFullWidthEmbed);
  const railLabel = showVerticalRail ? getSectionVerticalRailLabel(block) : '';
  const blockBg = getBlockBackgroundConfig(block);
  const hasSectionBg = Boolean(blockBg && blockBg.placement === 'section');
  const isDarkSermonSection = Boolean(
    darkSermonBand &&
      !hasSectionBg &&
      (block.type === 'tool_sermons' || block.type === 'tool_youtube_featured') &&
      (!block.variant || block.variant === 'default')
  );
  const effectiveVariant = isDarkSermonSection ? 'dark' : block.variant;
  const isCompactButtonSection =
    block.type === 'button_links' && block.data?.padding !== 'standard';
  const isAccentSection =
    block.type === 'button_links' && !hasSectionBg && effectiveVariant === 'accent';
  const contrastVars = isAccentSection
    ? {
        '--site-section-fg': 'var(--site-primary-fg)',
        '--site-section-muted': 'color-mix(in srgb, var(--site-primary-fg) 84%, transparent)',
        '--site-section-eyebrow': 'var(--site-primary-fg)',
      }
    : getBlockSectionContrastVars(blockBg, effectiveVariant);
  const sectionBg = isAccentSection
    ? 'var(--site-primary)'
    : effectiveVariant === 'alt'
    ? 'var(--site-surface-alt)'
    : effectiveVariant === 'dark'
    ? 'var(--site-footer-bg)'
    : 'transparent';

  return (
    <div
      ref={setNodeRef}
      data-block-wrapper="1"
      style={{
        ...style,
        ...(contrastVars as React.CSSProperties),
        background: isHero || hasSectionBg ? 'transparent' : sectionBg,
        color: hasSectionBg
          ? blockBg!.isLightOverlay
            ? '#0f172a'
            : '#ffffff'
          : isAccentSection
          ? 'var(--site-primary-fg)'
          : effectiveVariant === 'dark'
          ? 'var(--site-footer-fg)'
          : undefined,
      }}
      onClick={onSelect}
      className={`relative group transition ${hasSectionBg ? 'overflow-hidden isolate' : ''} ${
        heroFullBleed
          ? 'p-0'
          : isHero
          ? 'py-6 px-4 sm:px-6'
          : showVerticalRail
          ? isCompactButtonSection
            ? 'py-5 sm:py-6 px-0'
            : 'py-12 px-0'
          : isCompactButtonSection
          ? 'py-5 sm:py-6 px-4 sm:px-6'
          : 'py-12 px-4 sm:px-6'
      } ${
        selected
          ? 'ring-2 ring-indigo-500 ring-inset'
          : 'hover:ring-2 hover:ring-indigo-400/50 hover:ring-inset'
      }`}
    >
      {hasSectionBg && blockBg && <BlockBackgroundLayers bg={blockBg} />}
      {/* Floating Section Controls */}
      <div
        onClick={e => e.stopPropagation()}
        className={`absolute ${
          overlayHeaderOffset ? 'top-24' : 'top-2.5'
        } left-4 z-[25] flex items-center gap-1 px-2 py-1 rounded-xl bg-slate-900/90 text-white shadow-lg backdrop-blur-sm transition ${
          selected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
        }`}
      >
        <button
          type="button"
          {...attributes}
          {...listeners}
          className="p-1 rounded hover:bg-white/15 cursor-grab active:cursor-grabbing"
          title="Drag to reorder"
        >
          <GripVertical size={13} />
        </button>
        <span className="text-[10px] font-bold uppercase tracking-wider px-1 text-indigo-300">
          {block.type.replace(/^tool_/, '⚡ ').replace(/_/g, ' ')}
        </span>
        <button
          type="button"
          disabled={index === 0}
          onClick={() => onMove(-1)}
          className="p-1 rounded hover:bg-white/15 disabled:opacity-30"
          title="Move up"
        >
          <ChevronUp size={13} />
        </button>
        <button
          type="button"
          disabled={index === total - 1}
          onClick={() => onMove(1)}
          className="p-1 rounded hover:bg-white/15 disabled:opacity-30"
          title="Move down"
        >
          <ChevronDown size={13} />
        </button>
        <button
          type="button"
          onClick={onDuplicate}
          className="p-1 rounded hover:bg-white/15"
          title="Duplicate section"
        >
          <Copy size={12} />
        </button>
        <button
          type="button"
          onClick={onTransferSection}
          className="p-1 rounded hover:bg-white/15"
          title="Move or copy to another page"
          aria-label="Move or copy section to another page"
        >
          <ArrowRightLeft size={12} />
        </button>
        <button
          type="button"
          onClick={onSaveSection}
          className="p-1 rounded hover:bg-white/15"
          title="Save section to library"
          aria-label="Save section to library"
        >
          <BookmarkPlus size={12} />
        </button>
        <button
          type="button"
          onClick={onSelect}
          className="p-1 rounded hover:bg-white/15"
          title="Configure section"
        >
          <SlidersHorizontal size={12} />
        </button>
        <button
          type="button"
          onClick={onDelete}
          className="p-1 rounded hover:bg-red-500/80 text-red-300 hover:text-white"
          title="Delete section"
        >
          <Trash2 size={12} />
        </button>
      </div>

      {showVerticalRail && railLabel ? (
        <div
          className={`${
            hasSectionBg ? 'relative z-10 ' : ''
          }w-full grid grid-cols-[30px_minmax(0,1fr)] @site-md/site:grid-cols-[minmax(52px,6%)_1fr_minmax(52px,6%)] items-stretch`}
        >
          <div
            className="flex items-center justify-center py-2 select-none pointer-events-none"
            aria-hidden="true"
          >
            <span
              className="text-[10px] @site-md/site:text-[13px] font-bold uppercase tracking-[0.22em] leading-none whitespace-nowrap opacity-75"
              style={{
                writingMode: 'vertical-rl',
                transform: 'rotate(180deg)',
                fontFamily: 'var(--site-font-heading)',
                color: 'var(--site-section-fg, var(--site-text))',
              }}
            >
              {railLabel}
            </span>
          </div>
          <div className="min-w-0 pr-4 @site-sm/site:pr-6 @site-md/site:px-4">
            <div className="max-w-6xl mx-auto w-full">{children}</div>
          </div>
          <div className="hidden @site-md/site:block" aria-hidden="true" />
        </div>
      ) : (
        <div
          className={`${hasSectionBg ? 'relative z-10 ' : ''}${
            heroFullBleed || isFullWidthEmbed ? 'w-full' : 'max-w-6xl mx-auto'
          }`}
        >
          {children}
        </div>
      )}
    </div>
  );
};

export const SiteBuilderView: React.FC<SiteBuilderViewProps> = ({ churchId, churchName }) => {
  const [loading, setLoading] = useState(true);
  const [config, setConfig] = useState<ChurchSiteConfig | null>(null);
  const [pages, setPages] = useState<SitePage[]>([]);
  const [sermons, setSermons] = useState<SiteSermon[]>([]);
  const [youtubePlaylists, setYoutubePlaylists] = useState<SiteYoutubePlaylist[]>([]);
  const [savedSections, setSavedSections] = useState<SiteSavedSection[]>([]);
  const [savedSectionsOpen, setSavedSectionsOpen] = useState<boolean>(true);
  const [savingSectionBlockId, setSavingSectionBlockId] = useState<string | null>(null);
  const [transferringBlockId, setTransferringBlockId] = useState<string | null>(null);
  const [renamingSavedId, setRenamingSavedId] = useState<string | null>(null);
  const [renamingSavedValue, setRenamingSavedValue] = useState<string>('');
  const [confirmDeleteSavedId, setConfirmDeleteSavedId] = useState<string | null>(null);
  const [busySavedId, setBusySavedId] = useState<string | null>(null);
  const [savingYoutubeSettings, setSavingYoutubeSettings] = useState(false);
  const [playlistUrlInput, setPlaylistUrlInput] = useState('');
  const [importingPlaylist, setImportingPlaylist] = useState(false);
  const [tools, setTools] = useState<StudioToolsInventory>({
    forms: [],
    pledgeCampaigns: [],
    newsletterWidgets: [],
    photoAlbums: [],
    uploadAlbums: [],
    bulletins: [],
    polls: [],
    notes: [],
  });
  const [blockSearch, setBlockSearch] = useState('');
  const [openToolGroups, setOpenToolGroups] = useState<Record<string, boolean>>({});
  const [hexDrafts, setHexDrafts] = useState<Record<string, string>>({});
  const colorSaveTimerRef = useRef<number | null>(null);
  const [snapshots, setSnapshots] = useState<Array<{ version: number; publishedAt: string; themeId: string; pageCount: number }>>([]);
  const [platformMeta, setPlatformMeta] = useState({
    subdomainBase: 'barnabassites.com',
    cnameTarget: 'sites.barnabassites.com',
    rendererBaseUrl: 'https://church-sites-420611303326.us-central1.run.app',
    cloudflareConfigured: false,
  });

  const [activePageId, setActivePageId] = useState<string>('home');
  const [selectedBlockId, setSelectedBlockId] = useState<string | null>(null);
  const [leftTab, setLeftTab] = useState<LeftRailTab>('sections');
  const [viewport, setViewport] = useState<'desktop' | 'tablet' | 'mobile'>('desktop');
  const [showRescanModal, setShowRescanModal] = useState(false);
  const [aiPageBuilderOpen, setAiPageBuilderOpen] = useState(false);
  const [aiPageBuilderInitialUrl, setAiPageBuilderInitialUrl] = useState('');
  const [aiReviewerOpen, setAiReviewerOpen] = useState(false);
  const [editingPageSettingsId, setEditingPageSettingsId] = useState<string | null>(null);

  // Undo/Redo history for active page's blocks
  const [historyPast, setHistoryPast] = useState<SiteBlock[][]>([]);
  const [historyFuture, setHistoryFuture] = useState<SiteBlock[][]>([]);

  // Save / Publish states
  const [savingConfig, setSavingConfig] = useState(false);
  const [savingPagesCount, setSavingPagesCount] = useState(0);
  const [dirtyPageIds, setDirtyPageIds] = useState<string[]>([]);
  const saving = savingConfig || savingPagesCount > 0;
  const dirty = dirtyPageIds.length > 0;
  const [publishing, setPublishing] = useState(false);
  const [toast, setToast] = useState<{
    message: string;
    actionLabel?: string;
    onAction?: () => void;
  } | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [newPageTitle, setNewPageTitle] = useState('');
  const [creatingPage, setCreatingPage] = useState(false);
  const [syncingYoutube, setSyncingYoutube] = useState(false);

  // Unified Media Picker modal state
  const [mediaPickerTarget, setMediaPickerTarget] = useState<{
    blockId: string; // '__logo__' when picking site logo
    targetPath: string;
  } | null>(null);
  const [tenantImages, setTenantImages] = useState<
    Array<{
      id: string;
      name: string;
      url: string;
      thumbnailUrl?: string;
      folder?: string;
      albumId?: string;
      albumName?: string;
      eventName?: string;
      tags?: string[];
      createdAt?: number;
    }>
  >([]);
  const [loadingMedia, setLoadingMedia] = useState(false);
  const [mediaSearch, setMediaSearch] = useState('');
  const [mediaGroupFilter, setMediaGroupFilter] = useState<string>('all');
  const [mediaUrlInput, setMediaUrlInput] = useState('');
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [showMoreSocialChannels, setShowMoreSocialChannels] = useState(false);

  const menuSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingMenuPatchRef = useRef<Partial<ChurchSiteConfig> | null>(null);
  const menuSaveSeqRef = useRef<number>(0);

  const showToast = useCallback(
    (msg: string, action?: { label: string; onClick: () => void }) => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      setToast(
        action
          ? { message: msg, actionLabel: action.label, onAction: action.onClick }
          : { message: msg }
      );
      toastTimerRef.current = setTimeout(
        () => {
          toastTimerRef.current = null;
          setToast(null);
        },
        action ? 6500 : 4000
      );
    },
    []
  );

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const loadStudio = useCallback(async () => {
    setLoading(true);
    try {
      const headers = await getAuthJsonHeaders();
      const resp = await fetch(`/api/site-builder/site?churchId=${encodeURIComponent(churchId)}`, { headers });
      if (!resp.ok) throw new Error('Failed to load Website Studio');
      const data = await resp.json();
      setConfig(data.config || null);
      setPages(Array.isArray(data.pages) ? data.pages : []);
      setSermons(Array.isArray(data.sermons) ? data.sermons : []);
      setYoutubePlaylists(Array.isArray(data.youtubePlaylists) ? data.youtubePlaylists : []);
      setSavedSections(Array.isArray(data.savedSections) ? data.savedSections : []);
      if (data.tools) setTools(data.tools);
      setSnapshots(Array.isArray(data.snapshots) ? data.snapshots : []);
      if (data.platformMeta) setPlatformMeta(data.platformMeta);
      if (Array.isArray(data.pages) && data.pages.length > 0) {
        setActivePageId(prev =>
          data.pages.some((p: SitePage) => p.id === prev) ? prev : data.pages[0].id
        );
      }
    } catch (err) {
      console.error('[SiteBuilder] Load error:', err);
    } finally {
      setLoading(false);
    }
  }, [churchId]);

  useEffect(() => {
    loadStudio();
  }, [loadStudio]);

  // Load Google Fonts dynamically when theme changes
  useEffect(() => {
    if (!config?.themeId) return;
    const href = getThemeGoogleFontsUrl(config.themeId);
    const id = `barnabas-site-font-${config.themeId}`;
    if (!document.getElementById(id)) {
      const link = document.createElement('link');
      link.id = id;
      link.rel = 'stylesheet';
      link.href = href;
      document.head.appendChild(link);
    }
  }, [config?.themeId]);

  const activePage = useMemo(
    () => pages.find(p => p.id === activePageId) || pages[0] || null,
    [pages, activePageId]
  );

  const editingSettingsPage = useMemo(
    () => (editingPageSettingsId ? pages.find(p => p.id === editingPageSettingsId) || null : null),
    [pages, editingPageSettingsId]
  );

  const selectedBlock = useMemo(
    () => activePage?.draftBlocks.find(b => b.id === selectedBlockId) || null,
    [activePage, selectedBlockId]
  );

  const savingSectionBlock = useMemo(
    () =>
      savingSectionBlockId
        ? activePage?.draftBlocks.find(b => b.id === savingSectionBlockId) || null
        : null,
    [activePage, savingSectionBlockId]
  );

  const transferringBlock = useMemo(
    () =>
      transferringBlockId
        ? activePage?.draftBlocks.find(b => b.id === transferringBlockId) || null
        : null,
    [activePage, transferringBlockId]
  );

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const persistPageDraft = useCallback(
    async (pageToSave: SitePage, options?: { keepalive?: boolean }) => {
      const headers = await getAuthJsonHeaders();
      const body = JSON.stringify({ churchId, page: pageToSave });
      // Browsers cap fetch keepalive payloads at ~64KB; only enable keepalive when safely under limit
      const useKeepalive = Boolean(options?.keepalive) && body.length < 60_000;
      const resp = await fetch(`/api/site-builder/pages/${encodeURIComponent(pageToSave.id)}`, {
        method: 'PUT',
        headers,
        body,
        ...(useKeepalive ? { keepalive: true } : {}),
      });
      if (!resp.ok) {
        const errJson = await resp.json().catch(() => null);
        throw new Error(errJson?.error || `Failed saving page "${pageToSave.title}"`);
      }
    },
    [churchId]
  );

  const draftSaveQueue = useMemo(
    () =>
      new SiteDraftSaveQueue({
        debounceMs: 900,
        persist: persistPageDraft,
        onStateChange: ({ savingCount, dirtyPageIds: nextDirtyIds }) => {
          setSavingPagesCount(savingCount);
          setDirtyPageIds(nextDirtyIds);
        },
        onError: (page, err: any) => {
          console.error('[SiteBuilder] Failed saving draft page:', err);
          showToast(err?.message || `Could not auto-save "${page.navLabel || page.title}". Click Save to retry.`);
        },
      }),
    [persistPageDraft, showToast]
  );

  const persistConfigPatch = useCallback(
    async (patch: Partial<ChurchSiteConfig>) => {
      setSavingConfig(true);
      try {
        const headers = await getAuthJsonHeaders();
        const resp = await fetch('/api/site-builder/config', {
          method: 'PUT',
          headers,
          body: JSON.stringify({ churchId, patch }),
        });
        const json = await resp.json();
        if (resp.ok && json.config) setConfig(json.config);
      } finally {
        setSavingConfig(false);
      }
    },
    [churchId]
  );

  const scheduleBrandSave = useCallback(
    (nextBrand: ChurchSiteConfig['brand'], immediate = false) => {
      if (colorSaveTimerRef.current) {
        window.clearTimeout(colorSaveTimerRef.current);
        colorSaveTimerRef.current = null;
      }
      if (immediate) {
        persistConfigPatch({ brand: nextBrand });
      } else {
        colorSaveTimerRef.current = window.setTimeout(() => {
          colorSaveTimerRef.current = null;
          persistConfigPatch({ brand: nextBrand });
        }, 250);
      }
    },
    [persistConfigPatch]
  );

  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (draftSaveQueue.hasUnsavedChanges() || Boolean(pendingMenuPatchRef.current)) {
        void draftSaveQueue.flushAll({ keepalive: true });
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      if (colorSaveTimerRef.current) window.clearTimeout(colorSaveTimerRef.current);
      if (draftSaveQueue.hasUnsavedChanges()) {
        void draftSaveQueue.flushAll({ keepalive: true });
      }
    };
  }, [draftSaveQueue]);

  const switchToPage = useCallback(
    (nextPageId: string, nextBlockId: string | null = null) => {
      if (activePageId && activePageId !== nextPageId) {
        // Flush any pending debounced edits on the outgoing page immediately so they are never lost
        void draftSaveQueue.flushPage(activePageId);
      }
      setActivePageId(nextPageId);
      setSelectedBlockId(nextBlockId);
      setHistoryPast([]);
      setHistoryFuture([]);
    },
    [activePageId, draftSaveQueue]
  );

  const commitPageBlocks = (nextBlocks: SiteBlock[], recordHistory = true) => {
    if (!activePage) return;
    if (recordHistory) {
      setHistoryPast(prev => [...prev.slice(-24), activePage.draftBlocks]);
      setHistoryFuture([]);
    }
    const updatedPage: SitePage = { ...activePage, draftBlocks: nextBlocks, updatedAt: new Date().toISOString() };
    setPages(prev => prev.map(p => (p.id === updatedPage.id ? updatedPage : p)));
    draftSaveQueue.schedule(updatedPage);
  };

  const handleUndo = () => {
    if (!activePage || historyPast.length === 0) return;
    const prevBlocks = historyPast[historyPast.length - 1];
    setHistoryPast(p => p.slice(0, -1));
    setHistoryFuture(f => [activePage.draftBlocks, ...f.slice(0, 24)]);
    commitPageBlocks(prevBlocks, false);
  };

  const handleRedo = () => {
    if (!activePage || historyFuture.length === 0) return;
    const nextBlocks = historyFuture[0];
    setHistoryFuture(f => f.slice(1));
    setHistoryPast(p => [...p, activePage.draftBlocks]);
    commitPageBlocks(nextBlocks, false);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    if (!activePage) return;
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = activePage.draftBlocks.findIndex(b => b.id === active.id);
    const newIndex = activePage.draftBlocks.findIndex(b => b.id === over.id);
    if (oldIndex < 0 || newIndex < 0) return;
    commitPageBlocks(arrayMove(activePage.draftBlocks, oldIndex, newIndex));
  };

  const handleInsertBlock = (block: SiteBlock) => {
    if (!activePage) return;
    const idx = selectedBlockId
      ? activePage.draftBlocks.findIndex(b => b.id === selectedBlockId)
      : activePage.draftBlocks.length - 1;
    const insertAt = idx >= 0 ? idx + 1 : activePage.draftBlocks.length;
    const next = [...activePage.draftBlocks];
    next.splice(insertAt, 0, block);
    commitPageBlocks(next);
    setSelectedBlockId(block.id);
    showToast(`Added "${block.heading || block.type.replace(/_/g, ' ')}" section`);
  };

  const handleSaveSectionToLibrary = async (values: SaveSectionFormValues) => {
    if (!activePage || !savingSectionBlock) return;
    const headers = await getAuthJsonHeaders();
    const resp = await fetch('/api/site-builder/saved-sections', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        churchId,
        name: values.name,
        description: values.description,
        block: savingSectionBlock,
        sourcePageId: activePage.id,
        sourcePageTitle: activePage.navLabel || activePage.title,
        sourcePageSlug: activePage.slug,
      }),
    });
    const json = await resp.json().catch(() => null);
    if (!resp.ok || !json?.savedSection) {
      throw new Error(json?.error || 'Could not save section to library');
    }
    const created: SiteSavedSection = json.savedSection;
    setSavedSections(prev => [created, ...prev.filter(s => s.id !== created.id)]);
    setSavedSectionsOpen(true);
    showToast(`Saved "${created.name}" to Saved Sections`, {
      label: 'View Saved',
      onClick: () => {
        setLeftTab('sections');
        setSavedSectionsOpen(true);
      },
    });
  };

  const handleInsertSavedSection = (saved: SiteSavedSection) => {
    if (!activePage) return;
    const res = instantiateSavedSectionForPage(saved, activePage.draftBlocks);
    if (!res.ok) {
      showToast(res.error);
      return;
    }
    const idx = selectedBlockId
      ? activePage.draftBlocks.findIndex(b => b.id === selectedBlockId)
      : activePage.draftBlocks.length - 1;
    const insertAt = idx >= 0 ? idx + 1 : activePage.draftBlocks.length;
    const next = [...activePage.draftBlocks];
    next.splice(insertAt, 0, res.block);
    commitPageBlocks(next);
    setSelectedBlockId(res.block.id);
    showToast(`Added saved section "${saved.name}" to ${activePage.navLabel || activePage.title}`);
  };

  const handleRenameSavedSection = async (sectionId: string, nextName: string) => {
    const clean = nextName.trim();
    if (!clean) return;
    setBusySavedId(sectionId);
    try {
      const headers = await getAuthJsonHeaders();
      const resp = await fetch(`/api/site-builder/saved-sections/${encodeURIComponent(sectionId)}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ churchId, name: clean }),
      });
      const json = await resp.json().catch(() => null);
      if (!resp.ok || !json?.savedSection) {
        throw new Error(json?.error || 'Failed to rename saved section');
      }
      setSavedSections(prev => prev.map(s => (s.id === sectionId ? json.savedSection : s)));
      setRenamingSavedId(null);
      setRenamingSavedValue('');
      showToast(`Renamed saved section to "${json.savedSection.name}"`);
    } catch (err: any) {
      showToast(err?.message || 'Could not rename saved section');
    } finally {
      setBusySavedId(null);
    }
  };

  const handleDeleteSavedSection = async (sectionId: string) => {
    setBusySavedId(sectionId);
    try {
      const headers = await getAuthJsonHeaders();
      const resp = await fetch(
        `/api/site-builder/saved-sections/${encodeURIComponent(sectionId)}?churchId=${encodeURIComponent(churchId)}`,
        { method: 'DELETE', headers }
      );
      if (!resp.ok) {
        const json = await resp.json().catch(() => null);
        throw new Error(json?.error || 'Failed to delete saved section');
      }
      setSavedSections(prev => prev.filter(s => s.id !== sectionId));
      setConfirmDeleteSavedId(null);
      showToast('Removed section from Saved Sections');
    } catch (err: any) {
      showToast(err?.message || 'Could not delete saved section');
    } finally {
      setBusySavedId(null);
    }
  };

  const handleTransferSection = async (payload: TransferSectionPayload) => {
    if (!activePage || !transferringBlock) return;
    await Promise.all([flushPendingMenuPatch(), draftSaveQueue.flushAll()]);
    if (draftSaveQueue.getDirtyPageIds().length > 0) {
      throw new Error('Could not save pending draft edits before moving. Please try again.');
    }

    const headers = await getAuthJsonHeaders();
    const resp = await fetch('/api/site-builder/sections/transfer', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        churchId,
        sourcePageId: activePage.id,
        blockId: transferringBlock.id,
        mode: payload.mode,
        position: payload.position,
        ...(payload.destinationType === 'new'
          ? {
              createNewPage: {
                title: payload.newPageTitle,
                ...(payload.newPageSlug ? { slug: payload.newPageSlug } : {}),
                showInNav: payload.newPageShowInNav !== false,
              },
            }
          : { targetPageId: payload.targetPageId }),
      }),
    });
    const json = await resp.json().catch(() => null);
    if (!resp.ok || !json?.targetPage || !json?.sourcePage) {
      throw new Error(json?.error || 'Failed to transfer section');
    }

    const updatedSource: SitePage = json.sourcePage;
    const updatedTarget: SitePage = json.targetPage;
    const transferredId: string | null = json.transferredBlock?.id || null;

    draftSaveQueue.cancelPage(updatedSource.id);
    draftSaveQueue.cancelPage(updatedTarget.id);

    setPages(prev => {
      let next = prev.map(p => {
        if (p.id === updatedSource.id) return updatedSource;
        if (p.id === updatedTarget.id) return updatedTarget;
        return p;
      });
      if (!next.some(p => p.id === updatedTarget.id)) {
        next = [...next, updatedTarget];
      }
      return next;
    });

    if (Array.isArray(json.navigation) || Array.isArray(json.redirects)) {
      setConfig(prev =>
        prev
          ? {
              ...prev,
              ...(Array.isArray(json.navigation) ? { navigation: json.navigation } : {}),
              ...(Array.isArray(json.redirects) ? { redirects: json.redirects } : {}),
            }
          : prev
      );
    }

    setHistoryPast([]);
    setHistoryFuture([]);

    const sectionLabel = transferringBlock.heading?.trim() || getBlockTypeLabel(transferringBlock.type);
    const targetName = updatedTarget.navLabel || updatedTarget.title;
    const verb = payload.mode === 'move' ? 'Moved' : 'Copied';
    const createdSuffix = json.createdPage ? ' (new page)' : '';

    if (payload.openDestinationAfter) {
      switchToPage(updatedTarget.id, transferredId);
      showToast(`${verb} "${sectionLabel}" to ${targetName} (${updatedTarget.slug})${createdSuffix}`);
    } else {
      if (payload.mode === 'move' && selectedBlockId === transferringBlock.id) {
        setSelectedBlockId(null);
      }
      showToast(`${verb} "${sectionLabel}" to ${targetName} (${updatedTarget.slug})${createdSuffix}`, {
        label: `Open ${targetName}`,
        onClick: () => switchToPage(updatedTarget.id, transferredId),
      });
    }
  };

  const handleUpdateBlock = (updated: SiteBlock) => {
    if (!activePage) return;
    commitPageBlocks(activePage.draftBlocks.map(b => (b.id === updated.id ? updated : b)));
  };

  const handleUpdateBlockData = (blockId: string, patch: Record<string, any>) => {
    if (!activePage) return;
    commitPageBlocks(
      activePage.draftBlocks.map(b =>
        b.id === blockId ? { ...b, data: { ...(b.data || {}), ...patch } } : b
      )
    );
  };

  const handleInlineTextChange = (
    blockId: string,
    field: 'eyebrow' | 'heading' | 'subheading' | 'body',
    value: string
  ) => {
    if (!activePage) return;
    commitPageBlocks(
      activePage.draftBlocks.map(b => {
        if (b.id !== blockId) return b;
        if (field === 'body') return { ...b, data: { ...(b.data || {}), body: value } };
        return { ...b, [field]: value };
      })
    );
  };

  const handleUpdateImageFocus = (
    blockId: string,
    target: { kind: 'image' | 'item' | 'background'; key: string; index?: number },
    focus: SiteImageFocus
  ) => {
    if (!activePage) return;
    commitPageBlocks(
      activePage.draftBlocks.map(b => {
        if (b.id !== blockId) return b;
        if (target.kind === 'background') {
          return {
            ...b,
            data: {
              ...(b.data || {}),
              backgroundFocus: focus,
              backgroundPosition: focus.y <= 30 ? 'top' : focus.y >= 70 ? 'bottom' : 'center',
            },
          };
        }
        if (target.kind === 'item' && typeof target.index === 'number') {
          const items = Array.isArray(b.data?.items) ? [...b.data.items] : [];
          if (items[target.index]) {
            items[target.index] = { ...items[target.index], imageFocus: focus };
          }
          return { ...b, data: { ...(b.data || {}), items } };
        }
        const prevMap =
          b.data?.imageFocuses && typeof b.data.imageFocuses === 'object' ? b.data.imageFocuses : {};
        return {
          ...b,
          data: {
            ...(b.data || {}),
            imageFocuses: { ...prevMap, [target.key]: focus },
          },
        };
      }),
      false
    );
  };

  const handleOpenMediaPicker = async (blockId: string, targetPath: string) => {
    setMediaPickerTarget({ blockId, targetPath });
    setMediaUrlInput('');
    setMediaSearch('');
    setMediaGroupFilter('all');
    setLoadingMedia(true);
    try {
      const headers = await getAuthJsonHeaders();
      const resp = await fetch(
        `/api/site-builder/media?churchId=${encodeURIComponent(churchId)}`,
        { headers }
      );
      if (resp.ok) {
        const data = await resp.json();
        if (Array.isArray(data?.images)) {
          setTenantImages(data.images);
          return;
        }
      }
      throw new Error('Fallback to Firestore tenantFiles');
    } catch {
      // Fallback: read directly from canonical `tenantFiles` collection (permitted by Firestore rules)
      try {
        const q = query(collection(db, 'tenantFiles'), where('churchId', '==', churchId));
        const snap = await getDocs(q);
        const imageExtRe = /\.(jpe?g|png|gif|webp|avif|svg|bmp|tiff?)$/i;
        const imgs = snap.docs
          .map(d => ({ id: d.id, ...(d.data() as any) }))
          .filter((f: any) => {
            if (f.approvalStatus === 'rejected' || f.approvalStatus === 'pending') return false;
            const fileUrl = String(f.publicUrl || f.url || '').trim();
            if (!fileUrl) return false;
            const mime = String(f.mimeType || '').toLowerCase();
            const fileName = String(f.originalName || f.name || '');
            if (mime.startsWith('image/')) return true;
            if (mime.startsWith('video/') || mime.startsWith('audio/') || mime === 'application/pdf') return false;
            return imageExtRe.test(fileName);
          })
          .sort((a: any, b: any) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0))
          .slice(0, 500)
          .map((f: any) => {
            const fileUrl = String(f.publicUrl || f.url);
            return {
              id: f.id,
              name: String(f.originalName || f.name || 'Image'),
              url: fileUrl,
              thumbnailUrl: f.thumbnailUrl || fileUrl,
              folder: f.folder ? String(f.folder) : undefined,
              albumId: f.albumId ? String(f.albumId) : undefined,
              eventName: f.eventName ? String(f.eventName) : undefined,
              tags: Array.isArray(f.tags) ? f.tags : undefined,
              createdAt: Number(f.createdAt) || 0,
            };
          });
        setTenantImages(imgs);
      } catch {
        setTenantImages([]);
      }
    } finally {
      setLoadingMedia(false);
    }
  };

  const mediaGroups = useMemo(() => {
    const counts = new Map<string, number>();
    for (const img of tenantImages) {
      const group = img.albumName || img.folder || 'General Files';
      counts.set(group, (counts.get(group) || 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([label, count]) => ({ label, count }));
  }, [tenantImages]);

  const filteredTenantImages = useMemo(() => {
    const q = mediaSearch.trim().toLowerCase();
    return tenantImages.filter(img => {
      const group = img.albumName || img.folder || 'General Files';
      if (mediaGroupFilter !== 'all' && group !== mediaGroupFilter) return false;
      if (!q) return true;
      const haystack = [
        img.name,
        img.folder,
        img.albumName,
        img.eventName,
        ...(img.tags || []),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [tenantImages, mediaSearch, mediaGroupFilter]);

  useEffect(() => {
    if (!mediaPickerTarget) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMediaPickerTarget(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mediaPickerTarget]);

  const applyPickedImageUrl = (url: string) => {
    if (!mediaPickerTarget || !url.trim()) return;
    const cleanUrl = url.trim();
    if (mediaPickerTarget.blockId === '__logo__' && config) {
      const nextBrand = { ...config.brand, logoUrl: cleanUrl };
      setConfig({ ...config, brand: nextBrand });
      persistConfigPatch({ brand: nextBrand });
      setMediaPickerTarget(null);
      return;
    }
    if (!activePage) return;
    const { blockId, targetPath } = mediaPickerTarget;
    commitPageBlocks(
      activePage.draftBlocks.map(b => {
        if (b.id !== blockId) return b;
        const nextData = { ...(b.data || {}) };
        if (targetPath.startsWith('images.')) {
          const idx = Number(targetPath.split('.')[1] || 0);
          const arr = Array.isArray(nextData.images) ? [...nextData.images] : [];
          arr[idx] = cleanUrl;
          nextData.images = arr;
        } else if (targetPath.startsWith('items.')) {
          const [, idxStr, key] = targetPath.split('.');
          const idx = Number(idxStr);
          const items = Array.isArray(nextData.items) ? [...nextData.items] : [];
          if (items[idx]) items[idx] = { ...items[idx], [key || 'imageUrl']: cleanUrl };
          nextData.items = items;
        } else if (targetPath.startsWith('steps.')) {
          const [, idxStr, key] = targetPath.split('.');
          const idx = Number(idxStr);
          const steps = Array.isArray(nextData.steps) ? [...nextData.steps] : [];
          if (steps[idx]) steps[idx] = { ...steps[idx], [key || 'imageUrl']: cleanUrl };
          nextData.steps = steps;
        } else if (targetPath) {
          nextData[targetPath] = cleanUrl;
        }
        return { ...b, data: nextData };
      })
    );
    setMediaPickerTarget(null);
  };

  const handleFileUpload = async (file: File) => {
    setUploadingMedia(true);
    try {
      const safeName = `${Date.now()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
      const path = `tenants/${churchId}/site-media/uploads/${safeName}`;
      const ref = storageRef(storage, path);
      await new Promise<void>((resolve, reject) => {
        const task = uploadBytesResumable(ref, file);
        task.on('state_changed', undefined, reject, () => resolve());
      });
      const url = await getDownloadURL(ref);

      // Register in `tenantFiles` so Website Studio uploads also appear in the Files area & future pickers
      const fileId = `site_up_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const createdAt = Date.now();
      setDoc(
        doc(db, 'tenantFiles', fileId),
        {
          id: fileId,
          churchId,
          uploaderUid: auth.currentUser?.uid || 'website_studio',
          originalName: file.name,
          mimeType: file.type || 'image/jpeg',
          sizeBytes: file.size,
          publicUrl: url,
          thumbnailUrl: url,
          gcsPath: path,
          folder: 'Website Studio',
          tags: ['website-studio'],
          approvalStatus: 'approved',
          uploadSource: 'team',
          createdAt,
        },
        { merge: true }
      ).catch(() => {});
      setTenantImages(prev => [
        {
          id: fileId,
          name: file.name,
          url,
          thumbnailUrl: url,
          folder: 'Website Studio',
          createdAt,
        },
        ...prev,
      ]);

      applyPickedImageUrl(url);
      showToast('Photo uploaded and placed on page');
    } catch (err: any) {
      showToast(err?.message || 'Upload failed');
    } finally {
      setUploadingMedia(false);
    }
  };

  const handleVideoUpload = async (file: File): Promise<string | null> => {
    const maxBytes = 50 * 1024 * 1024;
    if (file.size > maxBytes) {
      showToast('Video must be 50 MB or smaller. For longer videos, paste a YouTube or Vimeo link.');
      return null;
    }
    try {
      const safeName = `${Date.now()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
      const path = `tenants/${churchId}/site-media/videos/${safeName}`;
      const ref = storageRef(storage, path);
      await new Promise<void>((resolve, reject) => {
        const task = uploadBytesResumable(ref, file, {
          contentType: file.type || 'video/mp4',
        });
        task.on('state_changed', undefined, reject, () => resolve());
      });
      const url = await getDownloadURL(ref);
      showToast('Video uploaded and attached to section');
      return url;
    } catch (err: any) {
      showToast(err?.message || 'Video upload failed');
      return null;
    }
  };

  const flushPendingMenuPatch = useCallback(async () => {
    if (menuSaveTimerRef.current) {
      clearTimeout(menuSaveTimerRef.current);
      menuSaveTimerRef.current = null;
    }
    const patch = pendingMenuPatchRef.current;
    if (!patch) return;
    pendingMenuPatchRef.current = null;
    const seq = ++menuSaveSeqRef.current;
    setSavingConfig(true);
    try {
      const headers = await getAuthJsonHeaders();
      const resp = await fetch('/api/site-builder/config', {
        method: 'PUT',
        headers,
        body: JSON.stringify({ churchId, patch }),
      });
      const json = await resp.json().catch(() => null);
      // Only sync back server timestamp if no newer local edits occurred while in flight
      if (resp.ok && json?.config && seq === menuSaveSeqRef.current) {
        setConfig(prev =>
          prev
            ? {
                ...prev,
                updatedAt: json.config.updatedAt || prev.updatedAt,
              }
            : json.config
        );
      }
    } finally {
      setSavingConfig(false);
    }
  }, [churchId]);

  useEffect(() => {
    return () => {
      if (pendingMenuPatchRef.current) {
        void flushPendingMenuPatch();
      }
    };
  }, [flushPendingMenuPatch]);

  const scheduleMenuConfigPatch = useCallback(
    (patch: Partial<ChurchSiteConfig>, skipDebounce = false) => {
      menuSaveSeqRef.current += 1;
      pendingMenuPatchRef.current = {
        ...(pendingMenuPatchRef.current || {}),
        ...patch,
      };
      if (menuSaveTimerRef.current) {
        clearTimeout(menuSaveTimerRef.current);
        menuSaveTimerRef.current = null;
      }
      // Avoid stripping an item mid-backspace if a user temporarily cleared a label input
      const navToCheck = pendingMenuPatchRef.current.navigation;
      const hasBlankNavLabel =
        Array.isArray(navToCheck) &&
        navToCheck.some(
          item =>
            !String(item.label || '').trim() ||
            (Array.isArray(item.children) && item.children.some(c => !String(c.label || '').trim()))
        );
      const footerToCheck = pendingMenuPatchRef.current.footerColumns;
      const hasBlankFooterLabel =
        Array.isArray(footerToCheck) &&
        footerToCheck.some(col => col.links.some(l => !String(l.label || '').trim()));
      if (hasBlankNavLabel || hasBlankFooterLabel) {
        return;
      }
      if (skipDebounce) {
        void flushPendingMenuPatch();
      } else {
        menuSaveTimerRef.current = setTimeout(() => {
          void flushPendingMenuPatch();
        }, 450);
      }
    },
    [flushPendingMenuPatch]
  );

  const handleUpdateMenuNavigation = useCallback(
    (
      nextNavigation: SiteNavItem[],
      options?: { hideHeaderCta?: boolean; markCustomManaged?: boolean; toastMessage?: string }
    ) => {
      const patch: Partial<ChurchSiteConfig> = {
        navigation: nextNavigation,
        ...(typeof options?.hideHeaderCta === 'boolean'
          ? { hideHeaderCta: options.hideHeaderCta }
          : {}),
        ...(typeof options?.markCustomManaged === 'boolean'
          ? { customNavigationManaged: options.markCustomManaged }
          : {}),
      };
      setConfig(prev => (prev ? { ...prev, ...patch } : prev));
      scheduleMenuConfigPatch(patch, Boolean(options?.toastMessage));
      if (options?.toastMessage) showToast(options.toastMessage);
    },
    [scheduleMenuConfigPatch]
  );

  const handleUpdateFooterColumns = useCallback(
    (nextColumns: SiteFooterColumn[], toastMessage?: string) => {
      setConfig(prev => (prev ? { ...prev, footerColumns: nextColumns } : prev));
      scheduleMenuConfigPatch({ footerColumns: nextColumns }, Boolean(toastMessage));
      if (toastMessage) showToast(toastMessage);
    },
    [scheduleMenuConfigPatch]
  );

  const handleUpdateFooterSocial = useCallback(
    (nextFooterSocial: SiteFooterSocialConfig) => {
      setConfig(prev => (prev ? { ...prev, footerSocial: nextFooterSocial } : prev));
      persistConfigPatch({ footerSocial: nextFooterSocial });
    },
    [persistConfigPatch]
  );

  const handlePublish = async () => {
    if (!activePage) return;
    setPublishing(true);
    try {
      await Promise.all([flushPendingMenuPatch(), draftSaveQueue.flushAll()]);
      if (draftSaveQueue.getDirtyPageIds().length > 0) {
        throw new Error('One or more page drafts could not be saved. Please try again before publishing.');
      }
      const headers = await getAuthJsonHeaders();
      const resp = await fetch('/api/site-builder/publish', {
        method: 'POST',
        headers,
        body: JSON.stringify({ churchId }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Publish failed');
      await loadStudio();
      showToast(`Published v${json.snapshot.version} live! (${json.liveUrl})`);
    } catch (err: any) {
      showToast(err?.message || 'Failed to publish');
    } finally {
      setPublishing(false);
    }
  };

  const handleSyncSermons = async () => {
    setSyncingYoutube(true);
    try {
      const headers = await getAuthJsonHeaders();
      const resp = await fetch('/api/site-builder/sermons/sync', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          churchId,
          youtubeChannelUrl: config?.churchInfo?.youtubeChannelUrl,
          refreshPublishedSnapshot: true,
        }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'YouTube sync failed');
      setSermons(Array.isArray(json.sermons) ? json.sermons : []);
      setYoutubePlaylists(Array.isArray(json.youtubePlaylists) ? json.youtubePlaylists : []);
      showToast(
        `Synced ${json.longFormCount ?? json.count} sermons, ${json.shortsCount ?? 0} Shorts, and ${json.playlistCount ?? 0} playlists.`
      );
    } catch (err: any) {
      showToast(err?.message || 'YouTube sync failed');
    } finally {
      setSyncingYoutube(false);
    }
  };

  const handleSaveYoutubeSettings = async (
    settingsPatch: Partial<SiteYoutubeSettings>,
    playlistPatchMap?: Record<string, Partial<Pick<SiteYoutubePlaylist, 'hidden' | 'featured' | 'pageEnabled' | 'showInNav'>>>
  ) => {
    setSavingYoutubeSettings(true);
    try {
      await draftSaveQueue.flushAll();
      const headers = await getAuthJsonHeaders();
      const resp = await fetch('/api/site-builder/youtube-settings', {
        method: 'PUT',
        headers,
        body: JSON.stringify({
          churchId,
          settings: settingsPatch,
          playlistPatchMap: playlistPatchMap || {},
        }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Failed to update YouTube settings');
      if (json.config) setConfig(json.config);
      if (Array.isArray(json.pages)) setPages(json.pages);
      if (Array.isArray(json.youtubePlaylists)) setYoutubePlaylists(json.youtubePlaylists);
      showToast('Updated YouTube pages & site navigation');
    } catch (err: any) {
      showToast(err?.message || 'Could not update YouTube settings');
    } finally {
      setSavingYoutubeSettings(false);
    }
  };

  const handleResolveYoutubeVideo = async (urlOrId: string): Promise<SiteSermon | null> => {
    const headers = await getAuthJsonHeaders();
    const resp = await fetch('/api/site-builder/youtube/resolve-video', {
      method: 'POST',
      headers,
      body: JSON.stringify({ churchId, urlOrId }),
    });
    const json = await resp.json();
    if (!resp.ok || !json.video) {
      throw new Error(json.error || 'Could not resolve YouTube video');
    }
    const video: SiteSermon = json.video;
    setSermons(prev => [video, ...prev.filter(s => s.videoId !== video.videoId)]);
    showToast(`Loaded "${video.title}"`);
    return video;
  };

  const handleImportPlaylistUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!playlistUrlInput.trim()) return;
    setImportingPlaylist(true);
    try {
      const headers = await getAuthJsonHeaders();
      const resp = await fetch('/api/site-builder/youtube/import-playlist', {
        method: 'POST',
        headers,
        body: JSON.stringify({ churchId, urlOrId: playlistUrlInput.trim() }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Playlist import failed');
      if (json.playlist) {
        setYoutubePlaylists(prev => [
          json.playlist,
          ...prev.filter(p => p.playlistId !== json.playlist.playlistId),
        ]);
      }
      if (Array.isArray(json.videos) && json.videos.length > 0) {
        setSermons(prev => {
          const existing = new Set(json.videos.map((v: SiteSermon) => v.videoId));
          return [...json.videos, ...prev.filter(s => !existing.has(s.videoId))];
        });
      }
      setPlaylistUrlInput('');
      showToast(`Imported playlist "${json.playlist?.title || 'Playlist'}"`);
    } catch (err: any) {
      showToast(err?.message || 'Playlist import failed');
    } finally {
      setImportingPlaylist(false);
    }
  };

  const handleToggleHomeInNav = async (show: boolean) => {
    if (!config) return;
    const homePage = pages.find(p => p.id === 'home' || p.slug === '/');
    const nextNav = setHomeInNavigation(config.navigation, show, homePage?.navLabel || 'Home');
    setConfig(prev => (prev ? { ...prev, navigation: nextNav } : prev));

    let updatedHome: SitePage | null = null;
    if (homePage) {
      updatedHome = {
        ...homePage,
        showInNav: show,
        updatedAt: new Date().toISOString(),
      };
      setPages(prev => prev.map(p => (p.id === homePage.id ? updatedHome! : p)));
    }

    await Promise.all([
      persistConfigPatch({ navigation: nextNav }),
      updatedHome ? draftSaveQueue.saveNow(updatedHome) : Promise.resolve(),
    ]);
    showToast(show ? 'Added "Home" to the top menu' : 'Removed "Home" from the top menu');
  };

  const handleTogglePageInNav = async (page: SitePage) => {
    if (!config) return;
    if (page.id === 'home' || page.slug === '/') {
      await handleToggleHomeInNav(!hasHomeInNavigation(config.navigation));
      return;
    }
    if (page.enabled === false) return;

    const currentlyInNav = isPageInNavigation(config.navigation, page.slug);
    if (page.managedSource?.kind === 'youtube_playlist' && page.managedSource.playlistId) {
      await handleSaveYoutubeSettings(
        {},
        { [page.managedSource.playlistId]: { showInNav: !currentlyInNav } }
      );
      return;
    }

    const nextShow = !currentlyInNav;
    const nextNav = setPageInNavigation(config.navigation, page, nextShow, pages);
    setConfig(prev => (prev ? { ...prev, navigation: nextNav } : prev));

    const updatedPage: SitePage = {
      ...page,
      showInNav: nextShow,
      updatedAt: new Date().toISOString(),
    };
    setPages(prev => prev.map(p => (p.id === page.id ? updatedPage : p)));

    await Promise.all([
      persistConfigPatch({ navigation: nextNav }),
      draftSaveQueue.saveNow(updatedPage),
    ]);
    const label = page.navLabel || page.title;
    showToast(nextShow ? `Added "${label}" to the top menu` : `Removed "${label}" from the top menu`);
  };

  const handleTogglePageEnabled = async (page: SitePage) => {
    if (page.id === 'home') return;
    if (page.managedSource?.kind === 'youtube_sermons') {
      await handleSaveYoutubeSettings({ enableSermonsPage: page.enabled === false });
      return;
    }
    if (page.managedSource?.kind === 'youtube_playlists_hub') {
      await handleSaveYoutubeSettings({ enablePlaylistsHubPage: page.enabled === false });
      return;
    }
    if (page.managedSource?.kind === 'youtube_shorts') {
      await handleSaveYoutubeSettings({ enableShortsPage: page.enabled === false });
      return;
    }
    if (page.managedSource?.kind === 'youtube_playlist' && page.managedSource.playlistId) {
      await handleSaveYoutubeSettings(
        {},
        { [page.managedSource.playlistId]: { pageEnabled: page.enabled === false } }
      );
      return;
    }
    const nextEnabled = page.enabled === false;
    const updated: SitePage = {
      ...page,
      enabled: nextEnabled,
      updatedAt: new Date().toISOString(),
    };
    setPages(prev => prev.map(p => (p.id === page.id ? updated : p)));

    const navUpdatePromise = (() => {
      if (!config) return Promise.resolve();
      const shouldShowInNav = nextEnabled && updated.showInNav !== false;
      const nextNav = setPageInNavigation(config.navigation, updated, shouldShowInNav, pages);
      setConfig(prev => (prev ? { ...prev, navigation: nextNav } : prev));
      return persistConfigPatch({ navigation: nextNav });
    })();

    await Promise.all([draftSaveQueue.saveNow(updated), navUpdatePromise]);
    showToast(updated.enabled ? `Enabled "${page.title}"` : `Hidden "${page.title}" from live site`);
  };

  const handleCreatePage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPageTitle.trim()) return;
    setCreatingPage(true);
    try {
      const headers = await getAuthJsonHeaders();
      const resp = await fetch('/api/site-builder/pages', {
        method: 'POST',
        headers,
        body: JSON.stringify({ churchId, title: newPageTitle.trim() }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Failed to create page');
      setPages(prev => [...prev, json.page]);
      if (Array.isArray(json.navigation) || Array.isArray(json.redirects)) {
        setConfig(prev =>
          prev
            ? {
                ...prev,
                ...(Array.isArray(json.navigation) ? { navigation: json.navigation } : {}),
                ...(Array.isArray(json.redirects) ? { redirects: json.redirects } : {}),
              }
            : prev
        );
      }
      switchToPage(json.page.id);
      setNewPageTitle('');
      showToast(`Created page "${json.page.title}"`);
    } finally {
      setCreatingPage(false);
    }
  };

  const handleSavePageSettings = async (pageId: string, input: PageSettingsUpdateInput) => {
    await Promise.all([flushPendingMenuPatch(), draftSaveQueue.flushAll()]);
    if (draftSaveQueue.getDirtyPageIds().length > 0) {
      throw new Error('Could not save pending draft edits before renaming. Please try again.');
    }

    const headers = await getAuthJsonHeaders();
    const resp = await fetch(`/api/site-builder/pages/${encodeURIComponent(pageId)}/settings`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ churchId, ...input }),
    });
    const json = await resp.json().catch(() => null);
    if (!resp.ok) {
      throw new Error(json?.error || 'Failed to update page settings');
    }

    draftSaveQueue.clearAll();
    if (Array.isArray(json?.pages)) {
      setPages(json.pages);
    } else if (json?.page) {
      setPages(prev => prev.map(p => (p.id === pageId ? json.page : p)));
    }
    if (json?.config) {
      setConfig(json.config);
    }

    const summary = json?.summary as PageSettingsUpdateSummary | undefined;
    if (summary?.slugChanged && summary.blocksUpdated > 0) {
      setHistoryPast([]);
      setHistoryFuture([]);
    }

    if (summary) {
      const notes: string[] = [];
      const linkUpdates =
        summary.navItemsUpdated + summary.footerLinksUpdated + summary.blocksUpdated;
      if (linkUpdates > 0) {
        notes.push(`updated ${linkUpdates} site link${linkUpdates === 1 ? '' : 's'}`);
      }
      if (summary.redirectCreated) {
        notes.push(`added 301 redirect ${summary.oldSlug} → ${summary.newSlug}`);
      }
      const suffix = notes.length > 0 ? ` (${notes.join(', ')})` : '';
      if (summary.slugChanged && summary.nameChanged) {
        showToast(`Renamed page to "${summary.newNavLabel}" (${summary.newSlug})${suffix}`);
      } else if (summary.slugChanged) {
        showToast(`Updated URL slug to ${summary.newSlug}${suffix}`);
      } else if (summary.nameChanged) {
        showToast(`Renamed page to "${summary.newNavLabel}"${suffix}`);
      } else {
        showToast(`Saved page settings for "${summary.newNavLabel}"`);
      }
    } else {
      showToast('Saved page settings');
    }
  };

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center gap-2.5 text-slate-500 text-sm font-semibold">
        <Loader2 size={20} className="animate-spin text-indigo-600" />
        Loading Website Studio...
      </div>
    );
  }

  // First-run state: launch the AI Church Website Scanner onboarding
  if (!config || pages.length === 0) {
    return (
      <div className="h-full overflow-y-auto">
        <SiteScannerOnboarding
          churchId={churchId}
          churchName={churchName}
          onCompleted={loadStudio}
        />
      </div>
    );
  }

  const activeThemeDef = getSiteTheme(config.themeId);
  const firstDraftBlock = activePage?.draftBlocks[0];
  const hasHeroFirstInDraft =
    firstDraftBlock?.type === 'hero' && firstDraftBlock.visible !== false;
  const cssVars = getSiteThemeCssVars(config.themeId, config.brand);
  const canvasWidth =
    viewport === 'mobile' ? 'max-w-[390px]' : viewport === 'tablet' ? 'max-w-[780px]' : 'max-w-full';

  return (
    <div className="flex flex-col h-full bg-slate-100 dark:bg-slate-950 overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800">
      {/* ── Top Studio Bar ──────────────────────────────────────────── */}
      <header className="shrink-0 h-14 px-4 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <select
            aria-label="Current page"
            value={activePage?.id || ''}
            onChange={e => switchToPage(e.target.value)}
            className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold text-slate-900 dark:text-white"
          >
            {pages.map(p => (
              <option key={p.id} value={p.id}>
                {p.navLabel || p.title} ({p.slug}){p.enabled === false ? ' [Hidden]' : ''}
              </option>
            ))}
          </select>

          {activePage && (
            <button
              type="button"
              onClick={() => setEditingPageSettingsId(activePage.id)}
              title={`Edit "${activePage.navLabel || activePage.title}" name & URL slug`}
              aria-label={`Edit ${activePage.navLabel || activePage.title} name and URL slug`}
              className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 transition shrink-0"
            >
              <Pencil size={12} />
              <span className="hidden xl:inline">Page Settings</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowRescanModal(true)}
            title="Scan an existing website URL to rebuild your full site"
            className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-xs font-bold hover:bg-indigo-100 transition"
          >
            <Sparkles size={13} /> AI Scan URL
          </button>

          <button
            type="button"
            onClick={() => {
              setAiPageBuilderInitialUrl('');
              setAiPageBuilderOpen(true);
            }}
            title="Build or faithfully import a single page from a URL or prompt"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-700 text-white text-xs font-bold shadow-xs transition"
          >
            <Wand2 size={13} /> AI Build Page
          </button>

          <button
            type="button"
            onClick={() => setAiReviewerOpen(true)}
            title="Audit your entire website for missing pages, unused Barnabas tools, visitor flow, and SEO"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs transition"
          >
            <ClipboardCheck size={13} /> AI Review Site
          </button>
        </div>

        {/* Viewport & Undo/Redo Controls */}
        <div className="flex items-center gap-2">
          <div className="hidden md:flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
            {([
              { id: 'desktop', icon: Monitor, label: 'Desktop (Full)' },
              { id: 'tablet', icon: Tablet, label: 'Tablet (780px)' },
              { id: 'mobile', icon: Smartphone, label: 'Mobile (390px)' },
            ] as const).map(vp => {
              const Icon = vp.icon;
              return (
                <button
                  key={vp.id}
                  type="button"
                  onClick={() => setViewport(vp.id)}
                  title={vp.label}
                  className={`p-1.5 rounded-md transition ${
                    viewport === vp.id
                      ? 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-indigo-300 shadow-xs'
                      : 'text-slate-500 hover:text-slate-700'
                  }`}
                >
                  <Icon size={14} />
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-0.5">
            <button
              type="button"
              disabled={historyPast.length === 0}
              onClick={handleUndo}
              title="Undo"
              className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 disabled:opacity-30"
            >
              <Undo2 size={15} />
            </button>
            <button
              type="button"
              disabled={historyFuture.length === 0}
              onClick={handleRedo}
              title="Redo"
              className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 disabled:opacity-30"
            >
              <Redo2 size={15} />
            </button>
          </div>
        </div>

        {/* Save, Preview, Publish */}
        <div className="flex items-center gap-2">
          <span className="hidden lg:inline-flex items-center gap-1 text-[11px] font-medium text-slate-500">
            {saving ? (
              <>
                <Loader2 size={12} className="animate-spin" /> Saving...
              </>
            ) : dirty ? (
              'Unsaved edits'
            ) : (
              <>
                <CheckCircle2 size={12} className="text-emerald-500" /> Draft saved
              </>
            )}
          </span>

          {dirty && (
            <button
              type="button"
              onClick={() => void draftSaveQueue.flushAll()}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-bold"
            >
              <Save size={13} /> Save
            </button>
          )}

          {config.previewToken && (() => {
            const rawSlug = String(activePage?.slug || '/').trim();
            const cleanedSlug = rawSlug.replace(/^\/+/, '').replace(/\/+$/, '');
            const encodedSubPath = cleanedSlug
              ? '/' + cleanedSlug.split('/').map(seg => encodeURIComponent(seg)).join('/')
              : '';
            const previewHref = `/site-preview/${encodeURIComponent(config.previewToken)}${encodedSubPath}`;
            return (
              <a
                href={previewHref}
                target="_blank"
                rel="noopener noreferrer"
                title={activePage ? `Preview "${activePage.title}" (${activePage.slug || '/'})` : 'Preview site'}
                onPointerDown={() => {
                  if (dirty || pendingMenuPatchRef.current) {
                    void Promise.all([flushPendingMenuPatch(), draftSaveQueue.flushAll()]);
                  }
                }}
                onClick={() => {
                  if (dirty || pendingMenuPatchRef.current) {
                    void Promise.all([flushPendingMenuPatch(), draftSaveQueue.flushAll()]);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition"
              >
                Preview <ExternalLink size={12} />
              </a>
            );
          })()}

          <button
            type="button"
            onClick={handlePublish}
            disabled={publishing}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm transition disabled:opacity-50"
          >
            {publishing ? <Loader2 size={13} className="animate-spin" /> : <Rocket size={13} />}
            Publish Live
          </button>
        </div>
      </header>

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="shrink-0 px-4 py-2 bg-indigo-600 text-white text-xs font-semibold flex items-center justify-between gap-3"
        >
          <span className="truncate">{toast.message}</span>
          <div className="flex items-center gap-2 shrink-0">
            {toast.actionLabel && toast.onAction && (
              <button
                type="button"
                onClick={() => {
                  const fn = toast.onAction;
                  setToast(null);
                  fn?.();
                }}
                className="px-2.5 py-1 rounded-md bg-white/20 hover:bg-white/30 text-white text-[11px] font-bold transition"
              >
                {toast.actionLabel}
              </button>
            )}
            <button
              type="button"
              aria-label="Dismiss notification"
              onClick={() => setToast(null)}
              className="p-0.5 rounded hover:bg-white/15"
            >
              <X size={14} />
            </button>
          </div>
        </div>
      )}

      {/* ── Main 3-Pane Workspace ───────────────────────────────────── */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Left Navigation & Toolbox */}
        <aside className="w-72 shrink-0 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden">
          <div className="grid grid-cols-6 border-b border-slate-200 dark:border-slate-800 p-1 gap-0.5">
            {([
              { id: 'sections', icon: Layers, label: 'Add' },
              { id: 'pages', icon: FileText, label: 'Pages' },
              { id: 'menu', icon: Menu, label: 'Menu' },
              { id: 'design', icon: Palette, label: 'Design' },
              { id: 'info', icon: Building2, label: 'Info' },
              { id: 'domains', icon: Globe, label: 'Domain' },
            ] as const).map(tab => {
              const Icon = tab.icon;
              const active = leftTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setLeftTab(tab.id)}
                  className={`flex flex-col items-center gap-0.5 py-2 rounded-lg text-[10px] font-bold transition ${
                    active
                      ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                      : 'text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <Icon size={14} />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex-1 overflow-y-auto p-3.5 space-y-5">
            {leftTab === 'sections' && (() => {
              const queryText = blockSearch.trim().toLowerCase();
              const isSearching = queryText.length > 0;
              const allToolItems = SITE_BLOCK_CATALOG.filter(b => b.category === 'barnabas_tool');
              const groupedTools = BARNABAS_TOOL_GROUPS.map(group => {
                const groupMatchesQuery =
                  isSearching &&
                  `${group.label} ${group.description}`.toLowerCase().includes(queryText);
                const items = allToolItems.filter(
                  b =>
                    (b.toolGroup || 'photos_embeds') === group.id &&
                    (!isSearching ||
                      groupMatchesQuery ||
                      `${b.label} ${b.description}`.toLowerCase().includes(queryText))
                );
                return { group, items };
              }).filter(entry => entry.items.length > 0);

              const contentItems = SITE_BLOCK_CATALOG.filter(
                b =>
                  b.category === 'content' &&
                  (!isSearching ||
                    `${b.label} ${b.description}`.toLowerCase().includes(queryText))
              );

              const filteredSavedSections = savedSections.filter(sec => {
                if (!isSearching) return true;
                const haystack = [
                  sec.name,
                  sec.description,
                  getBlockTypeLabel(sec.blockType),
                  sec.block?.heading,
                  sec.sourcePageTitle,
                ]
                  .filter(Boolean)
                  .join(' ')
                  .toLowerCase();
                return haystack.includes(queryText);
              });

              const allGroupsExpanded =
                groupedTools.length > 0 && groupedTools.every(entry => Boolean(openToolGroups[entry.group.id]));

              return (
                <>
                  <search>
                    <div className="relative">
                      <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                      <input
                        type="search"
                        value={blockSearch}
                        onChange={e => setBlockSearch(e.target.value)}
                        placeholder="Filter saved, tools & sections..."
                        aria-label="Filter saved sections, tools, and layout sections"
                        className="w-full pl-8 pr-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>
                  </search>

                  {/* ── Saved Sections Library ── */}
                  {(!isSearching || filteredSavedSections.length > 0) && (
                    <div className="rounded-xl border border-indigo-200/80 dark:border-indigo-900/60 bg-indigo-50/35 dark:bg-indigo-950/15 overflow-hidden">
                      <button
                        type="button"
                        aria-expanded={isSearching || savedSectionsOpen}
                        aria-controls="saved-sections-library-panel"
                        onClick={() => setSavedSectionsOpen(prev => !prev)}
                        className="w-full px-2.5 py-2 flex items-center justify-between gap-2 text-left hover:bg-indigo-100/50 dark:hover:bg-indigo-950/40 transition"
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          <Bookmark
                            size={13}
                            className="text-indigo-600 dark:text-indigo-400 shrink-0"
                            aria-hidden="true"
                          />
                          <span className="text-[11px] font-extrabold uppercase tracking-wider text-indigo-700 dark:text-indigo-300 truncate">
                            Saved Sections
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-indigo-100 dark:bg-indigo-950/80 text-indigo-700 dark:text-indigo-300">
                            {isSearching ? filteredSavedSections.length : savedSections.length}
                          </span>
                          {isSearching || savedSectionsOpen ? (
                            <ChevronDown size={13} className="text-slate-500" />
                          ) : (
                            <ChevronRight size={13} className="text-slate-500" />
                          )}
                        </div>
                      </button>

                      {(isSearching || savedSectionsOpen) && (
                        <div
                          id="saved-sections-library-panel"
                          className="p-2 space-y-1.5 border-t border-indigo-200/60 dark:border-indigo-900/40 bg-white/80 dark:bg-slate-900/40"
                        >
                          {filteredSavedSections.length === 0 ? (
                            <p className="text-[10.5px] text-slate-500 dark:text-slate-400 leading-snug p-1">
                              No saved sections yet. Hover any section on the canvas (or open its inspector) and click{' '}
                              <strong>Save Section</strong> to reuse it on any page.
                            </p>
                          ) : (
                            filteredSavedSections.map(sec => {
                              const typeLabel = getBlockTypeLabel(sec.blockType);
                              const summary = getBlockContentSummary(sec.block);
                              const isRenaming = renamingSavedId === sec.id;
                              const isConfirmingDelete = confirmDeleteSavedId === sec.id;
                              const isBusy = busySavedId === sec.id;

                              return (
                                <div
                                  key={sec.id}
                                  className="rounded-lg border border-indigo-200/70 dark:border-indigo-900/50 bg-white dark:bg-slate-900/70 p-2 space-y-1.5"
                                >
                                  {isRenaming ? (
                                    <form
                                      onSubmit={e => {
                                        e.preventDefault();
                                        void handleRenameSavedSection(sec.id, renamingSavedValue);
                                      }}
                                      className="flex items-center gap-1"
                                    >
                                      <input
                                        type="text"
                                        autoFocus
                                        maxLength={MAX_SAVED_SECTION_NAME_LENGTH}
                                        value={renamingSavedValue}
                                        onChange={e => setRenamingSavedValue(e.target.value)}
                                        aria-label="Saved section name"
                                        className="flex-1 min-w-0 px-2 py-1 text-xs rounded-md border border-indigo-400 bg-white dark:bg-slate-800 outline-none focus:ring-2 focus:ring-indigo-500"
                                      />
                                      <button
                                        type="submit"
                                        disabled={isBusy || !renamingSavedValue.trim()}
                                        aria-label="Save name"
                                        className="p-1 rounded-md bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-40"
                                      >
                                        {isBusy ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setRenamingSavedId(null);
                                          setRenamingSavedValue('');
                                        }}
                                        aria-label="Cancel rename"
                                        className="p-1 rounded-md border border-slate-200 dark:border-slate-700 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                                      >
                                        <X size={12} />
                                      </button>
                                    </form>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => handleInsertSavedSection(sec)}
                                      className="w-full text-left group"
                                    >
                                      <div className="flex items-start justify-between gap-1.5">
                                        <span className="text-xs font-bold text-slate-800 dark:text-slate-100 group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition leading-snug">
                                          {sec.name}
                                        </span>
                                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 text-[10px] font-bold shrink-0">
                                          <Plus size={10} aria-hidden="true" /> Add
                                        </span>
                                      </div>
                                      <div className="mt-1 flex flex-wrap items-center gap-1 text-[9.5px] text-slate-500 dark:text-slate-400">
                                        <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-semibold text-slate-600 dark:text-slate-300">
                                          {typeLabel}
                                        </span>
                                        {summary && <span>· {summary}</span>}
                                      </div>
                                      {sec.description && (
                                        <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-1 line-clamp-2 leading-snug">
                                          {sec.description}
                                        </p>
                                      )}
                                    </button>
                                  )}

                                  {!isRenaming && (
                                    <div className="pt-1 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 text-[10px]">
                                      <span className="text-slate-400 truncate">
                                        {sec.sourcePageTitle ? `From ${sec.sourcePageTitle}` : 'Reusable section'}
                                      </span>
                                      {isConfirmingDelete ? (
                                        <div className="flex items-center gap-1 shrink-0">
                                          <button
                                            type="button"
                                            disabled={isBusy}
                                            onClick={() => void handleDeleteSavedSection(sec.id)}
                                            className="px-1.5 py-0.5 rounded bg-red-600 hover:bg-red-700 text-white font-bold disabled:opacity-40"
                                          >
                                            {isBusy ? '...' : 'Delete'}
                                          </button>
                                          <button
                                            type="button"
                                            disabled={isBusy}
                                            onClick={() => setConfirmDeleteSavedId(null)}
                                            className="px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 font-semibold"
                                          >
                                            Cancel
                                          </button>
                                        </div>
                                      ) : (
                                        <div className="flex items-center gap-0.5 shrink-0">
                                          <button
                                            type="button"
                                            onClick={() => {
                                              setConfirmDeleteSavedId(null);
                                              setRenamingSavedId(sec.id);
                                              setRenamingSavedValue(sec.name);
                                            }}
                                            title={`Rename "${sec.name}"`}
                                            aria-label={`Rename ${sec.name}`}
                                            className="p-1 rounded text-slate-400 hover:text-indigo-600 hover:bg-slate-100 dark:hover:bg-slate-800"
                                          >
                                            <Pencil size={11} />
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => {
                                              setRenamingSavedId(null);
                                              setConfirmDeleteSavedId(sec.id);
                                            }}
                                            title={`Remove "${sec.name}" from Saved Sections`}
                                            aria-label={`Remove ${sec.name} from Saved Sections`}
                                            className="p-1 rounded text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40"
                                          >
                                            <Trash2 size={11} />
                                          </button>
                                        </div>
                                      )}
                                    </div>
                                  )}
                                </div>
                              );
                            })
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {groupedTools.length > 0 && (
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-2">
                        <span className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                          ⚡ Barnabas Live Website Tools
                        </span>
                        {!isSearching && (
                          <button
                            type="button"
                            onClick={() => {
                              const nextOpen = !allGroupsExpanded;
                              const nextMap: Record<string, boolean> = {};
                              for (const g of BARNABAS_TOOL_GROUPS) nextMap[g.id] = nextOpen;
                              setOpenToolGroups(nextMap);
                            }}
                            className="text-[10px] font-bold text-slate-500 hover:text-emerald-600 dark:hover:text-emerald-400 transition shrink-0"
                          >
                            {allGroupsExpanded ? 'Collapse all' : 'Expand all'}
                          </button>
                        )}
                      </div>
                      <div className="space-y-2">
                        {groupedTools.map(({ group, items }) => {
                          const isOpen = isSearching || Boolean(openToolGroups[group.id]);
                          const GroupIcon = TOOL_GROUP_ICONS[group.id];
                          const panelId = `tool-group-panel-${group.id}`;
                          return (
                            <div
                              key={group.id}
                              className="rounded-xl border border-emerald-200/80 dark:border-emerald-900/60 bg-emerald-50/35 dark:bg-emerald-950/15 overflow-hidden"
                            >
                              <button
                                type="button"
                                aria-expanded={isOpen}
                                aria-controls={panelId}
                                onClick={() =>
                                  setOpenToolGroups(prev => ({
                                    ...prev,
                                    [group.id]: !prev[group.id],
                                  }))
                                }
                                className="w-full px-2.5 py-2 flex items-center justify-between gap-2 text-left hover:bg-emerald-100/50 dark:hover:bg-emerald-950/40 transition"
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <GroupIcon
                                    size={14}
                                    className="text-emerald-600 dark:text-emerald-400 shrink-0"
                                  />
                                  <span className="text-[11px] font-bold text-slate-800 dark:text-slate-100 truncate">
                                    {group.label}
                                  </span>
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/80 text-emerald-700 dark:text-emerald-300">
                                    {items.length}
                                  </span>
                                  {isOpen ? (
                                    <ChevronDown size={13} className="text-slate-500" />
                                  ) : (
                                    <ChevronRight size={13} className="text-slate-500" />
                                  )}
                                </div>
                              </button>
                              {isOpen && (
                                <div
                                  id={panelId}
                                  className="p-1.5 space-y-1.5 border-t border-emerald-200/60 dark:border-emerald-900/40 bg-white/75 dark:bg-slate-900/40"
                                >
                                  {items.map(item => (
                                    <button
                                      key={item.type}
                                      type="button"
                                      onClick={() => handleInsertBlock(item.createDefault())}
                                      className="w-full text-left p-2 rounded-lg border border-emerald-200/70 dark:border-emerald-900/50 bg-emerald-50/40 dark:bg-emerald-950/20 hover:border-emerald-400 transition group"
                                    >
                                      <div className="flex items-center justify-between gap-2">
                                        <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                                          {item.label}
                                        </span>
                                        <Plus size={13} className="text-emerald-600 shrink-0" />
                                      </div>
                                      <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                                        {item.description}
                                      </p>
                                    </button>
                                  ))}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {contentItems.length > 0 && (
                    <div>
                      <span className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-400 mb-2">
                        Content &amp; Layout Sections
                      </span>
                      <div className="space-y-1.5">
                        {contentItems.map(item => (
                          <button
                            key={item.type}
                            type="button"
                            onClick={() => handleInsertBlock(item.createDefault())}
                            className="w-full text-left p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 hover:border-indigo-400 transition"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                                {item.label}
                              </span>
                              <Plus size={13} className="text-indigo-500 shrink-0" />
                            </div>
                            <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                              {item.description}
                            </p>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {groupedTools.length === 0 &&
                    contentItems.length === 0 &&
                    filteredSavedSections.length === 0 && (
                    <p className="text-xs text-slate-500 text-center py-6">
                      No saved sections, tools, or sections match &ldquo;{blockSearch.trim()}&rdquo;.
                    </p>
                  )}
                </>
              );
            })()}

            {leftTab === 'pages' && (
              <div className="space-y-4">
                {/* ── AI Build Page (Single-Page Builder / URL Import) ── */}
                <div className="p-3 rounded-xl border border-violet-200/80 dark:border-violet-900/60 bg-gradient-to-br from-violet-50 to-indigo-50/60 dark:from-violet-950/35 dark:to-indigo-950/25 space-y-2">
                  <div className="flex items-center gap-1.5">
                    <Wand2 size={13} className="text-violet-600 dark:text-violet-400 shrink-0" />
                    <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-800 dark:text-slate-100">
                      AI Build Page
                    </span>
                  </div>
                  <p className="text-[10px] text-slate-600 dark:text-slate-300 leading-snug">
                    Build a single page from a prompt, or faithfully import an existing page URL without adding extra sections.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setAiPageBuilderInitialUrl('');
                      setAiPageBuilderOpen(true);
                    }}
                    className="w-full py-2 px-3 rounded-lg bg-violet-600 hover:bg-violet-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shadow-xs transition"
                  >
                    <Wand2 size={13} /> AI Build Page
                  </button>
                </div>

                {/* ── AI Review Site (Full-Site Audit & Recommendations) ── */}
                <div className="p-3 rounded-xl border border-emerald-200/80 dark:border-emerald-900/60 bg-gradient-to-br from-emerald-50 to-teal-50/60 dark:from-emerald-950/35 dark:to-teal-950/25 space-y-2">
                  <div className="flex items-center gap-1.5">
                    <ClipboardCheck size={13} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-800 dark:text-slate-100">
                      AI Review Site
                    </span>
                  </div>
                  <p className="text-[10px] text-slate-600 dark:text-slate-300 leading-snug">
                    Audit your entire website to spot missing pages, unused Barnabas tools, visitor flow gaps, and SEO fixes.
                  </p>
                  <button
                    type="button"
                    onClick={() => setAiReviewerOpen(true)}
                    className="w-full py-2 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shadow-xs transition"
                  >
                    <ClipboardCheck size={13} /> AI Review Site
                  </button>
                </div>

                {/* ── Top Menu Navigation Quick Option ── */}
                <div className="p-3 rounded-xl border border-indigo-200/80 dark:border-indigo-900/60 bg-indigo-50/40 dark:bg-indigo-950/20 space-y-2">
                  <div className="flex items-center gap-1.5">
                    <Menu size={13} className="text-indigo-600 dark:text-indigo-400 shrink-0" />
                    <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-800 dark:text-slate-100">
                      Top Menu Navigation
                    </span>
                  </div>
                  <label className="flex items-center justify-between gap-2 text-xs font-semibold cursor-pointer py-0.5">
                    <span>Show &quot;Home&quot; on top menu</span>
                    <input
                      type="checkbox"
                      checked={hasHomeInNavigation(config.navigation)}
                      onChange={e => handleToggleHomeInNav(e.target.checked)}
                    />
                  </label>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-snug">
                    Displays Home next to your other pages in the header bar. Toggle any page&apos;s menu button below to show or hide it in the top menu.
                  </p>
                  <button
                    type="button"
                    onClick={() => setLeftTab('menu')}
                    className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline"
                  >
                    Organize dropdowns, order &amp; footer menu &rarr;
                  </button>
                </div>

                {/* ── YouTube Homepage Mode & Toggleable Playlist Pages ── */}
                <div className="p-3 rounded-xl border border-red-200/80 dark:border-red-900/50 bg-red-50/40 dark:bg-red-950/15 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <Youtube size={14} className="text-red-600 dark:text-red-400 shrink-0" />
                      <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-800 dark:text-slate-100">
                        YouTube &amp; Playlist Pages
                      </span>
                    </div>
                    {savingYoutubeSettings && <Loader2 size={12} className="animate-spin text-indigo-500" />}
                  </div>

                  {/* Homepage Footprint Preset */}
                  <div>
                    <div className="text-[10px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                      Homepage Sermon Display
                    </div>
                    <div className="grid grid-cols-3 gap-1">
                      {(
                        [
                          { id: 'recent_single', label: 'Single Latest' },
                          { id: 'featured_grid', label: 'Featured + 3' },
                          { id: 'custom', label: 'Custom' },
                        ] as const
                      ).map(opt => {
                        const active = (config.youtubeSettings?.homepageMode || 'recent_single') === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            disabled={savingYoutubeSettings}
                            onClick={() => handleSaveYoutubeSettings({ homepageMode: opt.id })}
                            className={`py-1.5 px-1 rounded-lg text-[10px] font-bold border transition ${
                              active
                                ? 'border-indigo-500 bg-indigo-600 text-white'
                                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Extra Media Page Master Toggles */}
                  <div className="space-y-1.5 pt-1 border-t border-red-200/60 dark:border-red-900/40">
                    <div className="text-[10px] font-bold text-slate-600 dark:text-slate-400">
                      Turn On Extra YouTube Pages
                    </div>
                    {(() => {
                      const sermonsPg = pages.find(
                        pg => pg.id === 'sermons' || pg.managedSource?.kind === 'youtube_sermons'
                      );
                      const playlistsPg = pages.find(
                        pg => pg.id === 'playlists' || pg.managedSource?.kind === 'youtube_playlists_hub'
                      );
                      const shortsPg = pages.find(
                        pg => pg.id === 'shorts' || pg.managedSource?.kind === 'youtube_shorts'
                      );
                      return (
                        <>
                          <label className="flex items-center justify-between gap-2 text-xs font-semibold cursor-pointer py-0.5">
                            <span>Sermons Archive ({sermonsPg?.slug || '/sermons'})</span>
                            <input
                              type="checkbox"
                              disabled={savingYoutubeSettings}
                              checked={config.youtubeSettings?.enableSermonsPage !== false}
                              onChange={e => handleSaveYoutubeSettings({ enableSermonsPage: e.target.checked })}
                            />
                          </label>
                          <label className="flex items-center justify-between gap-2 text-xs font-semibold cursor-pointer py-0.5">
                            <span>Playlists &amp; Series Hub ({playlistsPg?.slug || '/playlists'})</span>
                            <input
                              type="checkbox"
                              disabled={savingYoutubeSettings}
                              checked={Boolean(config.youtubeSettings?.enablePlaylistsHubPage)}
                              onChange={e => handleSaveYoutubeSettings({ enablePlaylistsHubPage: e.target.checked })}
                            />
                          </label>
                          <label className="flex items-center justify-between gap-2 text-xs font-semibold cursor-pointer py-0.5">
                            <span>Shorts &amp; Clips ({shortsPg?.slug || '/shorts'})</span>
                            <input
                              type="checkbox"
                              disabled={savingYoutubeSettings}
                              checked={Boolean(config.youtubeSettings?.enableShortsPage)}
                              onChange={e => handleSaveYoutubeSettings({ enableShortsPage: e.target.checked })}
                            />
                          </label>
                        </>
                      );
                    })()}
                  </div>

                  {/* Nav Grouping Mode */}
                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-red-200/60 dark:border-red-900/40">
                    <span className="text-[10px] font-bold text-slate-600 dark:text-slate-400">Header Nav Style</span>
                    <select
                      value={config.youtubeSettings?.navGrouping || 'watch_dropdown'}
                      disabled={savingYoutubeSettings}
                      onChange={e =>
                        handleSaveYoutubeSettings({
                          navGrouping: e.target.value as 'watch_dropdown' | 'flat',
                        })
                      }
                      className="px-2 py-1 text-[10px] font-bold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    >
                      <option value="watch_dropdown">Watch ▾ Dropdown</option>
                      <option value="flat">Flat Links</option>
                    </select>
                  </div>

                  {/* Dedicated Per-Playlist Pages */}
                  <div className="space-y-1.5 pt-1 border-t border-red-200/60 dark:border-red-900/40">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-bold text-slate-600 dark:text-slate-400 flex items-center gap-1">
                        <ListVideo size={11} /> Individual Playlist Pages ({youtubePlaylists.length})
                      </span>
                      <button
                        type="button"
                        onClick={handleSyncSermons}
                        disabled={syncingYoutube}
                        className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 inline-flex items-center gap-1 hover:underline"
                      >
                        <RefreshCw size={10} className={syncingYoutube ? 'animate-spin' : ''} /> Sync
                      </button>
                    </div>

                    {youtubePlaylists.length === 0 ? (
                      <p className="text-[10px] text-slate-500 leading-snug">
                        Click Sync to import channel playlists, or paste a playlist URL below.
                      </p>
                    ) : (
                      <div className="max-h-44 overflow-y-auto space-y-1.5 pr-0.5">
                        {youtubePlaylists.map(pl => {
                          const isPageOn = Boolean(pl.pageEnabled);
                          return (
                            <div
                              key={pl.playlistId}
                              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 flex items-center justify-between gap-2"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="text-[11px] font-bold truncate" title={pl.title}>
                                  {pl.title}
                                </div>
                                <div className="text-[9px] text-slate-500 flex items-center gap-1.5">
                                  <span>{pl.itemCount || pl.videoIds.length} videos</span>
                                  {isPageOn && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const found = pages.find(
                                          p =>
                                            p.managedSource?.playlistId === pl.playlistId ||
                                            p.slug === `/playlists/${pl.slug}`
                                        );
                                        if (found) {
                                          switchToPage(found.id);
                                        }
                                      }}
                                      className="text-indigo-600 dark:text-indigo-400 font-bold hover:underline"
                                    >
                                      Edit page
                                    </button>
                                  )}
                                </div>
                              </div>
                              <label className="inline-flex items-center gap-1 text-[10px] font-bold shrink-0 cursor-pointer">
                                <input
                                  type="checkbox"
                                  disabled={savingYoutubeSettings}
                                  checked={isPageOn}
                                  onChange={e =>
                                    handleSaveYoutubeSettings(
                                      {},
                                      { [pl.playlistId]: { pageEnabled: e.target.checked, showInNav: true } }
                                    )
                                  }
                                />
                                <span>Page</span>
                              </label>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Manual Playlist URL Import */}
                    <form onSubmit={handleImportPlaylistUrl} className="flex gap-1 pt-1">
                      <input
                        type="text"
                        value={playlistUrlInput}
                        onChange={e => setPlaylistUrlInput(e.target.value)}
                        placeholder="Paste playlist URL (?list=...)"
                        className="flex-1 min-w-0 px-2 py-1 text-[10px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                      />
                      <button
                        type="submit"
                        disabled={importingPlaylist || !playlistUrlInput.trim()}
                        className="px-2 py-1 rounded-lg bg-slate-800 dark:bg-slate-700 text-white text-[10px] font-bold shrink-0 disabled:opacity-50"
                      >
                        {importingPlaylist ? '...' : 'Add'}
                      </button>
                    </form>
                  </div>
                </div>

                {/* ── Standard Pages List (with Enable/Hide toggle) ── */}
                <form onSubmit={handleCreatePage} className="flex gap-1.5">
                  <input
                    type="text"
                    value={newPageTitle}
                    onChange={e => setNewPageTitle(e.target.value)}
                    placeholder="New custom page title..."
                    className="flex-1 min-w-0 px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                  <button
                    type="submit"
                    disabled={creatingPage}
                    className="px-2.5 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-bold shrink-0"
                  >
                    <Plus size={13} />
                  </button>
                </form>

                <div className="space-y-1.5">
                  {pages.map(p => {
                    const isHidden = p.enabled === false;
                    const isHome = p.id === 'home' || p.slug === '/';
                    const inNav = isPageInNavigation(config.navigation, p.slug);
                    const isYoutubeHubManaged =
                      p.managedSource?.kind === 'youtube_sermons' ||
                      p.managedSource?.kind === 'youtube_playlists_hub' ||
                      p.managedSource?.kind === 'youtube_shorts';
                    return (
                      <div
                        key={p.id}
                        onClick={() => switchToPage(p.id)}
                        className={`p-2.5 rounded-xl border cursor-pointer flex items-center justify-between gap-2 transition ${
                          activePage?.id === p.id
                            ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/40'
                            : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                        } ${isHidden ? 'opacity-60' : ''}`}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold truncate flex items-center gap-1.5">
                            <span className="truncate">{p.navLabel || p.title}</span>
                            {dirtyPageIds.includes(p.id) && (
                              <span
                                title="Unsaved draft edits"
                                className="w-2 h-2 rounded-full bg-amber-500 shrink-0"
                              />
                            )}
                            {isHidden && (
                              <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300 shrink-0">
                                Off
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] font-mono text-slate-500 truncate">{p.slug}</div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          {!isHidden &&
                            (isYoutubeHubManaged ? (
                              inNav ? (
                                <span
                                  title="Shown in top menu (managed by YouTube & Playlist Pages above)"
                                  className="px-1.5 py-0.5 rounded-md text-[9px] font-bold bg-indigo-100 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300"
                                >
                                  In Menu
                                </span>
                              ) : null
                            ) : (
                              <button
                                type="button"
                                onClick={e => {
                                  e.stopPropagation();
                                  handleTogglePageInNav(p);
                                }}
                                aria-pressed={inNav}
                                title={
                                  inNav
                                    ? `Remove "${p.navLabel || p.title}" from top menu`
                                    : `Show "${p.navLabel || p.title}" on top menu`
                                }
                                className={`px-1.5 py-0.5 rounded-md text-[9px] font-bold border transition ${
                                  inNav
                                    ? 'border-indigo-500 bg-indigo-600 text-white hover:bg-indigo-700'
                                    : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:border-indigo-400 hover:text-indigo-600'
                                }`}
                              >
                                {inNav ? 'In Menu' : '+ Menu'}
                              </button>
                            ))}
                          <button
                            type="button"
                            onClick={e => {
                              e.stopPropagation();
                              setEditingPageSettingsId(p.id);
                            }}
                            title={`Edit "${p.navLabel || p.title}" name & URL slug`}
                            aria-label={`Edit ${p.navLabel || p.title} name and URL slug`}
                            className="p-1 text-slate-400 hover:text-indigo-600"
                          >
                            <Pencil size={12} />
                          </button>
                          {!isHome && (
                            <>
                              <button
                                type="button"
                                onClick={e => {
                                  e.stopPropagation();
                                  handleTogglePageEnabled(p);
                                }}
                                title={isHidden ? 'Turn page ON (show on live site)' : 'Turn page OFF (hide from live site)'}
                                className="p-1 text-slate-400 hover:text-indigo-600"
                              >
                                {isHidden ? <EyeOff size={12} /> : <Eye size={12} />}
                              </button>
                              <button
                                type="button"
                                onClick={async e => {
                                  e.stopPropagation();
                                  if (!confirm(`Delete page "${p.title}"?`)) return;
                                  const headers = await getAuthJsonHeaders();
                                  const resp = await fetch(
                                    `/api/site-builder/pages/${encodeURIComponent(p.id)}?churchId=${encodeURIComponent(churchId)}`,
                                    { method: 'DELETE', headers }
                                  );
                                  const json = await resp.json().catch(() => null);
                                  draftSaveQueue.cancelPage(p.id);
                                  setPages(prev => prev.filter(item => item.id !== p.id));
                                  if (Array.isArray(json?.navigation)) {
                                    setConfig(prev => (prev ? { ...prev, navigation: json.navigation } : prev));
                                  }
                                  if (activePageId === p.id) switchToPage('home');
                                }}
                                className="p-1 text-slate-400 hover:text-red-500"
                              >
                                <Trash2 size={12} />
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {leftTab === 'menu' && (
              <SiteMenuManager
                navigation={config.navigation || []}
                footerColumns={config.footerColumns || []}
                footerSocial={config.footerSocial}
                socialLinksCount={resolveChurchSocialLinks(config.churchInfo).length}
                hideHeaderCta={Boolean(config.hideHeaderCta)}
                givingUrl={config.churchInfo?.givingUrl}
                pages={pages}
                onUpdateNavigation={handleUpdateMenuNavigation}
                onToggleHomeInNav={handleToggleHomeInNav}
                onUpdateFooterColumns={handleUpdateFooterColumns}
                onUpdateFooterSocial={handleUpdateFooterSocial}
                onOpenInfoTab={() => setLeftTab('info')}
              />
            )}

            {leftTab === 'design' && (() => {
              const resolvedColors = resolveSiteThemeColors(config.themeId, config.brand);
              const customColorsActive = hasCustomSiteColors(config.brand);
              const currentOv = config.brand.colorOverrides || {};
              const scannedPrimary =
                /^#[0-9a-fA-F]{6}$/.test((config.brand.primaryColor || '').trim())
                  ? config.brand.primaryColor.trim().toUpperCase()
                  : '';

              const applyColorOverride = (
                key: keyof SiteColorOverrides,
                hex: string,
                immediate = false
              ) => {
                const upper = hex.toUpperCase();
                const nextOv: SiteColorOverrides = { ...currentOv, [key]: upper };
                const nextBrand: ChurchSiteConfig['brand'] = {
                  ...config.brand,
                  ...(key === 'primary' ? { primaryColor: upper } : {}),
                  ...(key === 'accent' ? { accentColor: upper } : {}),
                  colorOverrides: nextOv,
                };
                setConfig({ ...config, brand: nextBrand });
                scheduleBrandSave(nextBrand, immediate);
              };

              const clearSingleColor = (key: keyof SiteColorOverrides) => {
                const nextOv: SiteColorOverrides = { ...currentOv };
                delete nextOv[key];
                const hasAny = Object.keys(nextOv).length > 0;
                const nextBrand: ChurchSiteConfig['brand'] = { ...config.brand };
                if (hasAny) nextBrand.colorOverrides = nextOv;
                else delete nextBrand.colorOverrides;
                setHexDrafts(prev => {
                  const copy = { ...prev };
                  delete copy[key];
                  return copy;
                });
                setConfig({ ...config, brand: nextBrand });
                scheduleBrandSave(nextBrand, true);
              };

              const resetAllColors = () => {
                const nextBrand: ChurchSiteConfig['brand'] = { ...config.brand };
                delete nextBrand.colorOverrides;
                setHexDrafts({});
                setConfig({ ...config, brand: nextBrand });
                scheduleBrandSave(nextBrand, true);
              };

              const applyPreset = (colors: SiteColorOverrides) => {
                const nextBrand: ChurchSiteConfig['brand'] = {
                  ...config.brand,
                  ...(colors.primary ? { primaryColor: colors.primary } : {}),
                  ...(colors.accent ? { accentColor: colors.accent } : {}),
                  colorOverrides: { ...colors },
                };
                setHexDrafts({});
                setConfig({ ...config, brand: nextBrand });
                scheduleBrandSave(nextBrand, true);
              };

              const colorFields: Array<{
                key: keyof SiteColorOverrides;
                label: string;
                hint: string;
                value: string;
              }> = [
                { key: 'primary', label: 'Primary', hint: 'Buttons, links, Give CTA', value: resolvedColors.primary },
                { key: 'accent', label: 'Accent', hint: 'Badges, highlights, banners', value: resolvedColors.accent },
                { key: 'background', label: 'Page Background', hint: 'Main canvas tone', value: resolvedColors.bg },
                { key: 'surface', label: 'Card Surface', hint: 'Cards, menus & panels', value: resolvedColors.surface },
                { key: 'footerBg', label: 'Dark Band & Footer', hint: 'Footer, dark bars & headers', value: resolvedColors.footerBg },
                { key: 'text', label: 'Main Text', hint: 'Headings & body copy', value: resolvedColors.text },
              ];

              return (
              <div className="space-y-5">
                {/* ── Customizable Colors & Palettes (Works Across All 15 Designs) ── */}
                <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <Palette size={13} className="text-indigo-600 dark:text-indigo-400" />
                      <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                        Design Colors
                      </span>
                    </div>
                    {customColorsActive ? (
                      <button
                        type="button"
                        onClick={resetAllColors}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-200 dark:hover:bg-indigo-900 transition"
                        title={`Reset colors back to ${activeThemeDef.name} defaults`}
                      >
                        <RefreshCw size={10} /> Reset
                      </button>
                    ) : (
                      <span className="text-[10px] font-semibold text-slate-400">
                        {activeThemeDef.name} defaults
                      </span>
                    )}
                  </div>

                  {/* Quick 1-Click Color Palettes */}
                  <div>
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                      Quick Palettes
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {SITE_COLOR_PRESETS.map(preset => {
                        const isMatch =
                          customColorsActive &&
                          resolvedColors.primary.toUpperCase() === preset.colors.primary.toUpperCase() &&
                          resolvedColors.accent.toUpperCase() === preset.colors.accent.toUpperCase() &&
                          resolvedColors.bg.toUpperCase() === preset.colors.background.toUpperCase();
                        return (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() => applyPreset(preset.colors)}
                            className={`px-2 py-1.5 rounded-lg border text-left transition flex items-center gap-1.5 ${
                              isMatch
                                ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/60'
                                : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300'
                            }`}
                          >
                            <span className="flex items-center -space-x-1 shrink-0">
                              {preset.swatches.map((hex, i) => (
                                <span
                                  key={i}
                                  className="w-3 h-3 rounded-full border border-black/15"
                                  style={{ background: hex }}
                                />
                              ))}
                            </span>
                            <span className="text-[10px] font-bold truncate">{preset.name}</span>
                          </button>
                        );
                      })}
                    </div>

                    {scannedPrimary &&
                      scannedPrimary !== resolvedColors.primary.toUpperCase() && (
                        <button
                          type="button"
                          onClick={() => applyColorOverride('primary', scannedPrimary, true)}
                          className="mt-2 w-full px-2.5 py-1.5 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-indigo-400 text-[10px] font-bold flex items-center justify-center gap-1.5 transition"
                        >
                          <span
                            className="w-3 h-3 rounded-full border border-black/15 shrink-0"
                            style={{ background: scannedPrimary }}
                          />
                          <span>Apply church brand color ({scannedPrimary})</span>
                        </button>
                      )}
                  </div>

                  {/* Individual Color Pickers */}
                  <div className="space-y-2 pt-1 border-t border-slate-200 dark:border-slate-800">
                    {colorFields.map(field => {
                      const isOverridden = Boolean(currentOv[field.key]);
                      const textVal = hexDrafts[field.key] ?? field.value;
                      return (
                        <div key={field.key} className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-[11px] font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1">
                              <span className="truncate">{field.label}</span>
                              {isOverridden && (
                                <button
                                  type="button"
                                  onClick={() => clearSingleColor(field.key)}
                                  title={`Reset ${field.label} to template default`}
                                  className="text-slate-400 hover:text-indigo-600 p-0.5"
                                >
                                  <X size={10} />
                                </button>
                              )}
                            </div>
                            <div className="text-[9px] text-slate-400 truncate">{field.hint}</div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <input
                              type="color"
                              aria-label={`${field.label} color`}
                              value={field.value}
                              onChange={e => {
                                const val = e.target.value.toUpperCase();
                                setHexDrafts(prev => {
                                  if (!(field.key in prev)) return prev;
                                  const copy = { ...prev };
                                  delete copy[field.key];
                                  return copy;
                                });
                                applyColorOverride(field.key, val, false);
                              }}
                              className="w-7 h-7 rounded-md border border-slate-300 dark:border-slate-700 cursor-pointer bg-transparent p-0.5"
                            />
                            <input
                              type="text"
                              aria-label={`${field.label} hex code`}
                              value={textVal}
                              onChange={e => {
                                const raw = e.target.value;
                                setHexDrafts(prev => ({ ...prev, [field.key]: raw }));
                                if (/^#[0-9a-fA-F]{6}$/.test(raw.trim())) {
                                  applyColorOverride(field.key, raw.trim(), false);
                                }
                              }}
                              onBlur={() => {
                                const raw = (hexDrafts[field.key] || '').trim();
                                setHexDrafts(prev => {
                                  const copy = { ...prev };
                                  delete copy[field.key];
                                  return copy;
                                });
                                if (/^#[0-9a-fA-F]{6}$/.test(raw)) {
                                  applyColorOverride(field.key, raw, true);
                                } else if (/^#[0-9a-fA-F]{3}$/.test(raw)) {
                                  const [, r, g, b] = raw;
                                  applyColorOverride(field.key, `#${r}${r}${g}${g}${b}${b}`, true);
                                }
                              }}
                              className="w-[74px] px-1.5 py-1 text-[10px] font-mono rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 uppercase"
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Corner Style Selector */}
                  <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                      Corner Style
                    </div>
                    <div className="grid grid-cols-4 gap-1">
                      {([
                        { id: undefined, label: 'Auto' },
                        { id: 'sharp', label: 'Sharp' },
                        { id: 'rounded', label: 'Soft' },
                        { id: 'pill', label: 'Pill' },
                      ] as const).map(opt => {
                        const active = (config.brand.borderRadius || undefined) === opt.id;
                        return (
                          <button
                            key={opt.label}
                            type="button"
                            onClick={() => {
                              const nextBrand = { ...config.brand };
                              if (opt.id) nextBrand.borderRadius = opt.id;
                              else delete nextBrand.borderRadius;
                              setConfig({ ...config, brand: nextBrand });
                              scheduleBrandSave(nextBrand, true);
                            }}
                            className={`py-1 rounded-md text-[10px] font-bold border transition ${
                              active
                                ? 'border-indigo-500 bg-indigo-600 text-white'
                                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:border-slate-300'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      Template Layout ({SITE_THEME_LIST.length} Designs · Lossless)
                    </label>
                  </div>
                  {customColorsActive && (
                    <div className="mb-2 px-2.5 py-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-900 flex items-center justify-between gap-2 text-[10px]">
                      <span className="font-semibold text-indigo-700 dark:text-indigo-300">
                        Keeping your custom colors
                      </span>
                      <button
                        type="button"
                        onClick={resetAllColors}
                        className="font-extrabold text-indigo-700 dark:text-indigo-300 underline shrink-0"
                      >
                        Use defaults
                      </button>
                    </div>
                  )}
                  <div className="space-y-2">
                    {SITE_THEME_LIST.map(t => {
                      const isSelected = resolveSiteThemeId(config.themeId) === t.id;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => {
                            setConfig({ ...config, themeId: t.id });
                            persistConfigPatch({ themeId: t.id as SiteThemeId });
                          }}
                          className={`w-full p-3 rounded-xl border text-left transition ${
                            isSelected
                              ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/50 ring-1 ring-indigo-500/30'
                              : 'border-slate-200 dark:border-slate-800 hover:border-slate-300'
                          }`}
                        >
                          <div className="flex items-center justify-between mb-0.5">
                            <span className="text-xs font-bold">{t.name}</span>
                            <div className="flex items-center gap-1">
                              {t.previewSwatches.map((hex, i) => (
                                <span
                                  key={i}
                                  className="w-3.5 h-3.5 rounded-full border border-black/15"
                                  style={{ background: hex }}
                                />
                              ))}
                            </div>
                          </div>
                          <div className="text-[10px] font-semibold text-indigo-600 dark:text-indigo-400 mb-1">
                            {t.archetype}
                          </div>
                          <p className="text-[10px] text-slate-500 leading-snug">{t.tagline}</p>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
                  <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                    <Menu size={12} /> Header Top Menu
                  </div>
                  <label className="flex items-center justify-between gap-2 text-xs font-bold cursor-pointer">
                    <span>Show &quot;Home&quot; on top menu</span>
                    <input
                      type="checkbox"
                      checked={hasHomeInNavigation(config.navigation)}
                      onChange={e => handleToggleHomeInNav(e.target.checked)}
                    />
                  </label>
                  <p className="text-[10px] text-slate-500 leading-snug">
                    Adds Home to the top navigation bar alongside your other pages (the logo always links Home).
                  </p>
                  <button
                    type="button"
                    onClick={() => setLeftTab('menu')}
                    className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline"
                  >
                    Organize full menu, dropdowns &amp; CTA button &rarr;
                  </button>
                </div>

                <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2.5">
                  <label className="flex items-center justify-between text-xs font-bold cursor-pointer">
                    <span>Floating &quot;Plan a Visit&quot; Bubble</span>
                    <input
                      type="checkbox"
                      checked={config.floatingWidget?.enabled !== false}
                      onChange={e => {
                        const nextWidget = { ...config.floatingWidget, enabled: e.target.checked };
                        setConfig({ ...config, floatingWidget: nextWidget });
                        persistConfigPatch({ floatingWidget: nextWidget });
                      }}
                    />
                  </label>
                  <select
                    value={config.floatingWidget?.formId || ''}
                    onChange={e => {
                      const nextWidget = { ...config.floatingWidget, formId: e.target.value };
                      setConfig({ ...config, floatingWidget: nextWidget });
                      persistConfigPatch({ floatingWidget: nextWidget });
                    }}
                    className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  >
                    <option value="">Show Next-Step Quick Menu</option>
                    {tools.forms.map(f => (
                      <option key={f.id} value={f.id}>
                        Open Form: {f.title}{f.workflowNames?.length ? ' ⚡ Workflow' : ''}
                      </option>
                    ))}
                  </select>
                  {config.floatingWidget?.enabled !== false && (
                    <div className="space-y-2 pt-1">
                      <div className="grid grid-cols-2 gap-1">
                        {([
                          { id: 'text', label: 'Text Pill' },
                          { id: 'icon', label: 'Icon Only' },
                        ] as const).map(opt => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => {
                              const nextWidget = { ...config.floatingWidget, mode: opt.id };
                              setConfig({ ...config, floatingWidget: nextWidget });
                              persistConfigPatch({ floatingWidget: nextWidget });
                            }}
                            className={`py-1 rounded-lg text-[10px] font-bold border transition ${
                              (config.floatingWidget?.mode || 'text') === opt.id
                                ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                                : 'border-slate-200 dark:border-slate-700 text-slate-500'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                      {(config.floatingWidget?.mode || 'text') === 'text' ? (
                        <input
                          type="text"
                          value={config.floatingWidget?.label || 'Plan a Visit'}
                          onChange={e =>
                            setConfig({
                              ...config,
                              floatingWidget: { ...config.floatingWidget, label: e.target.value },
                            })
                          }
                          onBlur={() => persistConfigPatch({ floatingWidget: config.floatingWidget })}
                          placeholder="Button text (e.g. Plan a Visit)"
                          className="w-full px-2.5 py-1 text-[11px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                        />
                      ) : null}
                      <div>
                        <span className="block text-[10px] font-bold text-slate-500 mb-1">Bubble Icon</span>
                        <div className="grid grid-cols-8 gap-1">
                          {['👋', '⛪️', '✝️', '☕️', '💬', '📅', '✨', '📝'].map(ic => (
                            <button
                              key={ic}
                              type="button"
                              onClick={() => {
                                const nextWidget = { ...config.floatingWidget, icon: ic };
                                setConfig({ ...config, floatingWidget: nextWidget });
                                persistConfigPatch({ floatingWidget: nextWidget });
                              }}
                              className={`py-1 text-sm rounded border ${
                                (config.floatingWidget?.icon || '👋') === ic
                                  ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/60'
                                  : 'border-slate-200 dark:border-slate-700'
                              }`}
                            >
                              {ic}
                            </button>
                          ))}
                        </div>
                      </div>
                      <input
                        type="text"
                        value={config.floatingWidget?.hoverLabel || ''}
                        onChange={e =>
                          setConfig({
                            ...config,
                            floatingWidget: { ...config.floatingWidget, hoverLabel: e.target.value },
                          })
                        }
                        onBlur={() => persistConfigPatch({ floatingWidget: config.floatingWidget })}
                        placeholder="Hover tooltip / modal title"
                        className="w-full px-2.5 py-1 text-[11px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                      />
                      <div className="grid grid-cols-2 gap-1">
                        {([
                          { id: 'left', label: 'Bottom Left' },
                          { id: 'right', label: 'Bottom Right' },
                        ] as const).map(pos => (
                          <button
                            key={pos.id}
                            type="button"
                            onClick={() => {
                              const nextWidget = { ...config.floatingWidget, position: pos.id };
                              setConfig({ ...config, floatingWidget: nextWidget });
                              persistConfigPatch({ floatingWidget: nextWidget });
                            }}
                            className={`py-1 rounded-lg text-[10px] font-bold border transition ${
                              (config.floatingWidget?.position || 'right') === pos.id
                                ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                                : 'border-slate-200 dark:border-slate-700 text-slate-500'
                            }`}
                          >
                            {pos.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Built-In Theme Top Header Bar (Service Time · City, ST) */}
                {(() => {
                  const topBarResolved = resolveHeaderTopBarText({
                    headerTopBar: config.headerTopBar,
                    churchInfo: config.churchInfo,
                    churchName: config.brand.churchName,
                  });
                  const topBarEnabled = config.headerTopBar?.enabled !== false;
                  const themeShowsTopBar =
                    activeThemeDef.layout.announcementPosition === 'top' ||
                    activeThemeDef.layout.announcementPosition === 'below_nav' ||
                    activeThemeDef.layout.headerVariant === 'three_tier_split' ||
                    activeThemeDef.layout.headerVariant === 'swiss_flush';
                  return (
                    <div className="p-3.5 rounded-xl border border-indigo-200/80 dark:border-indigo-900/50 bg-indigo-50/40 dark:bg-indigo-950/15 space-y-2.5">
                      <label className="flex items-center justify-between text-xs font-bold cursor-pointer">
                        <span className="inline-flex items-center gap-1.5">
                          <Clock size={13} className="text-indigo-600 dark:text-indigo-400" />
                          Top Header Bar
                        </span>
                        <input
                          type="checkbox"
                          checked={topBarEnabled}
                          onChange={e => {
                            const nextTopBar: SiteHeaderTopBar = {
                              enabled: e.target.checked,
                              customText: config.headerTopBar?.customText || '',
                            };
                            setConfig({ ...config, headerTopBar: nextTopBar });
                            persistConfigPatch({ headerTopBar: nextTopBar });
                          }}
                        />
                      </label>
                      <p className="text-[10px] text-slate-500 leading-snug">
                        {themeShowsTopBar
                          ? 'Thin utility strip above/below your navigation. Auto-pulls Service #1 + City, ST, or enter custom text below.'
                          : `The current theme (${activeThemeDef.name}) does not display a built-in top utility strip.`}
                      </p>
                      {topBarEnabled && (
                        <div className="space-y-2 pt-0.5">
                          <div>
                            <div className="flex items-center justify-between mb-1">
                              <span className="text-[10px] font-bold text-slate-600 dark:text-slate-300">
                                Custom Text (Leave blank for auto)
                              </span>
                              {config.headerTopBar?.customText?.trim() && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const nextTopBar: SiteHeaderTopBar = { enabled: true, customText: '' };
                                    setConfig({ ...config, headerTopBar: nextTopBar });
                                    persistConfigPatch({ headerTopBar: nextTopBar });
                                  }}
                                  className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline"
                                >
                                  Reset to Auto
                                </button>
                              )}
                            </div>
                            <input
                              type="text"
                              maxLength={180}
                              value={config.headerTopBar?.customText || ''}
                              onChange={e =>
                                setConfig({
                                  ...config,
                                  headerTopBar: {
                                    enabled: true,
                                    customText: e.target.value,
                                  },
                                })
                              }
                              onBlur={() =>
                                persistConfigPatch({
                                  headerTopBar: {
                                    enabled: true,
                                    customText: config.headerTopBar?.customText || '',
                                  },
                                })
                              }
                              placeholder={topBarResolved.autoText}
                              className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                            />
                          </div>
                          <div className="flex items-center justify-between gap-2 text-[10px] text-slate-500">
                            <span className="truncate">
                              <strong>Showing:</strong> {topBarResolved.text.toUpperCase()}
                            </span>
                            <button
                              type="button"
                              onClick={() => setLeftTab('info')}
                              className="font-bold text-indigo-600 dark:text-indigo-400 hover:underline shrink-0"
                            >
                              Edit Service Times &rarr;
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* Site-Wide Alert / Announcement Bar */}
                <div className="p-3.5 rounded-xl border border-amber-200/80 dark:border-amber-900/50 bg-amber-50/40 dark:bg-amber-950/15 space-y-2.5">
                  <label className="flex items-center justify-between text-xs font-bold cursor-pointer">
                    <span className="inline-flex items-center gap-1.5">
                      <Megaphone size={13} className="text-amber-600 dark:text-amber-400" />
                      Site-Wide Alert Bar
                    </span>
                    <input
                      type="checkbox"
                      checked={Boolean(config.announcementBar?.enabled)}
                      onChange={e => {
                        const nextBar = {
                          enabled: e.target.checked,
                          message: config.announcementBar?.message || 'Easter Sunday Services at 9:00 & 11:00 AM!',
                          ctaLabel: config.announcementBar?.ctaLabel || '',
                          ctaHref: config.announcementBar?.ctaHref || '',
                          style: config.announcementBar?.style || ('brand' as const),
                          dismissible: config.announcementBar?.dismissible !== false,
                          expiresAt: config.announcementBar?.expiresAt || '',
                        };
                        setConfig({ ...config, announcementBar: nextBar });
                        persistConfigPatch({ announcementBar: nextBar });
                      }}
                    />
                  </label>
                  <p className="text-[10px] text-slate-500 leading-snug">
                    Top-of-site banner for weather closures, holiday hours, or urgent updates.
                  </p>
                  {config.announcementBar?.enabled && (
                    <div className="space-y-2 pt-1">
                      <textarea
                        rows={2}
                        maxLength={280}
                        value={config.announcementBar.message || ''}
                        onChange={e =>
                          setConfig({
                            ...config,
                            announcementBar: { ...config.announcementBar!, message: e.target.value },
                          })
                        }
                        onBlur={() => persistConfigPatch({ announcementBar: config.announcementBar })}
                        placeholder="Announcement message..."
                        className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                      />
                      <div className="grid grid-cols-2 gap-1.5">
                        <input
                          type="text"
                          value={config.announcementBar.ctaLabel || ''}
                          onChange={e =>
                            setConfig({
                              ...config,
                              announcementBar: { ...config.announcementBar!, ctaLabel: e.target.value },
                            })
                          }
                          onBlur={() => persistConfigPatch({ announcementBar: config.announcementBar })}
                          placeholder="Button (optional)"
                          className="px-2 py-1 text-[11px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                        />
                        <input
                          type="text"
                          value={config.announcementBar.ctaHref || ''}
                          onChange={e =>
                            setConfig({
                              ...config,
                              announcementBar: { ...config.announcementBar!, ctaHref: e.target.value },
                            })
                          }
                          onBlur={() => persistConfigPatch({ announcementBar: config.announcementBar })}
                          placeholder="/events or https://..."
                          className="px-2 py-1 text-[11px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        <select
                          value={config.announcementBar.style || 'brand'}
                          onChange={e => {
                            const nextBar = {
                              ...config.announcementBar!,
                              style: e.target.value as 'brand' | 'info' | 'warm' | 'urgent',
                            };
                            setConfig({ ...config, announcementBar: nextBar });
                            persistConfigPatch({ announcementBar: nextBar });
                          }}
                          className="px-2 py-1 text-[11px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                        >
                          <option value="brand">Brand Color</option>
                          <option value="info">Slate / Info</option>
                          <option value="warm">Amber / Notice</option>
                          <option value="urgent">Red / Urgent Alert</option>
                        </select>
                        <input
                          type="date"
                          title="Auto-hide after date (optional)"
                          value={config.announcementBar.expiresAt || ''}
                          onChange={e => {
                            const nextBar = { ...config.announcementBar!, expiresAt: e.target.value };
                            setConfig({ ...config, announcementBar: nextBar });
                            persistConfigPatch({ announcementBar: nextBar });
                          }}
                          className="px-2 py-1 text-[11px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                        />
                      </div>
                      <label className="flex items-center gap-1.5 text-[11px] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={config.announcementBar.dismissible !== false}
                          onChange={e => {
                            const nextBar = { ...config.announcementBar!, dismissible: e.target.checked };
                            setConfig({ ...config, announcementBar: nextBar });
                            persistConfigPatch({ announcementBar: nextBar });
                          }}
                        />
                        Allow visitors to dismiss banner
                      </label>
                    </div>
                  )}
                </div>
              </div>
              );
            })()}

            {leftTab === 'info' && (
              <div className="space-y-3.5">
                <div>
                  <label className="block text-[11px] font-bold mb-1">Church Name</label>
                  <input
                    type="text"
                    value={config.brand.churchName}
                    onChange={e => setConfig({ ...config, brand: { ...config.brand, churchName: e.target.value } })}
                    onBlur={() => persistConfigPatch({ brand: config.brand })}
                    className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300">
                      Church Logo
                    </label>
                    {config.brand.logoUrl && (
                      <button
                        type="button"
                        onClick={() => {
                          const nextBrand = { ...config.brand, logoUrl: '' };
                          setConfig({ ...config, brand: nextBrand });
                          persistConfigPatch({ brand: nextBrand });
                        }}
                        className="text-[10px] font-bold text-rose-600 dark:text-rose-400 hover:underline"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                  {config.brand.logoUrl && (
                    <div className="p-3 mb-2 rounded-xl bg-slate-800 flex items-center justify-center">
                      <img src={config.brand.logoUrl} alt="Logo" className="max-h-12 object-contain" />
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => handleOpenMediaPicker('__logo__', 'logoUrl')}
                    className="w-full py-2 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 text-xs font-bold hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    Upload or Pick Logo
                  </button>
                </div>
                <div>
                  <label className="block text-[11px] font-bold mb-1">Street Address</label>
                  <input
                    type="text"
                    value={config.churchInfo.address.street}
                    onChange={e =>
                      setConfig({
                        ...config,
                        churchInfo: {
                          ...config.churchInfo,
                          address: { ...config.churchInfo.address, street: e.target.value },
                        },
                      })
                    }
                    onBlur={() => persistConfigPatch({ churchInfo: config.churchInfo })}
                    className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </div>
                <div className="grid grid-cols-5 gap-1.5">
                  <input
                    type="text"
                    placeholder="City"
                    value={config.churchInfo.address.city}
                    onChange={e =>
                      setConfig({
                        ...config,
                        churchInfo: {
                          ...config.churchInfo,
                          address: { ...config.churchInfo.address, city: e.target.value },
                        },
                      })
                    }
                    onBlur={() => persistConfigPatch({ churchInfo: config.churchInfo })}
                    className="col-span-2 px-2 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                  <input
                    type="text"
                    placeholder="ST"
                    value={config.churchInfo.address.state}
                    onChange={e =>
                      setConfig({
                        ...config,
                        churchInfo: {
                          ...config.churchInfo,
                          address: { ...config.churchInfo.address, state: e.target.value },
                        },
                      })
                    }
                    onBlur={() => persistConfigPatch({ churchInfo: config.churchInfo })}
                    className="col-span-1 px-2 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                  <input
                    type="text"
                    placeholder="ZIP"
                    value={config.churchInfo.address.zip}
                    onChange={e =>
                      setConfig({
                        ...config,
                        churchInfo: {
                          ...config.churchInfo,
                          address: { ...config.churchInfo.address, zip: e.target.value },
                        },
                      })
                    }
                    onBlur={() => persistConfigPatch({ churchInfo: config.churchInfo })}
                    className="col-span-2 px-2 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold mb-1">Phone</label>
                  <input
                    type="text"
                    value={config.churchInfo.phone || ''}
                    onChange={e =>
                      setConfig({ ...config, churchInfo: { ...config.churchInfo, phone: e.target.value } })
                    }
                    onBlur={() => persistConfigPatch({ churchInfo: config.churchInfo })}
                    className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </div>

                {/* Service Times Editor */}
                {(() => {
                  const serviceTimes: SiteServiceTime[] = Array.isArray(config.churchInfo.serviceTimes)
                    ? config.churchInfo.serviceTimes
                    : [];
                  const updateServiceTimes = (next: SiteServiceTime[], persistNow = false) => {
                    const nextChurchInfo = { ...config.churchInfo, serviceTimes: next };
                    setConfig({ ...config, churchInfo: nextChurchInfo });
                    if (persistNow) persistConfigPatch({ churchInfo: nextChurchInfo });
                  };
                  const moveService = (idx: number, dir: -1 | 1) => {
                    const target = idx + dir;
                    if (target < 0 || target >= serviceTimes.length) return;
                    const next = [...serviceTimes];
                    const [moved] = next.splice(idx, 1);
                    next.splice(target, 0, moved);
                    updateServiceTimes(next, true);
                  };
                  return (
                    <div className="pt-2.5 border-t border-slate-200 dark:border-slate-800 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <label className="inline-flex items-center gap-1.5 text-[11px] font-bold">
                          <Clock size={12} className="text-indigo-600 dark:text-indigo-400" />
                          Service Times
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            const next: SiteServiceTime[] = [
                              ...serviceTimes,
                              {
                                id: `svc_${Date.now()}`,
                                day: 'Sundays',
                                time: '10:00 AM',
                                label: 'Worship Service',
                              },
                            ];
                            updateServiceTimes(next, true);
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-[10px] font-bold hover:bg-indigo-100 transition"
                        >
                          <Plus size={11} /> Add Time
                        </button>
                      </div>
                      <p className="text-[10px] text-slate-500 leading-snug">
                        Service #1 is shown in the Top Header Bar (unless customized in{' '}
                        <button
                          type="button"
                          onClick={() => setLeftTab('design')}
                          className="font-bold text-indigo-600 dark:text-indigo-400 hover:underline"
                        >
                          Design
                        </button>
                        ), plus Service Times &amp; Map, hero bars, and footer.
                      </p>
                      {serviceTimes.length === 0 ? (
                        <p className="text-[11px] text-slate-400 italic py-1">
                          No service times added yet.
                        </p>
                      ) : (
                        <div className="space-y-2">
                          {serviceTimes.map((svc, idx) => (
                            <div
                              key={svc.id || idx}
                              className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/40 space-y-1.5"
                            >
                              <div className="flex items-center justify-between gap-1">
                                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                  {idx === 0 ? '#1 · Primary (Top Bar)' : `#${idx + 1}`}
                                </span>
                                <div className="flex items-center gap-0.5">
                                  <button
                                    type="button"
                                    disabled={idx === 0}
                                    onClick={() => moveService(idx, -1)}
                                    title="Move up"
                                    aria-label={`Move service ${idx + 1} up`}
                                    className="p-0.5 rounded hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-30"
                                  >
                                    <ChevronUp size={12} />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={idx === serviceTimes.length - 1}
                                    onClick={() => moveService(idx, 1)}
                                    title="Move down"
                                    aria-label={`Move service ${idx + 1} down`}
                                    className="p-0.5 rounded hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-30"
                                  >
                                    <ChevronDown size={12} />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateServiceTimes(
                                        serviceTimes.filter((_, i) => i !== idx),
                                        true
                                      )
                                    }
                                    title="Remove service time"
                                    aria-label={`Remove service ${idx + 1}`}
                                    className="p-0.5 rounded text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/50"
                                  >
                                    <Trash2 size={12} />
                                  </button>
                                </div>
                              </div>
                              <div className="grid grid-cols-2 gap-1.5">
                                <input
                                  type="text"
                                  placeholder="Day (e.g. Sundays)"
                                  value={svc.day || ''}
                                  onChange={e =>
                                    updateServiceTimes(
                                      serviceTimes.map((item, i) =>
                                        i === idx ? { ...item, day: e.target.value } : item
                                      )
                                    )
                                  }
                                  onBlur={() => persistConfigPatch({ churchInfo: config.churchInfo })}
                                  className="px-2 py-1 text-[11px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                                />
                                <input
                                  type="text"
                                  placeholder="Time (e.g. 8:45 & 11:00 AM)"
                                  value={svc.time || ''}
                                  onChange={e =>
                                    updateServiceTimes(
                                      serviceTimes.map((item, i) =>
                                        i === idx ? { ...item, time: e.target.value } : item
                                      )
                                    )
                                  }
                                  onBlur={() => persistConfigPatch({ churchInfo: config.churchInfo })}
                                  className="px-2 py-1 text-[11px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                                />
                              </div>
                              <input
                                type="text"
                                placeholder="Label (e.g. Worship Service & Kids)"
                                value={svc.label || ''}
                                onChange={e =>
                                  updateServiceTimes(
                                    serviceTimes.map((item, i) =>
                                      i === idx ? { ...item, label: e.target.value } : item
                                    )
                                  )
                                }
                                onBlur={() => persistConfigPatch({ churchInfo: config.churchInfo })}
                                className="w-full px-2 py-1 text-[11px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                              />
                              <input
                                type="text"
                                placeholder="Optional note (e.g. Nursery & Kids Church available)"
                                value={svc.description || ''}
                                onChange={e =>
                                  updateServiceTimes(
                                    serviceTimes.map((item, i) =>
                                      i === idx ? { ...item, description: e.target.value } : item
                                    )
                                  )
                                }
                                onBlur={() => persistConfigPatch({ churchInfo: config.churchInfo })}
                                className="w-full px-2 py-1 text-[10px] rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                              />
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })()}
                {/* Social Media Links Editor */}
                {(() => {
                  const socialLinks: SiteSocialLinks = config.churchInfo.socialLinks || {};
                  const resolvedSocials = resolveChurchSocialLinks(config.churchInfo);
                  const primaryChannels = SOCIAL_PLATFORM_CATALOG.filter(c => c.group === 'primary');
                  const moreChannels = SOCIAL_PLATFORM_CATALOG.filter(c => c.group === 'more');
                  const hasMoreFilled = moreChannels.some(c => Boolean(String(socialLinks[c.key] || '').trim()));
                  const expandedMore = showMoreSocialChannels || hasMoreFilled;
                  const fsCfg = resolveFooterSocialConfig(config.footerSocial);

                  const updateSocialField = (key: keyof SiteSocialLinks, value: string, persistNow = false) => {
                    const nextSocial: SiteSocialLinks = { ...socialLinks, [key]: value };
                    const nextChurchInfo = { ...config.churchInfo, socialLinks: nextSocial };
                    setConfig({ ...config, churchInfo: nextChurchInfo });
                    if (persistNow) persistConfigPatch({ churchInfo: nextChurchInfo });
                  };

                  const renderChannelRow = (meta: (typeof SOCIAL_PLATFORM_CATALOG)[number]) => {
                    const val = String(socialLinks[meta.key] || '');
                    return (
                      <div key={meta.key} className="space-y-1">
                        <div className="flex items-center justify-between gap-1.5">
                          <label className="inline-flex items-center gap-1.5 text-[10.5px] font-semibold text-slate-700 dark:text-slate-200">
                            <span
                              className="w-4 h-4 rounded-full inline-flex items-center justify-center text-white shrink-0"
                              style={{ background: meta.brandGradient }}
                            >
                              <SocialBrandIcon platform={meta.key} size={10} />
                            </span>
                            {meta.label}
                          </label>
                          {val.trim() && (
                            <button
                              type="button"
                              onClick={() => updateSocialField(meta.key, '', true)}
                              title={`Clear ${meta.label}`}
                              className="text-[10px] text-slate-400 hover:text-rose-500"
                            >
                              Clear
                            </button>
                          )}
                        </div>
                        <input
                          type="url"
                          value={val}
                          onChange={e => updateSocialField(meta.key, e.target.value)}
                          onBlur={() => persistConfigPatch({ churchInfo: config.churchInfo })}
                          placeholder={meta.placeholder}
                          className="w-full px-2.5 py-1.5 text-[11px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                        />
                      </div>
                    );
                  };

                  return (
                    <div className="pt-2.5 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <label className="inline-flex items-center gap-1.5 text-[11px] font-bold">
                          <Globe size={12} className="text-indigo-600 dark:text-indigo-400" />
                          Social Media Links
                        </label>
                        <span className="px-1.5 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-[10px] font-bold">
                          {resolvedSocials.length} active
                        </span>
                      </div>
                      <p className="text-[10px] text-slate-500 leading-snug">
                        Links entered here automatically populate your site <strong>Footer</strong> and any <strong>Social Media</strong> widgets.
                      </p>

                      <div className="space-y-2">
                        {primaryChannels.map(renderChannelRow)}
                      </div>

                      <button
                        type="button"
                        onClick={() => setShowMoreSocialChannels(prev => !prev)}
                        className="w-full py-1.5 px-2 rounded-lg border border-slate-200 dark:border-slate-700 text-[10.5px] font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-between transition"
                      >
                        <span>More Channels (Threads, Vimeo, Spotify, App...)</span>
                        <ChevronDown
                          size={12}
                          className={`transition-transform ${expandedMore ? 'rotate-180' : ''}`}
                        />
                      </button>

                      {expandedMore && (
                        <div className="space-y-2 pt-0.5">
                          {moreChannels.map(renderChannelRow)}
                        </div>
                      )}

                      {/* Quick Footer Social Placement Control */}
                      <div className="p-2.5 rounded-xl bg-slate-50/80 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/80 space-y-2">
                        <label className="flex items-center justify-between gap-2 text-[11px] font-bold cursor-pointer">
                          <span>Show in Site Footer</span>
                          <input
                            type="checkbox"
                            checked={fsCfg.enabled}
                            onChange={e =>
                              handleUpdateFooterSocial({ ...fsCfg, enabled: e.target.checked })
                            }
                            className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                          />
                        </label>
                        {fsCfg.enabled && (
                          <div className="grid grid-cols-2 gap-1.5">
                            <select
                              aria-label="Footer social placement"
                              value={fsCfg.placement}
                              onChange={e =>
                                handleUpdateFooterSocial({
                                  ...fsCfg,
                                  placement: e.target.value as FooterSocialPlacement,
                                })
                              }
                              className="px-2 py-1 text-[10.5px] rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                            >
                              <option value="join_column">Under Join Us</option>
                              <option value="brand_column">Under Logo</option>
                              <option value="dedicated_bar">Top Footer Bar</option>
                              <option value="bottom_bar">Bottom Bar</option>
                            </select>
                            <select
                              aria-label="Footer social icon style"
                              value={fsCfg.style}
                              onChange={e =>
                                handleUpdateFooterSocial({
                                  ...fsCfg,
                                  style: e.target.value as FooterSocialStyle,
                                })
                              }
                              className="px-2 py-1 text-[10.5px] rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                            >
                              <option value="icons_circle">Circle Icons</option>
                              <option value="brand_circles">Brand Colors</option>
                              <option value="icons_rounded">Rounded Icons</option>
                              <option value="pills">Icon + Labels</option>
                            </select>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })()}

                <div>
                  <label className="block text-[11px] font-bold mb-1">Online Giving URL</label>
                  <input
                    type="url"
                    value={config.churchInfo.givingUrl || ''}
                    onChange={e =>
                      setConfig({ ...config, churchInfo: { ...config.churchInfo, givingUrl: e.target.value } })
                    }
                    onBlur={() => persistConfigPatch({ churchInfo: config.churchInfo })}
                    placeholder="https://yourchurch.churchcenter.com/giving"
                    className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </div>
                <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2">
                  <label className="block text-[11px] font-bold">YouTube Channel (Auto-Sermon &amp; Playlist Sync)</label>
                  <p className="text-[10px] text-slate-500">
                    Automatically pulled from your Church Settings &rarr; YouTube Integration when configured.
                  </p>
                  <input
                    type="text"
                    value={config.churchInfo.youtubeChannelUrl || ''}
                    onChange={e =>
                      setConfig({
                        ...config,
                        churchInfo: { ...config.churchInfo, youtubeChannelUrl: e.target.value },
                      })
                    }
                    onBlur={() => persistConfigPatch({ churchInfo: config.churchInfo })}
                    placeholder="https://www.youtube.com/@yourchurch"
                    className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                  <label className="flex items-center justify-between gap-2 text-[11px] font-medium pt-0.5">
                    <span>Auto-refresh published site every 4h</span>
                    <input
                      type="checkbox"
                      checked={config.youtubeSettings?.autoSyncEnabled !== false}
                      onChange={e => handleSaveYoutubeSettings({ autoSyncEnabled: e.target.checked })}
                    />
                  </label>
                  <button
                    type="button"
                    onClick={handleSyncSermons}
                    disabled={syncingYoutube}
                    className="w-full py-2 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-xs font-bold inline-flex items-center justify-center gap-1.5"
                  >
                    <RefreshCw size={12} className={syncingYoutube ? 'animate-spin' : ''} />
                    Sync YouTube ({sermons.filter(s => !s.isShort).length} sermons · {sermons.filter(s => s.isShort).length} Shorts · {youtubePlaylists.length} playlists)
                  </button>
                  <button
                    type="button"
                    onClick={() => setLeftTab('pages')}
                    className="w-full py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-[11px] font-bold hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    Toggle Homepage Mode &amp; Playlist Pages &rarr;
                  </button>
                </div>

                {/* Site-Wide Custom Code (<head> & before </body>) */}
                <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
                  <div className="flex items-center gap-1.5">
                    <Code2 size={13} className="text-indigo-600 dark:text-indigo-400" />
                    <label className="text-[11px] font-bold">Site-Wide Custom Code</label>
                  </div>
                  <p className="text-[10px] text-slate-500 leading-snug">
                    Runs on every page of your published church site (Google Analytics/GTM, Meta Pixel, Church Center modal.js, custom CSS). Never runs inside the Studio editor.
                  </p>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-[10px] font-bold text-slate-600 dark:text-slate-400">
                        Header Code (before &lt;/head&gt;)
                      </span>
                      <span className="text-[9px] font-mono text-slate-400">
                        {(config.customCode?.headHtml || '').length.toLocaleString()} / {MAX_SITE_CUSTOM_CODE_LENGTH.toLocaleString()}
                      </span>
                    </div>
                    <textarea
                      rows={4}
                      spellCheck={false}
                      maxLength={MAX_SITE_CUSTOM_CODE_LENGTH}
                      value={config.customCode?.headHtml || ''}
                      onChange={e =>
                        setConfig({
                          ...config,
                          customCode: { ...(config.customCode || {}), headHtml: e.target.value },
                        })
                      }
                      onBlur={() => persistConfigPatch({ customCode: config.customCode || {} })}
                      placeholder="<!-- Meta tags, Google Analytics, custom <style>, Church Center modal script -->"
                      className="w-full px-2.5 py-1.5 text-[11px] font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-[10px] font-bold text-slate-600 dark:text-slate-400">
                        Footer Code (before &lt;/body&gt;)
                      </span>
                      <span className="text-[9px] font-mono text-slate-400">
                        {(config.customCode?.bodyEndHtml || '').length.toLocaleString()} / {MAX_SITE_CUSTOM_CODE_LENGTH.toLocaleString()}
                      </span>
                    </div>
                    <textarea
                      rows={4}
                      spellCheck={false}
                      maxLength={MAX_SITE_CUSTOM_CODE_LENGTH}
                      value={config.customCode?.bodyEndHtml || ''}
                      onChange={e =>
                        setConfig({
                          ...config,
                          customCode: { ...(config.customCode || {}), bodyEndHtml: e.target.value },
                        })
                      }
                      onBlur={() => persistConfigPatch({ customCode: config.customCode || {} })}
                      placeholder="<!-- Chat widgets, Tithe.ly / Pushpay modal scripts, conversion pixels -->"
                      className="w-full px-2.5 py-1.5 text-[11px] font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    />
                  </div>
                </div>
              </div>
            )}

            {leftTab === 'domains' && (
              <SiteDomainsPanel
                churchId={churchId}
                config={config}
                snapshots={snapshots}
                subdomainBase={platformMeta.subdomainBase}
                cnameTarget={platformMeta.cnameTarget}
                rendererBaseUrl={platformMeta.rendererBaseUrl}
                cloudflareConfigured={platformMeta.cloudflareConfigured}
                onConfigChange={setConfig}
                onRefreshStudio={loadStudio}
              />
            )}
          </div>
        </aside>

        {/* Center WYSIWYG Live Canvas */}
        <main className="flex-1 overflow-y-auto p-4 sm:p-6 bg-slate-200/70 dark:bg-slate-950">
          <div className="mb-3 flex items-center justify-between text-[11px] text-slate-500 max-w-6xl mx-auto">
            <span>
              <strong>Tip:</strong> Click any heading or paragraph to edit inline. Drag sections by the handle to rearrange. Nothing goes live until you click <strong>Publish Live</strong>.
            </span>
          </div>

          <div
            className={`@container/site mx-auto transition-all duration-300 shadow-2xl rounded-2xl overflow-hidden border border-slate-300 dark:border-slate-700 ${canvasWidth}`}
            style={{
              ...(cssVars as React.CSSProperties),
              background: 'var(--site-bg)',
              color: 'var(--site-text)',
              fontFamily: 'var(--site-font-body)',
            }}
          >
            {/* Site-Wide Alert / Announcement Bar Preview */}
            {isAnnouncementBarActive(config.announcementBar) && (
              <div
                className="px-4 py-2.5 text-xs font-semibold flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-center"
                style={{
                  background:
                    config.announcementBar!.style === 'urgent'
                      ? '#b91c1c'
                      : config.announcementBar!.style === 'warm'
                      ? '#b45309'
                      : config.announcementBar!.style === 'info'
                      ? '#1e293b'
                      : 'var(--site-primary)',
                  color: '#ffffff',
                }}
              >
                <span>{config.announcementBar!.message}</span>
                {config.announcementBar!.ctaLabel && (
                  <span className="underline font-bold">{config.announcementBar!.ctaLabel} &rarr;</span>
                )}
              </div>
            )}

            {/* Live Layout-Adaptive Header + Blocks Shell (supports full-bleed, overlaid & framed-rail headers across all 16 templates) */}
            <div className="relative">
              <SiteHeader
                themeId={config.themeId}
                brand={config.brand}
                churchInfo={config.churchInfo}
                navigation={config.navigation}
                hideHeaderCta={config.hideHeaderCta}
                headerTopBar={config.headerTopBar}
                activeSlug={activePage?.slug || '/'}
                hasHeroBelow={hasHeroFirstInDraft}
                previewInEditor
              />

              {/* Sortable WYSIWYG Blocks */}
              {activePage && (
                <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
                  <SortableContext
                    items={activePage.draftBlocks.map(b => b.id)}
                    strategy={verticalListSortingStrategy}
                  >
                    {activePage.draftBlocks.map((block, idx) => (
                      <SortableBlockWrapper
                        key={block.id}
                        block={block}
                        selected={selectedBlockId === block.id}
                        index={idx}
                        total={activePage.draftBlocks.length}
                        fullBleedHero={Boolean(activeThemeDef.layout.fullBleedHero)}
                        overlayHeaderOffset={Boolean(
                          activeThemeDef.layout.overlayHeader &&
                            hasHeroFirstInDraft &&
                            idx === 0
                        )}
                        darkSermonBand={Boolean(activeThemeDef.layout.darkSermonBand)}
                        verticalSectionRails={Boolean(activeThemeDef.layout.verticalSectionRails)}
                        onSelect={() => setSelectedBlockId(block.id)}
                        onMove={delta => {
                          const target = idx + delta;
                          if (target < 0 || target >= activePage.draftBlocks.length) return;
                          commitPageBlocks(arrayMove(activePage.draftBlocks, idx, target));
                        }}
                        onDuplicate={() => {
                          const clone: SiteBlock = {
                            ...JSON.parse(JSON.stringify(block)),
                            id: `${block.type}_${Date.now()}`,
                          };
                          const next = [...activePage.draftBlocks];
                          next.splice(idx + 1, 0, clone);
                          commitPageBlocks(next);
                          setSelectedBlockId(clone.id);
                        }}
                        onSaveSection={() => setSavingSectionBlockId(block.id)}
                        onTransferSection={() => setTransferringBlockId(block.id)}
                        onDelete={() => {
                          commitPageBlocks(activePage.draftBlocks.filter(b => b.id !== block.id));
                          if (selectedBlockId === block.id) setSelectedBlockId(null);
                        }}
                      >
                        <SiteBlockRenderer
                          churchId={churchId}
                          block={block}
                          themeId={config.themeId}
                          churchInfo={config.churchInfo}
                          sermons={sermons}
                          youtubePlaylists={youtubePlaylists}
                          youtubeSettings={config.youtubeSettings}
                          editable
                          onInlineTextChange={handleInlineTextChange}
                          onUpdateBlockData={handleUpdateBlockData}
                          onRequestImagePicker={handleOpenMediaPicker}
                          onUpdateImageFocus={handleUpdateImageFocus}
                        />
                      </SortableBlockWrapper>
                    ))}
                  </SortableContext>
                </DndContext>
              )}
            </div>

            {activePage && activePage.draftBlocks.length === 0 && (
              <div className="py-20 text-center opacity-70">
                <p className="text-sm font-semibold">This page has no sections yet.</p>
                <p className="text-xs mt-1">Click any section or Barnabas tool on the left to add it here.</p>
              </div>
            )}

            {/* Live Site Footer Preview (reflects Footer Menu & Social edits in real time) */}
            {(() => {
              const footerSocialLinks = resolveChurchSocialLinks(config.churchInfo);
              const footerSocialCfg = resolveFooterSocialConfig(config.footerSocial);
              const showFooterSocial = footerSocialCfg.enabled && footerSocialLinks.length > 0;
              return (
            <footer
              className="py-12 px-4 sm:px-6"
              style={{ background: 'var(--site-footer-bg)', color: 'var(--site-footer-fg)' }}
            >
              {showFooterSocial && footerSocialCfg.placement === 'dedicated_bar' && (
                <div className="max-w-6xl mx-auto pb-8 mb-8 border-b border-white/10 flex flex-col sm:flex-row items-center justify-between gap-4">
                  <div className="text-center sm:text-left">
                    <span className="text-[11px] font-bold uppercase tracking-widest opacity-65 block">
                      {footerSocialCfg.heading || 'Follow Us'}
                    </span>
                    <span
                      className="text-base font-bold"
                      style={{ fontFamily: 'var(--site-font-heading)' }}
                    >
                      Stay connected with {config.brand.churchName}
                    </span>
                  </div>
                  <FooterSocialLinksRow
                    links={footerSocialLinks}
                    styleMode={footerSocialCfg.style}
                    interactive={false}
                  />
                </div>
              )}
              <div className="max-w-6xl mx-auto grid sm:grid-cols-2 lg:grid-cols-4 gap-8">
                <div className="space-y-2.5">
                  {config.brand.logoUrl ? (
                    <img
                      src={config.brand.logoUrl}
                      alt={config.brand.churchName}
                      className="h-9 max-w-[150px] object-contain"
                    />
                  ) : (
                    <h3
                      className="text-lg font-bold"
                      style={{ fontFamily: 'var(--site-font-heading)' }}
                    >
                      {config.brand.churchName}
                    </h3>
                  )}
                  {(config.churchInfo?.address?.street || config.churchInfo?.address?.city) && (
                    <p className="text-xs opacity-80 flex items-start gap-2">
                      <MapPin size={13} className="mt-0.5 shrink-0" />
                      <span>
                        {[
                          config.churchInfo.address.street,
                          [config.churchInfo.address.city, config.churchInfo.address.state]
                            .filter(Boolean)
                            .join(', '),
                          config.churchInfo.address.zip,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    </p>
                  )}
                  {config.churchInfo?.phone && (
                    <p className="text-xs opacity-80 flex items-center gap-2">
                      <Phone size={13} className="shrink-0" />
                      <span>{config.churchInfo.phone}</span>
                    </p>
                  )}
                  {showFooterSocial && footerSocialCfg.placement === 'brand_column' && (
                    <FooterSocialLinksRow
                      links={footerSocialLinks}
                      styleMode={footerSocialCfg.style}
                      className="pt-2"
                      interactive={false}
                    />
                  )}
                </div>

                {(config.footerColumns || []).map((col, idx) => (
                  <div key={idx}>
                    <h4 className="text-[11px] font-bold uppercase tracking-widest opacity-60 mb-3">
                      {col.title}
                    </h4>
                    <ul className="space-y-1.5 text-sm">
                      {col.links.map((lk, lIdx) => (
                        <li key={lIdx}>
                          <span className="opacity-85">{lk.label}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}

                <div>
                  <h4 className="text-[11px] font-bold uppercase tracking-widest opacity-60 mb-3">
                    Join Us
                  </h4>
                  <ul className="space-y-1.5 text-xs opacity-85">
                    {(config.churchInfo?.serviceTimes || []).map(svc => (
                      <li key={svc.id}>
                        <span className="font-semibold">{svc.day}:</span> {svc.time} — {svc.label}
                      </li>
                    ))}
                  </ul>
                  {showFooterSocial && footerSocialCfg.placement === 'join_column' && (
                    <FooterSocialLinksRow
                      links={footerSocialLinks}
                      styleMode={footerSocialCfg.style}
                      className="mt-4"
                      interactive={false}
                    />
                  )}
                </div>
              </div>
              <div className="max-w-6xl mx-auto mt-8 pt-5 border-t border-white/10 flex flex-col sm:flex-row items-center justify-between gap-3 text-[11px] opacity-75">
                <span>
                  © {new Date().getFullYear()} {config.brand.churchName}. All rights reserved.
                </span>
                {showFooterSocial && footerSocialCfg.placement === 'bottom_bar' ? (
                  <FooterSocialLinksRow
                    links={footerSocialLinks}
                    styleMode={footerSocialCfg.style}
                    interactive={false}
                  />
                ) : (
                  <span className="opacity-80">Powered by Barnabas Church Studio</span>
                )}
              </div>
            </footer>
              );
            })()}
          </div>
        </main>

        {/* Right Contextual Inspector */}
        {selectedBlock && (
          <BlockInspectorPanel
            churchId={churchId}
            churchName={config.brand.churchName}
            themeId={config.themeId}
            churchInfo={config.churchInfo}
            block={selectedBlock}
            tools={tools}
            pages={pages}
            sermons={sermons}
            youtubePlaylists={youtubePlaylists}
            onChange={handleUpdateBlock}
            onDelete={() => {
              if (!activePage) return;
              commitPageBlocks(activePage.draftBlocks.filter(b => b.id !== selectedBlock.id));
              setSelectedBlockId(null);
            }}
            onClose={() => setSelectedBlockId(null)}
            onSaveSection={() => setSavingSectionBlockId(selectedBlock.id)}
            onMoveOrCopySection={() => setTransferringBlockId(selectedBlock.id)}
            onOpenMediaPicker={targetPath => handleOpenMediaPicker(selectedBlock.id, targetPath)}
            onUploadVideo={handleVideoUpload}
            onSyncSermons={handleSyncSermons}
            onOpenYoutubePages={() => setLeftTab('pages')}
            onResolveYoutubeVideo={handleResolveYoutubeVideo}
          />
        )}
      </div>

      {/* ── Unified Media Picker Modal ──────────────────────────────── */}
      {mediaPickerTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Choose or Upload Church Photo"
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setMediaPickerTarget(null)}
        >
          <div
            className="w-full max-w-3xl bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col max-h-[85dvh]"
            onClick={e => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between shrink-0">
              <h3 className="text-sm font-bold">Choose or Upload Church Photo</h3>
              <button
                type="button"
                aria-label="Close photo picker"
                onClick={() => setMediaPickerTarget(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition"
              >
                <X size={16} />
              </button>
            </div>
            <div className="p-5 space-y-4 overflow-y-auto flex-1">
              <div className="flex flex-col sm:flex-row gap-2">
                <label className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer shrink-0">
                  {uploadingMedia ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
                  Upload New Photo
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={e => {
                      const file = e.target.files?.[0];
                      if (file) handleFileUpload(file);
                    }}
                  />
                </label>
                <div className="flex-1 flex gap-1.5">
                  <input
                    type="url"
                    value={mediaUrlInput}
                    onChange={e => setMediaUrlInput(e.target.value)}
                    placeholder="Or paste an image URL..."
                    className="flex-1 px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                  <button
                    type="button"
                    onClick={() => applyPickedImageUrl(mediaUrlInput)}
                    className="px-3.5 py-2 rounded-xl bg-slate-800 text-white text-xs font-bold"
                  >
                    Use URL
                  </button>
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Church Files, Albums &amp; Website Imports ({filteredTenantImages.length}
                    {filteredTenantImages.length !== tenantImages.length ? ` of ${tenantImages.length}` : ''})
                  </div>
                  {tenantImages.length > 0 && (
                    <div className="relative sm:w-64">
                      <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                      <input
                        type="search"
                        value={mediaSearch}
                        onChange={e => setMediaSearch(e.target.value)}
                        placeholder="Search files, albums, folders..."
                        aria-label="Search church photos"
                        className="w-full pl-8 pr-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                      />
                    </div>
                  )}
                </div>

                {mediaGroups.length > 1 && (
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => setMediaGroupFilter('all')}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition ${
                        mediaGroupFilter === 'all'
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-indigo-400'
                      }`}
                    >
                      All Photos ({tenantImages.length})
                    </button>
                    {mediaGroups.slice(0, 12).map(g => (
                      <button
                        key={g.label}
                        type="button"
                        onClick={() => setMediaGroupFilter(g.label)}
                        className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition ${
                          mediaGroupFilter === g.label
                            ? 'bg-indigo-600 text-white border-indigo-600'
                            : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-indigo-400'
                        }`}
                      >
                        {g.label} ({g.count})
                      </button>
                    ))}
                  </div>
                )}

                {loadingMedia ? (
                  <div className="py-10 flex items-center justify-center gap-2 text-xs text-slate-500">
                    <Loader2 size={16} className="animate-spin text-indigo-500" />
                    Loading photos from your church Files library...
                  </div>
                ) : filteredTenantImages.length === 0 ? (
                  <p className="text-xs text-slate-500 py-8 text-center">
                    {tenantImages.length > 0
                      ? 'No photos match your search or folder filter.'
                      : 'No photos in your church Files library yet. Upload one above or add photos in Files.'}
                  </p>
                ) : (
                  <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5">
                    {filteredTenantImages.map(img => {
                      const groupLabel = img.albumName || img.folder;
                      return (
                        <button
                          key={img.id}
                          type="button"
                          onClick={() => applyPickedImageUrl(img.url)}
                          title={groupLabel ? `${img.name} (${groupLabel})` : img.name}
                          className="group relative aspect-square rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 hover:ring-2 hover:ring-indigo-500 transition bg-slate-100 dark:bg-slate-800 text-left"
                        >
                          <img
                            src={img.thumbnailUrl || img.url}
                            alt={img.name}
                            loading="lazy"
                            className="w-full h-full object-cover group-hover:scale-105 transition duration-200"
                          />
                          <div className="absolute inset-x-0 bottom-0 px-2 py-1.5 bg-gradient-to-t from-black/80 via-black/45 to-transparent opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition">
                            <div className="text-[10px] font-semibold text-white truncate">{img.name}</div>
                            {groupLabel && (
                              <div className="text-[9px] text-white/75 truncate">{groupLabel}</div>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Re-Scan Website Modal */}
      {showRescanModal && (
        <SiteScannerOnboarding
          churchId={churchId}
          churchName={config.brand.churchName}
          defaultUrl={config.sourceUrl || ''}
          isModal
          onClose={() => setShowRescanModal(false)}
          onCompleted={() => {
            setShowRescanModal(false);
            loadStudio();
          }}
          onOpenAiPageBuilder={url => {
            setShowRescanModal(false);
            setAiPageBuilderInitialUrl(url || '');
            setAiPageBuilderOpen(true);
          }}
        />
      )}

      {/* AI Tenant Page Builder Modal */}
      {aiPageBuilderOpen && (
        <AiPageBuilderModal
          churchId={churchId}
          churchName={config.brand.churchName}
          pages={pages}
          activePage={activePage}
          tools={tools}
          initialUrl={aiPageBuilderInitialUrl}
          onClose={() => setAiPageBuilderOpen(false)}
          onCommitted={({ page, navigation, mode }) => {
            setAiPageBuilderOpen(false);
            draftSaveQueue.cancelPage(page.id);
            setPages(prev => {
              const exists = prev.some(p => p.id === page.id);
              return exists ? prev.map(p => (p.id === page.id ? page : p)) : [...prev, page];
            });
            if (Array.isArray(navigation)) {
              setConfig(prev => (prev ? { ...prev, navigation } : prev));
            }
            switchToPage(page.id);
            showToast(
              mode === 'create'
                ? `AI built new page "${page.navLabel || page.title}" (${page.slug})`
                : mode === 'append'
                ? `Added AI sections to "${page.navLabel || page.title}"`
                : `Rebuilt "${page.navLabel || page.title}" with AI`
            );
          }}
        />
      )}

      {/* AI Website Reviewer & Automated Builder Modal */}
      {aiReviewerOpen && (
        <AiWebsiteReviewerModal
          churchId={churchId}
          churchName={config.brand.churchName}
          onBeforeMutate={async () => {
            await Promise.all([flushPendingMenuPatch(), draftSaveQueue.flushAll()]);
          }}
          onClose={() => setAiReviewerOpen(false)}
          onAppliedChanges={result => {
            draftSaveQueue.clearAll();
            if (result.config) setConfig(result.config);
            if (Array.isArray(result.pages)) setPages(result.pages);
            setHistoryPast([]);
            setHistoryFuture([]);
            if (result.summary) showToast(result.summary);
          }}
          onNavigateToTarget={(pageId, blockId) => {
            switchToPage(pageId, blockId || null);
          }}
        />
      )}

      {/* Edit Page Name & URL Slug Modal */}
      {editingSettingsPage && (
        <PageSettingsModal
          key={editingSettingsPage.id}
          page={editingSettingsPage}
          pages={pages}
          config={config}
          subdomainBase={platformMeta.subdomainBase}
          onClose={() => setEditingPageSettingsId(null)}
          onSave={handleSavePageSettings}
        />
      )}

      {/* Save Section to Reusable Library Modal */}
      {savingSectionBlock && activePage && (
        <SaveSectionModal
          key={savingSectionBlock.id}
          block={savingSectionBlock}
          blockTypeLabel={getBlockTypeLabel(savingSectionBlock.type)}
          sourcePage={activePage}
          onClose={() => setSavingSectionBlockId(null)}
          onSave={handleSaveSectionToLibrary}
        />
      )}

      {/* Move or Copy Section to Another Page Modal */}
      {transferringBlock && activePage && (
        <TransferSectionModal
          key={transferringBlock.id}
          block={transferringBlock}
          blockTypeLabel={getBlockTypeLabel(transferringBlock.type)}
          sourcePage={activePage}
          pages={pages}
          onClose={() => setTransferringBlockId(null)}
          onTransfer={handleTransferSection}
        />
      )}
    </div>
  );
};
