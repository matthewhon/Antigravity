import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import {
  LayoutDashboard, Globe, Users, FolderKanban, Music, HandCoins, HeartHandshake,
  TrendingUp, Wrench, SlidersHorizontal, Home, AlertTriangle, FileText, Palette,
  MapPin, User as UserIcon, Calendar, Smartphone, BarChart3, Briefcase, Church as ChurchIcon,
  Building2, Phone, ClipboardList, Pencil, Settings, MessageSquare,
  Sparkles, Brain, Compass, ChevronDown, ChevronRight, Target, Landmark,
  PartyPopper, Search, LayoutGrid,
} from 'lucide-react';
import { TOOL_META, type ToolId } from './tool-shell';
import { Church, User } from '../types';
import UserProfileModal from './UserProfileModal';
import { CommandPalette } from './CommandPalette';
import { AppMenuPanel, type NavEntry, type NavLeaf, type NavMenuConfig } from './AppMenuPanel';
import { ProfileMenu } from './ProfileMenu';
import { AppLogo } from './AppLogo';
import { useTenantData } from '../contexts/TenantDataContext';
import { useTeamChat } from '../contexts/TeamChatContext';

interface LayoutProps {
  children: React.ReactNode;
  church: Church;
  allChurches?: Church[];
  onSwitchChurch?: (id: string) => void;
  user: User;
  onLogout: () => void;
  currentView: string;
  onNavigate: (view: any) => void;
  hasPermission: (view: any) => boolean;
  onRefreshUser?: () => void;
  onUpdateTheme?: (theme: 'traditional' | 'dark') => void;
  isSyncing?: boolean;
  metricsSubViews?: { label: string; view: string; icon: string }[];
  /** Secondary nav strip rendered below the header (e.g. SMS sub-tabs) */
  subNavItems?: { label: string; view: string; icon: React.ReactNode }[];
  /** Remove the content padding wrapper so full-height panels can fill the space */
  noPadding?: boolean;
  todayCelebrationsCount?: number;
  onOpenCelebrations?: () => void;
}

type OpenPopover = 'app-menu' | 'section-sub' | 'profile' | null;

const FAVORITES_STORAGE_KEY = 'pc_nav_favorites_v1';

function loadFavorites(): string[] {
  try {
    const raw = localStorage.getItem(FAVORITES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, 3) : [];
  } catch {
    return [];
  }
}

const Layout: React.FC<LayoutProps> = ({
  children,
  church,
  allChurches,
  onSwitchChurch,
  user,
  onLogout,
  currentView,
  onNavigate,
  hasPermission,
  onRefreshUser,
  onUpdateTheme,
  isSyncing,
  subNavItems,
  noPadding,
  todayCelebrationsCount = 0,
  onOpenCelebrations,
}) => {
  const { campuses, selectedCampusId, setSelectedCampusId } = useTenantData();
  const { isDrawerOpen, setIsDrawerOpen, totalUnreadCount } = useTeamChat();

  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [isCommandOpen, setIsCommandOpen] = useState(false);
  const [openPopover, setOpenPopover] = useState<OpenPopover>(null);
  const [favorites, setFavorites] = useState<string[]>(() => loadFavorites());

  const appMenuTriggerRef = useRef<HTMLButtonElement | null>(null);
  const appMenuPanelRef = useRef<HTMLDivElement | null>(null);
  const subNavTriggerRef = useRef<HTMLButtonElement | null>(null);
  const subNavPanelRef = useRef<HTMLDivElement | null>(null);
  const profileTriggerRef = useRef<HTMLButtonElement | null>(null);
  const profilePanelRef = useRef<HTMLDivElement | null>(null);

  const toggleFavorite = useCallback((view: string) => {
    setFavorites(prev => {
      const next = prev.includes(view)
        ? prev.filter(v => v !== view)
        : [view, ...prev].slice(0, 3);
      try {
        localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  // Global Cmd+K / Ctrl+K shortcut for Command Palette
  useEffect(() => {
    const onGlobalKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpenPopover(null);
        setIsCommandOpen(prev => !prev);
      }
    };
    window.addEventListener('keydown', onGlobalKey);
    return () => window.removeEventListener('keydown', onGlobalKey);
  }, []);

  // Close open header popover on Escape or outside click
  useEffect(() => {
    if (!openPopover) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenPopover(null);
    };
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      const insideTrigger =
        appMenuTriggerRef.current?.contains(target) ||
        subNavTriggerRef.current?.contains(target) ||
        profileTriggerRef.current?.contains(target);
      const insidePanel =
        appMenuPanelRef.current?.contains(target) ||
        subNavPanelRef.current?.contains(target) ||
        profilePanelRef.current?.contains(target);
      if (insideTrigger || insidePanel) return;
      setOpenPopover(null);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onPointerDown);
    };
  }, [openPopover]);

  const navigateAndClose = useCallback((view: string) => {
    setOpenPopover(null);
    onNavigate(view);
  }, [onNavigate]);

  if (!user) return null;

  const isSystemAdmin = user.roles.includes('System Administration');
  const smsEnabled = !!church?.smsSettings?.smsEnabled;
  const isStarter = church.subscription?.status === 'active' && church.subscription?.planId === 'starter';

  // ── Build the role-filtered nav model ────────────────────────────────────
  const navEntries: NavEntry[] = useMemo(() => {
    const entries: NavEntry[] = [];

    if (hasPermission('dashboard')) {
      entries.push({ kind: 'link', key: 'dashboard', view: 'dashboard', icon: LayoutDashboard, label: 'Dashboard' });
    }
    if (isSystemAdmin) {
      entries.push({ kind: 'link', key: 'global-admin', view: 'global-admin', icon: Globe, label: 'Global Admin', highlight: 'amber' });
    }
    if (hasPermission('people')) {
      entries.push({
        kind: 'menu', key: 'people', icon: Users, label: 'People', prefix: 'people',
        items: [
          { view: 'people',            icon: LayoutDashboard, label: 'Overview'         },
          { view: 'people-households', icon: Home,            label: 'Households'       },
          { view: 'people-risk',       icon: AlertTriangle,   label: 'Risk Profiles'    },
          { view: 'people-gifts-test', icon: Sparkles,        label: 'Gifts Test'       },
          { view: 'people-mbti-test',  icon: Brain,           label: 'MBTI Personality' },
          { view: 'people-disc-test',  icon: Compass,         label: 'DISC Assessment'  },
          { view: 'people-reports',    icon: FileText,        label: 'Reports'          },
        ],
      });
    }
    if (hasPermission('groups')) {
      entries.push({
        kind: 'menu', key: 'groups', icon: FolderKanban, label: 'Groups', prefix: 'groups',
        items: [
          { view: 'groups',         icon: LayoutDashboard, label: 'Overview' },
          { view: 'groups-reports', icon: FileText,        label: 'Reports'  },
        ],
      });
    }
    if (hasPermission('services')) {
      entries.push({
        kind: 'menu', key: 'services', icon: Music, label: 'Services', prefix: 'services',
        items: [
          { view: 'services',            icon: Palette,   label: 'Overview'   },
          { view: 'services-attendance', icon: MapPin,    label: 'Attendance' },
          { view: 'services-teams',      icon: UserIcon,  label: 'Teams'      },
          { view: 'services-plans',      icon: Calendar,  label: 'Plans'      },
          ...(smsEnabled ? [{ view: 'services-reminders', icon: Smartphone, label: 'Reminders' }] : []),
          { view: 'services-reports',    icon: FileText,  label: 'Reports'    },
        ],
      });
    }
    if (hasPermission('giving')) {
      entries.push({
        kind: 'menu', key: 'giving', icon: HandCoins, label: 'Giving', prefix: 'giving',
        items: [
          { view: 'giving',             icon: BarChart3,          label: 'Overview' },
          { view: 'giving-batches',     icon: Landmark,           label: 'Batches & Deposits' },
          { view: 'giving-pledges',     icon: Target,             label: 'Campaign Pledges' },
          { view: 'giving-donor',       icon: Users,              label: 'Donors'   },
          { view: 'giving-consistency', icon: SlidersHorizontal,  label: 'Consistency' },
          { view: 'giving-budgets',     icon: Briefcase,          label: 'Budgets'  },
          { view: 'giving-reports',     icon: FileText,           label: 'Reports'  },
        ],
      });
    }
    if (hasPermission('pastoral')) {
      entries.push({
        kind: 'menu', key: 'pastoral', icon: HeartHandshake, label: 'Care', prefix: 'pastoral',
        items: [
          { view: 'pastoral',            icon: ChurchIcon,    label: 'Church'     },
          { view: 'pastoral-membership', icon: Users,         label: 'Membership' },
          { view: 'pastoral-community',  icon: Building2,     label: 'Community'  },
          { view: 'pastoral-care',       icon: HeartHandshake, label: 'Care'      },
          { view: 'pastoral-calendar',   icon: Calendar,      label: 'Calendar'   },
          ...(isStarter ? [] : [
            { view: 'pastoral-contact', icon: Phone, label: 'Contact' },
            { view: 'pastoral-group-care', icon: Users, label: 'Group Care' },
          ]),
          { view: 'pastoral-reports',    icon: ClipboardList, label: 'Reports'    },
        ],
      });
    }
    if (hasPermission('metrics')) {
      entries.push({
        kind: 'menu', key: 'metrics', icon: TrendingUp, label: 'Metrics', prefix: 'metrics',
        items: [
          { view: 'metrics',          icon: BarChart3, label: 'Dashboard'  },
          { view: 'metrics-input',    icon: Pencil,    label: 'Input Data' },
          { view: 'metrics-settings', icon: Settings,  label: 'Configure'  },
        ],
      });
    }
    if (hasPermission('tools')) {
      const tool = (id: ToolId) => ({
        icon: TOOL_META[id].icon,
        label: TOOL_META[id].label,
        category: TOOL_META[id].category,
      });
      const toolItems: NavLeaf[] = [
        { view: 'tools-emails',        ...tool('emails')        },
        { view: 'tools-sms-inbox',     ...tool('sms'),          activeMatch: (v: string) => v.startsWith('tools-sms') },
        { view: 'tools-voice',         ...tool('voice')         },
        { view: 'tools-unsubscribers', ...tool('unsubscribers') },
        { view: 'tools-bulletin',      ...tool('bulletin')      },
        { view: 'tools-forms',         ...tool('forms')         },
        { view: 'tools-polls',         ...tool('polls')         },
        { view: 'tools-notes',         ...tool('notes')         },
        { view: 'tools-website',       ...tool('website')       },
        { view: 'tools-qrcodes',       ...tool('qrcodes')       },
        { view: 'tools-workflows',     ...tool('workflows')     },
        { view: 'tools-church-helper', ...tool('church-helper') },
        { view: 'tools-files',         ...tool('files')         },
      ].filter(item => hasPermission(item.view));
      entries.push({ kind: 'menu', key: 'tools', icon: Wrench, label: 'Tools', prefix: 'tools', items: toolItems });
    }
    if (isSystemAdmin) {
      entries.push({ kind: 'link', key: 'app-settings', view: 'app-settings', icon: SlidersHorizontal, label: 'App Config' });
    }

    return entries;
  }, [hasPermission, isSystemAdmin, smsEnabled, isStarter]);

  // ── Resolve active section & leaf for contextual breadcrumb ──────────────
  const activeContext = useMemo(() => {
    for (const entry of navEntries) {
      if (entry.kind === 'link' && entry.view === currentView) {
        return { section: entry, leaf: null as NavLeaf | null, title: entry.label };
      }
      if (entry.kind === 'menu') {
        const match = entry.items.find(item =>
          item.activeMatch ? item.activeMatch(currentView) : item.view === currentView
        );
        if (match) {
          return {
            section: entry,
            leaf: match,
            title: entry.key === 'tools' ? match.label : `${entry.label}: ${match.label}`,
          };
        }
      }
    }
    if (currentView === 'settings') return { section: null, leaf: null, title: 'Settings' };
    if (currentView === 'pastor-ai') return { section: null, leaf: null, title: 'Pastor AI' };
    if (currentView === 'tools-team-chat') return { section: null, leaf: null, title: 'Team Chat' };
    return { section: null, leaf: null, title: 'Dashboard' };
  }, [navEntries, currentView]);

  // Resolve pinned favorite metadata from navEntries
  const pinnedItems = useMemo(() => {
    const map = new Map<string, { view: string; label: string; icon: React.ComponentType<{ size?: number; className?: string }> }>();
    for (const entry of navEntries) {
      if (entry.kind === 'link') {
        map.set(entry.view, { view: entry.view, label: entry.label, icon: entry.icon });
      } else if (entry.key === 'tools') {
        for (const item of entry.items) {
          map.set(item.view, { view: item.view, label: item.label, icon: item.icon });
        }
      } else {
        const firstView = entry.items[0]?.view || entry.key;
        map.set(firstView, { view: firstView, label: entry.label, icon: entry.icon });
      }
    }
    return favorites
      .map(v => map.get(v))
      .filter((x): x is NonNullable<typeof x> => !!x && hasPermission(x.view));
  }, [favorites, navEntries, hasPermission]);

  useEffect(() => {
    document.title = `${activeContext.title} | Pastoral Care for PCO`;
  }, [activeContext.title]);

  const isDarkTheme = user.theme === 'dark';
  const activeMenuSection =
    activeContext.section?.kind === 'menu' && activeContext.section.key !== 'tools'
      ? (activeContext.section as NavMenuConfig)
      : null;

  // Compute clamped anchor position for fixed panels
  const getAnchorStyle = (triggerEl: HTMLElement | null, panelWidth: number, alignRight = false): React.CSSProperties => {
    if (!triggerEl) return { top: 64, left: 12 };
    const rect = triggerEl.getBoundingClientRect();
    const rawLeft = alignRight ? rect.right - panelWidth : rect.left;
    const clampedLeft = Math.max(12, Math.min(rawLeft, window.innerWidth - panelWidth - 12));
    return { top: rect.bottom + 8, left: clampedLeft };
  };

  return (
    <div className="flex flex-col h-dvh bg-slate-50 dark:bg-slate-950 transition-colors duration-300">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[100] focus:px-4 focus:py-2 focus:rounded-lg focus:bg-indigo-600 focus:text-white focus:text-xs focus:font-semibold focus:shadow-lg"
      >
        Skip to main content
      </a>

      {/* Single Calm Top Navigation Bar (Option B) */}
      <header className="app-header-vt bg-slate-900 dark:bg-black text-white shadow-lg z-50 flex-none print:hidden pt-[env(safe-area-inset-top)] border-b border-slate-800/80">
        <div className="flex items-center justify-between px-4 lg:px-6 py-2.5 gap-3">
          {/* Left: Logo + Unified Menu Trigger + Contextual Breadcrumb + Pinned Favorites */}
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              className="flex items-center gap-2.5 cursor-pointer shrink-0 hover:opacity-90 transition-opacity text-left bg-transparent border-0 p-0"
              onClick={() => navigateAndClose('dashboard')}
              aria-label="Go to Dashboard"
            >
              <AppLogo size={34} />
              <span className="hidden md:block font-bold text-sm tracking-tight text-white">
                Pastoral Care
              </span>
            </button>

            <span className="h-5 w-px bg-slate-700/80 shrink-0" aria-hidden="true" />

            {/* Single Unified "All Sections" Menu Trigger */}
            <button
              ref={appMenuTriggerRef}
              type="button"
              data-tour="main-nav"
              onClick={() => setOpenPopover(prev => (prev === 'app-menu' ? null : 'app-menu'))}
              aria-haspopup="menu"
              aria-expanded={openPopover === 'app-menu'}
              className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-semibold transition-all border shrink-0 ${
                openPopover === 'app-menu'
                  ? 'bg-indigo-600 border-indigo-500 text-white shadow-md shadow-indigo-600/30'
                  : 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700 hover:text-white'
              }`}
            >
              <LayoutGrid size={15} strokeWidth={2.25} aria-hidden="true" />
              <span>Menu</span>
              <ChevronDown
                size={13}
                strokeWidth={2.5}
                className={`opacity-70 transition-transform ${openPopover === 'app-menu' ? 'rotate-180' : ''}`}
                aria-hidden="true"
              />
            </button>

            {/* Contextual Active Breadcrumb */}
            <nav aria-label="Current location" className="flex items-center gap-1.5 min-w-0 text-xs">
              {activeMenuSection && activeContext.leaf ? (
                <>
                  <button
                    type="button"
                    onClick={() => navigateAndClose(activeMenuSection.items[0]?.view || activeMenuSection.key)}
                    className="hidden sm:inline-flex items-center gap-1.5 px-2 py-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors font-medium shrink-0"
                  >
                    <activeMenuSection.icon size={14} aria-hidden="true" />
                    <span>{activeMenuSection.label}</span>
                  </button>
                  <ChevronRight size={13} className="hidden sm:block text-slate-600 shrink-0" aria-hidden="true" />
                  <button
                    ref={subNavTriggerRef}
                    type="button"
                    onClick={() => setOpenPopover(prev => (prev === 'section-sub' ? null : 'section-sub'))}
                    aria-haspopup="menu"
                    aria-expanded={openPopover === 'section-sub'}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg font-semibold transition-colors truncate max-w-[170px] sm:max-w-[220px] ${
                      openPopover === 'section-sub'
                        ? 'bg-slate-700 text-white'
                        : 'text-white hover:bg-slate-800'
                    }`}
                  >
                    <span className="truncate">{activeContext.leaf.label}</span>
                    <ChevronDown
                      size={13}
                      className={`opacity-70 shrink-0 transition-transform ${openPopover === 'section-sub' ? 'rotate-180' : ''}`}
                      aria-hidden="true"
                    />
                  </button>
                </>
              ) : activeContext.section?.key === 'tools' && activeContext.leaf ? (
                <>
                  <button
                    type="button"
                    onClick={() => setOpenPopover('app-menu')}
                    className="hidden sm:inline-flex items-center gap-1.5 px-2 py-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors font-medium shrink-0"
                  >
                    <Wrench size={13} aria-hidden="true" />
                    <span>Tools</span>
                  </button>
                  <ChevronRight size={13} className="hidden sm:block text-slate-600 shrink-0" aria-hidden="true" />
                  <span className="px-2 py-1 font-semibold text-white truncate max-w-[160px] sm:max-w-[220px]">
                    {activeContext.leaf.label}
                  </span>
                </>
              ) : (
                <span className="px-2 py-1 font-semibold text-slate-200 truncate">
                  {activeContext.title}
                </span>
              )}
            </nav>

            {/* Pinned Favorites (desktop quick-jump pills) */}
            {pinnedItems.length > 0 && (
              <div className="hidden xl:flex items-center gap-1 pl-2 ml-1 border-l border-slate-800">
                {pinnedItems.map(fav => {
                  const isActive = currentView === fav.view || (fav.view === 'tools-sms-inbox' && currentView.startsWith('tools-sms'));
                  const Icon = fav.icon;
                  return (
                    <button
                      key={fav.view}
                      type="button"
                      onClick={() => navigateAndClose(fav.view)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                        isActive
                          ? 'bg-indigo-600/90 text-white'
                          : 'text-slate-400 hover:text-white hover:bg-slate-800'
                      }`}
                    >
                      <Icon size={13} className="shrink-0 opacity-85" />
                      <span>{fav.label}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Right: Context Switchers (if applicable) + Search ⌘K + Celebrations + Chat + Profile ▾ */}
          <div className="flex items-center gap-2 shrink-0">
            {isSystemAdmin && allChurches && allChurches.length > 0 && (
              <select
                value={church.id}
                onChange={(e) => onSwitchChurch?.(e.target.value)}
                aria-label="Switch church organization"
                title="Switch Church Organization"
                className="hidden xl:block bg-slate-800 text-xs font-medium text-indigo-300 border border-slate-700 rounded-lg px-2.5 py-1.5 outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer max-w-[170px] truncate"
              >
                {allChurches.map(c => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            )}

            {church.multiCampusEnabled && campuses.length > 0 && (
              <select
                value={selectedCampusId}
                onChange={(e) => setSelectedCampusId(e.target.value)}
                aria-label="Filter by campus"
                title="Filter by Campus"
                className="hidden lg:block bg-slate-800 text-xs font-medium text-emerald-300 border border-slate-700 rounded-lg px-2.5 py-1.5 outline-none focus:ring-2 focus:ring-emerald-500 cursor-pointer max-w-[150px] truncate"
              >
                <option value="all">All Campuses</option>
                {campuses.map(c => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            )}

            {/* Command Palette Search Trigger (⌘K) */}
            <button
              type="button"
              onClick={() => setIsCommandOpen(true)}
              title="Quick Search & Commands (⌘K)"
              aria-label="Open Command Palette"
              className="inline-flex items-center gap-2 px-2.5 h-8 rounded-full border bg-slate-800 border-slate-700 text-slate-300 hover:text-white hover:bg-slate-700 transition-all"
            >
              <Search size={14} strokeWidth={2.25} aria-hidden="true" />
              <span className="hidden md:inline text-xs font-medium text-slate-400">Search…</span>
              <kbd className="hidden md:inline-flex items-center px-1.5 py-0.5 text-[10px] font-semibold text-slate-400 bg-slate-900 border border-slate-700 rounded">
                ⌘K
              </kbd>
            </button>

            {/* Today's Celebrations Button */}
            {onOpenCelebrations && (
              <button
                type="button"
                onClick={onOpenCelebrations}
                title={todayCelebrationsCount > 0 ? `Today's Celebrations (${todayCelebrationsCount})` : "Today's Celebrations"}
                aria-label={todayCelebrationsCount > 0 ? `Open today's celebrations (${todayCelebrationsCount})` : "Open today's celebrations"}
                className="relative w-8 h-8 flex items-center justify-center rounded-full border bg-slate-800 border-slate-700 text-slate-300 hover:text-amber-300 hover:bg-slate-700 transition-all"
              >
                <PartyPopper size={14} strokeWidth={2.25} aria-hidden="true" />
                {todayCelebrationsCount > 0 && (
                  <span className="absolute -top-1 -right-1 inline-flex items-center justify-center min-w-[16px] h-4 px-1 text-[9px] font-black rounded-full bg-amber-500 text-white">
                    {todayCelebrationsCount}
                  </span>
                )}
              </button>
            )}

            {/* Team Chat Slide-Over Drawer Button */}
            {hasPermission('tools-team-chat') && (
              <button
                type="button"
                onClick={() => setIsDrawerOpen(!isDrawerOpen)}
                title="Team Chat & Widget Collaboration"
                aria-label="Open Team Chat"
                className={`relative flex items-center gap-1.5 px-3 h-8 rounded-full border transition-all ${
                  isDrawerOpen || currentView === 'tools-team-chat'
                    ? 'bg-indigo-600 border-indigo-500 text-white shadow-md shadow-indigo-600/30'
                    : 'bg-slate-800 border-slate-700 text-slate-300 hover:text-white hover:bg-slate-700'
                }`}
              >
                <MessageSquare size={14} strokeWidth={2.25} aria-hidden="true" />
                <span className="hidden md:inline text-xs font-medium">Chat</span>
                {totalUnreadCount > 0 && (
                  <span className="inline-flex items-center justify-center min-w-[16px] h-4 px-1 text-[9px] font-black rounded-full bg-rose-500 text-white animate-pulse">
                    {totalUnreadCount}
                  </span>
                )}
              </button>
            )}

            {/* Consolidated Profile & Preferences Menu */}
            <button
              ref={profileTriggerRef}
              type="button"
              onClick={() => setOpenPopover(prev => (prev === 'profile' ? null : 'profile'))}
              aria-haspopup="menu"
              aria-expanded={openPopover === 'profile'}
              aria-label="Account and preferences"
              className={`flex items-center gap-2 pl-1 pr-2 py-1 rounded-full border transition-colors ${
                openPopover === 'profile'
                  ? 'bg-slate-700 border-slate-600 text-white'
                  : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200'
              }`}
            >
              <div className="relative">
                <div className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold ${isSystemAdmin ? 'bg-amber-500 text-white' : 'bg-indigo-600 text-white'}`}>
                  {user.name?.charAt(0) || '?'}
                </div>
                <span
                  title={isSyncing ? 'Syncing Planning Center' : church.pcoConnected ? 'Planning Center Connected' : 'Planning Center Not Connected'}
                  className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full ring-2 ring-slate-900 ${
                    isSyncing ? 'bg-blue-400 animate-pulse' : church.pcoConnected ? 'bg-emerald-400' : 'bg-slate-500'
                  }`}
                />
              </div>
              <span className="text-xs font-medium hidden sm:block max-w-[90px] truncate">
                {user.name.split(' ')[0]}
              </span>
              <ChevronDown size={12} className="opacity-60 hidden sm:block" aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      {/* Unified All-Sections Menu Panel */}
      {openPopover === 'app-menu' && (
        <AppMenuPanel
          navEntries={navEntries}
          currentView={currentView}
          favorites={favorites}
          onToggleFavorite={toggleFavorite}
          onSelectView={navigateAndClose}
          hasSettingsPermission={hasPermission('settings')}
          panelRef={appMenuPanelRef}
          style={getAnchorStyle(appMenuTriggerRef.current, 700)}
        />
      )}

      {/* Contextual Section Sibling Sub-View Dropdown */}
      {openPopover === 'section-sub' && activeMenuSection && (
        <div
          ref={subNavPanelRef}
          role="menu"
          aria-label={`${activeMenuSection.label} views`}
          style={getAnchorStyle(subNavTriggerRef.current, 210)}
          className="fixed z-[9999] animate-in fade-in slide-in-from-top-2 duration-150 ease-out"
        >
          <div className="bg-slate-800 border border-slate-700 rounded-2xl shadow-2xl shadow-black/50 p-2 flex flex-col gap-0.5 min-w-[200px] max-h-[calc(100dvh-84px)] overflow-y-auto">
            {activeMenuSection.items.map(item => {
              const active = item.activeMatch ? item.activeMatch(currentView) : currentView === item.view;
              return (
                <button
                  type="button"
                  key={item.view}
                  role="menuitem"
                  onClick={() => navigateAndClose(item.view)}
                  className={`flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium w-full text-left transition-all ${
                    active
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-200 hover:bg-slate-700/80 hover:text-white'
                  }`}
                >
                  <item.icon size={15} strokeWidth={2.25} className="shrink-0 opacity-85" aria-hidden="true" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Consolidated Profile & Preferences Menu */}
      {openPopover === 'profile' && (
        <ProfileMenu
          user={user}
          church={church}
          isSystemAdmin={isSystemAdmin}
          isDarkTheme={isDarkTheme}
          isSyncing={isSyncing}
          hasSettingsPermission={hasPermission('settings')}
          onToggleTheme={onUpdateTheme ? () => { onUpdateTheme(isDarkTheme ? 'traditional' : 'dark'); setOpenPopover(null); } : undefined}
          onOpenAccountSettings={() => { setOpenPopover(null); setIsEditingProfile(true); }}
          onOpenOrgSettings={() => navigateAndClose('settings')}
          onLogout={() => { setOpenPopover(null); onLogout(); }}
          panelRef={profilePanelRef}
          style={getAnchorStyle(profileTriggerRef.current, 256, true)}
        />
      )}

      {/* Main Content Area */}
      <main
        id="main-content"
        tabIndex={-1}
        className={`flex-1 print:overflow-visible bg-slate-50 dark:bg-slate-950 transition-colors duration-300 relative focus:outline-none ${
          noPadding ? 'overflow-hidden flex flex-col min-h-0' : 'overflow-y-auto motion-safe:scroll-smooth'
        }`}
      >
        {noPadding ? (
          <div className="flex-1 min-h-0 flex flex-col">
            {subNavItems && subNavItems.length > 0 && (
              <div className="shrink-0 flex items-center gap-1 px-5 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-700 overflow-x-auto no-scrollbar">
                {subNavItems.map(item => (
                  <button
                    key={item.view}
                    type="button"
                    onClick={() => navigateAndClose(item.view)}
                    className={`flex items-center gap-2 px-4 py-2.5 text-sm font-semibold border-b-2 transition shrink-0 ${
                      currentView === item.view
                        ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400 dark:border-indigo-400'
                        : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-300'
                    }`}
                  >
                    {item.icon}
                    {item.label}
                  </button>
                ))}
              </div>
            )}
            <div className="flex-1 min-h-0 flex flex-col">
              {children}
            </div>
          </div>
        ) : (
          <div className="p-6 lg:p-10 max-w-[1600px] mx-auto pb-24">
            {children}
          </div>
        )}
      </main>

      <CommandPalette
        isOpen={isCommandOpen}
        onClose={() => setIsCommandOpen(false)}
        onNavigate={onNavigate}
        hasPermission={hasPermission}
        isDarkTheme={isDarkTheme}
        onToggleTheme={onUpdateTheme ? () => onUpdateTheme(isDarkTheme ? 'traditional' : 'dark') : undefined}
        onOpenCelebrations={onOpenCelebrations}
        onOpenTeamChat={() => setIsDrawerOpen(true)}
        onOpenProfileSettings={() => setIsEditingProfile(true)}
      />

      {isEditingProfile && (
        <UserProfileModal
          user={user}
          church={church}
          onClose={() => setIsEditingProfile(false)}
          onSuccess={() => {
            if (onRefreshUser) onRefreshUser();
          }}
        />
      )}
    </div>
  );
};

export default Layout;
