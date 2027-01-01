/**
 * Native <dialog> modal for saving any Website Studio section into the church's
 * reusable Saved Sections library so it can be inserted onto any page later.
 */
import React, { useEffect, useId, useRef, useState } from 'react';
import { AlertCircle, BookmarkPlus, Layers, Loader2, X } from 'lucide-react';
import {
  getBlockContentSummary,
  getDefaultSavedSectionName,
  MAX_SAVED_SECTION_DESCRIPTION_LENGTH,
  MAX_SAVED_SECTION_NAME_LENGTH,
} from '../../shared/siteSections';
import type { SiteBlock, SitePage } from '../../types/siteBuilder';

export interface SaveSectionFormValues {
  name: string;
  description: string;
}

interface SaveSectionModalProps {
  block: SiteBlock;
  blockTypeLabel: string;
  sourcePage: SitePage;
  onClose: () => void;
  onSave: (values: SaveSectionFormValues) => Promise<void>;
}

export const SaveSectionModal: React.FC<SaveSectionModalProps> = ({
  block,
  blockTypeLabel,
  sourcePage,
  onClose,
  onSave,
}) => {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const savingRef = useRef(false);

  const headingId = useId();
  const nameInputId = useId();
  const nameHintId = useId();
  const nameErrorId = useId();
  const descInputId = useId();
  const descHintId = useId();

  const [name, setName] = useState(() => getDefaultSavedSectionName(block, blockTypeLabel));
  const [description, setDescription] = useState('');
  const [touchedName, setTouchedName] = useState(false);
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

  const trimmedName = name.trim();
  const nameError = !trimmedName ? 'Enter a name for this saved section.' : '';
  const showNameError = Boolean(nameError) && (touchedName || submitted);
  const contentSummary = getBlockContentSummary(block);
  const isToolBlock = block.type.startsWith('tool_');

  const requestClose = () => {
    if (saving) return;
    dialogRef.current?.close();
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (saving) return;

    setSubmitted(true);
    setTouchedName(true);
    setServerError('');

    if (nameError) {
      nameInputRef.current?.focus();
      return;
    }

    setSaving(true);
    try {
      await onSave({
        name: trimmedName,
        description: description.trim(),
      });
      setSaving(false);
      dialogRef.current?.close();
    } catch (err: any) {
      setSaving(false);
      setServerError(err?.message || 'Could not save this section.');
    }
  };

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: saving ? 'none' : 'any' } as any)}
      aria-labelledby={headingId}
      className="site-studio-dialog w-[min(94vw,480px)] rounded-2xl shadow-2xl text-slate-900 dark:text-slate-100"
    >
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col max-h-[88dvh]">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-xl bg-indigo-50 dark:bg-indigo-950/70 text-indigo-600 dark:text-indigo-400 inline-flex items-center justify-center shrink-0">
              <BookmarkPlus size={16} aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h1 id={headingId} className="text-base font-bold text-slate-900 dark:text-white truncate">
                Save Section to Library
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                Reuse this section on any page from the Add panel.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={requestClose}
            disabled={saving}
            aria-label="Close save section dialog"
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

            {/* Section Preview Card */}
            <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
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
                <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400 truncate">
                  From {sourcePage.navLabel || sourcePage.title} ({sourcePage.slug})
                </span>
              </div>
              {block.heading && (
                <div className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                  {block.heading}
                </div>
              )}
              {contentSummary && (
                <div className="text-[11px] text-slate-500 dark:text-slate-400">{contentSummary}</div>
              )}
            </div>

            {/* Section Name */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor={nameInputId}
                  className="text-xs font-bold text-slate-800 dark:text-slate-100"
                >
                  Section Name <span className="text-red-500" aria-hidden="true">*</span>
                </label>
                <span className="text-[11px] font-mono text-slate-400">
                  {name.length}/{MAX_SAVED_SECTION_NAME_LENGTH}
                </span>
              </div>
              <p id={nameHintId} className="text-[11px] text-slate-500 dark:text-slate-400">
                All text, photos, styling, and settings in this section will be saved as a reusable copy.
              </p>
              <input
                ref={nameInputRef}
                id={nameInputId}
                name="name"
                type="text"
                required
                autoFocus
                maxLength={MAX_SAVED_SECTION_NAME_LENGTH}
                enterKeyHint="next"
                value={name}
                onChange={e => {
                  setName(e.target.value);
                  setServerError('');
                }}
                onBlur={() => setTouchedName(true)}
                aria-invalid={showNameError ? 'true' : 'false'}
                aria-describedby={showNameError ? `${nameHintId} ${nameErrorId}` : nameHintId}
                placeholder="e.g. Our Pastoral Staff, Sunday Service Times"
                className={`w-full px-3 py-2.5 text-sm rounded-xl border bg-white dark:bg-slate-800 outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 transition ${
                  showNameError
                    ? 'border-red-500 bg-red-50/40 dark:bg-red-950/20'
                    : 'border-slate-300 dark:border-slate-700'
                }`}
              />
              {showNameError && (
                <p
                  id={nameErrorId}
                  className="text-xs font-medium text-red-600 dark:text-red-400 flex items-center gap-1.5"
                >
                  <AlertCircle size={13} aria-hidden="true" className="shrink-0" />
                  <span>Error: {nameError}</span>
                </p>
              )}
            </div>

            {/* Optional Notes / Description */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor={descInputId}
                  className="text-xs font-bold text-slate-800 dark:text-slate-100"
                >
                  Notes <span className="font-normal text-slate-400">(optional)</span>
                </label>
                <span className="text-[11px] font-mono text-slate-400">
                  {description.length}/{MAX_SAVED_SECTION_DESCRIPTION_LENGTH}
                </span>
              </div>
              <textarea
                id={descInputId}
                name="description"
                rows={2}
                maxLength={MAX_SAVED_SECTION_DESCRIPTION_LENGTH}
                value={description}
                onChange={e => setDescription(e.target.value)}
                aria-describedby={descHintId}
                placeholder="Short note so your team recognizes when to use this section..."
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 resize-y"
              />
              <span id={descHintId} className="sr-only">
                Optional description up to {MAX_SAVED_SECTION_DESCRIPTION_LENGTH} characters.
              </span>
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
                <BookmarkPlus size={13} aria-hidden="true" />
              )}
              {saving ? 'Saving...' : 'Save Section'}
            </button>
          </div>
        </form>
      </div>
    </dialog>
  );
};
