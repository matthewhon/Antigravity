/**
 * Full multi-page Church Website Shell (Header, Page Sections, Footer, Floating Welcome Mat).
 * Used identically in:
 * 1. The WYSIWYG Website Studio canvas
 * 2. Shareable Preview links (`/site-preview/:token`)
 * 3. Live multi-tenant custom-domain public sites (`church-sites`)
 */
import React, { useEffect, useState } from 'react';
import { X, Phone, MapPin, ArrowRight } from 'lucide-react';
import {
  getSiteTheme,
  getSiteThemeCssVars,
  getThemeGoogleFontsUrl,
  resolveSiteThemeId,
} from '../../constants/siteThemes';
import {
  getBlockBackgroundConfig,
  getBlockSectionContrastVars,
  getSectionVerticalRailLabel,
  isAnnouncementBarActive,
  resolveChurchSocialLinks,
  resolveFooterSocialConfig,
} from '../../shared/siteToolHelpers';
import type { SitePublishedSnapshot, SiteThemeId } from '../../types/siteBuilder';
import { BlockBackgroundLayers } from './BlockBackgroundLayers';
import { SiteBlockRenderer } from './SiteBlockRenderer';
import { SiteHeader } from './SiteHeader';
import { FooterSocialLinksRow } from './SocialBrandIcons';
import { NativeFormBlock } from './NativeToolBlocks';

interface SiteRendererProps {
  snapshot: SitePublishedSnapshot;
  activeSlug: string;
  themeOverride?: SiteThemeId;
  apiBaseUrl?: string;
  onNavigate?: (slug: string) => void;
  embeddedPreview?: boolean;
  /** Optional Tailwind bottom-offset override for the floating widget (e.g. above a preview bar). */
  floatingBottomClass?: string;
}

export const SiteRenderer: React.FC<SiteRendererProps> = ({
  snapshot,
  activeSlug,
  themeOverride,
  apiBaseUrl = '',
  onNavigate,
  embeddedPreview = false,
  floatingBottomClass,
}) => {
  const [welcomeMatOpen, setWelcomeMatOpen] = useState(false);
  const [alertDismissed, setAlertDismissed] = useState(false);
  const [hiddenBlockIds, setHiddenBlockIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!welcomeMatOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setWelcomeMatOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [welcomeMatOpen]);

  const alertActive = isAnnouncementBarActive(snapshot.announcementBar);
  const alertKey = snapshot.announcementBar?.message
    ? `barnabas_alert_dismissed_${snapshot.churchId}_${snapshot.announcementBar.message.slice(0, 40)}`
    : '';

  useEffect(() => {
    if (!alertKey) return;
    try {
      setAlertDismissed(localStorage.getItem(alertKey) === '1');
    } catch {
      setAlertDismissed(false);
    }
  }, [alertKey]);

  const effectiveTheme = resolveSiteThemeId(themeOverride || snapshot.themeId || 'beacon');
  const themeDef = getSiteTheme(effectiveTheme);
  const cssVars = getSiteThemeCssVars(effectiveTheme, snapshot.brand);

  // Dynamically load the active theme's Google Fonts stylesheet
  useEffect(() => {
    const href = getThemeGoogleFontsUrl(effectiveTheme);
    const id = `barnabas-site-font-${effectiveTheme}`;
    if (!document.getElementById(id)) {
      const link = document.createElement('link');
      link.id = id;
      link.rel = 'stylesheet';
      link.href = href;
      document.head.appendChild(link);
    }
  }, [effectiveTheme]);

  const normalizeSlugPath = (raw: string): string => {
    let val = String(raw || '').trim().split(/[?#]/)[0];
    try {
      val = decodeURIComponent(val);
    } catch {
      // keep raw if malformed percent-encoding
    }
    const trimmed = val.replace(/^\/+/, '').replace(/\/+$/, '');
    return trimmed ? `/${trimmed}` : '/';
  };
  const normalizedSlug = normalizeSlugPath(activeSlug);
  const matchedRedirect = (snapshot.redirects || []).find(r => {
    const from = normalizeSlugPath(r.fromPath || '');
    const to = normalizeSlugPath(r.toPath || '');
    return from.toLowerCase() === normalizedSlug.toLowerCase() && Boolean(r.toPath) && to.toLowerCase() !== normalizedSlug.toLowerCase();
  });
  const effectiveSlug =
    matchedRedirect && matchedRedirect.toPath && !/^https?:\/\//i.test(matchedRedirect.toPath)
      ? normalizeSlugPath(matchedRedirect.toPath)
      : normalizedSlug;
  const currentPage =
    snapshot.pages.find(p => normalizeSlugPath(p.slug) === effectiveSlug) ||
    snapshot.pages.find(p => normalizeSlugPath(p.slug).toLowerCase() === effectiveSlug.toLowerCase()) ||
    snapshot.pages.find(p => normalizeSlugPath(p.slug) === '/') ||
    snapshot.pages[0];

  useEffect(() => {
    if (embeddedPreview || !currentPage) return;
    const pageTitle =
      currentPage.title || snapshot.seo?.defaultTitle || snapshot.brand?.churchName || '';
    if (pageTitle) {
      document.title = pageTitle;
    }
  }, [embeddedPreview, currentPage, snapshot.seo?.defaultTitle, snapshot.brand?.churchName]);
  const visibleBlocks = (currentPage?.blocks || []).filter(b => b.visible !== false);
  const firstRenderedBlock = visibleBlocks.find((b, idx) => {
    const key = b.id || String(idx);
    const autoHideLive =
      b.type === 'tool_youtube_live' && (b.data?.offlineBehavior ?? 'hide') === 'hide';
    const isHidden = hiddenBlockIds[key] !== undefined ? hiddenBlockIds[key] : autoHideLive;
    return !isHidden;
  });
  const hasHeroFirst = firstRenderedBlock?.type === 'hero';
  const isFullBleedHero = Boolean(themeDef.layout.fullBleedHero);

  const handleNav = (href: string, isExternal?: boolean) => {
    if (isExternal || href.startsWith('http')) {
      window.open(href, '_blank', 'noopener,noreferrer');
      return;
    }
    if (href.startsWith('#')) {
      const targetEl = document.getElementById(href.slice(1));
      targetEl?.scrollIntoView({ behavior: 'smooth' });
      return;
    }
    if (onNavigate) {
      onNavigate(href);
      if (!embeddedPreview) window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const addr = snapshot.churchInfo?.address;
  const addressLine = [addr?.street, [addr?.city, addr?.state].filter(Boolean).join(', '), addr?.zip]
    .filter(Boolean)
    .join(' · ');

  return (
    <div
      className="min-h-full flex flex-col"
      style={{
        ...(cssVars as React.CSSProperties),
        background: 'var(--site-bg)',
        color: 'var(--site-text)',
        fontFamily: 'var(--site-font-body)',
      }}
    >
      {/* Container-query shell so templates adapt seamlessly in both full viewports and Studio mobile frames */}
      <div className="@container/site flex-1 flex flex-col">
      {/* ── Site-Wide Alert / Announcement Bar ──────────────────────── */}
      {alertActive && !alertDismissed && snapshot.announcementBar && (
        <div
          role="region"
          aria-label="Church announcement"
          className="px-4 py-2.5 text-xs @site-sm/site:text-sm font-semibold flex items-center justify-center gap-3 relative"
          style={{
            background:
              snapshot.announcementBar.style === 'urgent'
                ? '#b91c1c'
                : snapshot.announcementBar.style === 'warm'
                ? '#b45309'
                : snapshot.announcementBar.style === 'info'
                ? '#1e293b'
                : 'var(--site-primary)',
            color: '#ffffff',
          }}
        >
          <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-center pr-6">
            <span>{snapshot.announcementBar.message}</span>
            {snapshot.announcementBar.ctaLabel && snapshot.announcementBar.ctaHref && (
              <a
                href={snapshot.announcementBar.ctaHref}
                onClick={e => {
                  const href = snapshot.announcementBar!.ctaHref!;
                  if (!href.startsWith('http')) {
                    e.preventDefault();
                    handleNav(href, false);
                  }
                }}
                target={snapshot.announcementBar.ctaHref.startsWith('http') ? '_blank' : undefined}
                rel={snapshot.announcementBar.ctaHref.startsWith('http') ? 'noopener noreferrer' : undefined}
                className="underline font-bold hover:opacity-90"
              >
                {snapshot.announcementBar.ctaLabel} &rarr;
              </a>
            )}
          </div>
          {snapshot.announcementBar.dismissible !== false && (
            <button
              type="button"
              aria-label="Dismiss announcement"
              onClick={() => {
                setAlertDismissed(true);
                try {
                  if (alertKey) localStorage.setItem(alertKey, '1');
                } catch {
                  // ignore
                }
              }}
              className="absolute right-2 top-1/2 -translate-y-1/2 min-w-10 min-h-10 inline-flex items-center justify-center rounded hover:bg-white/15"
            >
              <X size={14} />
            </button>
          )}
        </div>
      )}

      {/* ── Header + Page Blocks Shell (supports overlaid transparent/frosted headers over full-bleed heroes) ── */}
      <div className="relative flex-1 flex flex-col">
        {/* ── Layout-Adaptive Header (16 Distinct Architectures) ────── */}
        <SiteHeader
          themeId={effectiveTheme}
          brand={snapshot.brand}
          churchInfo={snapshot.churchInfo}
          navigation={snapshot.navigation}
          hideHeaderCta={snapshot.hideHeaderCta}
          headerTopBar={snapshot.headerTopBar}
          activeSlug={currentPage?.slug || '/'}
          hasHeroBelow={hasHeroFirst}
          onNavigate={(href, isExt) => handleNav(href, isExt)}
        />

        {/* ── Page Blocks ───────────────────────────────────────────── */}
        <main className="flex-1">
          {visibleBlocks.map((block, idx) => {
            const isHero = block.type === 'hero';
            const heroFullBleed = isHero && isFullBleedHero;
            const isFullWidthEmbed =
              block.type === 'tool_custom_html' && block.data?.containerWidth === 'full';
            const showVerticalRail = Boolean(
              themeDef.layout.verticalSectionRails && !isHero && !isFullWidthEmbed
            );
            const railLabel = showVerticalRail ? getSectionVerticalRailLabel(block) : '';
            const blockBg = getBlockBackgroundConfig(block);
            const hasSectionBg = Boolean(blockBg && blockBg.placement === 'section');
            const isDarkSermonBand = Boolean(
              themeDef.layout.darkSermonBand &&
                !hasSectionBg &&
                (block.type === 'tool_sermons' || block.type === 'tool_youtube_featured') &&
                (!block.variant || block.variant === 'default')
            );
            const effectiveVariant = isDarkSermonBand ? 'dark' : block.variant;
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
            const blockKey = block.id || String(idx);
            const isAutoHideLive =
              block.type === 'tool_youtube_live' &&
              (block.data?.offlineBehavior ?? 'hide') === 'hide';
            const isSectionHidden =
              hiddenBlockIds[blockKey] !== undefined
                ? hiddenBlockIds[blockKey]
                : isAutoHideLive;
            const blockNode = (
              <SiteBlockRenderer
                churchId={snapshot.churchId}
                block={block}
                themeId={effectiveTheme}
                churchInfo={snapshot.churchInfo}
                sermons={snapshot.sermons || []}
                youtubePlaylists={snapshot.youtubePlaylists || []}
                youtubeSettings={snapshot.youtubeSettings}
                apiBaseUrl={apiBaseUrl}
                onNavigate={slug => handleNav(slug)}
                onSectionHiddenChange={hidden =>
                  setHiddenBlockIds(prev => (prev[blockKey] === hidden ? prev : { ...prev, [blockKey]: hidden }))
                }
              />
            );
            return (
              <section
                key={blockKey}
                hidden={isSectionHidden}
                className={`${hasSectionBg ? 'relative overflow-hidden isolate ' : ''}${
                  heroFullBleed
                    ? 'p-0'
                    : isHero
                    ? 'py-5 @site-sm/site:py-8 px-4 @site-sm/site:px-6'
                    : showVerticalRail
                    ? isCompactButtonSection
                      ? 'py-4 @site-sm/site:py-7 px-0'
                      : 'py-11 @site-sm/site:py-20 px-0'
                    : isCompactButtonSection
                    ? 'py-4 @site-sm/site:py-7 px-4 @site-sm/site:px-6'
                    : 'py-11 @site-sm/site:py-20 px-4 @site-sm/site:px-6'
                }`}
                style={{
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
              >
                {hasSectionBg && blockBg && <BlockBackgroundLayers bg={blockBg} />}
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
                      <div className="max-w-6xl mx-auto w-full">{blockNode}</div>
                    </div>
                    <div className="hidden @site-md/site:block" aria-hidden="true" />
                  </div>
                ) : (
                  <div
                    className={`${hasSectionBg ? 'relative z-10 ' : ''}${
                      heroFullBleed || isFullWidthEmbed ? 'w-full' : 'max-w-6xl mx-auto'
                    }`}
                  >
                    {blockNode}
                  </div>
                )}
              </section>
            );
          })}
        </main>
      </div>

      {/* ── Footer ──────────────────────────────────────────────────── */}
      {(() => {
        const footerSocialLinks = resolveChurchSocialLinks(snapshot.churchInfo);
        const footerSocialCfg = resolveFooterSocialConfig(snapshot.footerSocial);
        const showFooterSocial = footerSocialCfg.enabled && footerSocialLinks.length > 0;
        return (
      <footer
        className="mt-auto py-12 @site-sm/site:py-14 px-4 @site-sm/site:px-6"
        style={{
          background: 'var(--site-footer-bg)',
          color: 'var(--site-footer-fg)',
          paddingBottom: snapshot.floatingWidget?.enabled && !embeddedPreview
            ? 'calc(5.5rem + env(safe-area-inset-bottom, 0px))'
            : 'calc(3rem + env(safe-area-inset-bottom, 0px))',
        }}
      >
        {showFooterSocial && footerSocialCfg.placement === 'dedicated_bar' && (
          <div className="max-w-6xl mx-auto pb-8 mb-8 border-b border-white/10 flex flex-col @site-sm/site:flex-row items-center justify-between gap-4">
            <div className="text-center @site-sm/site:text-left">
              <span className="text-xs font-bold uppercase tracking-widest opacity-65 block">
                {footerSocialCfg.heading || 'Follow Us'}
              </span>
              <span
                className="text-lg font-bold"
                style={{ fontFamily: 'var(--site-font-heading)' }}
              >
                Stay connected with {snapshot.brand.churchName}
              </span>
            </div>
            <FooterSocialLinksRow links={footerSocialLinks} styleMode={footerSocialCfg.style} />
          </div>
        )}
        <div className="max-w-6xl mx-auto grid @site-sm/site:grid-cols-2 @site-lg/site:grid-cols-4 gap-8 @site-sm/site:gap-10">
          <div className="space-y-3">
            {snapshot.brand.logoUrl ? (
              <img
                src={snapshot.brand.logoUrl}
                alt={snapshot.brand.churchName}
                className="h-10 max-w-[160px] object-contain"
              />
            ) : (
              <h3
                className="text-xl font-bold"
                style={{ fontFamily: 'var(--site-font-heading)' }}
              >
                {snapshot.brand.churchName}
              </h3>
            )}
            {addressLine && (
              <p className="text-xs opacity-80 flex items-start gap-2">
                <MapPin size={14} className="mt-0.5 shrink-0" />
                <span>{addressLine}</span>
              </p>
            )}
            {snapshot.churchInfo.phone && (
              <p className="text-xs opacity-80 flex items-center gap-2">
                <Phone size={14} className="shrink-0" />
                <span>{snapshot.churchInfo.phone}</span>
              </p>
            )}
            {showFooterSocial && footerSocialCfg.placement === 'brand_column' && (
              <FooterSocialLinksRow
                links={footerSocialLinks}
                styleMode={footerSocialCfg.style}
                className="pt-2"
              />
            )}
          </div>

          {(snapshot.footerColumns || []).map((col, idx) => (
            <div key={idx}>
              <h4 className="text-xs font-bold uppercase tracking-widest opacity-60 mb-3.5">{col.title}</h4>
              <ul className="space-y-2 text-sm">
                {col.links.map((link, lIdx) => (
                  <li key={lIdx}>
                    <a
                      href={link.href}
                      onClick={e => {
                        if (!link.isExternal) e.preventDefault();
                        handleNav(link.href, link.isExternal);
                      }}
                      target={link.isExternal ? '_blank' : undefined}
                      rel={link.isExternal ? 'noopener noreferrer' : undefined}
                      className="opacity-85 hover:opacity-100 transition"
                    >
                      {link.label}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ))}

          <div>
            <h4 className="text-xs font-bold uppercase tracking-widest opacity-60 mb-3.5">Join Us</h4>
            <ul className="space-y-2 text-xs opacity-85">
              {snapshot.churchInfo.serviceTimes.map(svc => (
                <li key={svc.id}>
                  <span className="font-semibold">{svc.day}:</span> {svc.time} — {svc.label}
                </li>
              ))}
            </ul>
            {showFooterSocial && footerSocialCfg.placement === 'join_column' && (
              <FooterSocialLinksRow
                links={footerSocialLinks}
                styleMode={footerSocialCfg.style}
                className="mt-5"
              />
            )}
          </div>
        </div>

        <div className="max-w-6xl mx-auto mt-10 pt-6 border-t border-white/10 flex flex-col @site-sm/site:flex-row items-center justify-between gap-3 text-xs opacity-75">
          <span>
            © {new Date().getFullYear()} {snapshot.brand.churchName}. All rights reserved.
          </span>
          {showFooterSocial && footerSocialCfg.placement === 'bottom_bar' ? (
            <FooterSocialLinksRow links={footerSocialLinks} styleMode={footerSocialCfg.style} />
          ) : (
            <span className="opacity-85">Powered by Barnabas Church Studio</span>
          )}
        </div>
      </footer>
        );
      })()}
      </div>

      {/* ── Floating "Welcome Mat" / Plan a Visit Widget (kept outside @container so position:fixed stays viewport-anchored) ── */}
      {snapshot.floatingWidget?.enabled && !embeddedPreview && (
        <>
          <button
            type="button"
            onClick={() => setWelcomeMatOpen(true)}
            title={snapshot.floatingWidget.hoverLabel || snapshot.floatingWidget.label || 'Plan a Visit'}
            aria-label={snapshot.floatingWidget.label || 'Plan a Visit'}
            className={`fixed ${floatingBottomClass || 'bottom-[max(1.25rem,calc(0.75rem+env(safe-area-inset-bottom)))]'} ${
              snapshot.floatingWidget.position === 'left'
                ? 'left-[max(1rem,env(safe-area-inset-left))] sm:left-6'
                : 'right-[max(1rem,env(safe-area-inset-right))] sm:right-6'
            } z-40 inline-flex items-center justify-center gap-2 font-bold shadow-xl hover:scale-105 transition min-h-11 ${
              snapshot.floatingWidget.mode === 'icon' ? 'w-14 h-14 text-2xl' : 'px-5 py-3 text-sm'
            }`}
            style={{
              background: 'var(--site-primary)',
              color: 'var(--site-primary-fg)',
              borderRadius: '9999px',
            }}
          >
            <span>{snapshot.floatingWidget.icon || '👋'}</span>
            {snapshot.floatingWidget.mode !== 'icon' && (
              <span>{snapshot.floatingWidget.label || 'Plan a Visit'}</span>
            )}
          </button>

          {welcomeMatOpen && (
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Take a Next Step"
              className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-4"
              onClick={() => setWelcomeMatOpen(false)}
            >
              <div
                className="w-full max-w-lg max-h-[85dvh] overflow-y-auto p-6 shadow-2xl border"
                style={{
                  background: 'var(--site-surface)',
                  color: 'var(--site-text)',
                  borderColor: 'var(--site-border)',
                  borderRadius: 'var(--site-radius-card)',
                }}
                onClick={e => e.stopPropagation()}
              >
                <div className="flex items-center justify-between mb-4">
                  <h3 className="text-xl font-bold" style={{ fontFamily: 'var(--site-font-heading)' }}>
                    {snapshot.floatingWidget.hoverLabel || 'Take a Next Step'}
                  </h3>
                  <button
                    type="button"
                    onClick={() => setWelcomeMatOpen(false)}
                    aria-label="Close"
                    className="p-1.5 rounded-lg hover:bg-black/10"
                  >
                    <X size={18} />
                  </button>
                </div>

                {snapshot.floatingWidget.formId ? (
                  <NativeFormBlock
                    churchId={snapshot.churchId}
                    churchInfo={snapshot.churchInfo}
                    sermons={[]}
                    apiBaseUrl={apiBaseUrl}
                    block={{
                      id: 'welcome_mat_form',
                      type: 'tool_form',
                      visible: true,
                      data: {
                        formId: snapshot.floatingWidget.formId,
                        formPurpose: 'visit',
                        submitLabel: 'Plan My Visit',
                      },
                    }}
                  />
                ) : (
                  <div className="space-y-2.5">
                    {(snapshot.floatingWidget.quickLinks || []).map((q, i) => (
                      <a
                        key={i}
                        href={q.href}
                        onClick={e => {
                          e.preventDefault();
                          setWelcomeMatOpen(false);
                          handleNav(q.href);
                        }}
                        className="flex items-center justify-between p-4 border rounded-xl hover:opacity-90 transition"
                        style={{ borderColor: 'var(--site-border)', background: 'var(--site-surface-alt)' }}
                      >
                        <div>
                          <div className="font-bold text-sm">{q.label}</div>
                          {q.description && (
                            <div className="text-xs" style={{ color: 'var(--site-muted)' }}>
                              {q.description}
                            </div>
                          )}
                        </div>
                        <ArrowRight size={16} style={{ color: 'var(--site-primary)' }} />
                      </a>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};
