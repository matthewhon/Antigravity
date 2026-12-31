/**
 * Shareable Public Preview Route (`/site-preview/:token` & `/site-preview/:token/*`).
 * Mirrors White Oak Media's sleek preview bar with live 5-theme switching so pastors & boards
 * can explore the newly scanned site without touching their current live domain.
 */
import React, { useEffect, useState } from 'react';
import { Palette, Share2, Check, Sparkles, X, Loader2 } from 'lucide-react';
import { resolveSiteThemeId, SITE_COLOR_PRESETS, SITE_THEME_LIST } from '../../constants/siteThemes';
import type { SiteColorOverrides, SitePublishedSnapshot, SiteThemeId } from '../../types/siteBuilder';
import { SiteRenderer } from './SiteRenderer';

const normalizePreviewSlug = (raw?: string): string => {
  let val = String(raw || '').trim().split(/[?#]/)[0];
  try {
    val = decodeURIComponent(val);
  } catch {
    // ignore malformed encoding
  }
  const trimmed = val.replace(/^\/+/, '').replace(/\/+$/, '');
  return trimmed ? `/${trimmed}` : '/';
};

export const PublicSitePreviewView: React.FC<{ token: string; initialSubPath?: string }> = ({
  token,
  initialSubPath = '/',
}) => {
  const [snapshot, setSnapshot] = useState<SitePublishedSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [activeSlug, setActiveSlug] = useState(() => normalizePreviewSlug(initialSubPath));
  const [themeOverride, setThemeOverride] = useState<SiteThemeId | undefined>(undefined);
  const [colorOverride, setColorOverride] = useState<SiteColorOverrides | null | undefined>(undefined);
  const [showThemes, setShowThemes] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const handlePopState = () => {
      const m = window.location.pathname.match(/^\/site-preview\/[^/]+(\/.*)?$/);
      if (m) setActiveSlug(normalizePreviewSlug(m[1] || '/'));
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetch(`/api/public/site/preview/${encodeURIComponent(token)}`)
      .then(async r => {
        const json = await r.json();
        if (!r.ok) throw new Error(json.error || 'Preview unavailable');
        return json;
      })
      .then(data => {
        if (active) setSnapshot(data.snapshot);
      })
      .catch(err => {
        if (active) setError(err?.message || 'Could not load website preview.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token]);

  const handleCopyShare = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // ignore
    }
  };

  if (loading) {
    return (
      <div className="min-h-dvh flex flex-col items-center justify-center bg-slate-50 text-slate-600 gap-3">
        <Loader2 size={28} className="animate-spin text-indigo-600" />
        <p className="text-sm font-semibold">Loading church website preview...</p>
      </div>
    );
  }

  if (error || !snapshot) {
    return (
      <div className="min-h-dvh flex items-center justify-center bg-slate-50 p-6">
        <div className="max-w-md w-full bg-white rounded-2xl border border-slate-200 p-8 text-center shadow-sm">
          <h1 className="text-xl font-bold text-slate-900 mb-2">Preview Not Found</h1>
          <p className="text-sm text-slate-500">{error || 'This preview link may have expired.'}</p>
        </div>
      </div>
    );
  }

  const currentTheme = resolveSiteThemeId(themeOverride || snapshot.themeId);
  const previewSnapshot: SitePublishedSnapshot =
    colorOverride === undefined
      ? snapshot
      : {
          ...snapshot,
          brand: {
            ...snapshot.brand,
            colorOverrides: colorOverride || undefined,
          },
        };

  return (
    <div className="min-h-dvh flex flex-col pb-28 sm:pb-24">
      <SiteRenderer
        snapshot={previewSnapshot}
        activeSlug={activeSlug}
        themeOverride={themeOverride}
        floatingBottomClass="bottom-[max(7.25rem,calc(6.5rem+env(safe-area-inset-bottom)))] sm:bottom-24"
        onNavigate={slug => {
          const clean = normalizePreviewSlug(slug);
          setActiveSlug(clean);
          const encodedSubPath =
            clean === '/'
              ? ''
              : '/' + clean.slice(1).split('/').map(seg => encodeURIComponent(seg)).join('/');
          const nextPath = `/site-preview/${encodeURIComponent(token)}${encodedSubPath}`;
          window.history.pushState({}, '', nextPath);
        }}
      />

      {/* Floating Preview Control Bar (Modeled after White Oak Church Studio) */}
      <div className="fixed bottom-[max(0.75rem,env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 z-50 w-[min(94vw,860px)] bg-slate-900/95 text-white rounded-2xl shadow-2xl border border-white/15 backdrop-blur-md px-3.5 sm:px-4 py-2.5 sm:py-3 flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-8 h-8 rounded-xl bg-indigo-500/20 text-indigo-300 flex items-center justify-center shrink-0">
            <Sparkles size={16} />
          </span>
          <div className="min-w-0">
            <div className="text-xs font-bold truncate">
              Preview for {snapshot.brand.churchName}
            </div>
            <div className="text-[11px] text-slate-400 truncate">
              Draft preview — your current website stays untouched until you publish.
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => setShowThemes(s => !s)}
            className="inline-flex items-center gap-1.5 px-3 py-2 min-h-10 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold transition"
          >
            <Palette size={14} /> Try another design
          </button>
          <button
            type="button"
            onClick={handleCopyShare}
            className="inline-flex items-center gap-1.5 px-3 py-2 min-h-10 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold transition"
          >
            {copied ? <Check size={14} className="text-emerald-400" /> : <Share2 size={14} />}
            {copied ? 'Link Copied' : 'Share'}
          </button>
          <a
            href="/tools/website"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-10 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-xs font-bold transition"
          >
            Edit in Studio
          </a>
        </div>
      </div>

      {/* Live Theme Switcher Popover */}
      {showThemes && (
        <div className="fixed bottom-24 left-1/2 -translate-x-1/2 z-50 w-[min(95vw,860px)] max-h-[70dvh] overflow-y-auto bg-slate-900 text-white rounded-2xl shadow-2xl border border-white/15 p-5">
          <div className="flex items-center justify-between mb-3.5">
            <div>
              <h3 className="text-sm font-bold">Switch Template Layout ({SITE_THEME_LIST.length} Architectural Designs)</h3>
              <p className="text-xs text-slate-400">
                Header, hero, card layout, and typography reshape instantly while preserving 100% of your content and tools.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowThemes(false)}
              className="p-1.5 rounded-lg hover:bg-white/10"
            >
              <X size={16} />
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
            {SITE_THEME_LIST.map(t => (
              <button
                key={t.id}
                type="button"
                onClick={() => setThemeOverride(t.id)}
                className={`p-3 rounded-xl border text-left transition ${
                  currentTheme === t.id
                    ? 'border-indigo-400 bg-indigo-500/20'
                    : 'border-white/10 bg-white/5 hover:bg-white/10'
                }`}
              >
                <div className="flex items-center gap-1 mb-2">
                  {t.previewSwatches.map((hex, i) => (
                    <span
                      key={i}
                      className="w-4 h-4 rounded-full border border-white/20"
                      style={{ background: hex }}
                    />
                  ))}
                </div>
                <div className="text-xs font-bold">{t.name}</div>
                <div className="text-[10px] text-slate-400 truncate mt-0.5">{t.archetype}</div>
              </button>
            ))}
          </div>

          <div className="mt-4 pt-3.5 border-t border-white/10">
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-300">
                Try Color Palettes
              </span>
              <button
                type="button"
                onClick={() => setColorOverride(null)}
                className={`px-2.5 py-1 rounded-lg text-[10px] font-bold border transition ${
                  colorOverride === null
                    ? 'border-indigo-400 bg-indigo-500/25 text-white'
                    : 'border-white/15 bg-white/5 text-slate-300 hover:bg-white/10'
                }`}
              >
                Template Default
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {SITE_COLOR_PRESETS.map(preset => {
                const isSelected =
                  colorOverride &&
                  colorOverride.primary === preset.colors.primary &&
                  colorOverride.accent === preset.colors.accent &&
                  colorOverride.background === preset.colors.background;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setColorOverride(preset.colors)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold transition ${
                      isSelected
                        ? 'border-indigo-400 bg-indigo-500/25 text-white'
                        : 'border-white/10 bg-white/5 text-slate-200 hover:bg-white/10'
                    }`}
                  >
                    <span className="flex items-center -space-x-1">
                      {preset.swatches.map((hex, i) => (
                        <span
                          key={i}
                          className="w-3 h-3 rounded-full border border-white/25"
                          style={{ background: hex }}
                        />
                      ))}
                    </span>
                    <span>{preset.name}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
