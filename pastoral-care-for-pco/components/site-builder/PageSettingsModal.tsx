/**
 * Native <dialog> modal for editing a website page's display name, URL slug,
 * browser/SEO title, meta description, and cross-site link/redirect sync options.
 */
import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Globe,
  Info,
  Link2,
  Loader2,
  Lock,
  Sparkles,
  X,
} from 'lucide-react';
import {
  countPageReferences,
  isHomeSitePage,
  MAX_PAGE_META_DESCRIPTION_LENGTH,
  MAX_PAGE_NAV_LABEL_LENGTH,
  MAX_PAGE_SLUG_LENGTH,
  MAX_PAGE_TITLE_LENGTH,
  sanitizeEditablePageSlug,
  slugifyPageName,
  validateEditablePageSlug,
  type PageSettingsUpdateInput,
} from '../../shared/sitePageSettings';
import { normalizePageSlug } from '../../shared/siteValidation';
import type { ChurchSiteConfig, SitePage } from '../../types/siteBuilder';

interface PageSettingsModalProps {
  page: SitePage;
  pages: SitePage[];
  config: ChurchSiteConfig;
  subdomainBase: string;
  onClose: () => void;
  onSave: (pageId: string, input: PageSettingsUpdateInput) => Promise<void>;
}

export const PageSettingsModal: React.FC<PageSettingsModalProps> = ({
  page,
  pages,
  config,
  subdomainBase,
  onClose,
  onSave,
}) => {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const slugInputRef = useRef<HTMLInputElement | null>(null);
  const savingRef = useRef(false);

  const headingId = useId();
  const nameInputId = useId();
  const nameHintId = useId();
  const nameErrorId = useId();
  const slugInputId = useId();
  const slugHintId = useId();
  const slugErrorId = useId();
  const titleInputId = useId();
  const titleHintId = useId();
  const metaInputId = useId();
  const metaHintId = useId();
  const updateLabelsId = useId();
  const updateLinksId = useId();
  const createRedirectId = useId();

  const isHome = isHomeSitePage(page);
  const initialNavLabel = String(page.navLabel || page.title || '').trim();
  const initialTitle = String(page.title || initialNavLabel).trim();
  const initialSlug = isHome ? '/' : normalizePageSlug(page.slug);
  const initialMeta = String(page.metaDescription || '');

  // Detect whether the page's SEO title follows "<navLabel>" or "<navLabel> | <suffix>"
  const autoTitleSuffix = useMemo(() => {
    const cleanNav = initialNavLabel.toLowerCase();
    const cleanTitle = initialTitle.toLowerCase();
    if (!cleanNav || cleanTitle === cleanNav) return '';
    const pipeIdx = initialTitle.indexOf('|');
    if (pipeIdx > 0) {
      const prefix = initialTitle.slice(0, pipeIdx).trim().toLowerCase();
      const suffix = initialTitle.slice(pipeIdx + 1).trim();
      if (prefix === cleanNav && suffix) return suffix;
    }
    return null;
  }, [initialNavLabel, initialTitle]);

  const [navLabel, setNavLabel] = useState(initialNavLabel);
  const [slugInput, setSlugInput] = useState(initialSlug);
  const [seoTitle, setSeoTitle] = useState(initialTitle);
  const [seoTitleEdited, setSeoTitleEdited] = useState(autoTitleSuffix === null);
  const [metaDescription, setMetaDescription] = useState(initialMeta);

  const [updateMatchingNavLabels, setUpdateMatchingNavLabels] = useState(true);
  const [updateInternalLinks, setUpdateInternalLinks] = useState(true);
  const [createRedirect, setCreateRedirect] = useState(true);

  const [touchedName, setTouchedName] = useState(false);
  const [touchedSlug, setTouchedSlug] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [serverError, setServerError] = useState('');

  useEffect(() => {
    savingRef.current = saving;
  }, [saving]);

  // Open as native modal dialog + add Safari light-dismiss fallback when closedBy is unsupported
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

  const trimmedName = navLabel.trim();
  const nameError = !trimmedName ? 'Enter a page name.' : '';
  const showNameError = Boolean(nameError) && (touchedName || submitted);

  const slugValidation = useMemo(
    () => validateEditablePageSlug(isHome ? '/' : slugInput, page, pages),
    [isHome, slugInput, page, pages]
  );
  const slugError = !isHome && !slugValidation.ok ? slugValidation.error : '';
  const showSlugError = Boolean(slugError) && (touchedSlug || submitted);

  const normalizedSlugPreview = isHome
    ? '/'
    : slugValidation.ok
    ? slugValidation.slug
    : sanitizeEditablePageSlug(slugInput);

  const nameChanged = trimmedName !== initialNavLabel;
  const slugChanged = !isHome && slugValidation.ok && slugValidation.slug !== initialSlug;

  const refs = useMemo(() => countPageReferences(config, pages, page), [config, pages, page]);

  const siteOriginDisplay = useMemo(() => {
    const activeCustom = (config.domains || []).find(d => d.status === 'active' && d.hostname);
    if (activeCustom) return `https://${activeCustom.hostname}`;
    if (config.subdomain && subdomainBase) return `https://${config.subdomain}.${subdomainBase}`;
    return 'https://yourchurch.barnabassites.com';
  }, [config.domains, config.subdomain, subdomainBase]);

  const handleNameChange = (nextName: string) => {
    setNavLabel(nextName);
    setServerError('');
    if (!seoTitleEdited && autoTitleSuffix !== null) {
      const clean = nextName.trim();
      setSeoTitle(clean ? (autoTitleSuffix ? `${clean} | ${autoTitleSuffix}` : clean) : '');
    }
  };

  const handleGenerateSlugFromName = () => {
    if (isHome) return;
    const generated = slugifyPageName(navLabel);
    if (generated) {
      setSlugInput(generated);
      setTouchedSlug(true);
      setServerError('');
    }
  };

  const requestClose = () => {
    if (saving) return;
    dialogRef.current?.close();
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (saving) return;

    setSubmitted(true);
    setTouchedName(true);
    setTouchedSlug(true);
    setServerError('');

    if (nameError) {
      nameInputRef.current?.focus();
      return;
    }
    if (slugError) {
      slugInputRef.current?.focus();
      return;
    }

    setSaving(true);
    try {
      await onSave(page.id, {
        navLabel: trimmedName,
        title: seoTitle.trim() || trimmedName,
        slug: isHome ? '/' : slugValidation.ok ? slugValidation.slug : initialSlug,
        metaDescription: metaDescription.trim(),
        updateInternalLinks,
        updateMatchingNavLabels,
        createRedirect,
      });
      setSaving(false);
      dialogRef.current?.close();
    } catch (err: any) {
      setSaving(false);
      setServerError(err?.message || 'Could not save page settings.');
    }
  };

  const matchingLabelCount = refs.matchingNavLabels + refs.matchingFooterLabels;
  const generatedCandidate = !isHome ? slugifyPageName(navLabel) : '';
  const showGenerateBtn =
    !isHome && Boolean(generatedCandidate) && generatedCandidate !== normalizedSlugPreview;

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: saving ? 'none' : 'any' } as any)}
      aria-labelledby={headingId}
      className="site-studio-dialog w-[min(94vw,540px)] rounded-2xl shadow-2xl text-slate-900 dark:text-slate-100"
    >
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col max-h-[88dvh]">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h1 id={headingId} className="text-base font-bold text-slate-900 dark:text-white truncate">
              Edit Page Name &amp; URL Slug
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
              Currently <span className="font-semibold text-slate-700 dark:text-slate-200">{initialNavLabel}</span>{' '}
              (<span className="font-mono">{initialSlug}</span>)
            </p>
          </div>
          <button
            type="button"
            onClick={requestClose}
            disabled={saving}
            aria-label="Close page settings"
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

            {/* Page Name */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor={nameInputId}
                  className="text-xs font-bold text-slate-800 dark:text-slate-100"
                >
                  Page Name <span className="text-red-500" aria-hidden="true">*</span>
                </label>
                <span className="text-[11px] font-mono text-slate-400">
                  {navLabel.length}/{MAX_PAGE_NAV_LABEL_LENGTH}
                </span>
              </div>
              <p id={nameHintId} className="text-[11px] text-slate-500 dark:text-slate-400">
                Shown in Website Studio, page pickers, and matching menu links.
              </p>
              <input
                ref={nameInputRef}
                id={nameInputId}
                name="navLabel"
                type="text"
                required
                autoFocus
                maxLength={MAX_PAGE_NAV_LABEL_LENGTH}
                enterKeyHint="next"
                value={navLabel}
                onChange={e => handleNameChange(e.target.value)}
                onBlur={() => setTouchedName(true)}
                aria-invalid={showNameError ? 'true' : 'false'}
                aria-describedby={showNameError ? `${nameHintId} ${nameErrorId}` : nameHintId}
                placeholder="e.g. About Us, Youth Ministry, Plan a Visit"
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

            {/* URL Slug */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor={slugInputId}
                  className="text-xs font-bold text-slate-800 dark:text-slate-100 inline-flex items-center gap-1.5"
                >
                  URL Slug {!isHome && <span className="text-red-500" aria-hidden="true">*</span>}
                  {isHome && (
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                      <Lock size={10} aria-hidden="true" /> Root URL
                    </span>
                  )}
                </label>
                {showGenerateBtn && (
                  <button
                    type="button"
                    onClick={handleGenerateSlugFromName}
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline"
                  >
                    <Sparkles size={11} aria-hidden="true" />
                    Match name ({generatedCandidate})
                  </button>
                )}
              </div>

              {isHome ? (
                <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 space-y-1">
                  <div className="text-xs font-mono font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                    <Globe size={13} className="text-slate-400 shrink-0" aria-hidden="true" />
                    <span className="truncate">{siteOriginDisplay}/</span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    The Home page always lives at the root address (<code className="font-mono">/</code>). You can still edit its name and SEO title.
                  </p>
                </div>
              ) : (
                <>
                  <p id={slugHintId} className="text-[11px] text-slate-500 dark:text-slate-400">
                    Use lowercase letters, numbers, hyphens, or nested paths like <code className="font-mono">/ministries/youth</code>.
                  </p>
                  <input
                    ref={slugInputRef}
                    id={slugInputId}
                    name="slug"
                    type="text"
                    required
                    maxLength={MAX_PAGE_SLUG_LENGTH}
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    enterKeyHint="done"
                    value={slugInput}
                    onChange={e => {
                      setSlugInput(e.target.value);
                      setServerError('');
                    }}
                    onBlur={() => {
                      setTouchedSlug(true);
                      if (slugValidation.ok) {
                        setSlugInput(slugValidation.slug);
                      }
                    }}
                    aria-invalid={showSlugError ? 'true' : 'false'}
                    aria-describedby={showSlugError ? `${slugHintId} ${slugErrorId}` : slugHintId}
                    placeholder="/about-us"
                    className={`w-full px-3 py-2.5 text-sm font-mono rounded-xl border bg-white dark:bg-slate-800 outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 transition ${
                      showSlugError
                        ? 'border-red-500 bg-red-50/40 dark:bg-red-950/20'
                        : 'border-slate-300 dark:border-slate-700'
                    }`}
                  />
                  {showSlugError ? (
                    <p
                      id={slugErrorId}
                      className="text-xs font-medium text-red-600 dark:text-red-400 flex items-center gap-1.5"
                    >
                      <AlertCircle size={13} aria-hidden="true" className="shrink-0" />
                      <span>Error: {slugError}</span>
                    </p>
                  ) : (
                    <div className="px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 text-[11px] flex items-center justify-between gap-2">
                      <span className="font-mono text-slate-600 dark:text-slate-300 truncate">
                        {siteOriginDisplay}
                        <strong className="text-indigo-700 dark:text-indigo-300">{normalizedSlugPreview}</strong>
                      </span>
                      {slugChanged && (
                        <span className="shrink-0 inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                          <span className="font-mono line-through opacity-70">{initialSlug}</span>
                          <ArrowRight size={10} aria-hidden="true" />
                          <span className="font-mono">{normalizedSlugPreview}</span>
                        </span>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Browser Tab / SEO Title */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor={titleInputId}
                  className="text-xs font-bold text-slate-800 dark:text-slate-100"
                >
                  Browser Tab &amp; SEO Title
                </label>
                <span className="text-[11px] font-mono text-slate-400">
                  {seoTitle.length}/{MAX_PAGE_TITLE_LENGTH}
                </span>
              </div>
              <p id={titleHintId} className="text-[11px] text-slate-500 dark:text-slate-400">
                Appears in browser tabs, shared links, and Google search results.
              </p>
              <input
                id={titleInputId}
                name="title"
                type="text"
                maxLength={MAX_PAGE_TITLE_LENGTH}
                value={seoTitle}
                onChange={e => {
                  setSeoTitle(e.target.value);
                  setSeoTitleEdited(true);
                  setServerError('');
                }}
                aria-describedby={titleHintId}
                placeholder={trimmedName || 'Page title'}
                className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              />
            </div>

            {/* Meta Description */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor={metaInputId}
                  className="text-xs font-bold text-slate-800 dark:text-slate-100"
                >
                  Meta Description <span className="font-normal text-slate-400">(optional)</span>
                </label>
                <span className="text-[11px] font-mono text-slate-400">
                  {metaDescription.length}/{MAX_PAGE_META_DESCRIPTION_LENGTH}
                </span>
              </div>
              <textarea
                id={metaInputId}
                name="metaDescription"
                rows={2}
                maxLength={MAX_PAGE_META_DESCRIPTION_LENGTH}
                value={metaDescription}
                onChange={e => setMetaDescription(e.target.value)}
                aria-describedby={metaHintId}
                placeholder="Short summary for Google search results and social link previews..."
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 resize-y"
              />
              <span id={metaHintId} className="sr-only">
                Optional search engine summary up to {MAX_PAGE_META_DESCRIPTION_LENGTH} characters.
              </span>
            </div>

            {/* Smart Link & Redirect Sync Options */}
            {(nameChanged || slugChanged) && (
              <fieldset className="p-3.5 rounded-xl border border-indigo-200/80 dark:border-indigo-900/60 bg-indigo-50/50 dark:bg-indigo-950/25 space-y-2.5">
                <legend className="px-1.5 text-[11px] font-extrabold uppercase tracking-wider text-indigo-700 dark:text-indigo-300 inline-flex items-center gap-1.5">
                  <Link2 size={12} aria-hidden="true" />
                  Keep Site Links in Sync
                </legend>

                {nameChanged && (
                  <div className="flex items-start gap-2.5">
                    <input
                      id={updateLabelsId}
                      name="updateMatchingNavLabels"
                      type="checkbox"
                      checked={updateMatchingNavLabels}
                      onChange={e => setUpdateMatchingNavLabels(e.target.checked)}
                      className="mt-0.5 accent-indigo-600"
                    />
                    <label
                      htmlFor={updateLabelsId}
                      className="text-xs text-slate-700 dark:text-slate-200 cursor-pointer leading-snug"
                    >
                      <span className="font-semibold">Update matching menu &amp; footer labels</span>
                      <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                        {matchingLabelCount > 0
                          ? `Updates ${matchingLabelCount} link label${matchingLabelCount === 1 ? '' : 's'} currently named "${initialNavLabel}". Custom labels stay untouched.`
                          : 'Updates top-menu and footer links whose label matches the previous page name.'}
                      </span>
                    </label>
                  </div>
                )}

                {slugChanged && (
                  <>
                    <div className="flex items-start gap-2.5">
                      <input
                        id={updateLinksId}
                        name="updateInternalLinks"
                        type="checkbox"
                        checked={updateInternalLinks}
                        onChange={e => setUpdateInternalLinks(e.target.checked)}
                        className="mt-0.5 accent-indigo-600"
                      />
                      <label
                        htmlFor={updateLinksId}
                        className="text-xs text-slate-700 dark:text-slate-200 cursor-pointer leading-snug"
                      >
                        <span className="font-semibold">
                          Update internal links across menus, footer &amp; sections
                        </span>
                        <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                          {refs.totalInternalHrefCount > 0
                            ? `Rewrites ${refs.totalInternalHrefCount} reference${refs.totalInternalHrefCount === 1 ? '' : 's'} (${[
                                refs.navHrefCount ? `${refs.navHrefCount} menu` : '',
                                refs.footerHrefCount ? `${refs.footerHrefCount} footer` : '',
                                refs.blockHrefCount
                                  ? `${refs.blockHrefCount} section link${refs.blockHrefCount === 1 ? '' : 's'} on ${refs.blockPagesAffected} page${refs.blockPagesAffected === 1 ? '' : 's'}`
                                  : '',
                                refs.widgetAndBannerHrefCount ? `${refs.widgetAndBannerHrefCount} widget/banner` : '',
                              ]
                                .filter(Boolean)
                                .join(', ')}) from ${initialSlug} to ${normalizedSlugPreview}.`
                            : `Automatically rewrites any internal references from ${initialSlug} to ${normalizedSlugPreview}.`}
                        </span>
                      </label>
                    </div>

                    <div className="flex items-start gap-2.5">
                      <input
                        id={createRedirectId}
                        name="createRedirect"
                        type="checkbox"
                        checked={createRedirect}
                        onChange={e => setCreateRedirect(e.target.checked)}
                        className="mt-0.5 accent-indigo-600"
                      />
                      <label
                        htmlFor={createRedirectId}
                        className="text-xs text-slate-700 dark:text-slate-200 cursor-pointer leading-snug"
                      >
                        <span className="font-semibold">
                          Create 301 redirect (<span className="font-mono">{initialSlug}</span> &rarr;{' '}
                          <span className="font-mono">{normalizedSlugPreview}</span>)
                        </span>
                        <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                          Forwards old bookmarks and search results to the new URL once published.
                        </span>
                      </label>
                    </div>
                  </>
                )}
              </fieldset>
            )}

            {page.managedSource && (
              <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 text-[11px] text-slate-600 dark:text-slate-300 flex items-start gap-2">
                <Info size={14} className="text-indigo-500 shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  This is a YouTube-connected page. Your custom page name and URL slug are preserved when syncing YouTube or toggling video pages.
                </span>
              </div>
            )}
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
              {saving && <Loader2 size={13} className="animate-spin" aria-hidden="true" />}
              {saving ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </form>
      </div>
    </dialog>
  );
};
