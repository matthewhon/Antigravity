/**
 * Full multi-page Church Website Shell (Header, Page Sections, Footer, Floating Welcome Mat).
 * Used identically in:
 * 1. The WYSIWYG Website Studio canvas
 * 2. Shareable Preview links (`/site-preview/:token`)
 * 3. Live multi-tenant custom-domain public sites (`church-sites`)
 */
import React, { useEffect, useState } from 'react';
import { Menu, X, Heart, Phone, MapPin, ArrowRight } from 'lucide-react';
import { getSiteThemeCssVars, getThemeGoogleFontsUrl } from '../../constants/siteThemes';
import type { SitePublishedSnapshot, SiteThemeId } from '../../types/siteBuilder';
import { SiteBlockRenderer } from './SiteBlockRenderer';
import { NativeFormBlock } from './NativeToolBlocks';

interface SiteRendererProps {
  snapshot: SitePublishedSnapshot;
  activeSlug: string;
  themeOverride?: SiteThemeId;
  apiBaseUrl?: string;
  onNavigate?: (slug: string) => void;
  embeddedPreview?: boolean;
}

export const SiteRenderer: React.FC<SiteRendererProps> = ({
  snapshot,
  activeSlug,
  themeOverride,
  apiBaseUrl = '',
  onNavigate,
  embeddedPreview = false,
}) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [welcomeMatOpen, setWelcomeMatOpen] = useState(false);

  const effectiveTheme = themeOverride || snapshot.themeId || 'beacon';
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

  const normalizedSlug = activeSlug === '' ? '/' : activeSlug.startsWith('/') ? activeSlug : `/${activeSlug}`;
  const currentPage =
    snapshot.pages.find(p => p.slug === normalizedSlug) ||
    snapshot.pages.find(p => p.slug === '/') ||
    snapshot.pages[0];

  const handleNav = (href: string, isExternal?: boolean) => {
    setMobileMenuOpen(false);
    if (isExternal || href.startsWith('http')) {
      window.open(href, '_blank', 'noopener,noreferrer');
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
      {/* ── Header ──────────────────────────────────────────────────── */}
      <header
        className="sticky top-0 z-30 border-b backdrop-blur-md"
        style={{
          background: 'var(--site-header-bg)',
          color: 'var(--site-header-fg)',
          borderColor: 'rgba(255,255,255,0.12)',
        }}
      >
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-18 py-3 flex items-center justify-between gap-4">
          <a
            href="/"
            onClick={e => {
              e.preventDefault();
              handleNav('/');
            }}
            className="flex items-center gap-3 min-w-0"
          >
            {snapshot.brand.logoUrl ? (
              <img
                src={snapshot.brand.logoUrl}
                alt={snapshot.brand.churchName}
                className="h-10 max-w-[160px] object-contain"
              />
            ) : (
              <span
                className="font-bold text-lg sm:text-xl tracking-tight truncate"
                style={{
                  fontFamily: 'var(--site-font-heading)',
                  textTransform: 'var(--site-heading-transform)' as any,
                }}
              >
                {snapshot.brand.churchName}
              </span>
            )}
          </a>

          {/* Desktop Navigation */}
          <nav className="hidden md:flex items-center gap-6" aria-label="Main navigation">
            {snapshot.navigation.map(item => (
              <a
                key={item.id}
                href={item.href}
                onClick={e => {
                  if (!item.isExternal) e.preventDefault();
                  handleNav(item.href, item.isExternal);
                }}
                target={item.isExternal ? '_blank' : undefined}
                rel={item.isExternal ? 'noopener noreferrer' : undefined}
                className={
                  item.isCta
                    ? 'inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold bg-white/15 hover:bg-white/25 border border-white/25 transition'
                    : `text-sm font-semibold transition hover:opacity-80 ${
                        currentPage?.slug === item.href ? 'underline underline-offset-4' : ''
                      }`
                }
                style={item.isCta ? { borderRadius: 'var(--site-radius-btn)' } : undefined}
              >
                {item.isCta && <Heart size={13} />}
                {item.label}
              </a>
            ))}
          </nav>

          {/* Mobile Menu Toggle */}
          <button
            type="button"
            onClick={() => setMobileMenuOpen(o => !o)}
            aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            className="md:hidden p-2 rounded-lg hover:bg-white/10 transition"
          >
            {mobileMenuOpen ? <X size={22} /> : <Menu size={22} />}
          </button>
        </div>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div
            className="md:hidden border-t px-4 py-4 space-y-2"
            style={{ background: 'var(--site-header-bg)', borderColor: 'rgba(255,255,255,0.12)' }}
          >
            {snapshot.pages.map(p => (
              <a
                key={p.id}
                href={p.slug}
                onClick={e => {
                  e.preventDefault();
                  handleNav(p.slug);
                }}
                className="block px-3 py-2 rounded-lg text-sm font-semibold hover:bg-white/10 transition"
              >
                {p.navLabel || p.title}
              </a>
            ))}
            {snapshot.churchInfo.givingUrl && (
              <a
                href={snapshot.churchInfo.givingUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-4 py-2.5 mt-2 text-sm font-bold bg-white/15 rounded-lg"
              >
                <Heart size={14} /> Give Online
              </a>
            )}
          </div>
        )}
      </header>

      {/* ── Page Blocks ─────────────────────────────────────────────── */}
      <main className="flex-1">
        {(currentPage?.blocks || [])
          .filter(b => b.visible !== false)
          .map((block, idx) => {
            const isHero = block.type === 'hero';
            const sectionBg =
              block.variant === 'alt'
                ? 'var(--site-surface-alt)'
                : block.variant === 'dark'
                ? 'var(--site-footer-bg)'
                : 'transparent';
            return (
              <section
                key={block.id || idx}
                className={isHero ? 'py-6 sm:py-8 px-4 sm:px-6' : 'py-14 sm:py-20 px-4 sm:px-6'}
                style={{
                  background: isHero ? 'transparent' : sectionBg,
                  color: block.variant === 'dark' ? 'var(--site-footer-fg)' : undefined,
                }}
              >
                <div className="max-w-6xl mx-auto">
                  <SiteBlockRenderer
                    churchId={snapshot.churchId}
                    block={block}
                    themeId={effectiveTheme}
                    churchInfo={snapshot.churchInfo}
                    sermons={snapshot.sermons || []}
                    apiBaseUrl={apiBaseUrl}
                    onNavigate={slug => handleNav(slug)}
                  />
                </div>
              </section>
            );
          })}
      </main>

      {/* ── Footer ──────────────────────────────────────────────────── */}
      <footer
        className="mt-auto py-14 px-4 sm:px-6"
        style={{ background: 'var(--site-footer-bg)', color: 'var(--site-footer-fg)' }}
      >
        <div className="max-w-6xl mx-auto grid sm:grid-cols-2 lg:grid-cols-4 gap-10">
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
            <div className="flex items-center gap-3 mt-5">
              {snapshot.churchInfo.socialLinks?.facebook && (
                <a
                  href={snapshot.churchInfo.socialLinks.facebook}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs px-2.5 py-1 rounded bg-white/10 hover:bg-white/20 transition"
                >
                  Facebook
                </a>
              )}
              {snapshot.churchInfo.socialLinks?.instagram && (
                <a
                  href={snapshot.churchInfo.socialLinks.instagram}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs px-2.5 py-1 rounded bg-white/10 hover:bg-white/20 transition"
                >
                  Instagram
                </a>
              )}
              {snapshot.churchInfo.socialLinks?.youtube && (
                <a
                  href={snapshot.churchInfo.socialLinks.youtube}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs px-2.5 py-1 rounded bg-white/10 hover:bg-white/20 transition"
                >
                  YouTube
                </a>
              )}
            </div>
          </div>
        </div>

        <div className="max-w-6xl mx-auto mt-10 pt-6 border-t border-white/10 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs opacity-65">
          <span>
            © {new Date().getFullYear()} {snapshot.brand.churchName}. All rights reserved.
          </span>
          <span>Powered by Barnabas Church Studio</span>
        </div>
      </footer>

      {/* ── Floating "Welcome Mat" / Plan a Visit Widget ────────────── */}
      {snapshot.floatingWidget?.enabled && !embeddedPreview && (
        <>
          <button
            type="button"
            onClick={() => setWelcomeMatOpen(true)}
            className={`fixed bottom-6 ${
              snapshot.floatingWidget.position === 'left' ? 'left-6' : 'right-6'
            } z-40 inline-flex items-center gap-2 px-5 py-3 text-sm font-bold shadow-xl hover:scale-105 transition`}
            style={{
              background: 'var(--site-primary)',
              color: 'var(--site-primary-fg)',
              borderRadius: '9999px',
            }}
          >
            <span>{snapshot.floatingWidget.icon || '👋'}</span>
            <span>{snapshot.floatingWidget.label || 'Plan a Visit'}</span>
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
