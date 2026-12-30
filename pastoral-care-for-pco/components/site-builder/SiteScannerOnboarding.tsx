/**
 * AI Church Website Scanner onboarding screen & re-scan modal.
 * Pastors enter their current URL (e.g. www.vbcrowlett.com), pick an initial theme,
 * and watch live step-by-step extraction + automatic Barnabas tool binding.
 */
import React, { useEffect, useState } from 'react';
import {
  Sparkles,
  Globe,
  Loader2,
  CheckCircle2,
  AlertCircle,
  ArrowRight,
  LayoutTemplate,
  Wand2,
  X,
} from 'lucide-react';
import { SITE_THEME_LIST } from '../../constants/siteThemes';
import { getAuthJsonHeaders } from '../../services/authHeaders';
import type { SiteScanJob, SiteThemeId } from '../../types/siteBuilder';

interface SiteScannerOnboardingProps {
  churchId: string;
  churchName?: string;
  defaultUrl?: string;
  isModal?: boolean;
  onClose?: () => void;
  onCompleted: () => void;
  onOpenAiPageBuilder?: (initialUrl?: string) => void;
}

export const SiteScannerOnboarding: React.FC<SiteScannerOnboardingProps> = ({
  churchId,
  churchName,
  defaultUrl = '',
  isModal = false,
  onClose,
  onCompleted,
  onOpenAiPageBuilder,
}) => {
  const [urlInput, setUrlInput] = useState(defaultUrl);
  const [themeId, setThemeId] = useState<SiteThemeId>('beacon');
  const [buildSmartPages, setBuildSmartPages] = useState(true);
  const [preserveCustomPages, setPreserveCustomPages] = useState(true);
  const [starting, setStarting] = useState(false);
  const [creatingStarter, setCreatingStarter] = useState(false);
  const [job, setJob] = useState<SiteScanJob | null>(null);
  const [error, setError] = useState('');

  // Poll job status until completed or failed
  useEffect(() => {
    if (!job || job.status === 'completed' || job.status === 'failed') return;
    let cancelled = false;
    const timer = setInterval(async () => {
      try {
        const headers = await getAuthJsonHeaders();
        const resp = await fetch(
          `/api/site-builder/scan/${encodeURIComponent(job.id)}?churchId=${encodeURIComponent(churchId)}`,
          { headers }
        );
        if (!resp.ok) return;
        const nextJob: SiteScanJob = await resp.json();
        if (!cancelled) {
          setJob(nextJob);
          if (nextJob.status === 'failed') {
            setError(nextJob.error || 'Scan failed. Check the URL and try again.');
          }
        }
      } catch {
        // Keep polling on transient error
      }
    }, 1800);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [job?.id, job?.status, churchId]);

  const handleStartScan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!urlInput.trim()) {
      setError('Enter your current church website URL (for example: www.vbcrowlett.com).');
      return;
    }
    setStarting(true);
    setError('');
    try {
      const headers = await getAuthJsonHeaders();
      const resp = await fetch('/api/site-builder/scan', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          churchId,
          sourceUrl: urlInput.trim(),
          themeId,
          options: {
            buildSmartPages,
            preserveCustomPages,
          },
        }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Failed to start AI scan');
      setJob(json.job);
    } catch (err: any) {
      setError(err?.message || 'Unable to start AI scan.');
    } finally {
      setStarting(false);
    }
  };

  const handleStartBlank = async () => {
    setCreatingStarter(true);
    setError('');
    try {
      const headers = await getAuthJsonHeaders();
      const resp = await fetch('/api/site-builder/init-starter', {
        method: 'POST',
        headers,
        body: JSON.stringify({ churchId, themeId }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Failed to create starter website');
      onCompleted();
    } catch (err: any) {
      setError(err?.message || 'Unable to initialize starter website.');
    } finally {
      setCreatingStarter(false);
    }
  };

  const isScanning = Boolean(job && job.status !== 'completed' && job.status !== 'failed');

  const content = (
    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden max-w-3xl w-full mx-auto">
      <div className="px-6 sm:px-8 py-6 bg-gradient-to-br from-indigo-600 via-blue-600 to-slate-900 text-white relative">
        {isModal && onClose && !isScanning && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close scanner"
            className="absolute top-4 right-4 p-1.5 rounded-lg bg-white/10 hover:bg-white/20 transition"
          >
            <X size={18} />
          </button>
        )}
        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/15 text-xs font-bold mb-3">
          <Sparkles size={13} /> AI Church Website Scanner
        </div>
        <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">
          Scan &amp; Recreate {churchName ? `${churchName}'s` : 'Your'} Website in Minutes
        </h2>
        <p className="text-sm text-indigo-100 mt-1.5 max-w-xl">
          Paste your existing church URL. Our AI imports your text, photos, staff, beliefs, YouTube sermons,
          Shorts, playlists, podcast &amp; livestream — and automatically binds all 23 live Barnabas widgets
          (Events, Featured Event, Groups, Forms Hub, Digital Bulletin, Sermon Notes, Prayer Wall, Polls,
          Assessments, Pledge Campaigns, Galleries &amp; more).
        </p>
      </div>

      <div className="p-6 sm:p-8 space-y-6">
        {!job || job.status === 'failed' ? (
          <>
            {isModal && onOpenAiPageBuilder && (
              <div className="p-3.5 rounded-xl bg-violet-50 dark:bg-violet-950/40 border border-violet-200 dark:border-violet-800/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="text-xs text-violet-900 dark:text-violet-200">
                  <strong>Just want to build or import one page?</strong> Use the AI Page Builder to create a single
                  page from a prompt or URL without rebuilding your whole site.
                </div>
                <button
                  type="button"
                  onClick={() => onOpenAiPageBuilder(urlInput.trim() || undefined)}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-violet-600 hover:bg-violet-700 text-white text-xs font-bold shrink-0 transition"
                >
                  <Wand2 size={13} /> Build a Page Instead
                </button>
              </div>
            )}

            <form onSubmit={handleStartScan} className="space-y-5">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
                  Current Church Website URL
                </label>
                <div className="flex flex-col sm:flex-row gap-2.5">
                  <div className="relative flex-1">
                    <Globe size={17} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={urlInput}
                      onChange={e => setUrlInput(e.target.value)}
                      placeholder="https://www.vbcrowlett.com"
                      className="w-full pl-10 pr-4 py-3 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:ring-2 focus:ring-indigo-500 outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={starting}
                    className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold shadow-md transition disabled:opacity-50 shrink-0"
                  >
                    {starting ? <Loader2 size={16} className="animate-spin" /> : <Sparkles size={16} />}
                    Scan &amp; Build Site
                  </button>
                </div>
                <p className="text-[11px] text-slate-500 mt-1.5">
                  Non-destructive: your current live website stays completely untouched until you publish and connect your domain.
                </p>

                <div className="mt-3 flex flex-col sm:flex-row sm:items-center gap-3 text-xs text-slate-600 dark:text-slate-300">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={buildSmartPages}
                      onChange={e => setBuildSmartPages(e.target.checked)}
                    />
                    <span>Auto-build smart pages for active widgets &amp; discovered subpages</span>
                  </label>
                  {isModal && (
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={preserveCustomPages}
                        onChange={e => setPreserveCustomPages(e.target.checked)}
                      />
                      <span>Preserve existing custom pages</span>
                    </label>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2.5">
                  Starting Design Theme (Switchable Anytime Without Losing Content)
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                  {SITE_THEME_LIST.map(t => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setThemeId(t.id)}
                      className={`p-3 rounded-xl border text-left transition ${
                        themeId === t.id
                          ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/50 ring-2 ring-indigo-500/20'
                          : 'border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600'
                      }`}
                    >
                      <div className="flex items-center gap-1 mb-2">
                        {t.previewSwatches.map((hex, i) => (
                          <span
                            key={i}
                            className="w-4 h-4 rounded-full border border-black/15"
                            style={{ background: hex }}
                          />
                        ))}
                      </div>
                      <div className="text-xs font-bold text-slate-900 dark:text-white">{t.name}</div>
                      <div className="text-[10px] text-slate-500 truncate mt-0.5">{t.archetype}</div>
                    </button>
                  ))}
                </div>
              </div>
            </form>

            {error && (
              <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300 text-xs font-medium flex items-start gap-2">
                <AlertCircle size={15} className="shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            {!isModal && (
              <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-3">
                <span className="text-xs text-slate-500">
                  Don&apos;t have an existing website yet?
                </span>
                <button
                  type="button"
                  onClick={handleStartBlank}
                  disabled={creatingStarter}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition"
                >
                  {creatingStarter ? <Loader2 size={14} className="animate-spin" /> : <LayoutTemplate size={14} />}
                  Start With a Pre-Built Church Template
                </button>
              </div>
            )}
          </>
        ) : job.status === 'completed' ? (
          <div className="space-y-6">
            <div className="flex items-start gap-3 p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800">
              <CheckCircle2 size={22} className="text-emerald-600 shrink-0 mt-0.5" />
              <div>
                <h3 className="font-bold text-emerald-900 dark:text-emerald-200 text-sm">
                  Website Successfully Scanned &amp; Assembled!
                </h3>
                <p className="text-xs text-emerald-700 dark:text-emerald-300 mt-0.5">
                  Your draft site is ready in the WYSIWYG Website Studio with your live Barnabas tools connected.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {[
                { label: 'Pages Built', val: job.stats.pagesBuilt || job.stats.pagesCrawled },
                { label: 'Photos Hosted', val: job.stats.imagesImported },
                {
                  label: 'YouTube Media',
                  val:
                    (job.stats.sermonsImported || 0) +
                    (job.stats.shortsImported || 0) +
                    (job.stats.playlistsImported || 0),
                },
                { label: 'Live Widgets Bound', val: job.stats.toolsBound.length },
              ].map((stat, idx) => (
                <div
                  key={idx}
                  className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-center"
                >
                  <div className="text-2xl font-extrabold text-indigo-600 dark:text-indigo-400 tabular-nums">
                    {stat.val}
                  </div>
                  <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    {stat.label}
                  </div>
                </div>
              ))}
            </div>

            {job.stats.toolsBound.length > 0 && (
              <div>
                <div className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
                  Live Barnabas Website Tools Auto-Connected
                </div>
                <div className="flex flex-wrap gap-2">
                  {job.stats.toolsBound.map(tool => (
                    <span
                      key={tool}
                      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 text-xs font-semibold text-indigo-700 dark:text-indigo-300"
                    >
                      <CheckCircle2 size={12} /> {tool}
                    </span>
                  ))}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
              {job.previewToken && (
                <a
                  href={`/site-preview/${job.previewToken}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition"
                >
                  Open Shareable Preview
                </a>
              )}
              <button
                type="button"
                onClick={onCompleted}
                className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold shadow transition"
              >
                Open WYSIWYG Editor <ArrowRight size={15} />
              </button>
            </div>
          </div>
        ) : (
          /* Live Scanning Progress */
          <div className="py-6 space-y-5">
            <div className="flex items-center justify-between text-sm font-bold text-slate-800 dark:text-slate-100">
              <span className="inline-flex items-center gap-2">
                <Loader2 size={18} className="animate-spin text-indigo-600" />
                {job.currentStepMessage}
              </span>
              <span className="tabular-nums text-indigo-600">{job.progress}%</span>
            </div>
            <div className="w-full h-3 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-indigo-500 to-blue-500 rounded-full transition-all duration-500"
                style={{ width: `${Math.max(8, job.progress)}%` }}
              />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
              {[
                { key: 'crawling', label: '1. Crawl pages & links' },
                { key: 'extracting', label: '2. AI content extraction' },
                { key: 'importing_media', label: '3. Host logo & photos' },
                { key: 'importing_sermons', label: '4. Sync YouTube & media' },
                { key: 'binding_tools', label: '5. Bind all live widgets' },
                { key: 'assembling', label: '6. Build pages & nav' },
              ].map((s, idx) => {
                const order = ['queued', 'crawling', 'extracting', 'importing_media', 'importing_sermons', 'binding_tools', 'assembling', 'completed'];
                const curIdx = order.indexOf(job.status);
                const stepIdx = idx + 1;
                const done = curIdx > stepIdx;
                const active = curIdx === stepIdx;
                return (
                  <div
                    key={s.key}
                    className={`px-3 py-2 rounded-lg border font-medium flex items-center gap-1.5 ${
                      done
                        ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                        : active
                        ? 'bg-indigo-50 dark:bg-indigo-950/40 border-indigo-300 dark:border-indigo-700 text-indigo-700 dark:text-indigo-300'
                        : 'bg-slate-50 dark:bg-slate-800/40 border-slate-200 dark:border-slate-800 text-slate-400'
                    }`}
                  >
                    {done ? <CheckCircle2 size={13} /> : active ? <Loader2 size={13} className="animate-spin" /> : <span className="w-3 h-3 rounded-full border border-current opacity-40" />}
                    <span className="truncate">{s.label}</span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );

  if (isModal) {
    return (
      <div
        role="dialog"
        aria-modal="true"
        className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
      >
        {content}
      </div>
    );
  }

  return <div className="py-6 px-4">{content}</div>;
};
