/**
 * AI Website Reviewer & Automated Builder Modal for Barnabas Website Studio.
 *
 * - Audits the church's entire Website Studio site (pages, blocks, navigation,
 *   SEO, first-time visitor clarity, and unused live Barnabas tools).
 * - Recommends new pages, live Barnabas features, and targeted improvements.
 * - Lets the user build individual recommendations in one click, batch-build
 *   selected recommendations, OR tell AI in plain English what to build next.
 */
import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ClipboardCheck,
  ExternalLink,
  FilePlus2,
  Layers,
  Loader2,
  RefreshCw,
  Send,
  SlidersHorizontal,
  Sparkles,
  Wand2,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import { getAuthJsonHeaders } from '../../services/authHeaders';
import { SITE_BLOCK_CATALOG } from '../../constants/siteThemes';
import type {
  SiteReviewBuildChange,
  SiteReviewBuildResult,
  SiteReviewPriority,
  SiteReviewRecommendation,
  SiteReviewRecommendationKind,
  SiteReviewReport,
} from '../../types/siteBuilder';

interface AiWebsiteReviewerModalProps {
  churchId: string;
  churchName: string;
  onBeforeMutate?: () => Promise<void>;
  onClose: () => void;
  onAppliedChanges: (result: SiteReviewBuildResult) => void;
  onNavigateToTarget: (pageId: string, blockId?: string) => void;
}

interface BuildLogEntry {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  changes?: SiteReviewBuildChange[];
  timestamp: string;
}

const REVIEW_FOCUS_PRESETS = [
  { label: 'Full Website Audit', value: '' },
  { label: 'First-Time Visitors', value: 'Prioritize first-time visitor clarity, Plan a Visit experience, service times, and welcoming calls-to-action.' },
  { label: 'Connect Live Barnabas Tools', value: 'Focus on connecting all of our active Barnabas & Planning Center tools (events, groups, forms, bulletin, sermon notes, prayer, giving, photos, YouTube) onto our website.' },
  { label: 'SEO & Local Search', value: 'Prioritize local church SEO, Google search discoverability, unique page meta descriptions, titles, and clean internal link architecture.' },
  { label: 'Next Steps & Engagement', value: 'Recommend pages and interactive tools that help guests and members take next steps (groups, serving, prayer, assessments, Sunday Hub).' },
  { label: 'Special Event / Holiday Prep', value: 'Evaluate our readiness for inviting our community to an upcoming holiday or marquee church event with strong landing pages and banners.' },
];

const REVIEW_PROGRESS_MESSAGES = [
  'Auditing all pages, sections, and internal links…',
  'Inspecting your 24 live Barnabas & Planning Center tools…',
  'Evaluating first-time visitor flow, SEO, and visual warmth…',
  'Drafting prioritized recommendations you can build in one click…',
];

type FilterTab = 'all' | SiteReviewRecommendationKind | 'built';

function getScoreTone(score: number): {
  ringColor: string;
  textClass: string;
  bgClass: string;
  barClass: string;
} {
  if (score >= 85) {
    return {
      ringColor: '#10b981',
      textClass: 'text-emerald-600 dark:text-emerald-400',
      bgClass: 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-900/60',
      barClass: 'bg-emerald-500',
    };
  }
  if (score >= 70) {
    return {
      ringColor: '#4f46e5',
      textClass: 'text-indigo-600 dark:text-indigo-400',
      bgClass: 'bg-indigo-50 dark:bg-indigo-950/50 border-indigo-200 dark:border-indigo-900/60',
      barClass: 'bg-indigo-500',
    };
  }
  if (score >= 55) {
    return {
      ringColor: '#f59e0b',
      textClass: 'text-amber-600 dark:text-amber-400',
      bgClass: 'bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-900/60',
      barClass: 'bg-amber-500',
    };
  }
  return {
    ringColor: '#e11d48',
    textClass: 'text-rose-600 dark:text-rose-400',
    bgClass: 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-900/60',
    barClass: 'bg-rose-500',
  };
}

function getKindMeta(kind: SiteReviewRecommendationKind): {
  label: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  badgeClass: string;
} {
  switch (kind) {
    case 'page':
      return {
        label: 'New Page',
        icon: FilePlus2,
        badgeClass: 'bg-violet-100 dark:bg-violet-950/70 text-violet-700 dark:text-violet-300 border-violet-200 dark:border-violet-800/70',
      };
    case 'feature':
      return {
        label: 'Live Feature',
        icon: Zap,
        badgeClass: 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/70',
      };
    default:
      return {
        label: 'Improvement',
        icon: Wrench,
        badgeClass: 'bg-sky-100 dark:bg-sky-950/70 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800/70',
      };
  }
}

function getPriorityBadge(priority: SiteReviewPriority): { label: string; className: string } {
  switch (priority) {
    case 'high':
      return {
        label: 'High Impact',
        className: 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300',
      };
    case 'medium':
      return {
        label: 'Medium',
        className: 'bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300',
      };
    default:
      return {
        label: 'Nice to Have',
        className: 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300',
      };
  }
}

export const AiWebsiteReviewerModal: React.FC<AiWebsiteReviewerModalProps> = ({
  churchId,
  churchName,
  onBeforeMutate,
  onClose,
  onAppliedChanges,
  onNavigateToTarget,
}) => {
  const titleId = useId();
  const focusInputId = useId();
  const buildInputId = useId();

  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const buildInputRef = useRef<HTMLInputElement | null>(null);

  const [loadingSaved, setLoadingSaved] = useState(true);
  const [review, setReview] = useState<SiteReviewReport | null>(null);
  const [showFocusSetup, setShowFocusSetup] = useState(false);
  const [focusInput, setFocusInput] = useState('');

  const [reviewing, setReviewing] = useState(false);
  const [reviewStepIdx, setReviewStepIdx] = useState(0);

  const [filterTab, setFilterTab] = useState<FilterTab>('all');
  const [selectedRecIds, setSelectedRecIds] = useState<Record<string, boolean>>({});
  const [buildingRecId, setBuildingRecId] = useState<string | null>(null);
  const [buildingBatchOrPrompt, setBuildingBatchOrPrompt] = useState(false);

  const [commandInput, setCommandInput] = useState('');
  const [buildLog, setBuildLog] = useState<BuildLogEntry[]>([]);
  const [showBuildLog, setShowBuildLog] = useState(false);

  const [error, setError] = useState('');
  const [statusAnnouncement, setStatusAnnouncement] = useState('');

  const isBusy = reviewing || Boolean(buildingRecId) || buildingBatchOrPrompt;

  const blockLabelMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of SITE_BLOCK_CATALOG) {
      map.set(item.type, item.label);
    }
    return map;
  }, []);

  // Open native modal <dialog> on mount & wire Safari light-dismiss fallback + busy cancel guard
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (!dialog.open) {
      dialog.showModal();
    }

    const handleCancel = (e: Event) => {
      if (isBusy) {
        e.preventDefault();
      }
    };
    const handleClose = () => {
      dialog.returnValue = '';
      onClose();
    };

    dialog.addEventListener('cancel', handleCancel);
    dialog.addEventListener('close', handleClose);

    // Fallback light-dismiss when <dialog closedby> is unsupported (Safari)
    let cleanupLightDismiss: (() => void) | undefined;
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      const outside = (e: PointerEvent) => {
        const r = dialog.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      let pressedOutside = false;
      const onPointerDown = (e: PointerEvent) => {
        pressedOutside = outside(e);
      };
      const onPointerUp = (e: PointerEvent) => {
        if (!isBusy && pressedOutside && outside(e)) {
          dialog.close();
        }
        pressedOutside = false;
      };
      dialog.addEventListener('pointerdown', onPointerDown);
      dialog.addEventListener('pointerup', onPointerUp);
      cleanupLightDismiss = () => {
        dialog.removeEventListener('pointerdown', onPointerDown);
        dialog.removeEventListener('pointerup', onPointerUp);
      };
    }

    return () => {
      dialog.removeEventListener('cancel', handleCancel);
      dialog.removeEventListener('close', handleClose);
      cleanupLightDismiss?.();
    };
  }, [isBusy, onClose]);

  // Cycle progress status messages while reviewing
  useEffect(() => {
    if (!reviewing) {
      setReviewStepIdx(0);
      return;
    }
    const timer = window.setInterval(() => {
      setReviewStepIdx(prev => (prev + 1) % REVIEW_PROGRESS_MESSAGES.length);
    }, 2400);
    return () => window.clearInterval(timer);
  }, [reviewing]);

  // Load any saved latest review on open
  useEffect(() => {
    let active = true;
    setLoadingSaved(true);
    getAuthJsonHeaders()
      .then(headers =>
        fetch(`/api/site-builder/ai-review?churchId=${encodeURIComponent(churchId)}`, { headers })
      )
      .then(r => (r.ok ? r.json() : null))
      .then(data => {
        if (!active) return;
        if (data?.review) {
          setReview(data.review as SiteReviewReport);
          setFocusInput(data.review.focus || '');
          setShowFocusSetup(false);
        } else {
          setShowFocusSetup(true);
        }
      })
      .catch(() => {
        if (active) setShowFocusSetup(true);
      })
      .finally(() => {
        if (active) setLoadingSaved(false);
      });
    return () => {
      active = false;
    };
  }, [churchId]);

  const requestClose = () => {
    if (isBusy) return;
    if (dialogRef.current?.open) {
      dialogRef.current.close();
    } else {
      onClose();
    }
  };

  const handleRunReview = async (overrideFocus?: string) => {
    setReviewing(true);
    setError('');
    setSelectedRecIds({});
    try {
      if (onBeforeMutate) await onBeforeMutate();
      const focusToUse = typeof overrideFocus === 'string' ? overrideFocus : focusInput;
      const headers = await getAuthJsonHeaders();
      const resp = await fetch('/api/site-builder/ai-review', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          churchId,
          focus: focusToUse.trim() || undefined,
        }),
      });
      const json = await resp.json();
      if (!resp.ok || !json.review) {
        throw new Error(json.error || 'AI website review failed');
      }
      setReview(json.review as SiteReviewReport);
      setShowFocusSetup(false);
      setFilterTab('all');
      setStatusAnnouncement(
        `Website review complete. Score ${json.review.overallScore} out of 100 with ${json.review.recommendations.length} recommendations.`
      );
    } catch (err: any) {
      setError(err?.message || 'Unable to review the website right now.');
    } finally {
      setReviewing(false);
    }
  };

  const executeBuild = async (opts: {
    recommendationIds?: string[];
    instruction?: string;
    userLabel: string;
    singleRecId?: string;
  }) => {
    setError('');
    if (opts.singleRecId) {
      setBuildingRecId(opts.singleRecId);
    } else {
      setBuildingBatchOrPrompt(true);
    }

    const userEntry: BuildLogEntry = {
      id: `log_u_${Date.now()}`,
      role: 'user',
      text: opts.userLabel,
      timestamp: new Date().toISOString(),
    };
    const nextHistory = [...buildLog, userEntry].slice(-8).map(e => ({ role: e.role, text: e.text }));

    try {
      if (onBeforeMutate) await onBeforeMutate();
      const headers = await getAuthJsonHeaders();
      const resp = await fetch('/api/site-builder/ai-review/build', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          churchId,
          recommendationIds: opts.recommendationIds || [],
          instruction: opts.instruction || '',
          history: nextHistory,
        }),
      });
      const json: SiteReviewBuildResult & { error?: string } = await resp.json();
      if (!resp.ok || !Array.isArray(json.changes)) {
        throw new Error(json.error || 'Could not build requested updates');
      }

      if (json.review) {
        setReview(json.review);
      }

      // Clear any built items from checkbox selection
      if (Array.isArray(json.builtRecommendationIds) && json.builtRecommendationIds.length > 0) {
        setSelectedRecIds(prev => {
          const next = { ...prev };
          for (const id of json.builtRecommendationIds) delete next[id];
          return next;
        });
      }

      const assistantEntry: BuildLogEntry = {
        id: `log_a_${Date.now()}`,
        role: 'assistant',
        text: json.summary,
        changes: json.changes,
        timestamp: new Date().toISOString(),
      };
      setBuildLog(prev => [...prev, userEntry, assistantEntry]);
      setShowBuildLog(true);
      setStatusAnnouncement(json.summary);

      onAppliedChanges(json);
    } catch (err: any) {
      setError(err?.message || 'Build failed. Please try again.');
    } finally {
      setBuildingRecId(null);
      setBuildingBatchOrPrompt(false);
    }
  };

  const handleBuildSingle = (rec: SiteReviewRecommendation) => {
    void executeBuild({
      recommendationIds: [rec.id],
      userLabel: `Build: ${rec.title}`,
      singleRecId: rec.id,
    });
  };

  const selectedUnbuiltIds = useMemo(() => {
    if (!review) return [];
    return review.recommendations
      .filter(r => selectedRecIds[r.id] && !r.builtAt)
      .map(r => r.id);
  }, [review, selectedRecIds]);

  const handleBuildSelected = () => {
    if (selectedUnbuiltIds.length === 0 || !review) return;
    const titles = review.recommendations
      .filter(r => selectedUnbuiltIds.includes(r.id))
      .map(r => r.title);
    void executeBuild({
      recommendationIds: selectedUnbuiltIds,
      userLabel: `Build ${titles.length} selected recommendation${titles.length === 1 ? '' : 's'}: ${titles.join(', ')}`,
    });
  };

  const handleCommandSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = commandInput.trim();
    if (!trimmed || isBusy) return;
    setCommandInput('');
    void executeBuild({
      recommendationIds: selectedUnbuiltIds.length > 0 ? selectedUnbuiltIds : undefined,
      instruction: trimmed,
      userLabel: trimmed,
    });
  };

  const handleCustomizeRec = (rec: SiteReviewRecommendation, numberIndex: number) => {
    setCommandInput(`Build #${numberIndex} (${rec.title}), `);
    window.setTimeout(() => {
      buildInputRef.current?.focus();
    }, 30);
  };

  const handleOpenInEditor = (pageId?: string, blockId?: string) => {
    if (!pageId) return;
    onNavigateToTarget(pageId, blockId);
    requestClose();
  };

  const counts = useMemo(() => {
    const recs = review?.recommendations || [];
    return {
      all: recs.length,
      page: recs.filter(r => r.kind === 'page').length,
      feature: recs.filter(r => r.kind === 'feature').length,
      improvement: recs.filter(r => r.kind === 'improvement').length,
      built: recs.filter(r => Boolean(r.builtAt)).length,
      unbuilt: recs.filter(r => !r.builtAt).length,
    };
  }, [review]);

  const filteredRecommendations = useMemo(() => {
    const recs = review?.recommendations || [];
    return recs
      .map((rec, idx) => ({ rec, num: idx + 1 }))
      .filter(({ rec }) => {
        if (filterTab === 'all') return true;
        if (filterTab === 'built') return Boolean(rec.builtAt);
        return rec.kind === filterTab;
      });
  }, [review, filterTab]);

  const allUnbuiltSelected =
    Boolean(review) && counts.unbuilt > 0 && selectedUnbuiltIds.length === counts.unbuilt;

  const toggleSelectAllUnbuilt = () => {
    if (!review) return;
    if (allUnbuiltSelected) {
      setSelectedRecIds({});
    } else {
      const next: Record<string, boolean> = {};
      for (const r of review.recommendations) {
        if (!r.builtAt) next[r.id] = true;
      }
      setSelectedRecIds(next);
    }
  };

  const scoreTone = getScoreTone(review?.overallScore ?? 75);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      className="ai-reviewer-dialog"
      {...({ closedby: isBusy ? 'none' : 'any' } as any)}
    >
      <div className="w-full h-full bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col">
        {/* Polite screen-reader status announcer */}
        <div className="sr-only" aria-live="polite" aria-atomic="true">
          {statusAnnouncement}
        </div>

        {/* ── Header ───────────────────────────────────────────────── */}
        <header className="shrink-0 px-5 sm:px-6 py-4 bg-gradient-to-r from-slate-900 via-indigo-950 to-emerald-950 text-white relative">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/15 text-[11px] font-bold mb-1.5">
                <ClipboardCheck size={12} aria-hidden="true" />
                AI Website Reviewer &amp; Builder
              </div>
              <h1 id={titleId} className="text-lg sm:text-xl font-bold tracking-tight truncate">
                Website Review for {churchName}
              </h1>
              <p className="text-xs text-indigo-100/90 mt-0.5">
                Reviews every page, live Barnabas tool, visitor journey &amp; SEO — then builds anything you approve or ask for.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {review && !showFocusSetup && (
                <>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => setShowFocusSetup(true)}
                    className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold transition disabled:opacity-50"
                  >
                    <SlidersHorizontal size={13} aria-hidden="true" />
                    Change Focus
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleRunReview()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold transition disabled:opacity-50"
                  >
                    <RefreshCw size={13} className={reviewing ? 'animate-spin' : ''} aria-hidden="true" />
                    Re-Review
                  </button>
                </>
              )}
              <button
                type="button"
                disabled={isBusy}
                onClick={requestClose}
                aria-label="Close AI Website Reviewer"
                className="p-2 rounded-lg bg-white/10 hover:bg-white/20 transition disabled:opacity-40"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>
          </div>
        </header>

        {/* Error banner */}
        {error && (
          <div
            role="alert"
            className="shrink-0 mx-5 mt-3 px-3.5 py-2.5 rounded-xl border border-rose-200 dark:border-rose-900/70 bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-200 text-xs font-medium flex items-center justify-between gap-3"
          >
            <span className="inline-flex items-center gap-2">
              <AlertCircle size={15} className="shrink-0" aria-hidden="true" />
              {error}
            </span>
            <button
              type="button"
              onClick={() => setError('')}
              aria-label="Dismiss error"
              className="p-1 rounded hover:bg-rose-200/50 dark:hover:bg-rose-900/50"
            >
              <X size={13} aria-hidden="true" />
            </button>
          </div>
        )}

        {/* ── Scrollable Body ──────────────────────────────────────── */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5">
          {loadingSaved ? (
            <div className="py-16 flex flex-col items-center justify-center gap-3 text-slate-500 dark:text-slate-400">
              <Loader2 size={24} className="animate-spin text-indigo-600" aria-hidden="true" />
              <p className="text-sm font-medium">Loading website review…</p>
            </div>
          ) : reviewing ? (
            <div className="py-14 max-w-lg mx-auto text-center space-y-4">
              <div className="w-14 h-14 mx-auto rounded-2xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
                <Sparkles size={26} className="animate-pulse" aria-hidden="true" />
              </div>
              <div className="space-y-1">
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Reviewing {churchName}&rsquo;s Website…
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {REVIEW_PROGRESS_MESSAGES[reviewStepIdx]}
                </p>
              </div>
              <progress
                aria-label="Running AI website review"
                className="w-full h-2 rounded-full overflow-hidden accent-indigo-600"
              />
            </div>
          ) : !review || showFocusSetup ? (
            /* ── Setup / Focus Selection View ─────────────────────── */
            <div className="max-w-2xl mx-auto space-y-5 py-2">
              <div className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 space-y-4">
                <div className="flex items-start gap-3">
                  <div className="p-2.5 rounded-xl bg-indigo-600 text-white shrink-0">
                    <Sparkles size={18} aria-hidden="true" />
                  </div>
                  <div>
                    <h2 className="text-base font-bold text-slate-900 dark:text-white">
                      Run a Complete AI Website Review
                    </h2>
                    <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                      AI will inspect all of your draft pages, copy, calls-to-action, navigation, SEO metadata, and all 24 live Barnabas &amp; Planning Center tools — then recommend missing pages, features, and improvements that you can build immediately.
                    </p>
                  </div>
                </div>

                <div>
                  <span className="block text-[11px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
                    Choose a Review Focus (Optional)
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {REVIEW_FOCUS_PRESETS.map(preset => {
                      const active = focusInput.trim() === preset.value.trim();
                      return (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => setFocusInput(preset.value)}
                          className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition ${
                            active
                              ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300'
                              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:border-indigo-400'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label
                    htmlFor={focusInputId}
                    className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5"
                  >
                    Custom Review Goal or Questions (Optional)
                  </label>
                  <textarea
                    id={focusInputId}
                    rows={3}
                    value={focusInput}
                    onChange={e => setFocusInput(e.target.value)}
                    placeholder="e.g., Focus on young families visiting for the first time, check if our Sunday livestream and bulletin are easy to find, and suggest what we need before Easter..."
                    className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  {review ? (
                    <button
                      type="button"
                      onClick={() => setShowFocusSetup(false)}
                      className="text-xs font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                    >
                      Back to current review
                    </button>
                  ) : (
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      Nothing is published live until you click <strong>Publish Live</strong> in Studio.
                    </span>
                  )}
                  <button
                    type="button"
                    autoFocus
                    onClick={() => void handleRunReview()}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-sm transition"
                  >
                    <Sparkles size={14} aria-hidden="true" />
                    Review My Website
                  </button>
                </div>
              </div>
            </div>
          ) : (
            /* ── Main Review Report & Recommendations Dashboard ───── */
            <>
              {/* Score & Executive Overview Card */}
              <section
                aria-label="Website review summary"
                className="p-4 sm:p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/35 space-y-4"
              >
                <div className="flex flex-col md:flex-row md:items-center gap-5">
                  {/* Accessible Progress Ring */}
                  <div className="flex items-center gap-4">
                    <div className="ai-review-score-ring-wrapper">
                      <progress
                        value={review.overallScore}
                        max={100}
                        aria-label="Website health score"
                        aria-valuetext={`${review.overallScore} out of 100, Grade ${review.grade}`}
                        className="ai-review-score-ring"
                        style={
                          {
                            '--score-ring-value': review.overallScore,
                            '--ring-fill': scoreTone.ringColor,
                          } as React.CSSProperties
                        }
                      />
                      <div className="ai-review-score-ring-content" aria-hidden="true">
                        <span className={`text-2xl font-extrabold leading-none ${scoreTone.textClass}`}>
                          {review.overallScore}
                        </span>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mt-0.5">
                          Grade {review.grade}
                        </span>
                      </div>
                    </div>

                    <div className="md:hidden">
                      <div className="text-sm font-bold text-slate-900 dark:text-white leading-snug">
                        {review.headline}
                      </div>
                      {review.focus && (
                        <div className="text-[11px] text-indigo-600 dark:text-indigo-400 font-semibold mt-1">
                          Focus: {review.focus}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Headline, Executive Summary & Metrics */}
                  <div className="flex-1 min-w-0 space-y-2.5">
                    <div className="hidden md:block">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-base font-bold text-slate-900 dark:text-white">
                          {review.headline}
                        </h2>
                        {review.usedFallback && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300">
                            Smart Audit Mode
                          </span>
                        )}
                      </div>
                      {review.focus && (
                        <p className="text-[11px] text-indigo-600 dark:text-indigo-400 font-semibold mt-0.5">
                          Focus: {review.focus}
                        </p>
                      )}
                    </div>

                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      {review.executiveSummary}
                    </p>

                    {/* Audit Snapshot Pills */}
                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300">
                        <Layers size={11} aria-hidden="true" />
                        {review.metrics.enabledPages} Active Page{review.metrics.enabledPages === 1 ? '' : 's'}
                      </span>
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300">
                        <Zap size={11} className="text-emerald-500" aria-hidden="true" />
                        {review.metrics.liveWidgetsUsed} Live Widget{review.metrics.liveWidgetsUsed === 1 ? '' : 's'}
                      </span>
                      {review.metrics.unusedActiveTools.length > 0 && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800/70 text-emerald-700 dark:text-emerald-300">
                          {review.metrics.unusedActiveTools.length} Unused Ready Tool{review.metrics.unusedActiveTools.length === 1 ? '' : 's'}
                        </span>
                      )}
                      {review.metrics.pagesMissingMeta > 0 && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800/70 text-amber-700 dark:text-amber-300">
                          {review.metrics.pagesMissingMeta} Page{review.metrics.pagesMissingMeta === 1 ? '' : 's'} Missing SEO
                        </span>
                      )}
                      {review.metrics.brokenInternalLinks > 0 && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/70 text-rose-700 dark:text-rose-300">
                          {review.metrics.brokenInternalLinks} Broken Link{review.metrics.brokenInternalLinks === 1 ? '' : 's'}
                        </span>
                      )}
                      {review.metrics.hasUnpublishedChanges && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800/70 text-indigo-700 dark:text-indigo-300">
                          Draft Ready to Publish
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Category Score Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
                  {review.categoryScores.map(cat => {
                    const tone = getScoreTone(cat.score);
                    return (
                      <div
                        key={cat.id}
                        className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200 leading-tight">
                            {cat.label}
                          </span>
                          <span className={`text-xs font-extrabold tabular-nums ${tone.textClass}`}>
                            {cat.score}
                          </span>
                        </div>
                        <div className="h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                          <div
                            className={`h-full rounded-full ${tone.barClass}`}
                            style={{ width: `${cat.score}%` }}
                          />
                        </div>
                        <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-snug">
                          {cat.summary}
                        </p>
                      </div>
                    );
                  })}
                </div>

                {/* Strengths */}
                {review.strengths.length > 0 && (
                  <div className="pt-1">
                    <span className="block text-[10px] font-extrabold uppercase tracking-wider text-emerald-700 dark:text-emerald-400 mb-1.5">
                      What&rsquo;s Already Working Well
                    </span>
                    <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      {review.strengths.map((str, i) => (
                        <li
                          key={i}
                          className="flex items-start gap-1.5 text-xs text-slate-700 dark:text-slate-300"
                        >
                          <CheckCircle2
                            size={13}
                            className="text-emerald-500 shrink-0 mt-0.5"
                            aria-hidden="true"
                          />
                          <span>{str}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </section>

              {/* ── Recommendations Filter & Batch Toolbar ──────────── */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter recommendations">
                  {(
                    [
                      { id: 'all', label: `All (${counts.all})` },
                      { id: 'page', label: `Pages (${counts.page})` },
                      { id: 'feature', label: `Features (${counts.feature})` },
                      { id: 'improvement', label: `Improvements (${counts.improvement})` },
                      ...(counts.built > 0 ? [{ id: 'built' as const, label: `Built (${counts.built})` }] : []),
                    ] as Array<{ id: FilterTab; label: string }>
                  ).map(tab => {
                    const active = filterTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setFilterTab(tab.id)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                          active
                            ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                            : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-indigo-400'
                        }`}
                      >
                        {tab.label}
                      </button>
                    );
                  })}
                </div>

                {counts.unbuilt > 0 && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={toggleSelectAllUnbuilt}
                      className="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition disabled:opacity-50"
                    >
                      {allUnbuiltSelected ? 'Clear Selection' : `Select All Unbuilt (${counts.unbuilt})`}
                    </button>
                    {selectedUnbuiltIds.length > 0 && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={handleBuildSelected}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-xs font-bold shadow-sm transition disabled:opacity-50"
                      >
                        {buildingBatchOrPrompt ? (
                          <Loader2 size={13} className="animate-spin" aria-hidden="true" />
                        ) : (
                          <Wand2 size={13} aria-hidden="true" />
                        )}
                        Build Selected ({selectedUnbuiltIds.length})
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* ── Recommendation Cards ────────────────────────────── */}
              <div className="space-y-3">
                {filteredRecommendations.length === 0 ? (
                  <div className="p-8 text-center rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 text-xs text-slate-500 dark:text-slate-400">
                    No recommendations in this category. Try another filter or tell AI directly what to build below!
                  </div>
                ) : (
                  filteredRecommendations.map(({ rec, num }) => {
                    const kindMeta = getKindMeta(rec.kind);
                    const KindIcon = kindMeta.icon;
                    const prio = getPriorityBadge(rec.priority);
                    const isBuilt = Boolean(rec.builtAt);
                    const isBuildingThis = buildingRecId === rec.id;
                    const isChecked = Boolean(selectedRecIds[rec.id]);

                    return (
                      <article
                        key={rec.id}
                        className={`p-4 rounded-2xl border transition ${
                          isBuilt
                            ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/40 dark:bg-emerald-950/15'
                            : isChecked
                            ? 'border-indigo-400 dark:border-indigo-600 bg-indigo-50/35 dark:bg-indigo-950/20'
                            : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700'
                        }`}
                      >
                        <div className="flex flex-col sm:flex-row sm:items-start gap-3.5">
                          {/* Checkbox + Number */}
                          <div className="flex items-center gap-2 shrink-0 pt-0.5">
                            {isBuilt ? (
                              <span
                                className="w-6 h-6 rounded-lg bg-emerald-600 text-white inline-flex items-center justify-center"
                                aria-label={`Recommendation ${num} built`}
                              >
                                <Check size={14} aria-hidden="true" />
                              </span>
                            ) : (
                              <input
                                type="checkbox"
                                checked={isChecked}
                                disabled={isBusy}
                                aria-label={`Select recommendation #${num}: ${rec.title}`}
                                onChange={() =>
                                  setSelectedRecIds(prev => ({
                                    ...prev,
                                    [rec.id]: !prev[rec.id],
                                  }))
                                }
                                className="w-4 h-4 rounded border-slate-300 dark:border-slate-600 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                              />
                            )}
                            <span className="text-[11px] font-extrabold text-slate-400 dark:text-slate-500 tabular-nums">
                              #{num}
                            </span>
                          </div>

                          {/* Recommendation Content */}
                          <div className="flex-1 min-w-0 space-y-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${kindMeta.badgeClass}`}
                              >
                                <KindIcon size={11} aria-hidden="true" />
                                {kindMeta.label}
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${prio.className}`}
                              >
                                {prio.label}
                              </span>
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                                {rec.impact}
                              </span>
                              {rec.actionType === 'create_page' && rec.suggestedSlug && (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                                  {rec.suggestedSlug}
                                </span>
                              )}
                              {rec.targetPageTitle && (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                                  On: {rec.targetPageTitle} ({rec.targetPageSlug})
                                </span>
                              )}
                            </div>

                            <div>
                              <h3 className="text-sm font-bold text-slate-900 dark:text-white leading-snug">
                                {rec.title}
                              </h3>
                              <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5 leading-relaxed">
                                {rec.summary}
                              </p>
                            </div>

                            {rec.recommendedWidgets && rec.recommendedWidgets.length > 0 && (
                              <div className="flex flex-wrap gap-1">
                                {rec.recommendedWidgets.map(wt => (
                                  <span
                                    key={wt}
                                    className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-900/60"
                                  >
                                    {blockLabelMap.get(wt) || wt.replace(/^tool_/, '').replace(/_/g, ' ')}
                                  </span>
                                ))}
                              </div>
                            )}

                            {/* Accessible native disclosure for rationale */}
                            <details className="ai-review-details pt-0.5">
                              <summary className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300 select-none">
                                <span className="ai-review-chevron" aria-hidden="true">
                                  <ChevronDown size={13} />
                                </span>
                                Why AI recommends this
                              </summary>
                              <div className="mt-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700/60 text-xs text-slate-600 dark:text-slate-300 space-y-1.5">
                                <p>{rec.rationale}</p>
                                {rec.builtSummary && (
                                  <p className="text-emerald-700 dark:text-emerald-300 font-semibold">
                                    Built: {rec.builtSummary}
                                  </p>
                                )}
                              </div>
                            </details>
                          </div>

                          {/* Card Actions */}
                          <div className="flex sm:flex-col items-center sm:items-end justify-end gap-2 shrink-0">
                            {isBuilt ? (
                              <>
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 text-xs font-bold">
                                  <CheckCircle2 size={13} aria-hidden="true" />
                                  Built
                                </span>
                                {rec.builtPageId && (
                                  <button
                                    type="button"
                                    onClick={() => handleOpenInEditor(rec.builtPageId, rec.builtBlockId)}
                                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-emerald-300 dark:border-emerald-800 bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-xs font-bold transition"
                                  >
                                    Open in Editor
                                    <ArrowRight size={12} aria-hidden="true" />
                                  </button>
                                )}
                              </>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleBuildSingle(rec)}
                                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-xs transition disabled:opacity-50"
                                >
                                  {isBuildingThis ? (
                                    <>
                                      <Loader2 size={13} className="animate-spin" aria-hidden="true" />
                                      Building…
                                    </>
                                  ) : (
                                    <>
                                      <Wand2 size={13} aria-hidden="true" />
                                      Build This
                                    </>
                                  )}
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleCustomizeRec(rec, num)}
                                  className="px-2.5 py-1 rounded-lg text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition disabled:opacity-50"
                                >
                                  Customize…
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      </article>
                    );
                  })
                )}
              </div>
            </>
          )}
        </div>

        {/* ── Bottom Persistent "Tell AI What to Build" Dock ────────── */}
        {review && !loadingSaved && (
          <footer className="shrink-0 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/80 px-5 sm:px-6 py-3.5 space-y-3">
            {/* Collapsible Build Activity Log */}
            {buildLog.length > 0 && (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <button
                  type="button"
                  aria-expanded={showBuildLog}
                  onClick={() => setShowBuildLog(prev => !prev)}
                  className="w-full px-3.5 py-2 flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/70 transition"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <CheckCircle2 size={14} className="text-emerald-500" aria-hidden="true" />
                    AI Build Activity ({buildLog.filter(l => l.role === 'assistant').length} update
                    {buildLog.filter(l => l.role === 'assistant').length === 1 ? '' : 's'} applied to draft)
                  </span>
                  <ChevronDown
                    size={14}
                    className={`transition-transform ${showBuildLog ? 'rotate-180' : ''}`}
                    aria-hidden="true"
                  />
                </button>
                {showBuildLog && (
                  <div className="max-h-44 overflow-y-auto px-3.5 pb-3 pt-1 space-y-2.5 border-t border-slate-100 dark:border-slate-800">
                    {buildLog.map(entry => (
                      <div
                        key={entry.id}
                        className={`text-xs ${
                          entry.role === 'user'
                            ? 'text-slate-500 dark:text-slate-400 font-semibold'
                            : 'text-slate-800 dark:text-slate-100 bg-emerald-50/60 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-900/50 rounded-xl p-2.5 space-y-2'
                        }`}
                      >
                        <p>{entry.role === 'user' ? `You: ${entry.text}` : entry.text}</p>
                        {entry.changes && entry.changes.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {entry.changes.map(chg => (
                              <div
                                key={chg.id}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px]"
                              >
                                <span className="font-semibold text-slate-800 dark:text-slate-200">
                                  {chg.title}
                                </span>
                                {chg.pageId && (
                                  <button
                                    type="button"
                                    onClick={() => handleOpenInEditor(chg.pageId, chg.blockId)}
                                    className="inline-flex items-center gap-0.5 font-bold text-indigo-600 dark:text-indigo-400 hover:underline"
                                  >
                                    Open
                                    <ExternalLink size={10} aria-hidden="true" />
                                  </button>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Quick Suggestion Chips */}
            {!isBusy && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 mr-1">
                  Tell AI:
                </span>
                {[
                  counts.unbuilt >= 2 ? 'Build the top 2 recommendations' : null,
                  review.recommendations.some(r => !r.builtAt && r.priority === 'high')
                    ? 'Build all high-priority recommendations'
                    : null,
                  review.metrics.pagesMissingMeta > 0 ? 'Fix all missing SEO meta descriptions' : null,
                  !review.metrics.hasAnnouncementBar
                    ? 'Add a welcoming Sunday announcement bar'
                    : null,
                ]
                  .filter((x): x is string => Boolean(x))
                  .slice(0, 4)
                  .map(chip => (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => {
                        setCommandInput(chip);
                        buildInputRef.current?.focus();
                      }}
                      className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-indigo-400 hover:text-indigo-600 dark:hover:text-indigo-300 transition"
                    >
                      {chip}
                    </button>
                  ))}
              </div>
            )}

            {/* Natural-Language Build Command Bar */}
            <form onSubmit={handleCommandSubmit} className="space-y-1.5">
              <label
                htmlFor={buildInputId}
                className="block text-[11px] font-bold text-slate-700 dark:text-slate-200"
              >
                Tell AI what to build{' '}
                <span className="font-normal text-slate-500 dark:text-slate-400">
                  (reference #1, #2, combine changes, or ask for any new page, widget, or improvement)
                </span>
              </label>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  ref={buildInputRef}
                  id={buildInputId}
                  type="text"
                  disabled={isBusy}
                  value={commandInput}
                  onChange={e => setCommandInput(e.target.value)}
                  placeholder='e.g. "Build #1 and #3", "Create a Youth page with events & signup form", or "Polish our Home hero"'
                  className="flex-1 px-3.5 py-2.5 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-60"
                />
                <button
                  type="submit"
                  disabled={isBusy || !commandInput.trim()}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-700 hover:to-violet-700 text-white text-xs font-bold shadow-sm transition disabled:opacity-50 shrink-0"
                >
                  {buildingBatchOrPrompt ? (
                    <>
                      <Loader2 size={14} className="animate-spin" aria-hidden="true" />
                      Building…
                    </>
                  ) : (
                    <>
                      <Send size={13} aria-hidden="true" />
                      Build with AI
                    </>
                  )}
                </button>
              </div>
              {buildingBatchOrPrompt && (
                <p className="text-[11px] font-medium text-indigo-600 dark:text-indigo-400 flex items-center gap-1.5">
                  <Loader2 size={12} className="animate-spin" aria-hidden="true" />
                  Building your requested updates into your Website Studio draft…
                </p>
              )}
            </form>
          </footer>
        )}
      </div>
    </dialog>
  );
};
