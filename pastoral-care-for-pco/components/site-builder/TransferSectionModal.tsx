/**
 * Native <dialog> modal for moving or copying any Website Studio section
 * to another existing page or directly onto a brand-new page.
 */
import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  ArrowRightLeft,
  Copy,
  FilePlus2,
  Layers,
  Loader2,
  X,
} from 'lucide-react';
import {
  getBlockContentSummary,
  MAX_BLOCKS_PER_PAGE,
} from '../../shared/siteSections';
import {
  MAX_PAGE_NAV_LABEL_LENGTH,
  MAX_PAGE_SLUG_LENGTH,
  sanitizeEditablePageSlug,
  slugifyPageName,
  validateEditablePageSlug,
} from '../../shared/sitePageSettings';
import type {
  SiteBlock,
  SitePage,
  SiteSectionInsertPosition,
  SiteSectionTransferMode,
} from '../../types/siteBuilder';

export interface TransferSectionPayload {
  mode: SiteSectionTransferMode;
  position: SiteSectionInsertPosition;
  destinationType: 'existing' | 'new';
  targetPageId?: string;
  newPageTitle?: string;
  newPageSlug?: string;
  newPageShowInNav?: boolean;
  openDestinationAfter: boolean;
}

interface TransferSectionModalProps {
  block: SiteBlock;
  blockTypeLabel: string;
  sourcePage: SitePage;
  pages: SitePage[];
  onClose: () => void;
  onTransfer: (payload: TransferSectionPayload) => Promise<void>;
}

export const TransferSectionModal: React.FC<TransferSectionModalProps> = ({
  block,
  blockTypeLabel,
  sourcePage,
  pages,
  onClose,
  onTransfer,
}) => {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const targetSelectRef = useRef<HTMLSelectElement | null>(null);
  const newPageTitleRef = useRef<HTMLInputElement | null>(null);
  const newPageSlugRef = useRef<HTMLInputElement | null>(null);
  const savingRef = useRef(false);

  const headingId = useId();
  const modeMoveId = useId();
  const modeCopyId = useId();
  const destExistingId = useId();
  const destNewId = useId();
  const targetSelectId = useId();
  const targetErrorId = useId();
  const newTitleId = useId();
  const newTitleErrorId = useId();
  const newSlugId = useId();
  const newSlugHintId = useId();
  const newSlugErrorId = useId();
  const showInNavId = useId();
  const posBottomId = useId();
  const posAfterHeroId = useId();
  const posTopId = useId();
  const openAfterId = useId();

  const otherPages = useMemo(
    () => pages.filter(p => p.id !== sourcePage.id),
    [pages, sourcePage.id]
  );

  const [mode, setMode] = useState<SiteSectionTransferMode>('move');
  const [destinationType, setDestinationType] = useState<'existing' | 'new'>(() =>
    otherPages.length > 0 ? 'existing' : 'new'
  );
  const [targetPageId, setTargetPageId] = useState<string>(() => otherPages[0]?.id || '');
  const [position, setPosition] = useState<SiteSectionInsertPosition>('bottom');

  const [newPageTitle, setNewPageTitle] = useState('');
  const [newPageSlug, setNewPageSlug] = useState('');
  const [slugEditedManually, setSlugEditedManually] = useState(false);
  const [newPageShowInNav, setNewPageShowInNav] = useState(true);
  const [openDestinationAfter, setOpenDestinationAfter] = useState(true);

  const [touchedTitle, setTouchedTitle] = useState(false);
  const [touchedSlug, setTouchedSlug] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [serverError, setServerError] = useState('');

  useEffect(() => {
    savingRef.current = saving;
  }, [saving]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (!dialog.open) {
      dialog.showModal();
    }

    const handleClose = () => {
      dialog.returnValue = '';
      onClose();
    };
    const handleCancel = (e: Event) => {
      if (savingRef.current) {
        e.preventDefault();
      }
    };

    dialog.addEventListener('close', handleClose);
    dialog.addEventListener('cancel', handleCancel);

    let cleanupBackdropFallback: (() => void) | undefined;
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      const isOutside = (e: PointerEvent) => {
        const rect = dialog.getBoundingClientRect();
        return (
          e.clientX < rect.left ||
          e.clientX > rect.right ||
          e.clientY < rect.top ||
          e.clientY > rect.bottom
        );
      };
      let pressedOutside = false;
      const onPointerDown = (e: PointerEvent) => {
        pressedOutside = !savingRef.current && isOutside(e);
      };
      const onPointerUp = (e: PointerEvent) => {
        if (pressedOutside && !savingRef.current && isOutside(e)) {
          dialog.close();
        }
        pressedOutside = false;
      };
      dialog.addEventListener('pointerdown', onPointerDown);
      dialog.addEventListener('pointerup', onPointerUp);
      cleanupBackdropFallback = () => {
        dialog.removeEventListener('pointerdown', onPointerDown);
        dialog.removeEventListener('pointerup', onPointerUp);
      };
    }

    return () => {
      dialog.removeEventListener('close', handleClose);
      dialog.removeEventListener('cancel', handleCancel);
      cleanupBackdropFallback?.();
      if (dialog.open) {
        dialog.close();
      }
    };
  }, [onClose]);

  const selectedTargetPage = useMemo(
    () => otherPages.find(p => p.id === targetPageId) || null,
    [otherPages, targetPageId]
  );

  const targetHasHeroFirst = Boolean(selectedTargetPage?.draftBlocks?.[0]?.type === 'hero');

  useEffect(() => {
    if (!targetHasHeroFirst && position === 'after_hero') {
      setPosition('top');
    }
  }, [targetHasHeroFirst, position]);

  const targetAtLimit = Boolean(
    destinationType === 'existing' &&
      selectedTargetPage &&
      (selectedTargetPage.draftBlocks?.length || 0) >= MAX_BLOCKS_PER_PAGE
  );

  const existingTargetError =
    destinationType === 'existing'
      ? !selectedTargetPage
        ? 'Select a destination page.'
        : targetAtLimit
        ? `"${selectedTargetPage.navLabel || selectedTargetPage.title}" already has the maximum of ${MAX_BLOCKS_PER_PAGE} sections.`
        : ''
      : '';

  const trimmedNewTitle = newPageTitle.trim();
  const newTitleError =
    destinationType === 'new' && !trimmedNewTitle ? 'Enter a name for the new page.' : '';
  const showNewTitleError = Boolean(newTitleError) && (touchedTitle || submitted);

  const effectiveSlugInput = slugEditedManually ? newPageSlug : slugifyPageName(newPageTitle);
  const slugValidation = useMemo(() => {
    if (destinationType !== 'new') return { ok: true as const, slug: '' };
    if (!slugEditedManually && !newPageSlug.trim()) {
      return { ok: true as const, slug: effectiveSlugInput || '/new-page' };
    }
    return validateEditablePageSlug(
      newPageSlug,
      { id: '__new_page__', slug: '' },
      pages
    );
  }, [destinationType, slugEditedManually, newPageSlug, effectiveSlugInput, pages]);

  const newSlugError =
    destinationType === 'new' && slugEditedManually && !slugValidation.ok
      ? slugValidation.error
      : '';
  const showNewSlugError = Boolean(newSlugError) && (touchedSlug || submitted);

  const contentSummary = getBlockContentSummary(block);
  const isToolBlock = block.type.startsWith('tool_');
  const sourcePageName = sourcePage.navLabel || sourcePage.title;

  // Helpful 1-click page name suggestion when spinning off a section to a brand-new page
  const suggestedNewPageName = useMemo(() => {
    const raw =
      block.type === 'staff_grid'
        ? 'Staff'
        : block.type === 'ministries_grid'
        ? 'Ministries'
        : block.type === 'beliefs_accordion'
        ? 'Beliefs'
        : block.type === 'history_timeline'
        ? 'Our History'
        : block.heading?.trim() || blockTypeLabel;
    return raw.slice(0, MAX_PAGE_NAV_LABEL_LENGTH);
  }, [block.type, block.heading, blockTypeLabel]);

  const requestClose = () => {
    if (saving) return;
    dialogRef.current?.close();
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (saving) return;

    setSubmitted(true);
    setTouchedTitle(true);
    setTouchedSlug(true);
    setServerError('');

    if (destinationType === 'existing') {
      if (existingTargetError) {
        targetSelectRef.current?.focus();
        return;
      }
    } else {
      if (newTitleError) {
        newPageTitleRef.current?.focus();
        return;
      }
      if (newSlugError) {
        newPageSlugRef.current?.focus();
        return;
      }
    }

    setSaving(true);
    try {
      await onTransfer({
        mode,
        position: destinationType === 'new' ? 'bottom' : position,
        destinationType,
        ...(destinationType === 'existing'
          ? { targetPageId }
          : {
              newPageTitle: trimmedNewTitle,
              ...(slugEditedManually && slugValidation.ok
                ? { newPageSlug: slugValidation.slug }
                : {}),
              newPageShowInNav,
            }),
        openDestinationAfter,
      });
      setSaving(false);
      dialogRef.current?.close();
    } catch (err: any) {
      setSaving(false);
      setServerError(err?.message || 'Could not transfer this section.');
    }
  };

  const submitLabel =
    destinationType === 'new'
      ? mode === 'move'
        ? 'Create Page & Move'
        : 'Create Page & Copy'
      : mode === 'move'
      ? 'Move Section'
      : 'Copy Section';

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: saving ? 'none' : 'any' } as any)}
      aria-labelledby={headingId}
      className="site-studio-dialog w-[min(94vw,520px)] rounded-2xl shadow-2xl text-slate-900 dark:text-slate-100"
    >
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col max-h-[88dvh]">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-xl bg-indigo-50 dark:bg-indigo-950/70 text-indigo-600 dark:text-indigo-400 inline-flex items-center justify-center shrink-0">
              <ArrowRightLeft size={16} aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h1 id={headingId} className="text-base font-bold text-slate-900 dark:text-white truncate">
                Move or Copy Section
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                Currently on <span className="font-semibold text-slate-700 dark:text-slate-200">{sourcePageName}</span>{' '}
                (<span className="font-mono">{sourcePage.slug}</span>)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={requestClose}
            disabled={saving}
            aria-label="Close move section dialog"
            className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200 transition disabled:opacity-40"
          >
            <X size={16} />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} noValidate className="flex flex-col flex-1 min-h-0">
          <div className="p-5 space-y-4 overflow-y-auto flex-1">
            {serverError && (
              <div
                role="alert"
                className="p-3 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/35 text-red-700 dark:text-red-300 text-xs font-medium flex items-start gap-2"
              >
                <AlertCircle size={15} className="shrink-0 mt-0.5" aria-hidden="true" />
                <span>{serverError}</span>
              </div>
            )}

            {/* Section Summary Card */}
            <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider ${
                    isToolBlock
                      ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300'
                      : 'bg-indigo-100 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300'
                  }`}
                >
                  <Layers size={10} aria-hidden="true" />
                  {blockTypeLabel}
                </span>
                {contentSummary && (
                  <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    {contentSummary}
                  </span>
                )}
              </div>
              {block.heading && (
                <div className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                  {block.heading}
                </div>
              )}
            </div>

            {/* Action: Move vs Copy */}
            <fieldset className="space-y-2">
              <legend className="text-xs font-bold text-slate-800 dark:text-slate-100">
                Action
              </legend>
              <div className="grid grid-cols-2 gap-2">
                <div
                  className={`p-3 rounded-xl border transition ${
                    mode === 'move'
                      ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/40 ring-1 ring-indigo-500/20'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/40'
                  }`}
                >
                  <div className="flex items-start gap-2">
                    <input
                      id={modeMoveId}
                      type="radio"
                      name="transferMode"
                      value="move"
                      checked={mode === 'move'}
                      onChange={() => setMode('move')}
                      className="mt-0.5 accent-indigo-600"
                    />
                    <label htmlFor={modeMoveId} className="cursor-pointer flex-1">
                      <span className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                        <ArrowRightLeft size={12} aria-hidden="true" />
                        Move section
                      </span>
                      <span className="block text-[10.5px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                        Removes it from {sourcePageName} and places it on the new page.
                      </span>
                    </label>
                  </div>
                </div>

                <div
                  className={`p-3 rounded-xl border transition ${
                    mode === 'copy'
                      ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/40 ring-1 ring-indigo-500/20'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/40'
                  }`}
                >
                  <div className="flex items-start gap-2">
                    <input
                      id={modeCopyId}
                      type="radio"
                      name="transferMode"
                      value="copy"
                      checked={mode === 'copy'}
                      onChange={() => setMode('copy')}
                      className="mt-0.5 accent-indigo-600"
                    />
                    <label htmlFor={modeCopyId} className="cursor-pointer flex-1">
                      <span className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                        <Copy size={12} aria-hidden="true" />
                        Copy section
                      </span>
                      <span className="block text-[10.5px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                        Keeps it on {sourcePageName} and adds a copy to the other page.
                      </span>
                    </label>
                  </div>
                </div>
              </div>
            </fieldset>

            {/* Destination Type */}
            <fieldset className="space-y-2.5">
              <legend className="text-xs font-bold text-slate-800 dark:text-slate-100">
                Destination
              </legend>

              {otherPages.length > 0 && (
                <div className="flex items-center gap-4">
                  <div className="flex items-center gap-2">
                    <input
                      id={destExistingId}
                      type="radio"
                      name="destinationType"
                      value="existing"
                      checked={destinationType === 'existing'}
                      onChange={() => {
                        setDestinationType('existing');
                        setServerError('');
                      }}
                      className="accent-indigo-600"
                    />
                    <label
                      htmlFor={destExistingId}
                      className="text-xs font-semibold text-slate-800 dark:text-slate-200 cursor-pointer"
                    >
                      Existing page ({otherPages.length})
                    </label>
                  </div>

                  <div className="flex items-center gap-2">
                    <input
                      id={destNewId}
                      type="radio"
                      name="destinationType"
                      value="new"
                      checked={destinationType === 'new'}
                      onChange={() => {
                        setDestinationType('new');
                        setServerError('');
                      }}
                      className="accent-indigo-600"
                    />
                    <label
                      htmlFor={destNewId}
                      className="text-xs font-semibold text-slate-800 dark:text-slate-200 cursor-pointer inline-flex items-center gap-1"
                    >
                      <FilePlus2 size={12} aria-hidden="true" className="text-indigo-500" />
                      Create new page
                    </label>
                  </div>
                </div>
              )}

              {destinationType === 'existing' ? (
                <div className="space-y-3 pt-1">
                  <div className="space-y-1">
                    <label
                      htmlFor={targetSelectId}
                      className="block text-[11px] font-bold text-slate-700 dark:text-slate-200"
                    >
                      Choose Page <span className="text-red-500" aria-hidden="true">*</span>
                    </label>
                    <select
                      ref={targetSelectRef}
                      id={targetSelectId}
                      name="targetPageId"
                      required
                      autoFocus
                      value={targetPageId}
                      onChange={e => {
                        setTargetPageId(e.target.value);
                        setServerError('');
                      }}
                      aria-invalid={existingTargetError ? 'true' : 'false'}
                      aria-describedby={existingTargetError ? targetErrorId : undefined}
                      className={`w-full px-3 py-2.5 text-sm rounded-xl border bg-white dark:bg-slate-800 outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                        existingTargetError
                          ? 'border-red-500 bg-red-50/40 dark:bg-red-950/20'
                          : 'border-slate-300 dark:border-slate-700'
                      }`}
                    >
                      {otherPages.map(p => {
                        const count = p.draftBlocks?.length || 0;
                        return (
                          <option key={p.id} value={p.id}>
                            {p.navLabel || p.title} ({p.slug}) — {count}{' '}
                            {count === 1 ? 'section' : 'sections'}
                            {p.enabled === false ? ' [Hidden]' : ''}
                          </option>
                        );
                      })}
                    </select>
                    {existingTargetError && (
                      <p
                        id={targetErrorId}
                        className="text-xs font-medium text-red-600 dark:text-red-400 flex items-center gap-1.5"
                      >
                        <AlertCircle size={13} aria-hidden="true" className="shrink-0" />
                        <span>Error: {existingTargetError}</span>
                      </p>
                    )}
                  </div>

                  {/* Placement */}
                  <fieldset className="space-y-1.5">
                    <legend className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                      Placement on destination page
                    </legend>
                    <div className="flex flex-wrap gap-3">
                      <div className="flex items-center gap-1.5">
                        <input
                          id={posBottomId}
                          type="radio"
                          name="insertPosition"
                          value="bottom"
                          checked={position === 'bottom'}
                          onChange={() => setPosition('bottom')}
                          className="accent-indigo-600"
                        />
                        <label htmlFor={posBottomId} className="text-xs text-slate-700 dark:text-slate-200 cursor-pointer">
                          End of page
                        </label>
                      </div>

                      {targetHasHeroFirst && (
                        <div className="flex items-center gap-1.5">
                          <input
                            id={posAfterHeroId}
                            type="radio"
                            name="insertPosition"
                            value="after_hero"
                            checked={position === 'after_hero'}
                            onChange={() => setPosition('after_hero')}
                            className="accent-indigo-600"
                          />
                          <label htmlFor={posAfterHeroId} className="text-xs text-slate-700 dark:text-slate-200 cursor-pointer">
                            Below Hero banner
                          </label>
                        </div>
                      )}

                      <div className="flex items-center gap-1.5">
                        <input
                          id={posTopId}
                          type="radio"
                          name="insertPosition"
                          value="top"
                          checked={position === 'top'}
                          onChange={() => setPosition('top')}
                          className="accent-indigo-600"
                        />
                        <label htmlFor={posTopId} className="text-xs text-slate-700 dark:text-slate-200 cursor-pointer">
                          Top of page
                        </label>
                      </div>
                    </div>
                  </fieldset>
                </div>
              ) : (
                <div className="p-3.5 rounded-xl border border-indigo-200/80 dark:border-indigo-900/60 bg-indigo-50/40 dark:bg-indigo-950/20 space-y-3">
                  {otherPages.length === 0 && (
                    <p className="text-[11px] text-slate-600 dark:text-slate-300">
                      This is your only page right now. Create a new page below and place this section directly onto it.
                    </p>
                  )}

                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor={newTitleId}
                        className="text-[11px] font-bold text-slate-800 dark:text-slate-100"
                      >
                        New Page Name <span className="text-red-500" aria-hidden="true">*</span>
                      </label>
                      {suggestedNewPageName && trimmedNewTitle !== suggestedNewPageName && (
                        <button
                          type="button"
                          onClick={() => {
                            setNewPageTitle(suggestedNewPageName);
                            if (!slugEditedManually) {
                              setNewPageSlug(slugifyPageName(suggestedNewPageName));
                            }
                            setServerError('');
                          }}
                          className="text-[10.5px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline"
                        >
                          Use &ldquo;{suggestedNewPageName}&rdquo;
                        </button>
                      )}
                    </div>
                    <input
                      ref={newPageTitleRef}
                      id={newTitleId}
                      name="newPageTitle"
                      type="text"
                      required
                      autoFocus={destinationType === 'new'}
                      maxLength={MAX_PAGE_NAV_LABEL_LENGTH}
                      enterKeyHint="next"
                      value={newPageTitle}
                      onChange={e => {
                        const val = e.target.value;
                        setNewPageTitle(val);
                        if (!slugEditedManually) {
                          setNewPageSlug(slugifyPageName(val));
                        }
                        setServerError('');
                      }}
                      onBlur={() => setTouchedTitle(true)}
                      aria-invalid={showNewTitleError ? 'true' : 'false'}
                      aria-describedby={showNewTitleError ? newTitleErrorId : undefined}
                      placeholder="e.g. Staff, Ministries, Our Story"
                      className={`w-full px-3 py-2 text-sm rounded-xl border bg-white dark:bg-slate-800 outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                        showNewTitleError
                          ? 'border-red-500 bg-red-50/40 dark:bg-red-950/20'
                          : 'border-slate-300 dark:border-slate-700'
                      }`}
                    />
                    {showNewTitleError && (
                      <p
                        id={newTitleErrorId}
                        className="text-xs font-medium text-red-600 dark:text-red-400 flex items-center gap-1.5"
                      >
                        <AlertCircle size={13} aria-hidden="true" className="shrink-0" />
                        <span>Error: {newTitleError}</span>
                      </p>
                    )}
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor={newSlugId}
                      className="block text-[11px] font-bold text-slate-800 dark:text-slate-100"
                    >
                      URL Slug <span className="font-normal text-slate-400">(auto-generated)</span>
                    </label>
                    <input
                      ref={newPageSlugRef}
                      id={newSlugId}
                      name="newPageSlug"
                      type="text"
                      maxLength={MAX_PAGE_SLUG_LENGTH}
                      autoCorrect="off"
                      autoCapitalize="none"
                      spellCheck={false}
                      value={slugEditedManually ? newPageSlug : effectiveSlugInput}
                      onChange={e => {
                        setSlugEditedManually(true);
                        setNewPageSlug(e.target.value);
                        setServerError('');
                      }}
                      onBlur={() => {
                        setTouchedSlug(true);
                        if (slugEditedManually && newPageSlug.trim()) {
                          setNewPageSlug(sanitizeEditablePageSlug(newPageSlug));
                        }
                      }}
                      aria-invalid={showNewSlugError ? 'true' : 'false'}
                      aria-describedby={
                        showNewSlugError ? `${newSlugHintId} ${newSlugErrorId}` : newSlugHintId
                      }
                      placeholder="/staff"
                      className={`w-full px-3 py-2 text-xs font-mono rounded-xl border bg-white dark:bg-slate-800 outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                        showNewSlugError
                          ? 'border-red-500 bg-red-50/40 dark:bg-red-950/20'
                          : 'border-slate-300 dark:border-slate-700'
                      }`}
                    />
                    <span id={newSlugHintId} className="sr-only">
                      Lowercase URL path for the new page, such as /staff.
                    </span>
                    {showNewSlugError && (
                      <p
                        id={newSlugErrorId}
                        className="text-xs font-medium text-red-600 dark:text-red-400 flex items-center gap-1.5"
                      >
                        <AlertCircle size={13} aria-hidden="true" className="shrink-0" />
                        <span>Error: {newSlugError}</span>
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <input
                      id={showInNavId}
                      type="checkbox"
                      name="newPageShowInNav"
                      checked={newPageShowInNav}
                      onChange={e => setNewPageShowInNav(e.target.checked)}
                      className="accent-indigo-600"
                    />
                    <label
                      htmlFor={showInNavId}
                      className="text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
                    >
                      Add new page to top navigation menu
                    </label>
                  </div>
                </div>
              )}
            </fieldset>

            {/* Open Destination Page Option */}
            <div className="pt-1 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2">
              <input
                id={openAfterId}
                type="checkbox"
                name="openDestinationAfter"
                checked={openDestinationAfter}
                onChange={e => setOpenDestinationAfter(e.target.checked)}
                className="accent-indigo-600"
              />
              <label
                htmlFor={openAfterId}
                className="text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                Open destination page after {mode === 'move' ? 'moving' : 'copying'}
              </label>
            </div>
          </div>

          {/* Footer Actions */}
          <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/80 flex items-center justify-end gap-2 shrink-0">
            <button
              type="button"
              onClick={requestClose}
              disabled={saving}
              className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm transition disabled:opacity-50"
            >
              {saving ? (
                <Loader2 size={13} className="animate-spin" aria-hidden="true" />
              ) : (
                <ArrowRight size={13} aria-hidden="true" />
              )}
              {saving ? (mode === 'move' ? 'Moving...' : 'Copying...') : submitLabel}
            </button>
          </div>
        </form>
      </div>
    </dialog>
  );
};
