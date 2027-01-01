/**
 * Visual Top Menu & Footer Menu Manager for Barnabas Website Studio.
 *
 * Supports:
 * - Drag-and-drop & arrow reordering of top-level items and nested submenu items
 * - Creating top-level dropdown folders (folder-only or linked to a landing page)
 * - Nesting existing pages/links under any dropdown & promoting submenu items back to top level
 * - Custom menu labels independent of page titles + optional 1-line dropdown subtitles
 * - Adding internal pages, external URLs (open in new tab), and section anchor links (/#...)
 * - Customizing or hiding the highlighted Header CTA button (e.g. Give / Plan a Visit)
 * - Crowded-header guardrail warning + Reset to default from pages
 * - Full Footer Menu column & link editor
 */
import React, { useMemo, useState } from 'react';
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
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
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  CornerLeftUp,
  ExternalLink,
  FileText,
  FolderPlus,
  GripVertical,
  Hash,
  Link2,
  Menu,
  Pencil,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  buildDefaultFooterColumns,
  buildDefaultNavigationFromPages,
  getHeaderRegularLinkCount,
  hasHomeInNavigation,
  isHomeNavItem,
  isPageInNavigation,
  moveArrayItem,
  moveChildToAnotherParent,
  nestTopLevelItemUnderParent,
  normalizeInternalNavHref,
  promoteChildToTopLevel,
  sanitizeNavHref,
} from '../../shared/siteNavigation';
import type {
  FooterSocialPlacement,
  FooterSocialStyle,
  SiteFooterColumn,
  SiteFooterLink,
  SiteFooterSocialConfig,
  SiteNavChildItem,
  SiteNavItem,
  SitePage,
} from '../../types/siteBuilder';
import { resolveFooterSocialConfig } from '../../shared/siteToolHelpers';

interface SiteMenuManagerProps {
  navigation: SiteNavItem[];
  footerColumns: SiteFooterColumn[];
  footerSocial?: SiteFooterSocialConfig;
  socialLinksCount?: number;
  hideHeaderCta: boolean;
  givingUrl?: string;
  pages: SitePage[];
  onUpdateNavigation: (
    nextNavigation: SiteNavItem[],
    options?: { hideHeaderCta?: boolean; markCustomManaged?: boolean; toastMessage?: string }
  ) => void;
  onToggleHomeInNav: (show: boolean) => void;
  onUpdateFooterColumns: (nextColumns: SiteFooterColumn[], toastMessage?: string) => void;
  onUpdateFooterSocial?: (next: SiteFooterSocialConfig) => void;
  onOpenInfoTab?: () => void;
}

type ManagerSubTab = 'top' | 'footer';
type AddMode = null | 'page' | 'folder' | 'link';

function makeNavId(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 8)}`;
}

function isAnchorHref(href?: string): boolean {
  const s = String(href || '').trim();
  return s.startsWith('#') || s.includes('#');
}

interface SortableTopNavRowProps {
  item: SiteNavItem;
  index: number;
  total: number;
  isEditing: boolean;
  onToggleEdit: () => void;
  onMoveDelta: (delta: -1 | 1) => void;
  onDelete: () => void;
  children?: React.ReactNode;
}

const SortableTopNavRow: React.FC<SortableTopNavRowProps> = ({
  item,
  index,
  total,
  isEditing,
  onToggleEdit,
  onMoveDelta,
  onDelete,
  children,
}) => {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: item.id,
  });

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.55 : 1,
  };

  const childCount = Array.isArray(item.children) ? item.children.length : 0;
  const isDropdown = Boolean(item.isFolder) || childCount > 0;
  const isExt = Boolean(item.isExternal) || /^https?:\/\//i.test(item.href || '');
  const isAnchor = !isExt && isAnchorHref(item.href);

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`rounded-xl border transition ${
        isEditing
          ? 'border-indigo-500 bg-indigo-50/40 dark:bg-indigo-950/25'
          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
      }`}
    >
      <div className="p-2 flex items-center gap-1.5">
        <button
          type="button"
          {...attributes}
          {...listeners}
          title="Drag to reorder"
          aria-label={`Drag ${item.label} to reorder`}
          className="p-0.5 text-slate-400 hover:text-slate-600 cursor-grab active:cursor-grabbing shrink-0"
        >
          <GripVertical size={13} />
        </button>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
              {item.label}
            </span>
            {isDropdown && (
              <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 shrink-0">
                {childCount > 0 ? `▾ ${childCount}` : 'Folder'}
              </span>
            )}
            {isExt && (
              <span title="External link" className="text-slate-400 shrink-0">
                <ExternalLink size={10} />
              </span>
            )}
            {isAnchor && (
              <span title="Section anchor" className="text-slate-400 shrink-0">
                <Hash size={10} />
              </span>
            )}
          </div>
          <div className="text-[10px] font-mono text-slate-400 truncate">
            {item.href ? item.href : 'Dropdown folder (no link)'}
          </div>
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            disabled={index === 0}
            onClick={() => onMoveDelta(-1)}
            title="Move up"
            aria-label={`Move ${item.label} up`}
            className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 disabled:opacity-25"
          >
            <ChevronUp size={12} />
          </button>
          <button
            type="button"
            disabled={index === total - 1}
            onClick={() => onMoveDelta(1)}
            title="Move down"
            aria-label={`Move ${item.label} down`}
            className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 disabled:opacity-25"
          >
            <ChevronDown size={12} />
          </button>
          <button
            type="button"
            onClick={onToggleEdit}
            title={isEditing ? 'Close editor' : `Edit "${item.label}"`}
            aria-label={`Edit ${item.label}`}
            className={`p-1 rounded transition ${
              isEditing
                ? 'bg-indigo-600 text-white'
                : 'text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400'
            }`}
          >
            <Pencil size={11} />
          </button>
          <button
            type="button"
            onClick={onDelete}
            title={`Remove "${item.label}" from menu`}
            aria-label={`Remove ${item.label}`}
            className="p-1 text-slate-400 hover:text-red-500"
          >
            <Trash2 size={11} />
          </button>
        </div>
      </div>
      {children}
    </div>
  );
};

export const SiteMenuManager: React.FC<SiteMenuManagerProps> = ({
  navigation,
  footerColumns,
  footerSocial,
  socialLinksCount = 0,
  hideHeaderCta,
  givingUrl,
  pages,
  onUpdateNavigation,
  onToggleHomeInNav,
  onUpdateFooterColumns,
  onUpdateFooterSocial,
  onOpenInfoTab,
}) => {
  const [subTab, setSubTab] = useState<ManagerSubTab>('top');

  // Top Menu UI state
  const [addMode, setAddMode] = useState<AddMode>(null);
  const [addTargetParentId, setAddTargetParentId] = useState<string>('');
  const [newLabel, setNewLabel] = useState('');
  const [newHref, setNewHref] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [newExternal, setNewExternal] = useState(false);
  const [newFolderLandingSlug, setNewFolderLandingSlug] = useState('');
  const [selectedPageSlug, setSelectedPageSlug] = useState('');

  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [editingChildKey, setEditingChildKey] = useState<string | null>(null); // `${parentId}::${childId}`
  const [addingChildToParentId, setAddingChildToParentId] = useState<string | null>(null);
  const [childAddSource, setChildAddSource] = useState<'page' | 'existing' | 'custom'>('page');
  const [childPageSlug, setChildPageSlug] = useState('');
  const [childExistingId, setChildExistingId] = useState('');
  const [childLabel, setChildLabel] = useState('');
  const [childHref, setChildHref] = useState('');
  const [childDesc, setChildDesc] = useState('');
  const [childExt, setChildExt] = useState(false);

  // Footer Menu UI state
  const [addingFooterLinkColIdx, setAddingFooterLinkColIdx] = useState<number | null>(null);
  const [footerLinkMode, setFooterLinkMode] = useState<'page' | 'custom'>('page');
  const [footerPageSlug, setFooterPageSlug] = useState('');
  const [footerLinkLabel, setFooterLinkLabel] = useState('');
  const [footerLinkHref, setFooterLinkHref] = useState('');
  const [footerLinkExt, setFooterLinkExt] = useState(false);
  const [editingFooterKey, setEditingFooterKey] = useState<string | null>(null); // `${colIdx}::${linkIdx}`

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const enabledPages = useMemo(
    () => pages.filter(p => p.id === 'home' || p.slug === '/' || p.enabled !== false),
    [pages]
  );

  const regularItems = useMemo(() => navigation.filter(n => !n.isCta), [navigation]);
  const ctaItem = useMemo(() => navigation.find(n => n.isCta) || null, [navigation]);
  const regularLinkCount = getHeaderRegularLinkCount(navigation);
  const homeInNav = hasHomeInNavigation(navigation);

  // Helper to commit regularItems while keeping the CTA item at the end
  const commitRegularItems = (nextRegular: SiteNavItem[], toastMessage?: string) => {
    const nextNav = ctaItem ? [...nextRegular, ctaItem] : nextRegular;
    onUpdateNavigation(nextNav, { markCustomManaged: true, toastMessage });
  };

  const resetAddForm = () => {
    setAddMode(null);
    setAddTargetParentId('');
    setNewLabel('');
    setNewHref('');
    setNewDescription('');
    setNewExternal(false);
    setNewFolderLandingSlug('');
    setSelectedPageSlug('');
  };

  const resetChildAddForm = () => {
    setAddingChildToParentId(null);
    setChildAddSource('page');
    setChildPageSlug('');
    setChildExistingId('');
    setChildLabel('');
    setChildHref('');
    setChildDesc('');
    setChildExt(false);
  };

  const handleTopDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = regularItems.findIndex(i => i.id === active.id);
    const newIndex = regularItems.findIndex(i => i.id === over.id);
    if (oldIndex < 0 || newIndex < 0) return;
    commitRegularItems(arrayMove(regularItems, oldIndex, newIndex));
  };

  const handleAddTopSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (addMode === 'folder') {
      const label = newLabel.trim().slice(0, 50);
      if (!label) return;
      const landingHref = newFolderLandingSlug ? sanitizeNavHref(newFolderLandingSlug) : '';
      const folderItem: SiteNavItem = {
        id: makeNavId('nav_folder'),
        label,
        href: landingHref,
        isFolder: !landingHref,
        children: [],
      };
      commitRegularItems([...regularItems, folderItem], `Created "${label}" dropdown menu`);
      setAddingChildToParentId(folderItem.id);
      resetAddForm();
      return;
    }

    if (addMode === 'page') {
      const page = enabledPages.find(p => p.slug === selectedPageSlug);
      if (!page) return;
      const label = (newLabel.trim() || page.navLabel || page.title || 'Page').slice(0, 50);
      const href = page.slug;
      if (addTargetParentId) {
        const child: SiteNavChildItem = {
          id: makeNavId(`nav_${page.id}`),
          label,
          href,
          ...(newDescription.trim() ? { description: newDescription.trim().slice(0, 90) } : {}),
        };
        const nextRegular = regularItems.map(item =>
          item.id === addTargetParentId
            ? { ...item, children: [...(item.children || []), child] }
            : item
        );
        commitRegularItems(nextRegular, `Added "${label}" under dropdown`);
      } else {
        const newItem: SiteNavItem = {
          id: page.slug === '/' ? 'nav_home' : makeNavId(`nav_${page.id}`),
          label,
          href,
        };
        const nextRegular = page.slug === '/' ? [newItem, ...regularItems.filter(i => !isHomeNavItem(i))] : [...regularItems, newItem];
        commitRegularItems(nextRegular, `Added "${label}" to top menu`);
      }
      resetAddForm();
      return;
    }

    if (addMode === 'link') {
      const label = newLabel.trim().slice(0, 50);
      const rawHref = newHref.trim();
      const formattedHref =
        rawHref.startsWith('/') || rawHref.startsWith('#') || /^(https?:\/\/|mailto:|tel:)/i.test(rawHref)
          ? rawHref
          : `https://${rawHref}`;
      const href = sanitizeNavHref(formattedHref);
      if (!label || !href) return;
      const isExt = newExternal || /^https?:\/\//i.test(href);

      if (addTargetParentId) {
        const child: SiteNavChildItem = {
          id: makeNavId('nav_link'),
          label,
          href,
          ...(newDescription.trim() ? { description: newDescription.trim().slice(0, 90) } : {}),
          ...(isExt ? { isExternal: true } : {}),
        };
        const nextRegular = regularItems.map(item =>
          item.id === addTargetParentId
            ? { ...item, children: [...(item.children || []), child] }
            : item
        );
        commitRegularItems(nextRegular, `Added "${label}" under dropdown`);
      } else {
        const newItem: SiteNavItem = {
          id: makeNavId('nav_link'),
          label,
          href,
          ...(isExt ? { isExternal: true } : {}),
        };
        commitRegularItems([...regularItems, newItem], `Added "${label}" to top menu`);
      }
      resetAddForm();
    }
  };

  const handleAddChildSubmit = (e: React.FormEvent, parentId: string) => {
    e.preventDefault();
    if (childAddSource === 'existing') {
      if (!childExistingId) return;
      const nextNav = nestTopLevelItemUnderParent(navigation, childExistingId, parentId);
      onUpdateNavigation(nextNav, { markCustomManaged: true, toastMessage: 'Moved item into dropdown' });
      resetChildAddForm();
      return;
    }

    let label = '';
    let href = '';
    let isExt = false;

    if (childAddSource === 'page') {
      const page = enabledPages.find(p => p.slug === childPageSlug);
      if (!page) return;
      label = (childLabel.trim() || page.navLabel || page.title || 'Page').slice(0, 50);
      href = page.slug;
    } else {
      label = childLabel.trim().slice(0, 50);
      const rawHref = childHref.trim();
      const formattedHref =
        rawHref.startsWith('/') || rawHref.startsWith('#') || /^(https?:\/\/|mailto:|tel:)/i.test(rawHref)
          ? rawHref
          : `https://${rawHref}`;
      href = sanitizeNavHref(formattedHref);
      isExt = childExt || /^https?:\/\//i.test(href);
    }

    if (!label || !href) return;

    const newChild: SiteNavChildItem = {
      id: makeNavId('nav_sub'),
      label,
      href,
      ...(childDesc.trim() ? { description: childDesc.trim().slice(0, 90) } : {}),
      ...(isExt ? { isExternal: true } : {}),
    };

    const nextRegular = regularItems.map(item =>
      item.id === parentId ? { ...item, children: [...(item.children || []), newChild] } : item
    );
    commitRegularItems(nextRegular, `Added "${label}" to dropdown`);
    resetChildAddForm();
  };

  const handleUpdateTopItem = (itemId: string, patch: Partial<SiteNavItem>) => {
    const nextRegular = regularItems.map(item => (item.id === itemId ? { ...item, ...patch } : item));
    commitRegularItems(nextRegular);
  };

  const handleUpdateChildItem = (parentId: string, childId: string, patch: Partial<SiteNavChildItem>) => {
    const nextRegular = regularItems.map(item => {
      if (item.id !== parentId) return item;
      return {
        ...item,
        children: (item.children || []).map(c => (c.id === childId ? { ...c, ...patch } : c)),
      };
    });
    commitRegularItems(nextRegular);
  };

  const handleMoveChild = (parentId: string, fromIdx: number, toIdx: number) => {
    const nextRegular = regularItems.map(item => {
      if (item.id !== parentId) return item;
      return { ...item, children: moveArrayItem(item.children || [], fromIdx, toIdx) };
    });
    commitRegularItems(nextRegular);
  };

  const handleDeleteChild = (parentId: string, childId: string) => {
    const nextRegular = regularItems.map(item => {
      if (item.id !== parentId) return item;
      const remaining = (item.children || []).filter(c => c.id !== childId);
      const updated: SiteNavItem = { ...item };
      if (remaining.length > 0 || item.isFolder) updated.children = remaining;
      else delete updated.children;
      return updated;
    });
    commitRegularItems(nextRegular, 'Removed submenu item');
  };

  // CTA button handlers
  const effectiveCtaEnabled = !hideHeaderCta && Boolean(ctaItem || givingUrl);
  const effectiveCtaLabel = ctaItem?.label || 'Give';
  const effectiveCtaHref = ctaItem?.href || givingUrl || '/visit';
  const effectiveCtaExternal =
    ctaItem !== null ? Boolean(ctaItem.isExternal) : Boolean(givingUrl && /^https?:\/\//i.test(givingUrl));

  const handleToggleCtaEnabled = (enabled: boolean) => {
    if (!enabled) {
      const withoutCta = navigation.filter(n => !n.isCta);
      onUpdateNavigation(withoutCta, {
        hideHeaderCta: true,
        markCustomManaged: true,
        toastMessage: 'Hid header CTA button',
      });
    } else {
      const href = sanitizeNavHref(effectiveCtaHref) || '/visit';
      const nextCta: SiteNavItem = {
        id: ctaItem?.id || 'nav_give',
        label: effectiveCtaLabel || 'Give',
        href,
        isExternal: /^https?:\/\//i.test(href),
        isCta: true,
      };
      onUpdateNavigation([...regularItems, nextCta], {
        hideHeaderCta: false,
        markCustomManaged: true,
        toastMessage: `Enabled "${nextCta.label}" header button`,
      });
    }
  };

  const handlePatchCta = (patch: Partial<SiteNavItem>) => {
    const currentHref = patch.href !== undefined ? patch.href : effectiveCtaHref;
    const cleanHref = sanitizeNavHref(currentHref) || '/visit';
    const nextCta: SiteNavItem = {
      id: ctaItem?.id || 'nav_give',
      label: (patch.label !== undefined ? patch.label : effectiveCtaLabel).slice(0, 32) || 'Give',
      href: cleanHref,
      isExternal:
        patch.isExternal !== undefined ? patch.isExternal : /^https?:\/\//i.test(cleanHref),
      isCta: true,
    };
    onUpdateNavigation([...regularItems, nextCta], {
      hideHeaderCta: false,
      markCustomManaged: true,
    });
  };

  // Footer Menu handlers
  const handleAddFooterColumn = () => {
    if (footerColumns.length >= 4) return;
    const nextCols: SiteFooterColumn[] = [
      ...footerColumns,
      { title: 'Resources', links: [] },
    ];
    onUpdateFooterColumns(nextCols, 'Added footer menu column');
  };

  const handleAddFooterLinkSubmit = (e: React.FormEvent, colIdx: number) => {
    e.preventDefault();
    let label = '';
    let href = '';
    let isExt = false;

    if (footerLinkMode === 'page') {
      const page = enabledPages.find(p => p.slug === footerPageSlug);
      if (!page) return;
      label = (footerLinkLabel.trim() || page.navLabel || page.title || 'Page').slice(0, 50);
      href = page.slug;
    } else {
      label = footerLinkLabel.trim().slice(0, 50);
      const raw = footerLinkHref.trim();
      const formatted =
        raw.startsWith('/') || raw.startsWith('#') || /^(https?:\/\/|mailto:|tel:)/i.test(raw)
          ? raw
          : `https://${raw}`;
      href = sanitizeNavHref(formatted);
      isExt = footerLinkExt || /^https?:\/\//i.test(href);
    }

    if (!label || !href) return;
    const newLink: SiteFooterLink = { label, href, ...(isExt ? { isExternal: true } : {}) };
    const nextCols = footerColumns.map((col, idx) =>
      idx === colIdx ? { ...col, links: [...col.links, newLink] } : col
    );
    onUpdateFooterColumns(nextCols, `Added "${label}" to footer`);
    setAddingFooterLinkColIdx(null);
    setFooterPageSlug('');
    setFooterLinkLabel('');
    setFooterLinkHref('');
    setFooterLinkExt(false);
  };

  return (
    <div className="space-y-4">
      {/* Top / Footer Sub-tab Switcher */}
      <div className="grid grid-cols-2 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 gap-1">
        <button
          type="button"
          onClick={() => setSubTab('top')}
          className={`py-1.5 rounded-lg text-[11px] font-bold transition ${
            subTab === 'top'
              ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-xs'
              : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'
          }`}
        >
          Top Menu ({regularLinkCount})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('footer')}
          className={`py-1.5 rounded-lg text-[11px] font-bold transition ${
            subTab === 'footer'
              ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-xs'
              : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'
          }`}
        >
          Footer ({footerColumns.length})
        </button>
      </div>

      {/* ═══════════════════ TOP MENU MANAGER ═══════════════════ */}
      {subTab === 'top' && (
        <div className="space-y-3.5">
          {/* Quick Home Toggle */}
          <div className="p-3 rounded-xl border border-indigo-200/80 dark:border-indigo-900/60 bg-indigo-50/40 dark:bg-indigo-950/20 space-y-1.5">
            <label className="flex items-center justify-between gap-2 text-xs font-bold cursor-pointer">
              <span className="inline-flex items-center gap-1.5">
                <Menu size={12} className="text-indigo-600 dark:text-indigo-400" />
                Show &quot;Home&quot; on top menu
              </span>
              <input
                type="checkbox"
                checked={homeInNav}
                onChange={e => onToggleHomeInNav(e.target.checked)}
              />
            </label>
            <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-snug">
              Drag items to reorder, create dropdown folders, or hover/click dropdowns in the canvas to preview.
            </p>
          </div>

          {/* Crowded Header Guardrail */}
          {regularLinkCount > 6 && (
            <div className="p-2.5 rounded-xl border border-amber-300/80 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/25 flex items-start gap-2">
              <AlertTriangle size={14} className="text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <p className="text-[10px] text-amber-900 dark:text-amber-200 leading-snug">
                <strong>{regularLinkCount} top-level links</strong> may crowd smaller laptop headers. Consider grouping related pages under a dropdown folder (5–6 top links is ideal).
              </p>
            </div>
          )}

          {/* Quick Add Action Buttons */}
          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onClick={() => {
                setAddMode(m => (m === 'page' ? null : 'page'));
                setSelectedPageSlug(
                  enabledPages.find(p => !isPageInNavigation(navigation, p.slug))?.slug ||
                    enabledPages[0]?.slug ||
                    '/'
                );
              }}
              className={`py-1.5 px-2 rounded-lg text-[10px] font-bold border inline-flex items-center justify-center gap-1 transition ${
                addMode === 'page'
                  ? 'border-indigo-500 bg-indigo-600 text-white'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:border-indigo-400'
              }`}
            >
              <FileText size={11} /> + Page
            </button>
            <button
              type="button"
              onClick={() => setAddMode(m => (m === 'folder' ? null : 'folder'))}
              className={`py-1.5 px-2 rounded-lg text-[10px] font-bold border inline-flex items-center justify-center gap-1 transition ${
                addMode === 'folder'
                  ? 'border-indigo-500 bg-indigo-600 text-white'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:border-indigo-400'
              }`}
            >
              <FolderPlus size={11} /> + Folder
            </button>
            <button
              type="button"
              onClick={() => setAddMode(m => (m === 'link' ? null : 'link'))}
              className={`py-1.5 px-2 rounded-lg text-[10px] font-bold border inline-flex items-center justify-center gap-1 transition ${
                addMode === 'link'
                  ? 'border-indigo-500 bg-indigo-600 text-white'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:border-indigo-400'
              }`}
            >
              <Link2 size={11} /> + Link
            </button>
          </div>

          {/* Inline Add Panel */}
          {addMode && (
            <form
              onSubmit={handleAddTopSubmit}
              className="p-3 rounded-xl border border-indigo-300 dark:border-indigo-800 bg-indigo-50/50 dark:bg-indigo-950/30 space-y-2"
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-indigo-700 dark:text-indigo-300">
                  {addMode === 'folder'
                    ? 'New Top-Level Dropdown'
                    : addMode === 'page'
                    ? 'Add Site Page to Menu'
                    : 'Add Custom URL or Anchor'}
                </span>
                <button type="button" onClick={resetAddForm} className="text-slate-400 hover:text-slate-600">
                  <X size={13} />
                </button>
              </div>

              {addMode === 'folder' && (
                <>
                  <input
                    type="text"
                    required
                    value={newLabel}
                    onChange={e => setNewLabel(e.target.value)}
                    placeholder="Dropdown title (e.g. About, Connect, Ministries)"
                    className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 mb-1">
                      Clicking title opens (optional)
                    </label>
                    <select
                      value={newFolderLandingSlug}
                      onChange={e => setNewFolderLandingSlug(e.target.value)}
                      className="w-full px-2 py-1.5 text-[11px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    >
                      <option value="">Folder only (opens submenu)</option>
                      {enabledPages.map(p => (
                        <option key={p.id} value={p.slug}>
                          Landing page: {p.navLabel || p.title} ({p.slug})
                        </option>
                      ))}
                    </select>
                  </div>
                </>
              )}

              {addMode === 'page' && (
                <>
                  <select
                    value={selectedPageSlug}
                    onChange={e => {
                      const slug = e.target.value;
                      setSelectedPageSlug(slug);
                      const found = enabledPages.find(p => p.slug === slug);
                      if (found && !newLabel.trim()) setNewLabel(found.navLabel || found.title);
                    }}
                    className="w-full px-2 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  >
                    {enabledPages.map(p => (
                      <option key={p.id} value={p.slug}>
                        {p.navLabel || p.title} ({p.slug})
                        {isPageInNavigation(navigation, p.slug) ? ' ✓' : ''}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={newLabel}
                    onChange={e => setNewLabel(e.target.value)}
                    placeholder="Custom menu label (optional)"
                    className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                </>
              )}

              {addMode === 'link' && (
                <>
                  <input
                    type="text"
                    required
                    value={newLabel}
                    onChange={e => setNewLabel(e.target.value)}
                    placeholder="Label (e.g. Church Center, Service Times)"
                    className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                  <input
                    type="text"
                    required
                    value={newHref}
                    onChange={e => {
                      setNewHref(e.target.value);
                      if (/^https?:\/\//i.test(e.target.value.trim())) setNewExternal(true);
                    }}
                    placeholder="https://... or /#service-times"
                    className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                  <label className="flex items-center gap-1.5 text-[11px] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={newExternal}
                      onChange={e => setNewExternal(e.target.checked)}
                    />
                    Open in new tab
                  </label>
                </>
              )}

              {(addMode === 'page' || addMode === 'link') && regularItems.length > 0 && (
                <>
                  <select
                    value={addTargetParentId}
                    onChange={e => setAddTargetParentId(e.target.value)}
                    className="w-full px-2 py-1.5 text-[11px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  >
                    <option value="">Place at: Top level</option>
                    {regularItems.map(item => (
                      <option key={item.id} value={item.id}>
                        Nest under: {item.label} ▾
                      </option>
                    ))}
                  </select>
                  {addTargetParentId && (
                    <input
                      type="text"
                      maxLength={90}
                      value={newDescription}
                      onChange={e => setNewDescription(e.target.value)}
                      placeholder="Short dropdown subtitle (optional)"
                      className="w-full px-2.5 py-1.5 text-[11px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  )}
                </>
              )}

              <button
                type="submit"
                className="w-full py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition"
              >
                {addMode === 'folder' ? 'Create Dropdown Folder' : 'Add to Menu'}
              </button>
            </form>
          )}

          {/* Sortable Menu Tree */}
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleTopDragEnd}>
            <SortableContext items={regularItems.map(i => i.id)} strategy={verticalListSortingStrategy}>
              <div className="space-y-2">
                {regularItems.map((item, idx) => {
                  const isEditing = editingItemId === item.id;
                  const children = Array.isArray(item.children) ? item.children : [];
                  const isDropdown = Boolean(item.isFolder) || children.length > 0;
                  const canNestUnderOthers = children.length === 0 && !item.isFolder && regularItems.length > 1;
                  const otherTopItems = regularItems.filter(other => other.id !== item.id);
                  const nestableTopItems = regularItems.filter(
                    other =>
                      other.id !== item.id &&
                      !other.isFolder &&
                      (!Array.isArray(other.children) || other.children.length === 0) &&
                      Boolean(other.href)
                  );
                  const isMatchingPage = enabledPages.some(
                    p => normalizeInternalNavHref(p.slug) === normalizeInternalNavHref(item.href)
                  );

                  return (
                    <SortableTopNavRow
                      key={item.id}
                      item={item}
                      index={idx}
                      total={regularItems.length}
                      isEditing={isEditing}
                      onToggleEdit={() => setEditingItemId(prev => (prev === item.id ? null : item.id))}
                      onMoveDelta={delta => {
                        const target = idx + delta;
                        if (target < 0 || target >= regularItems.length) return;
                        commitRegularItems(moveArrayItem(regularItems, idx, target));
                      }}
                      onDelete={() => {
                        if (isHomeNavItem(item)) {
                          onToggleHomeInNav(false);
                          return;
                        }
                        commitRegularItems(
                          regularItems.filter(i => i.id !== item.id),
                          `Removed "${item.label}" from top menu`
                        );
                        if (editingItemId === item.id) setEditingItemId(null);
                      }}
                    >
                      {/* Inline Top-Level Item Editor */}
                      {isEditing && (
                        <div className="px-2.5 pb-2.5 pt-2 border-t border-indigo-200/70 dark:border-indigo-900/60 space-y-2 bg-white/80 dark:bg-slate-900/70 rounded-b-xl">
                          <div>
                            <label className="block text-[10px] font-bold text-slate-500 mb-0.5">
                              Menu Label
                            </label>
                            <input
                              type="text"
                              maxLength={50}
                              value={item.label}
                              onChange={e => handleUpdateTopItem(item.id, { label: e.target.value })}
                              className="w-full px-2 py-1 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                            />
                          </div>

                          <div>
                            <label className="block text-[10px] font-bold text-slate-500 mb-0.5">
                              Link Destination
                            </label>
                            <select
                              value={
                                !item.href
                                  ? '__folder__'
                                  : isMatchingPage && !item.isExternal
                                  ? normalizeInternalNavHref(item.href) || '__custom__'
                                  : '__custom__'
                              }
                              onChange={e => {
                                const val = e.target.value;
                                if (val === '__folder__') {
                                  handleUpdateTopItem(item.id, {
                                    href: '',
                                    isFolder: true,
                                    isExternal: false,
                                    children: Array.isArray(item.children) ? item.children : [],
                                  });
                                } else if (val === '__custom__') {
                                  handleUpdateTopItem(item.id, {
                                    href: item.href || 'https://',
                                    isFolder: false,
                                  });
                                } else {
                                  handleUpdateTopItem(item.id, {
                                    href: val,
                                    isFolder: false,
                                    isExternal: false,
                                  });
                                }
                              }}
                              className="w-full px-2 py-1 text-[11px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                            >
                              <option value="__folder__">Dropdown folder only (no page link)</option>
                              <optgroup label="Site Pages">
                                {enabledPages.map(p => (
                                  <option key={p.id} value={p.slug}>
                                    {p.navLabel || p.title} ({p.slug})
                                  </option>
                                ))}
                              </optgroup>
                              <option value="__custom__">Custom URL or Anchor (https:// or /#...)</option>
                            </select>
                          </div>

                          {item.href && (!isMatchingPage || item.isExternal) && (
                            <div className="space-y-1.5">
                              <input
                                type="text"
                                value={item.href}
                                onChange={e => handleUpdateTopItem(item.id, { href: e.target.value })}
                                placeholder="https://... or /#section"
                                className="w-full px-2 py-1 text-[11px] font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                              />
                              <label className="flex items-center gap-1.5 text-[10px] cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={Boolean(item.isExternal)}
                                  onChange={e =>
                                    handleUpdateTopItem(item.id, { isExternal: e.target.checked })
                                  }
                                />
                                Open in new tab
                              </label>
                            </div>
                          )}

                          {/* Nest under another item */}
                          {canNestUnderOthers && (
                            <div>
                              <label className="block text-[10px] font-bold text-slate-500 mb-0.5">
                                Nest Under Another Menu Item
                              </label>
                              <select
                                value=""
                                onChange={e => {
                                  if (!e.target.value) return;
                                  const nextNav = nestTopLevelItemUnderParent(
                                    navigation,
                                    item.id,
                                    e.target.value
                                  );
                                  onUpdateNavigation(nextNav, {
                                    markCustomManaged: true,
                                    toastMessage: `Moved "${item.label}" into dropdown`,
                                  });
                                  setEditingItemId(null);
                                }}
                                className="w-full px-2 py-1 text-[11px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                              >
                                <option value="">Keep at top level...</option>
                                {otherTopItems.map(target => (
                                  <option key={target.id} value={target.id}>
                                    Move under &ldquo;{target.label}&rdquo; ▾
                                  </option>
                                ))}
                              </select>
                            </div>
                          )}

                          {!isDropdown && (
                            <button
                              type="button"
                              onClick={() => {
                                handleUpdateTopItem(item.id, { children: [] });
                                setAddingChildToParentId(item.id);
                                setChildPageSlug(enabledPages[0]?.slug || '/');
                                setEditingItemId(null);
                              }}
                              className="w-full py-1.5 rounded-lg border border-dashed border-indigo-300 dark:border-indigo-700 text-[10px] font-bold text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 inline-flex items-center justify-center gap-1"
                            >
                              <Plus size={11} /> Add Submenu Items Under &ldquo;{item.label}&rdquo;
                            </button>
                          )}
                        </div>
                      )}

                      {/* Nested Dropdown Children Tree */}
                      {(isDropdown || addingChildToParentId === item.id) && (
                        <div className="px-2 pb-2 pt-1.5 border-t border-slate-100 dark:border-slate-800/80 bg-slate-50/70 dark:bg-slate-950/30 rounded-b-xl space-y-1.5">
                          {children.length === 0 && addingChildToParentId !== item.id && (
                            <p className="text-[10px] text-slate-400 italic px-1.5 py-0.5">
                              No items under this folder yet. Add one below so it appears in the header.
                            </p>
                          )}

                          {children.map((child, cIdx) => {
                            const cKey = `${item.id}::${child.id}`;
                            const isChildEditing = editingChildKey === cKey;
                            const childMatchesPage = enabledPages.some(
                              p => normalizeInternalNavHref(p.slug) === normalizeInternalNavHref(child.href)
                            );

                            return (
                              <div
                                key={child.id}
                                className="ml-2 pl-2 border-l-2 border-indigo-200 dark:border-indigo-800/80 space-y-1"
                              >
                                <div className="p-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-1.5">
                                  <div className="min-w-0 flex-1">
                                    <div className="text-[11px] font-semibold text-slate-800 dark:text-slate-100 truncate flex items-center gap-1">
                                      <span className="truncate">{child.label}</span>
                                      {child.isExternal && <ExternalLink size={9} className="text-slate-400 shrink-0" />}
                                    </div>
                                    {child.description ? (
                                      <div className="text-[9px] text-slate-500 truncate">{child.description}</div>
                                    ) : (
                                      <div className="text-[9px] font-mono text-slate-400 truncate">{child.href}</div>
                                    )}
                                  </div>
                                  <div className="flex items-center gap-0.5 shrink-0">
                                    <button
                                      type="button"
                                      disabled={cIdx === 0}
                                      onClick={() => handleMoveChild(item.id, cIdx, cIdx - 1)}
                                      title="Move up"
                                      className="p-0.5 text-slate-400 hover:text-slate-700 disabled:opacity-25"
                                    >
                                      <ChevronUp size={11} />
                                    </button>
                                    <button
                                      type="button"
                                      disabled={cIdx === children.length - 1}
                                      onClick={() => handleMoveChild(item.id, cIdx, cIdx + 1)}
                                      title="Move down"
                                      className="p-0.5 text-slate-400 hover:text-slate-700 disabled:opacity-25"
                                    >
                                      <ChevronDown size={11} />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const nextNav = promoteChildToTopLevel(navigation, item.id, child.id);
                                        onUpdateNavigation(nextNav, {
                                          markCustomManaged: true,
                                          toastMessage: `Moved "${child.label}" to top level`,
                                        });
                                      }}
                                      title="Promote to top level"
                                      className="p-0.5 text-slate-400 hover:text-indigo-600"
                                    >
                                      <CornerLeftUp size={11} />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setEditingChildKey(prev => (prev === cKey ? null : cKey))
                                      }
                                      title="Edit submenu item"
                                      className={`p-0.5 rounded ${
                                        isChildEditing
                                          ? 'bg-indigo-600 text-white'
                                          : 'text-slate-400 hover:text-indigo-600'
                                      }`}
                                    >
                                      <Pencil size={10} />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteChild(item.id, child.id)}
                                      title="Remove submenu item"
                                      className="p-0.5 text-slate-400 hover:text-red-500"
                                    >
                                      <Trash2 size={10} />
                                    </button>
                                  </div>
                                </div>

                                {isChildEditing && (
                                  <div className="p-2 rounded-lg bg-indigo-50/60 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800 space-y-1.5">
                                    <input
                                      type="text"
                                      maxLength={50}
                                      value={child.label}
                                      onChange={e =>
                                        handleUpdateChildItem(item.id, child.id, { label: e.target.value })
                                      }
                                      placeholder="Item label"
                                      className="w-full px-2 py-1 text-[11px] rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                                    />
                                    <input
                                      type="text"
                                      maxLength={90}
                                      value={child.description || ''}
                                      onChange={e =>
                                        handleUpdateChildItem(item.id, child.id, {
                                          description: e.target.value || undefined,
                                        })
                                      }
                                      placeholder="Subtitle (e.g. Sundays at 9 & 11 AM)"
                                      className="w-full px-2 py-1 text-[10px] rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                                    />
                                    <select
                                      value={
                                        childMatchesPage && !child.isExternal
                                          ? normalizeInternalNavHref(child.href) || '__custom__'
                                          : '__custom__'
                                      }
                                      onChange={e => {
                                        if (e.target.value === '__custom__') {
                                          handleUpdateChildItem(item.id, child.id, {
                                            href: child.href || 'https://',
                                          });
                                        } else {
                                          handleUpdateChildItem(item.id, child.id, {
                                            href: e.target.value,
                                            isExternal: false,
                                          });
                                        }
                                      }}
                                      className="w-full px-2 py-1 text-[10px] rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                                    >
                                      <optgroup label="Site Pages">
                                        {enabledPages.map(p => (
                                          <option key={p.id} value={p.slug}>
                                            {p.navLabel || p.title} ({p.slug})
                                          </option>
                                        ))}
                                      </optgroup>
                                      <option value="__custom__">Custom URL / Anchor</option>
                                    </select>
                                    {(!childMatchesPage || child.isExternal) && (
                                      <>
                                        <input
                                          type="text"
                                          value={child.href}
                                          onChange={e =>
                                            handleUpdateChildItem(item.id, child.id, { href: e.target.value })
                                          }
                                          placeholder="https://... or /#section"
                                          className="w-full px-2 py-1 text-[10px] font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                                        />
                                        <label className="flex items-center gap-1.5 text-[10px] cursor-pointer">
                                          <input
                                            type="checkbox"
                                            checked={Boolean(child.isExternal)}
                                            onChange={e =>
                                              handleUpdateChildItem(item.id, child.id, {
                                                isExternal: e.target.checked,
                                              })
                                            }
                                          />
                                          Open in new tab
                                        </label>
                                      </>
                                    )}
                                    {otherTopItems.length > 0 && (
                                      <select
                                        value=""
                                        onChange={e => {
                                          if (!e.target.value) return;
                                          const nextNav = moveChildToAnotherParent(
                                            navigation,
                                            item.id,
                                            child.id,
                                            e.target.value
                                          );
                                          onUpdateNavigation(nextNav, {
                                            markCustomManaged: true,
                                            toastMessage: `Moved "${child.label}" to another dropdown`,
                                          });
                                          setEditingChildKey(null);
                                        }}
                                        className="w-full px-2 py-1 text-[10px] rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                                      >
                                        <option value="">Move to another dropdown...</option>
                                        {otherTopItems.map(t => (
                                          <option key={t.id} value={t.id}>
                                            Move under &ldquo;{t.label}&rdquo;
                                          </option>
                                        ))}
                                      </select>
                                    )}
                                  </div>
                                )}
                              </div>
                            );
                          })}

                          {/* Add Child Inline Form */}
                          {addingChildToParentId === item.id ? (
                            <form
                              onSubmit={e => handleAddChildSubmit(e, item.id)}
                              className="ml-2 p-2 rounded-lg border border-indigo-300 dark:border-indigo-800 bg-white dark:bg-slate-900 space-y-1.5"
                            >
                              <div className="flex items-center justify-between">
                                <span className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400">
                                  Add under &ldquo;{item.label}&rdquo;
                                </span>
                                <button
                                  type="button"
                                  onClick={resetChildAddForm}
                                  className="text-slate-400 hover:text-slate-600"
                                >
                                  <X size={11} />
                                </button>
                              </div>
                              <div className="grid grid-cols-3 gap-1">
                                {(
                                  [
                                    { id: 'page', label: 'Page' },
                                    { id: 'existing', label: 'Move Item' },
                                    { id: 'custom', label: 'Custom URL' },
                                  ] as const
                                ).map(m => (
                                  <button
                                    key={m.id}
                                    type="button"
                                    onClick={() => {
                                      setChildAddSource(m.id);
                                      if (m.id === 'page' && !childPageSlug) {
                                        setChildPageSlug(enabledPages[0]?.slug || '/');
                                      }
                                      if (m.id === 'existing' && !childExistingId && nestableTopItems[0]) {
                                        setChildExistingId(nestableTopItems[0].id);
                                      }
                                    }}
                                    className={`py-1 rounded text-[9px] font-bold border transition ${
                                      childAddSource === m.id
                                        ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                                        : 'border-slate-200 dark:border-slate-700 text-slate-500'
                                    }`}
                                  >
                                    {m.label}
                                  </button>
                                ))}
                              </div>

                              {childAddSource === 'page' && (
                                <>
                                  <select
                                    value={childPageSlug}
                                    onChange={e => setChildPageSlug(e.target.value)}
                                    className="w-full px-2 py-1 text-[11px] rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                                  >
                                    {enabledPages.map(p => (
                                      <option key={p.id} value={p.slug}>
                                        {p.navLabel || p.title} ({p.slug})
                                      </option>
                                    ))}
                                  </select>
                                  <input
                                    type="text"
                                    value={childLabel}
                                    onChange={e => setChildLabel(e.target.value)}
                                    placeholder="Custom label (optional)"
                                    className="w-full px-2 py-1 text-[11px] rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                                  />
                                  <input
                                    type="text"
                                    maxLength={90}
                                    value={childDesc}
                                    onChange={e => setChildDesc(e.target.value)}
                                    placeholder="Dropdown subtitle (optional)"
                                    className="w-full px-2 py-1 text-[10px] rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                                  />
                                </>
                              )}

                              {childAddSource === 'existing' && (
                                <>
                                  {nestableTopItems.length === 0 ? (
                                    <p className="text-[10px] text-slate-500">
                                      No single top-level items left to move.
                                    </p>
                                  ) : (
                                    <select
                                      value={childExistingId || nestableTopItems[0]?.id || ''}
                                      onChange={e => setChildExistingId(e.target.value)}
                                      className="w-full px-2 py-1 text-[11px] rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                                    >
                                      {nestableTopItems.map(n => (
                                        <option key={n.id} value={n.id}>
                                          {n.label} ({n.href})
                                        </option>
                                      ))}
                                    </select>
                                  )}
                                </>
                              )}

                              {childAddSource === 'custom' && (
                                <>
                                  <input
                                    type="text"
                                    required
                                    value={childLabel}
                                    onChange={e => setChildLabel(e.target.value)}
                                    placeholder="Link label"
                                    className="w-full px-2 py-1 text-[11px] rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                                  />
                                  <input
                                    type="text"
                                    required
                                    value={childHref}
                                    onChange={e => {
                                      setChildHref(e.target.value);
                                      if (/^https?:\/\//i.test(e.target.value.trim())) setChildExt(true);
                                    }}
                                    placeholder="https://... or /#section"
                                    className="w-full px-2 py-1 text-[10px] font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                                  />
                                  <input
                                    type="text"
                                    maxLength={90}
                                    value={childDesc}
                                    onChange={e => setChildDesc(e.target.value)}
                                    placeholder="Dropdown subtitle (optional)"
                                    className="w-full px-2 py-1 text-[10px] rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                                  />
                                  <label className="flex items-center gap-1.5 text-[10px] cursor-pointer">
                                    <input
                                      type="checkbox"
                                      checked={childExt}
                                      onChange={e => setChildExt(e.target.checked)}
                                    />
                                    Open in new tab
                                  </label>
                                </>
                              )}

                              <button
                                type="submit"
                                disabled={childAddSource === 'existing' && nestableTopItems.length === 0}
                                className="w-full py-1 rounded bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] font-bold disabled:opacity-40"
                              >
                                {childAddSource === 'existing' ? 'Move Into Dropdown' : 'Add Submenu Item'}
                              </button>
                            </form>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                resetChildAddForm();
                                setAddingChildToParentId(item.id);
                                setChildPageSlug(
                                  enabledPages.find(p => !isPageInNavigation(navigation, p.slug))?.slug ||
                                    enabledPages[0]?.slug ||
                                    '/'
                                );
                                if (nestableTopItems[0]) setChildExistingId(nestableTopItems[0].id);
                              }}
                              className="ml-2 px-2 py-1 rounded-md text-[10px] font-bold text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 inline-flex items-center gap-1"
                            >
                              <Plus size={11} /> Add item under &ldquo;{item.label}&rdquo;
                            </button>
                          )}
                        </div>
                      )}
                    </SortableTopNavRow>
                  );
                })}
              </div>
            </SortableContext>
          </DndContext>

          {/* Header CTA Button Section */}
          <div className="p-3 rounded-xl border border-emerald-200/80 dark:border-emerald-900/50 bg-emerald-50/35 dark:bg-emerald-950/15 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1">
                <Sparkles size={11} /> Header Highlight Button
              </span>
              <input
                type="checkbox"
                aria-label="Show highlighted header button"
                checked={effectiveCtaEnabled}
                onChange={e => handleToggleCtaEnabled(e.target.checked)}
              />
            </div>

            {effectiveCtaEnabled ? (
              <div className="space-y-2">
                <input
                  type="text"
                  maxLength={32}
                  value={effectiveCtaLabel}
                  onChange={e => handlePatchCta({ label: e.target.value })}
                  placeholder="Button label (e.g. Give, Plan a Visit)"
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
                <select
                  value={
                    enabledPages.some(
                      p => normalizeInternalNavHref(p.slug) === normalizeInternalNavHref(effectiveCtaHref)
                    ) && !effectiveCtaExternal
                      ? normalizeInternalNavHref(effectiveCtaHref) || '__custom__'
                      : '__custom__'
                  }
                  onChange={e => {
                    if (e.target.value === '__custom__') {
                      handlePatchCta({
                        href: givingUrl || 'https://',
                        isExternal: true,
                      });
                    } else {
                      handlePatchCta({
                        href: e.target.value,
                        isExternal: false,
                      });
                    }
                  }}
                  className="w-full px-2 py-1.5 text-[11px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                >
                  <optgroup label="Site Pages">
                    {enabledPages.map(p => (
                      <option key={p.id} value={p.slug}>
                        {p.navLabel || p.title} ({p.slug})
                      </option>
                    ))}
                  </optgroup>
                  <option value="__custom__">External / Giving URL</option>
                </select>
                {(!enabledPages.some(
                  p => normalizeInternalNavHref(p.slug) === normalizeInternalNavHref(effectiveCtaHref)
                ) ||
                  effectiveCtaExternal) && (
                  <>
                    <input
                      type="text"
                      value={effectiveCtaHref}
                      onChange={e => handlePatchCta({ href: e.target.value })}
                      placeholder="https://yourchurch.churchcenter.com/giving"
                      className="w-full px-2.5 py-1.5 text-[11px] font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                    <label className="flex items-center gap-1.5 text-[10px] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={effectiveCtaExternal}
                        onChange={e => handlePatchCta({ isExternal: e.target.checked })}
                      />
                      Open in new tab
                    </label>
                  </>
                )}
              </div>
            ) : (
              <p className="text-[10px] text-slate-500">
                Hidden. Toggle on to show a highlighted button (like Give or Plan a Visit) in the header.
              </p>
            )}
          </div>

          {/* Reset Top Menu */}
          <button
            type="button"
            onClick={() => {
              if (!confirm('Reset top menu back to the default links from your enabled pages?')) return;
              const resetNav = buildDefaultNavigationFromPages(pages, givingUrl, homeInNav);
              onUpdateNavigation(resetNav, {
                hideHeaderCta: false,
                markCustomManaged: false,
                toastMessage: 'Reset top menu from pages',
              });
            }}
            className="w-full py-1.5 px-3 rounded-lg border border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center justify-center gap-1.5 transition"
          >
            <RotateCcw size={11} /> Reset Top Menu From Pages
          </button>
        </div>
      )}

      {/* ═══════════════════ FOOTER MENU MANAGER ═══════════════════ */}
      {subTab === 'footer' && (() => {
        const fs = resolveFooterSocialConfig(footerSocial);
        const patchFs = (patch: Partial<SiteFooterSocialConfig>) => {
          onUpdateFooterSocial?.({ ...fs, ...patch });
        };
        return (
        <div className="space-y-3">
          <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-snug">
            Customize your footer link columns and social icon placement. Church address, service times, and social URLs sync from the Info tab.
          </p>

          {onUpdateFooterSocial && (
            <div className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-[11px] font-bold text-slate-800 dark:text-slate-100">
                    Footer Social Links
                  </div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400">
                    {socialLinksCount > 0
                      ? `${socialLinksCount} social ${socialLinksCount === 1 ? 'link' : 'links'} synced from Info`
                      : 'No social URLs added in Info yet'}
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={fs.enabled}
                  onChange={e => patchFs({ enabled: e.target.checked })}
                  aria-label="Show social links in footer"
                  className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
              </div>

              {fs.enabled && (
                <>
                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                      Placement
                    </label>
                    <div className="grid grid-cols-2 gap-1">
                      {(
                        [
                          { id: 'join_column', label: 'Under Join Us' },
                          { id: 'brand_column', label: 'Under Logo' },
                          { id: 'dedicated_bar', label: 'Top Footer Bar' },
                          { id: 'bottom_bar', label: 'Bottom Bar' },
                        ] as Array<{ id: FooterSocialPlacement; label: string }>
                      ).map(opt => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => patchFs({ placement: opt.id })}
                          className={`py-1 px-1.5 text-[10px] font-bold rounded-md border transition ${
                            fs.placement === opt.id
                              ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                      Icon Style
                    </label>
                    <div className="grid grid-cols-2 gap-1">
                      {(
                        [
                          { id: 'icons_circle', label: 'Circle Icons' },
                          { id: 'brand_circles', label: 'Brand Colors' },
                          { id: 'icons_rounded', label: 'Rounded Icons' },
                          { id: 'pills', label: 'Icon + Labels' },
                        ] as Array<{ id: FooterSocialStyle; label: string }>
                      ).map(opt => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => patchFs({ style: opt.id })}
                          className={`py-1 px-1.5 text-[10px] font-bold rounded-md border transition ${
                            fs.style === opt.id
                              ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {fs.placement === 'dedicated_bar' && (
                    <input
                      type="text"
                      value={fs.heading || ''}
                      onChange={e => patchFs({ heading: e.target.value })}
                      placeholder="Bar label (e.g. Follow Us)"
                      className="w-full px-2 py-1 text-[11px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  )}
                </>
              )}

              {onOpenInfoTab && (
                <button
                  type="button"
                  onClick={onOpenInfoTab}
                  className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline"
                >
                  {socialLinksCount > 0 ? 'Edit social URLs in Info →' : '+ Add social URLs in Info →'}
                </button>
              )}
            </div>
          )}

          <div className="space-y-2.5">
            {footerColumns.map((col, colIdx) => (
              <div
                key={colIdx}
                className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2"
              >
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    maxLength={50}
                    value={col.title}
                    onChange={e => {
                      const next = footerColumns.map((c, i) =>
                        i === colIdx ? { ...c, title: e.target.value } : c
                      );
                      onUpdateFooterColumns(next);
                    }}
                    placeholder="Column heading"
                    className="flex-1 min-w-0 px-2 py-1 text-xs font-bold rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                  <button
                    type="button"
                    disabled={colIdx === 0}
                    onClick={() => onUpdateFooterColumns(moveArrayItem(footerColumns, colIdx, colIdx - 1))}
                    title="Move column up"
                    className="p-1 text-slate-400 hover:text-slate-700 disabled:opacity-25"
                  >
                    <ChevronUp size={12} />
                  </button>
                  <button
                    type="button"
                    disabled={colIdx === footerColumns.length - 1}
                    onClick={() => onUpdateFooterColumns(moveArrayItem(footerColumns, colIdx, colIdx + 1))}
                    title="Move column down"
                    className="p-1 text-slate-400 hover:text-slate-700 disabled:opacity-25"
                  >
                    <ChevronDown size={12} />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateFooterColumns(
                        footerColumns.filter((_, i) => i !== colIdx),
                        `Removed "${col.title}" footer column`
                      )
                    }
                    title="Delete column"
                    className="p-1 text-slate-400 hover:text-red-500"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>

                {/* Links inside column */}
                <div className="space-y-1">
                  {col.links.map((lk, linkIdx) => {
                    const fKey = `${colIdx}::${linkIdx}`;
                    const isFEditing = editingFooterKey === fKey;
                    const matchesPage = enabledPages.some(
                      p => normalizeInternalNavHref(p.slug) === normalizeInternalNavHref(lk.href)
                    );
                    return (
                      <div key={linkIdx} className="space-y-1">
                        <div className="px-2 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 flex items-center justify-between gap-1.5">
                          <div className="min-w-0 flex-1">
                            <div className="text-[11px] font-semibold truncate flex items-center gap-1">
                              <span className="truncate">{lk.label}</span>
                              {lk.isExternal && <ExternalLink size={9} className="text-slate-400 shrink-0" />}
                            </div>
                            <div className="text-[9px] font-mono text-slate-400 truncate">{lk.href}</div>
                          </div>
                          <div className="flex items-center gap-0.5 shrink-0">
                            <button
                              type="button"
                              disabled={linkIdx === 0}
                              onClick={() => {
                                const next = footerColumns.map((c, i) =>
                                  i === colIdx
                                    ? { ...c, links: moveArrayItem(c.links, linkIdx, linkIdx - 1) }
                                    : c
                                );
                                onUpdateFooterColumns(next);
                              }}
                              className="p-0.5 text-slate-400 hover:text-slate-700 disabled:opacity-25"
                            >
                              <ChevronUp size={11} />
                            </button>
                            <button
                              type="button"
                              disabled={linkIdx === col.links.length - 1}
                              onClick={() => {
                                const next = footerColumns.map((c, i) =>
                                  i === colIdx
                                    ? { ...c, links: moveArrayItem(c.links, linkIdx, linkIdx + 1) }
                                    : c
                                );
                                onUpdateFooterColumns(next);
                              }}
                              className="p-0.5 text-slate-400 hover:text-slate-700 disabled:opacity-25"
                            >
                              <ChevronDown size={11} />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setEditingFooterKey(prev => (prev === fKey ? null : fKey))
                              }
                              className={`p-0.5 rounded ${
                                isFEditing ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-indigo-600'
                              }`}
                            >
                              <Pencil size={10} />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const next = footerColumns.map((c, i) =>
                                  i === colIdx
                                    ? { ...c, links: c.links.filter((_, li) => li !== linkIdx) }
                                    : c
                                );
                                onUpdateFooterColumns(next);
                              }}
                              className="p-0.5 text-slate-400 hover:text-red-500"
                            >
                              <Trash2 size={10} />
                            </button>
                          </div>
                        </div>

                        {isFEditing && (
                          <div className="p-2 rounded-lg bg-indigo-50/50 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800 space-y-1.5">
                            <input
                              type="text"
                              maxLength={50}
                              value={lk.label}
                              onChange={e => {
                                const next = footerColumns.map((c, i) =>
                                  i === colIdx
                                    ? {
                                        ...c,
                                        links: c.links.map((item, li) =>
                                          li === linkIdx ? { ...item, label: e.target.value } : item
                                        ),
                                      }
                                    : c
                                );
                                onUpdateFooterColumns(next);
                              }}
                              className="w-full px-2 py-1 text-[11px] rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                            />
                            <select
                              value={
                                matchesPage && !lk.isExternal
                                  ? normalizeInternalNavHref(lk.href) || '__custom__'
                                  : '__custom__'
                              }
                              onChange={e => {
                                const val = e.target.value;
                                const next = footerColumns.map((c, i) =>
                                  i === colIdx
                                    ? {
                                        ...c,
                                        links: c.links.map((item, li) =>
                                          li === linkIdx
                                            ? val === '__custom__'
                                              ? { ...item, href: item.href || 'https://' }
                                              : { ...item, href: val, isExternal: false }
                                            : item
                                        ),
                                      }
                                    : c
                                );
                                onUpdateFooterColumns(next);
                              }}
                              className="w-full px-2 py-1 text-[10px] rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                            >
                              <optgroup label="Site Pages">
                                {enabledPages.map(p => (
                                  <option key={p.id} value={p.slug}>
                                    {p.navLabel || p.title} ({p.slug})
                                  </option>
                                ))}
                              </optgroup>
                              <option value="__custom__">Custom URL / Anchor</option>
                            </select>
                            {(!matchesPage || lk.isExternal) && (
                              <>
                                <input
                                  type="text"
                                  value={lk.href}
                                  onChange={e => {
                                    const next = footerColumns.map((c, i) =>
                                      i === colIdx
                                        ? {
                                            ...c,
                                            links: c.links.map((item, li) =>
                                              li === linkIdx ? { ...item, href: e.target.value } : item
                                            ),
                                          }
                                        : c
                                    );
                                    onUpdateFooterColumns(next);
                                  }}
                                  className="w-full px-2 py-1 text-[10px] font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                                />
                                <label className="flex items-center gap-1.5 text-[10px] cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={Boolean(lk.isExternal)}
                                    onChange={e => {
                                      const next = footerColumns.map((c, i) =>
                                        i === colIdx
                                          ? {
                                              ...c,
                                              links: c.links.map((item, li) =>
                                                li === linkIdx
                                                  ? { ...item, isExternal: e.target.checked }
                                                  : item
                                              ),
                                            }
                                          : c
                                      );
                                      onUpdateFooterColumns(next);
                                    }}
                                  />
                                  Open in new tab
                                </label>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {addingFooterLinkColIdx === colIdx ? (
                  <form
                    onSubmit={e => handleAddFooterLinkSubmit(e, colIdx)}
                    className="p-2 rounded-lg border border-indigo-300 dark:border-indigo-800 bg-indigo-50/40 dark:bg-indigo-950/20 space-y-1.5"
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex gap-1">
                        <button
                          type="button"
                          onClick={() => setFooterLinkMode('page')}
                          className={`px-2 py-0.5 rounded text-[9px] font-bold ${
                            footerLinkMode === 'page'
                              ? 'bg-indigo-600 text-white'
                              : 'bg-white dark:bg-slate-800 text-slate-500'
                          }`}
                        >
                          Site Page
                        </button>
                        <button
                          type="button"
                          onClick={() => setFooterLinkMode('custom')}
                          className={`px-2 py-0.5 rounded text-[9px] font-bold ${
                            footerLinkMode === 'custom'
                              ? 'bg-indigo-600 text-white'
                              : 'bg-white dark:bg-slate-800 text-slate-500'
                          }`}
                        >
                          Custom URL
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => setAddingFooterLinkColIdx(null)}
                        className="text-slate-400 hover:text-slate-600"
                      >
                        <X size={11} />
                      </button>
                    </div>
                    {footerLinkMode === 'page' ? (
                      <>
                        <select
                          value={footerPageSlug}
                          onChange={e => setFooterPageSlug(e.target.value)}
                          className="w-full px-2 py-1 text-[11px] rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                        >
                          {enabledPages.map(p => (
                            <option key={p.id} value={p.slug}>
                              {p.navLabel || p.title} ({p.slug})
                            </option>
                          ))}
                        </select>
                        <input
                          type="text"
                          value={footerLinkLabel}
                          onChange={e => setFooterLinkLabel(e.target.value)}
                          placeholder="Custom label (optional)"
                          className="w-full px-2 py-1 text-[11px] rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                        />
                      </>
                    ) : (
                      <>
                        <input
                          type="text"
                          required
                          value={footerLinkLabel}
                          onChange={e => setFooterLinkLabel(e.target.value)}
                          placeholder="Link label"
                          className="w-full px-2 py-1 text-[11px] rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                        />
                        <input
                          type="text"
                          required
                          value={footerLinkHref}
                          onChange={e => {
                            setFooterLinkHref(e.target.value);
                            if (/^https?:\/\//i.test(e.target.value.trim())) setFooterLinkExt(true);
                          }}
                          placeholder="https://... or /#section"
                          className="w-full px-2 py-1 text-[10px] font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                        />
                        <label className="flex items-center gap-1.5 text-[10px] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={footerLinkExt}
                            onChange={e => setFooterLinkExt(e.target.checked)}
                          />
                          Open in new tab
                        </label>
                      </>
                    )}
                    <button
                      type="submit"
                      className="w-full py-1 rounded bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] font-bold"
                    >
                      Add Footer Link
                    </button>
                  </form>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setAddingFooterLinkColIdx(colIdx);
                      setFooterLinkMode('page');
                      setFooterPageSlug(enabledPages[0]?.slug || '/');
                      setFooterLinkLabel('');
                      setFooterLinkHref('');
                      setFooterLinkExt(false);
                    }}
                    className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline inline-flex items-center gap-1"
                  >
                    <Plus size={11} /> Add link to {col.title || 'column'}
                  </button>
                )}
              </div>
            ))}
          </div>

          {footerColumns.length < 4 && (
            <button
              type="button"
              onClick={handleAddFooterColumn}
              className="w-full py-2 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 hover:border-indigo-400 hover:text-indigo-600 inline-flex items-center justify-center gap-1.5 transition"
            >
              <Plus size={13} /> Add Footer Column
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              if (!confirm('Reset footer columns from your enabled pages?')) return;
              onUpdateFooterColumns(
                buildDefaultFooterColumns(pages, givingUrl),
                'Reset footer columns from pages'
              );
            }}
            className="w-full py-1.5 px-3 rounded-lg border border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center justify-center gap-1.5 transition"
          >
            <RotateCcw size={11} /> Reset Footer From Pages
          </button>
        </div>
        );
      })()}
    </div>
  );
};
