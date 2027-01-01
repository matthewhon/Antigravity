/**
 * Renders all 15 distinct Header architectures for Church Website Studio themes,
 * including transparent & frosted-glass hero overlays with clean subpage fallbacks,
 * accessible dropdown support (e.g. "Watch ▾" nested submenu links),
 * and responsive mobile drawer navigation.
 */
import React, { useEffect, useRef, useState } from 'react';
import { Menu, X, Heart, ArrowRight, ChevronDown } from 'lucide-react';
import { getSiteTheme } from '../../constants/siteThemes';
import { hasDropdownOwnLandingHref, hasHomeInNavigation } from '../../shared/siteNavigation';
import { resolveHeaderTopBarText } from '../../shared/siteValidation';
import type { SiteBrandConfig, SiteChurchInfo, SiteHeaderTopBar, SiteNavItem, SiteThemeId } from '../../types/siteBuilder';

interface SiteHeaderProps {
  themeId: SiteThemeId;
  brand: SiteBrandConfig;
  churchInfo: SiteChurchInfo;
  navigation: SiteNavItem[];
  hideHeaderCta?: boolean;
  headerTopBar?: SiteHeaderTopBar;
  activeSlug?: string;
  hasHeroBelow?: boolean;
  onNavigate?: (href: string, isExternal?: boolean) => void;
  previewInEditor?: boolean;
}

function getMonogram(name: string): string {
  const words = (name || 'C').trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) return `${words[0][0]}${words[1][0]}`.toUpperCase();
  return (words[0]?.slice(0, 2) || 'CH').toUpperCase();
}

export const SiteHeader: React.FC<SiteHeaderProps> = ({
  themeId,
  brand,
  churchInfo,
  navigation,
  hideHeaderCta = false,
  headerTopBar,
  activeSlug = '/',
  hasHeroBelow = false,
  onNavigate,
  previewInEditor = false,
}) => {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [openMobileSubs, setOpenMobileSubs] = useState<Record<string, boolean>>({});
  const [openDropdownId, setOpenDropdownId] = useState<string | null>(null);
  const headerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!openDropdownId && !mobileOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenDropdownId(null);
        setMobileOpen(false);
      }
    };
    const onClickOutside = (e: MouseEvent) => {
      setOpenDropdownId(null);
      if (mobileOpen && headerRef.current && !headerRef.current.contains(e.target as Node)) {
        setMobileOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('click', onClickOutside);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('click', onClickOutside);
    };
  }, [openDropdownId, mobileOpen]);

  const theme = getSiteTheme(themeId);
  const hv = theme.layout.headerVariant;

  const cityState = [churchInfo?.address?.city, churchInfo?.address?.state].filter(Boolean).join(', ');
  const resolvedTopBar = resolveHeaderTopBarText({
    headerTopBar,
    churchInfo,
    churchName: brand?.churchName,
  });
  const showHeaderTopBar = resolvedTopBar.visible && Boolean(resolvedTopBar.text);
  const announcementText = resolvedTopBar.text;

  const regularLinks = navigation.filter(
    n => !n.isCta && (Boolean(n.href) || (Array.isArray(n.children) && n.children.length > 0))
  );
  const giveLink = hideHeaderCta
    ? null
    : navigation.find(n => n.isCta) ||
      (churchInfo?.givingUrl
        ? { id: 'give', label: 'Give', href: churchInfo.givingUrl, isExternal: true, isCta: true }
        : null);
  const showCtaHeart = Boolean(
    giveLink && /\b(give|giving|donat|generos|tithe)/i.test(giveLink.label || '')
  );

  const handleClick = (e: React.MouseEvent, href: string, isExternal?: boolean) => {
    setMobileOpen(false);
    setOpenDropdownId(null);
    if (previewInEditor) {
      e.preventDefault();
      return;
    }
    if (isExternal || href.startsWith('http')) return;
    if (onNavigate) {
      e.preventDefault();
      onNavigate(href, false);
    }
  };

  const renderNavItem = (item: SiteNavItem, extraClass = '') => {
    const hasChildren = Array.isArray(item.children) && item.children.length > 0;
    const isActive = !item.isExternal && Boolean(item.href) && activeSlug === item.href;

    if (hasChildren) {
      const isOpen = openDropdownId === item.id;
      const isChildActive = item.children!.some(c => activeSlug === c.href);
      const hasOwnLanding = hasDropdownOwnLandingHref(item);
      const hasDescriptions = item.children!.some(c => Boolean(c.description));
      const itemIdx = regularLinks.findIndex(n => n.id === item.id);
      const alignLeft = itemIdx >= 0 && itemIdx < Math.ceil(regularLinks.length / 2);

      return (
        <div
          key={item.id}
          className="relative"
          onClick={e => e.stopPropagation()}
          onMouseEnter={() => setOpenDropdownId(item.id)}
          onMouseLeave={() => setOpenDropdownId(prev => (prev === item.id ? null : prev))}
        >
          {hasOwnLanding ? (
            <span className="inline-flex items-center gap-0.5 whitespace-nowrap">
              <a
                href={item.href}
                aria-current={isActive ? 'page' : undefined}
                onClick={e => handleClick(e, item.href, item.isExternal)}
                target={item.isExternal ? '_blank' : undefined}
                rel={item.isExternal ? 'noopener noreferrer' : undefined}
                className={`font-semibold whitespace-nowrap transition hover:opacity-75 ${extraClass} ${
                  isActive || isChildActive ? 'underline underline-offset-4' : ''
                }`}
                style={isActive && hv === 'dark_full' ? { color: 'var(--site-accent)' } : undefined}
              >
                {item.label}
              </a>
              <button
                type="button"
                aria-expanded={isOpen}
                aria-controls={`nav-dropdown-${item.id}`}
                aria-label={`Toggle ${item.label} menu`}
                onClick={() => setOpenDropdownId(prev => (prev === item.id ? null : item.id))}
                className="p-0.5 inline-flex items-center opacity-80 hover:opacity-100 transition"
              >
                <ChevronDown size={13} aria-hidden="true" className={`transition-transform ${isOpen ? 'rotate-180' : ''}`} />
              </button>
            </span>
          ) : (
            <button
              type="button"
              aria-expanded={isOpen}
              aria-controls={`nav-dropdown-${item.id}`}
              onClick={() => setOpenDropdownId(prev => (prev === item.id ? null : item.id))}
              className={`inline-flex items-center gap-1 font-semibold whitespace-nowrap transition hover:opacity-75 ${extraClass} ${
                isChildActive ? 'underline underline-offset-4' : ''
              }`}
            >
              <span>{item.label}</span>
              <ChevronDown size={13} aria-hidden="true" className={`transition-transform ${isOpen ? 'rotate-180' : ''}`} />
            </button>
          )}
          {isOpen && (
            <div
              id={`nav-dropdown-${item.id}`}
              className={`absolute ${alignLeft ? 'left-0' : 'right-0'} top-full pt-2 z-50 ${
                hasDescriptions ? 'min-w-[250px] max-w-[300px]' : 'min-w-[210px]'
              }`}
            >
              <ul
                className="py-1.5 border shadow-xl overflow-hidden"
                style={{
                  background: 'var(--site-surface)',
                  color: 'var(--site-text)',
                  borderColor: 'var(--site-border)',
                  borderRadius: 'var(--site-radius-card)',
                }}
              >
                {item.children!.map(child => (
                  <li key={child.id}>
                    <a
                      href={child.href}
                      aria-current={activeSlug === child.href ? 'page' : undefined}
                      onClick={e => handleClick(e, child.href, child.isExternal)}
                      target={child.isExternal ? '_blank' : undefined}
                      rel={child.isExternal ? 'noopener noreferrer' : undefined}
                      className="block px-4 py-2 text-sm font-medium hover:opacity-80 transition"
                      style={
                        activeSlug === child.href
                          ? { background: 'var(--site-surface-alt)', color: 'var(--site-primary)', fontWeight: 700 }
                          : undefined
                      }
                    >
                      <span className="block leading-snug">{child.label}</span>
                      {child.description && (
                        <span className="block text-[11px] font-normal opacity-65 mt-0.5 leading-snug">
                          {child.description}
                        </span>
                      )}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      );
    }

    return (
      <a
        key={item.id}
        href={item.href}
        aria-current={isActive ? 'page' : undefined}
        onClick={e => handleClick(e, item.href, item.isExternal)}
        target={item.isExternal ? '_blank' : undefined}
        rel={item.isExternal ? 'noopener noreferrer' : undefined}
        className={`font-semibold whitespace-nowrap transition hover:opacity-75 ${extraClass} ${
          isActive ? 'underline underline-offset-4' : ''
        }`}
        style={isActive && hv === 'dark_full' ? { color: 'var(--site-accent)' } : undefined}
      >
        {item.label}
      </a>
    );
  };

  const hasHomeNavItem = hasHomeInNavigation(navigation);

  const renderMobileDrawer = (overrideStyle?: { bg: string; fg: string }) =>
    mobileOpen ? (
      <nav
        aria-label="Mobile navigation"
        className="@site-md/site:hidden relative z-10 border-b px-4 py-4 space-y-1 shadow-xl max-h-[calc(100dvh-5rem)] overflow-y-auto overscroll-contain"
        style={{
          background: overrideStyle
            ? overrideStyle.bg
            : hv === 'floating_pill' || hv === 'frosted_overlay_pill'
            ? '#FFFFFF'
            : 'var(--site-header-bg)',
          color: overrideStyle
            ? overrideStyle.fg
            : hv === 'floating_pill' || hv === 'frosted_overlay_pill'
            ? 'var(--site-text)'
            : 'var(--site-header-fg)',
          borderColor: 'var(--site-border)',
          paddingBottom: 'max(1rem, env(safe-area-inset-bottom, 0px))',
        }}
      >
        {!hasHomeNavItem && (
          <a
            href="/"
            aria-current={activeSlug === '/' ? 'page' : undefined}
            onClick={e => handleClick(e, '/')}
            className="flex items-center min-h-11 px-3 py-2 rounded-lg text-sm font-semibold hover:bg-black/10"
          >
            Home
          </a>
        )}
        {regularLinks.map(item => {
          const hasChildren = Array.isArray(item.children) && item.children.length > 0;
          if (hasChildren) {
            const hasOwnLanding = hasDropdownOwnLandingHref(item);
            const isChildActive = item.children!.some(c => !c.isExternal && activeSlug === c.href);
            const isSelfActive = hasOwnLanding && !item.isExternal && activeSlug === item.href;
            const isSubOpen =
              openMobileSubs[item.id] !== undefined ? openMobileSubs[item.id] : isChildActive || isSelfActive;
            const subPanelId = `mobile-sub-${item.id}`;
            return (
              <div key={item.id} className="space-y-1">
                {hasOwnLanding ? (
                  <div className="flex items-center gap-1">
                    <a
                      href={item.href}
                      aria-current={isSelfActive ? 'page' : undefined}
                      onClick={e => handleClick(e, item.href, item.isExternal)}
                      target={item.isExternal ? '_blank' : undefined}
                      rel={item.isExternal ? 'noopener noreferrer' : undefined}
                      className="flex-1 flex items-center min-h-11 px-3 py-2 rounded-lg text-sm font-semibold hover:bg-black/10"
                    >
                      {item.label}
                    </a>
                    <button
                      type="button"
                      aria-expanded={isSubOpen}
                      aria-controls={subPanelId}
                      aria-label={`Toggle ${item.label} submenu`}
                      onClick={() => setOpenMobileSubs(prev => ({ ...prev, [item.id]: !isSubOpen }))}
                      className="min-w-11 min-h-11 inline-flex items-center justify-center rounded-lg hover:bg-black/10 transition"
                    >
                      <ChevronDown size={16} aria-hidden="true" className={`transition-transform ${isSubOpen ? 'rotate-180' : ''}`} />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    aria-expanded={isSubOpen}
                    aria-controls={subPanelId}
                    onClick={() => setOpenMobileSubs(prev => ({ ...prev, [item.id]: !isSubOpen }))}
                    className="w-full flex items-center justify-between min-h-11 px-3 py-2 rounded-lg text-sm font-semibold hover:bg-black/10 transition text-left"
                  >
                    <span>{item.label}</span>
                    <ChevronDown size={16} aria-hidden="true" className={`transition-transform ${isSubOpen ? 'rotate-180' : ''}`} />
                  </button>
                )}
                {isSubOpen && (
                  <div id={subPanelId} className="pl-3 space-y-1 border-l border-current/20 ml-3">
                    {item.children!.map(child => (
                      <a
                        key={child.id}
                        href={child.href}
                        aria-current={!child.isExternal && activeSlug === child.href ? 'page' : undefined}
                        onClick={e => handleClick(e, child.href, child.isExternal)}
                        target={child.isExternal ? '_blank' : undefined}
                        rel={child.isExternal ? 'noopener noreferrer' : undefined}
                        className="flex flex-col justify-center min-h-11 px-3 py-2 rounded-lg text-sm font-semibold hover:bg-black/10"
                      >
                        <span className="block">{child.label}</span>
                        {child.description && (
                          <span className="block text-[11px] font-normal opacity-70 mt-0.5">
                            {child.description}
                          </span>
                        )}
                      </a>
                    ))}
                  </div>
                )}
              </div>
            );
          }
          return (
            <a
              key={item.id}
              href={item.href}
              aria-current={!item.isExternal && activeSlug === item.href ? 'page' : undefined}
              onClick={e => handleClick(e, item.href, item.isExternal)}
              target={item.isExternal ? '_blank' : undefined}
              rel={item.isExternal ? 'noopener noreferrer' : undefined}
              className="flex items-center min-h-11 px-3 py-2 rounded-lg text-sm font-semibold hover:bg-black/10"
            >
              {item.label}
            </a>
          );
        })}
        {giveLink && (
          <a
            href={giveLink.href}
            onClick={e => handleClick(e, giveLink.href, giveLink.isExternal)}
            target={giveLink.isExternal ? '_blank' : undefined}
            rel={giveLink.isExternal ? 'noopener noreferrer' : undefined}
            className="inline-flex items-center justify-center gap-2 min-h-11 px-4 py-2.5 mt-2 text-sm font-bold rounded-lg"
            style={{ background: 'var(--site-primary)', color: 'var(--site-primary-fg)' }}
          >
            {showCtaHeart && <Heart size={14} aria-hidden="true" />}
            {giveLink.label}
          </a>
        )}
      </nav>
    ) : null;

  const renderBrandMark = () => {
    if (brand.logoUrl) {
      return <img src={brand.logoUrl} alt={brand.churchName} className="h-8 @site-sm/site:h-9 max-w-[136px] @site-sm/site:max-w-[155px] object-contain" />;
    }
    return (
      <span className="inline-flex items-center gap-2.5 min-w-0">
        <span
          className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-extrabold shrink-0"
          style={{
            background: hv === 'solid_brand' ? 'rgba(255,255,255,0.2)' : 'var(--site-primary)',
            color: 'var(--site-primary-fg)',
          }}
        >
          {getMonogram(brand.churchName)}
        </span>
        <span
          className="font-bold text-base @site-sm/site:text-lg tracking-tight truncate"
          style={{
            fontFamily: 'var(--site-font-heading)',
            textTransform: 'var(--site-heading-transform)' as any,
          }}
        >
          {brand.churchName}
        </span>
      </span>
    );
  };

  const announcementBar = showHeaderTopBar ? (
    <div
      className="px-4 py-1.5 text-[11px] font-semibold tracking-wider text-center"
      style={{ background: 'var(--site-ann-bg)', color: 'var(--site-ann-fg)' }}
    >
      <div
        className={`max-w-6xl mx-auto flex items-center gap-3 ${
          !resolvedTopBar.isCustom && cityState ? 'justify-between' : 'justify-center'
        }`}
      >
        <span
          className={`${
            !resolvedTopBar.isCustom && cityState ? 'mx-auto @site-sm/site:mx-0' : 'mx-auto'
          } truncate uppercase tracking-[0.12em]`}
        >
          {announcementText}
        </span>
        {!resolvedTopBar.isCustom && cityState && (
          <span className="hidden @site-sm/site:inline opacity-80 uppercase tracking-[0.12em] shrink-0">{cityState}</span>
        )}
      </div>
    </div>
  ) : null;

  // ── 1. Bento: Floating Translucent Pill Navbar ───────────────────
  if (hv === 'floating_pill') {
    return (
      <header ref={headerRef} className={`${previewInEditor ? 'relative z-30' : 'sticky top-0 z-30'} px-3 @site-sm/site:px-4 pt-3 pb-1`}>
        <div
          className="relative z-20 max-w-5xl mx-auto px-3.5 @site-sm/site:px-5 min-h-14 py-1.5 rounded-full border shadow-lg backdrop-blur-md flex items-center justify-between gap-3 @site-sm/site:gap-4"
          style={{ background: 'rgba(255,255,255,0.92)', borderColor: 'var(--site-border)', color: 'var(--site-text)' }}
        >
          <a href="/" onClick={e => handleClick(e, '/')} className="min-w-0">
            {renderBrandMark()}
          </a>
          <nav className="hidden @site-md/site:flex items-center gap-5" aria-label="Primary">
            {regularLinks.map(item => renderNavItem(item, 'text-xs px-2 py-1 rounded-full hover:bg-slate-100'))}
          </nav>
          <div className="flex items-center gap-2 shrink-0">
            {giveLink && (
              <a
                href={giveLink.href}
                target={giveLink.isExternal ? '_blank' : undefined}
                rel={giveLink.isExternal ? 'noopener noreferrer' : undefined}
                onClick={e => handleClick(e, giveLink.href, giveLink.isExternal)}
                className="hidden @site-sm/site:inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs font-bold shadow-xs hover:opacity-90 transition"
                style={{ background: 'var(--site-primary)', color: 'var(--site-primary-fg)' }}
              >
                {showCtaHeart && <Heart size={12} aria-hidden="true" />} {giveLink.label}
              </a>
            )}
            <button
              type="button"
              onClick={e => {
                e.stopPropagation();
                setMobileOpen(o => !o);
              }}
              aria-label="Toggle menu"
              aria-expanded={mobileOpen}
              className="@site-md/site:hidden min-w-11 min-h-11 inline-flex items-center justify-center rounded-full hover:bg-black/5"
            >
              {mobileOpen ? <X size={20} aria-hidden="true" /> : <Menu size={20} aria-hidden="true" />}
            </button>
          </div>
        </div>
        {renderMobileDrawer()}
      </header>
    );
  }

  // ── 2. Cathedral: 3-Tier Classic Split Nav Flanking Center Monogram ──
  if (hv === 'three_tier_split') {
    const mid = Math.ceil(regularLinks.length / 2);
    const leftLinks = regularLinks.slice(0, mid);
    const rightLinks = regularLinks.slice(mid);
    return (
      <header ref={headerRef} className={previewInEditor ? 'relative z-30' : 'sticky top-0 z-30'}>
        {showHeaderTopBar && (
          <div className="px-4 py-1.5 text-[11px] border-b" style={{ background: 'var(--site-surface)', borderColor: 'var(--site-border)', color: 'var(--site-muted)' }}>
            <div className="max-w-6xl mx-auto flex items-center justify-between gap-2">
              <span className="truncate">{announcementText}</span>
              {giveLink && (
                <a href={giveLink.href} target={giveLink.isExternal ? '_blank' : undefined} rel={giveLink.isExternal ? 'noopener noreferrer' : undefined} onClick={e => handleClick(e, giveLink.href, giveLink.isExternal)} className="font-semibold hover:underline shrink-0" style={{ color: 'var(--site-primary)' }}>
                  {giveLink.label} Online
                </a>
              )}
            </div>
          </div>
        )}
        {announcementBar}
        <div className="relative z-20 border-b px-4 @site-sm/site:px-6" style={{ background: 'var(--site-surface)', borderColor: 'var(--site-border)', color: 'var(--site-header-fg)' }}>
          <div className="max-w-6xl mx-auto min-h-16 py-2.5 grid grid-cols-3 items-center gap-3 @site-sm/site:gap-4">
            <nav className="hidden @site-md/site:flex items-center gap-5" aria-label="Primary left">
              {leftLinks.map(item => renderNavItem(item, 'text-xs tracking-wide'))}
            </nav>
            <div className="col-span-2 @site-md/site:col-span-1 flex @site-md/site:justify-center min-w-0">
              <a href="/" onClick={e => handleClick(e, '/')} className="inline-flex items-center gap-2.5 min-w-0">
                {brand.logoUrl ? (
                  <img src={brand.logoUrl} alt={brand.churchName} className="h-9 max-w-[140px] object-contain" />
                ) : (
                  <>
                    <span className="w-10 h-10 rounded-full border-2 flex items-center justify-center text-sm font-bold shrink-0" style={{ borderColor: 'var(--site-primary)', color: 'var(--site-primary)', fontFamily: 'var(--site-font-heading)' }}>
                      {getMonogram(brand.churchName)}
                    </span>
                    <span className="@site-md/site:hidden font-bold text-base truncate" style={{ fontFamily: 'var(--site-font-heading)' }}>
                      {brand.churchName}
                    </span>
                  </>
                )}
              </a>
            </div>
            <div className="flex items-center justify-end gap-4 shrink-0">
              <nav className="hidden @site-md/site:flex items-center gap-5" aria-label="Primary right">
                {rightLinks.map(item => renderNavItem(item, 'text-xs tracking-wide'))}
              </nav>
              {giveLink && (
                <a href={giveLink.href} target={giveLink.isExternal ? '_blank' : undefined} rel={giveLink.isExternal ? 'noopener noreferrer' : undefined} onClick={e => handleClick(e, giveLink.href, giveLink.isExternal)} className="hidden @site-sm/site:inline-flex items-center px-4 py-1.5 text-xs font-bold transition" style={{ background: 'var(--site-primary)', color: 'var(--site-primary-fg)', borderRadius: '2px' }}>
                  {giveLink.label}
                </a>
              )}
              <button
                type="button"
                onClick={e => {
                  e.stopPropagation();
                  setMobileOpen(o => !o);
                }}
                aria-label="Toggle menu"
                aria-expanded={mobileOpen}
                className="@site-md/site:hidden min-w-11 min-h-11 inline-flex items-center justify-center rounded-lg hover:bg-black/5"
              >
                {mobileOpen ? <X size={20} aria-hidden="true" /> : <Menu size={20} aria-hidden="true" />}
              </button>
            </div>
          </div>
        </div>
        {renderMobileDrawer()}
      </header>
    );
  }

  // ── 3. Monolith: Swiss Pure White Nav + Flush-Right 0px Give Block ──
  if (hv === 'swiss_flush') {
    return (
      <header ref={headerRef} className={previewInEditor ? 'relative z-30' : 'sticky top-0 z-30'}>
        {announcementBar}
        <div className="relative z-20 border-b flex items-stretch justify-between" style={{ background: 'var(--site-surface)', borderColor: 'var(--site-border)', color: 'var(--site-text)' }}>
          <div className="flex-1 max-w-6xl mx-auto px-4 @site-sm/site:px-6 min-h-16 py-2 flex items-center justify-between gap-4 min-w-0">
            <a href="/" onClick={e => handleClick(e, '/')} className="min-w-0">
              {renderBrandMark()}
            </a>
            <nav className="hidden @site-md/site:flex items-center gap-6" aria-label="Primary">
              {regularLinks.map(item => renderNavItem(item, 'text-xs font-bold uppercase tracking-[0.1em]'))}
            </nav>
            <button
              type="button"
              onClick={e => {
                e.stopPropagation();
                setMobileOpen(o => !o);
              }}
              aria-label="Toggle menu"
              aria-expanded={mobileOpen}
              className="@site-md/site:hidden min-w-11 min-h-11 inline-flex items-center justify-center rounded-lg hover:bg-black/5 shrink-0"
            >
              {mobileOpen ? <X size={20} aria-hidden="true" /> : <Menu size={20} aria-hidden="true" />}
            </button>
          </div>
          {giveLink && (
            <a href={giveLink.href} target={giveLink.isExternal ? '_blank' : undefined} rel={giveLink.isExternal ? 'noopener noreferrer' : undefined} onClick={e => handleClick(e, giveLink.href, giveLink.isExternal)} className="hidden @site-md/site:inline-flex items-center gap-2 px-6 text-xs font-extrabold uppercase tracking-[0.12em] shrink-0 hover:opacity-90 transition" style={{ background: 'var(--site-primary)', color: 'var(--site-primary-fg)', borderRadius: '0px' }}>
              {giveLink.label} <ArrowRight size={13} aria-hidden="true" />
            </a>
          )}
        </div>
        {renderMobileDrawer()}
      </header>
    );
  }

  // ── 3b. Foothills: Transparent Overlay Header Over Full-Bleed Heritage Hero ──
  if (hv === 'transparent_overlay') {
    const overHero = Boolean(hasHeroBelow);
    return (
      <header
        ref={headerRef}
        className={
          overHero
            ? 'absolute top-0 inset-x-0 z-30 text-white'
            : `${previewInEditor ? 'relative z-30' : 'sticky top-0 z-30'} text-white border-b`
        }
        style={
          overHero
            ? { background: 'linear-gradient(to bottom, rgba(20, 27, 22, 0.72), rgba(20, 27, 22, 0))' }
            : { background: 'var(--site-footer-bg)', borderColor: 'rgba(255,255,255,0.12)' }
        }
      >
        <div className="relative z-20 max-w-6xl mx-auto px-4 @site-sm/site:px-6 min-h-18 py-2.5 flex items-center justify-between gap-4">
          <a href="/" onClick={e => handleClick(e, '/')} className="min-w-0 inline-flex items-center gap-2.5">
            {brand.logoUrl ? (
              <img src={brand.logoUrl} alt={brand.churchName} className="h-8 @site-sm/site:h-9 max-w-[140px] @site-sm/site:max-w-[160px] object-contain" />
            ) : (
              <span
                className="font-semibold text-lg @site-sm/site:text-2xl tracking-wide truncate text-white"
                style={{ fontFamily: 'var(--site-font-heading)' }}
              >
                {brand.churchName}
              </span>
            )}
          </a>
          <nav className="hidden @site-md/site:flex items-center gap-7" aria-label="Primary">
            {regularLinks.map(item => renderNavItem(item, 'text-xs uppercase tracking-[0.12em] text-white/90 hover:text-white'))}
          </nav>
          <div className="flex items-center gap-3 shrink-0">
            {giveLink && (
              <a
                href={giveLink.href}
                target={giveLink.isExternal ? '_blank' : undefined}
                rel={giveLink.isExternal ? 'noopener noreferrer' : undefined}
                onClick={e => handleClick(e, giveLink.href, giveLink.isExternal)}
                className="hidden @site-md/site:inline-flex items-center gap-1.5 px-4 py-2 text-[11px] font-bold uppercase tracking-[0.14em] border border-white/80 text-white hover:bg-white hover:text-[#243028] transition"
                style={{ borderRadius: 'var(--site-radius-btn)' }}
              >
                {giveLink.label}
              </a>
            )}
            <button
              type="button"
              onClick={e => {
                e.stopPropagation();
                setMobileOpen(o => !o);
              }}
              aria-label="Toggle menu"
              aria-expanded={mobileOpen}
              className="@site-md/site:hidden min-w-11 min-h-11 inline-flex items-center justify-center rounded hover:bg-white/10 text-white"
            >
              {mobileOpen ? <X size={21} aria-hidden="true" /> : <Menu size={21} aria-hidden="true" />}
            </button>
          </div>
        </div>
        {renderMobileDrawer({ bg: 'var(--site-footer-bg)', fg: 'var(--site-footer-fg)' })}
      </header>
    );
  }

  // ── 3c. Commons: Frosted Glass Pill Navbar Floating Directly Over Hero ──
  if (hv === 'frosted_overlay_pill') {
    const overHero = Boolean(hasHeroBelow);
    return (
      <header
        ref={headerRef}
        className={
          overHero
            ? 'absolute top-0 inset-x-0 z-30 px-3 @site-sm/site:px-4 pt-3 @site-sm/site:pt-4'
            : `${previewInEditor ? 'relative z-30' : 'sticky top-0 z-30'} px-3 @site-sm/site:px-4 pt-3 pb-2`
        }
      >
        <div
          className="relative z-20 max-w-6xl mx-auto px-3.5 @site-sm/site:px-5 min-h-14 py-1.5 rounded-full border shadow-lg backdrop-blur-md flex items-center justify-between gap-3 @site-sm/site:gap-4 transition"
          style={
            overHero
              ? {
                  background: 'rgba(15, 23, 30, 0.36)',
                  borderColor: 'rgba(255, 255, 255, 0.28)',
                  color: '#FFFFFF',
                }
              : {
                  background: 'var(--site-surface)',
                  borderColor: 'var(--site-border)',
                  color: 'var(--site-text)',
                }
          }
        >
          <a href="/" onClick={e => handleClick(e, '/')} className="min-w-0">
            {renderBrandMark()}
          </a>
          <nav className="hidden @site-md/site:flex items-center gap-5" aria-label="Primary">
            {regularLinks.map(item =>
              renderNavItem(
                item,
                `text-xs uppercase tracking-[0.08em] px-2 py-1 rounded-full ${
                  overHero ? 'hover:bg-white/15' : 'hover:bg-slate-100'
                }`
              )
            )}
          </nav>
          <div className="flex items-center gap-2 shrink-0">
            {giveLink && (
              <a
                href={giveLink.href}
                target={giveLink.isExternal ? '_blank' : undefined}
                rel={giveLink.isExternal ? 'noopener noreferrer' : undefined}
                onClick={e => handleClick(e, giveLink.href, giveLink.isExternal)}
                className="hidden @site-sm/site:inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-bold shadow-xs hover:opacity-90 transition"
                style={{ background: 'var(--site-primary)', color: 'var(--site-primary-fg)' }}
              >
                {showCtaHeart && <Heart size={12} aria-hidden="true" />} {giveLink.label}
              </a>
            )}
            <button
              type="button"
              onClick={e => {
                e.stopPropagation();
                setMobileOpen(o => !o);
              }}
              aria-label="Toggle menu"
              aria-expanded={mobileOpen}
              className="@site-md/site:hidden min-w-11 min-h-11 inline-flex items-center justify-center rounded-full hover:bg-black/10"
            >
              {mobileOpen ? <X size={20} aria-hidden="true" /> : <Menu size={20} aria-hidden="true" />}
            </button>
          </div>
        </div>
        {renderMobileDrawer({ bg: 'var(--site-surface)', fg: 'var(--site-text)' })}
      </header>
    );
  }

  // ── 3d. Parish: Warm Cream Header with Refined Serif 2-Line Mark & Terracotta Pill ──
  if (hv === 'parish_cream') {
    return (
      <header ref={headerRef} className={previewInEditor ? 'relative z-30' : 'sticky top-0 z-30'}>
        <div
          className="relative z-20 border-b"
          style={{
            background: 'var(--site-bg)',
            color: 'var(--site-header-fg)',
            borderColor: 'var(--site-border)',
          }}
        >
          <div className="max-w-6xl mx-auto px-4 @site-sm/site:px-6 min-h-17 py-2.5 flex items-center justify-between gap-3 @site-sm/site:gap-4">
            <a href="/" onClick={e => handleClick(e, '/')} className="flex items-center gap-3 min-w-0">
              {brand.logoUrl ? (
                <img src={brand.logoUrl} alt={brand.churchName} className="h-9 @site-sm/site:h-10 max-w-[140px] @site-sm/site:max-w-[165px] object-contain" />
              ) : (
                <div className="flex items-center gap-3 min-w-0">
                  <span
                    className="w-9 h-9 rounded-full border flex items-center justify-center text-xs font-bold shrink-0"
                    style={{
                      borderColor: 'var(--site-primary)',
                      color: 'var(--site-primary)',
                      fontFamily: 'var(--site-font-accent)',
                    }}
                  >
                    {getMonogram(brand.churchName)}
                  </span>
                  <div className="leading-tight min-w-0">
                    <div
                      className="font-semibold text-base @site-sm/site:text-lg truncate"
                      style={{ fontFamily: 'var(--site-font-accent)' }}
                    >
                      {brand.churchName}
                    </div>
                    {cityState && (
                      <div className="text-[10px] font-bold uppercase tracking-[0.16em] opacity-60 truncate">
                        {cityState}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </a>

            <nav className="hidden @site-md/site:flex items-center gap-7" aria-label="Primary">
              {regularLinks.map(item => renderNavItem(item, 'text-sm font-medium'))}
            </nav>

            <div className="flex items-center gap-2.5 shrink-0">
              {giveLink && (
                <a
                  href={giveLink.href}
                  target={giveLink.isExternal ? '_blank' : undefined}
                  rel={giveLink.isExternal ? 'noopener noreferrer' : undefined}
                  onClick={e => handleClick(e, giveLink.href, giveLink.isExternal)}
                  className="hidden @site-sm/site:inline-flex items-center gap-1.5 px-5 py-2 rounded-full text-xs font-bold shadow-xs hover:opacity-90 transition"
                  style={{ background: 'var(--site-primary)', color: 'var(--site-primary-fg)' }}
                >
                  {showCtaHeart && <Heart size={12} aria-hidden="true" />} {giveLink.label}
                </a>
              )}
              <button
                type="button"
                onClick={e => {
                  e.stopPropagation();
                  setMobileOpen(o => !o);
                }}
                aria-label="Toggle menu"
                aria-expanded={mobileOpen}
                className="@site-md/site:hidden min-w-11 min-h-11 inline-flex items-center justify-center rounded-lg hover:bg-black/5"
              >
                {mobileOpen ? <X size={21} aria-hidden="true" /> : <Menu size={21} aria-hidden="true" />}
              </button>
            </div>
          </div>
        </div>
        {renderMobileDrawer()}
      </header>
    );
  }

  // ── 3e-bis. Meridian: Crisp White Lavon-Style Header with Sharp Warm-Gradient CTA ──
  if (hv === 'meridian_sharp') {
    return (
      <header ref={headerRef} className={previewInEditor ? 'relative z-30' : 'sticky top-0 z-30'}>
        <div
          className="relative z-20 border-b"
          style={{
            background: 'var(--site-surface)',
            color: 'var(--site-header-fg)',
            borderColor: 'color-mix(in srgb, var(--site-border) 65%, transparent)',
          }}
        >
          <div className="w-full px-4 @site-sm/site:px-8 @site-lg/site:px-10 min-h-20 py-3.5 flex items-center justify-between gap-4">
            <a href="/" onClick={e => handleClick(e, '/')} className="flex items-center gap-3 min-w-0">
              {brand.logoUrl ? (
                <img
                  src={brand.logoUrl}
                  alt={brand.churchName}
                  className="h-9 @site-sm/site:h-10 max-w-[165px] @site-sm/site:max-w-[190px] object-contain"
                />
              ) : (
                <span className="inline-flex items-center gap-3 min-w-0">
                  <span
                    className="w-9 h-9 flex items-center justify-center text-sm font-extrabold uppercase shrink-0"
                    style={{
                      background: 'linear-gradient(250deg, var(--site-primary) 0%, color-mix(in srgb, var(--site-primary) 55%, #C6426C) 100%)',
                      color: 'var(--site-primary-fg)',
                      fontFamily: 'var(--site-font-heading)',
                    }}
                  >
                    {getMonogram(brand.churchName)}
                  </span>
                  <span
                    className="font-extrabold text-xl @site-sm/site:text-2xl uppercase tracking-[0.04em] leading-none truncate"
                    style={{ fontFamily: 'var(--site-font-heading)' }}
                  >
                    {brand.churchName}
                  </span>
                </span>
              )}
            </a>

            <nav className="hidden @site-md/site:flex items-center gap-6 @site-lg/site:gap-7" aria-label="Primary">
              {regularLinks.map(item => renderNavItem(item, 'text-[14px] font-medium hover:opacity-70 transition'))}
            </nav>

            <div className="flex items-center gap-2.5 shrink-0">
              {giveLink && (
                <a
                  href={giveLink.href}
                  target={giveLink.isExternal ? '_blank' : undefined}
                  rel={giveLink.isExternal ? 'noopener noreferrer' : undefined}
                  onClick={e => handleClick(e, giveLink.href, giveLink.isExternal)}
                  className="hidden @site-sm/site:inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-bold uppercase tracking-[0.1em] hover:opacity-90 transition"
                  style={{
                    background: 'linear-gradient(250deg, var(--site-primary) 0%, color-mix(in srgb, var(--site-primary) 55%, #C6426C) 100%)',
                    color: '#ffffff',
                    borderRadius: '0px',
                  }}
                >
                  {giveLink.label}
                </a>
              )}
              <button
                type="button"
                onClick={e => {
                  e.stopPropagation();
                  setMobileOpen(o => !o);
                }}
                aria-label="Toggle menu"
                aria-expanded={mobileOpen}
                className="@site-md/site:hidden min-w-11 min-h-11 inline-flex items-center justify-center hover:bg-black/5"
              >
                {mobileOpen ? <X size={21} aria-hidden="true" /> : <Menu size={21} aria-hidden="true" />}
              </button>
            </div>
          </div>
        </div>
        {renderMobileDrawer()}
      </header>
    );
  }

  // ── 3e. Northshore & Citylight: Clean Editorial Light-Ground Navbars ──
  if (hv === 'northshore_clean' || hv === 'cream_editorial') {
    const isCitylight = hv === 'cream_editorial';
    return (
      <header ref={headerRef} className={previewInEditor ? 'relative z-30' : 'sticky top-0 z-30'}>
        <div
          className="relative z-20 border-b backdrop-blur-md"
          style={{
            background: 'var(--site-bg)',
            color: 'var(--site-header-fg)',
            borderColor: 'var(--site-border)',
          }}
        >
          <div className="max-w-6xl mx-auto px-4 @site-sm/site:px-6 min-h-17 py-2.5 flex items-center justify-between gap-3 @site-sm/site:gap-4">
            <a href="/" onClick={e => handleClick(e, '/')} className="flex items-center gap-2.5 min-w-0">
              {brand.logoUrl ? (
                <img src={brand.logoUrl} alt={brand.churchName} className="h-8 @site-sm/site:h-9 max-w-[140px] @site-sm/site:max-w-[165px] object-contain" />
              ) : (
                <span className="inline-flex items-center gap-2.5 min-w-0">
                  <span
                    className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-extrabold shrink-0"
                    style={{
                      background: isCitylight ? 'var(--site-accent)' : 'var(--site-primary)',
                      color: isCitylight ? 'var(--site-accent-fg)' : 'var(--site-primary-fg)',
                    }}
                  >
                    {getMonogram(brand.churchName)}
                  </span>
                  <span
                    className="font-extrabold text-base @site-sm/site:text-lg tracking-tight truncate"
                    style={{ fontFamily: 'var(--site-font-heading)' }}
                  >
                    {brand.churchName}
                  </span>
                </span>
              )}
            </a>

            <nav className="hidden @site-md/site:flex items-center gap-6" aria-label="Primary">
              {regularLinks.map(item => renderNavItem(item, 'text-sm font-semibold'))}
            </nav>

            <div className="flex items-center gap-2.5 shrink-0">
              {giveLink && (
                <a
                  href={giveLink.href}
                  target={giveLink.isExternal ? '_blank' : undefined}
                  rel={giveLink.isExternal ? 'noopener noreferrer' : undefined}
                  onClick={e => handleClick(e, giveLink.href, giveLink.isExternal)}
                  className="hidden @site-sm/site:inline-flex items-center gap-1.5 px-5 py-2 rounded-full text-xs font-bold shadow-xs hover:opacity-90 transition"
                  style={{ background: 'var(--site-primary)', color: 'var(--site-primary-fg)' }}
                >
                  {isCitylight || !showCtaHeart ? null : <Heart size={12} aria-hidden="true" />}
                  {giveLink.label}
                </a>
              )}
              <button
                type="button"
                onClick={e => {
                  e.stopPropagation();
                  setMobileOpen(o => !o);
                }}
                aria-label="Toggle menu"
                aria-expanded={mobileOpen}
                className="@site-md/site:hidden min-w-11 min-h-11 inline-flex items-center justify-center rounded-lg hover:bg-black/5"
              >
                {mobileOpen ? <X size={21} aria-hidden="true" /> : <Menu size={21} aria-hidden="true" />}
              </button>
            </div>
          </div>
        </div>
        {renderMobileDrawer()}
      </header>
    );
  }

  // ── 4. Remaining 7 Distinct Header Variants ────────────────────────
  const showTopAnn = theme.layout.announcementPosition === 'top';
  const showBelowNavAnn = theme.layout.announcementPosition === 'below_nav';
  const isStackedParchment = hv === 'stacked_parchment';
  const isDarkFull = hv === 'dark_full';

  return (
    <header ref={headerRef} className={previewInEditor ? 'relative z-30' : 'sticky top-0 z-30'}>
      {showTopAnn && announcementBar}

      <div
        className="relative z-20 border-b backdrop-blur-md"
        style={{
          background: 'var(--site-header-bg)',
          color: 'var(--site-header-fg)',
          borderColor: isDarkFull || hv === 'solid_brand' ? 'rgba(255,255,255,0.12)' : 'var(--site-border)',
        }}
      >
        <div className="max-w-6xl mx-auto px-4 @site-sm/site:px-6 min-h-16 py-2.5 flex items-center justify-between gap-3 @site-sm/site:gap-4">
          <a href="/" onClick={e => handleClick(e, '/')} className="flex items-center gap-3 min-w-0">
            {isStackedParchment && !brand.logoUrl ? (
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-9 h-9 rounded-full flex items-center justify-center text-xs font-bold shrink-0" style={{ background: 'var(--site-primary)', color: 'var(--site-primary-fg)' }}>
                  {getMonogram(brand.churchName)}
                </span>
                <div className="leading-tight min-w-0">
                  <div className="font-bold text-base truncate" style={{ fontFamily: 'var(--site-font-heading)' }}>
                    {brand.churchName}
                  </div>
                  {cityState && (
                    <div className="text-[10px] font-bold uppercase tracking-[0.14em] opacity-65 truncate">{cityState}</div>
                  )}
                </div>
              </div>
            ) : (
              renderBrandMark()
            )}
          </a>

          <nav className="hidden @site-md/site:flex items-center gap-6" aria-label="Primary">
            {regularLinks.map(item =>
              renderNavItem(item, isDarkFull ? 'text-xs uppercase tracking-[0.1em]' : 'text-sm')
            )}
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            {giveLink && (
              <a
                href={giveLink.href}
                target={giveLink.isExternal ? '_blank' : undefined}
                rel={giveLink.isExternal ? 'noopener noreferrer' : undefined}
                onClick={e => handleClick(e, giveLink.href, giveLink.isExternal)}
                className="hidden @site-sm/site:inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold transition hover:opacity-90"
                style={
                  hv === 'solid_brand'
                    ? {
                        background: 'rgba(255,255,255,0.16)',
                        color: '#FFFFFF',
                        border: '1px solid rgba(255,255,255,0.28)',
                        borderRadius: 'var(--site-radius-btn)',
                      }
                    : {
                        background: 'var(--site-primary)',
                        color: 'var(--site-primary-fg)',
                        borderRadius: 'var(--site-radius-btn)',
                      }
                }
              >
                {showCtaHeart && <Heart size={12} aria-hidden="true" />} {giveLink.label}
              </a>
            )}
            <button
              type="button"
              onClick={e => {
                e.stopPropagation();
                setMobileOpen(o => !o);
              }}
              aria-label="Toggle menu"
              aria-expanded={mobileOpen}
              className="@site-md/site:hidden min-w-11 min-h-11 inline-flex items-center justify-center rounded-lg hover:bg-black/10 transition"
            >
              {mobileOpen ? <X size={21} aria-hidden="true" /> : <Menu size={21} aria-hidden="true" />}
            </button>
          </div>
        </div>
      </div>

      {showBelowNavAnn && announcementBar}
      {renderMobileDrawer()}
    </header>
  );
};
