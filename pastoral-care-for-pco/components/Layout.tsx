
import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import {
  LayoutDashboard, Globe, Users, FolderKanban, Music, HandCoins, HeartHandshake,
  TrendingUp, Wrench, SlidersHorizontal, Home, AlertTriangle, FileText, Palette,
  MapPin, User as UserIcon, Calendar, Smartphone, BarChart3, Briefcase, Church as ChurchIcon,
  Building2, Phone, ClipboardList, Pencil, Settings, MessageSquare,
  Sparkles, Brain, Compass, ChevronDown, LogOut, Target, Landmark, Sun, Moon, PartyPopper, Search,
  type LucideIcon,
} from 'lucide-react';
import { TOOL_META, CATEGORY_STYLES, type ToolId, type ToolCategory } from './tool-shell';
import { Church, User } from '../types';
import UserProfileModal from './UserProfileModal';
import { CommandPalette } from './CommandPalette';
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
  /** Secondary nav strip rendered below the context header (e.g. SMS sub-tabs) */
  subNavItems?: { label: string; view: string; icon: React.ReactNode }[];
  /** Remove the content padding wrapper so full-height panels can fill the space */
  noPadding?: boolean;
  todayCelebrationsCount?: number;
  onOpenCelebrations?: () => void;
}

// ── Nav model ────────────────────────────────────────────────────────────────
// A single ordered list drives the top nav. `link` entries navigate directly;
// `menu` entries open a hover/click dropdown. Everything below is derived from
// this config so there is exactly one code path for triggers and panels.
interface NavLeaf {
  view: string;
  icon: LucideIcon;
  label: string;
  category?: ToolCategory;
  /** Custom active test; defaults to an exact match on `view`. */
  activeMatch?: (currentView: string) => boolean;
}
interface NavLink {
  kind: 'link';
  key: string;
  view: string;
  icon: LucideIcon;
  label: string;
  highlight?: 'amber';
}
interface NavMenuConfig {
  kind: 'menu';
  key: string;
  icon: LucideIcon;
  label: string;
  /** Trigger is highlighted when the current view starts with this prefix. */
  prefix: string;
  items: NavLeaf[];
}
type NavEntry = NavLink | NavMenuConfig;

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

  // Global Cmd+K / Ctrl+K shortcut for Command Palette
  useEffect(() => {
    const onGlobalKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpenMenu(null);
        setIsCommandOpen(prev => !prev);
      }
    };
    window.addEventListener('keydown', onGlobalKey);
    return () => window.removeEventListener('keydown', onGlobalKey);
  }, []);

  // -- Dropdown state (single open menu at a time) --
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const triggerRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const dropdownRef = useRef<HTMLDivElement | null>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // -- Nav scrollbar state --
  const navRef = useRef<HTMLDivElement>(null);
  const [showLeftScroll, setShowLeftScroll] = useState(false);
  const [showRightScroll, setShowRightScroll] = useState(false);

  const checkScroll = useCallback(() => {
    const el = navRef.current;
    if (!el) return;
    setShowLeftScroll(el.scrollLeft > 5);
    setShowRightScroll(el.scrollLeft < el.scrollWidth - el.clientWidth - 5);
  }, []);

  useEffect(() => {
    const el = navRef.current;
    if (!el) return;
    checkScroll();
    el.addEventListener('scroll', checkScroll);
    window.addEventListener('resize', checkScroll);
    const timer = setTimeout(checkScroll, 500);
    return () => {
      el.removeEventListener('scroll', checkScroll);
      window.removeEventListener('resize', checkScroll);
      clearTimeout(timer);
    };
  }, [checkScroll]);

  // ── Dropdown open/close ──────────────────────────────────────────────────
  // The panels are fixed-position with an 8px gap below the trigger. Without a
  // close delay, moving the mouse across that gap fires onMouseLeave and closes
  // the menu before the cursor reaches the panel. A single shared 150ms timer
  // debounces the close and also handles moving directly between two triggers.
  const cancelClose = useCallback(() => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
  }, []);
  const openNow = useCallback((key: string) => {
    cancelClose();
    setOpenMenu(key);
  }, [cancelClose]);
  const scheduleClose = useCallback(() => {
    cancelClose();
    closeTimer.current = setTimeout(() => setOpenMenu(null), 150);
  }, [cancelClose]);

  // Close on Escape or outside click for keyboard & pointer users.
  useEffect(() => {
    if (!openMenu) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpenMenu(null); };
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      const triggerEl = triggerRefs.current[openMenu];
      if (triggerEl?.contains(target) || dropdownRef.current?.contains(target)) return;
      setOpenMenu(null);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onPointerDown);
    };
  }, [openMenu]);

  const handleTriggerClick = (e: React.MouseEvent, key: string) => {
    e.preventDefault();
    setOpenMenu(prev => (prev === key ? null : key));
  };

  const navigateFromMenu = (view: string) => {
    onNavigate(view);
    setOpenMenu(null);
  };

  if (!user) return null;

  const isSystemAdmin = user.roles.includes('System Administration');
  const smsEnabled = !!church?.smsSettings?.smsEnabled;
  const isStarter = church.subscription?.status === 'active' && church.subscription?.planId === 'starter';

  // ── Build the nav config ────────────────────────────────────────────────
  const navEntries: NavEntry[] = useMemo(() => {
    const entries: NavEntry[] = [];

    if (hasPermission('dashboard')) {
      entries.push({ kind: 'link', key: 'dashboard', view: 'dashboard', icon: LayoutDashboard, label: 'Dashboard' });
    }
    if (isSystemAdmin) {
      entries.push({ kind: 'link', key: 'global-admin', view: 'global-admin', icon: Globe, label: 'Global', highlight: 'amber' });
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
          // Calling (Contact) is hidden for Starter plan subscribers
          ...(isStarter ? [] : [
            { view: 'pastoral-contact', icon: Phone, label: 'Contact' },
            { view: 'pastoral-group-care', icon: Users, label: 'Group Care' }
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
      // Icons, labels, and categories come from the shared TOOL_META.
      // Team Chat lives as its own persistent header button, so it is omitted here.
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

  const currentViewTitle = useMemo(() => {
    for (const entry of navEntries) {
      if (entry.kind === 'link' && entry.view === currentView) return entry.label;
      if (entry.kind === 'menu') {
        const match = entry.items.find(item =>
          item.activeMatch ? item.activeMatch(currentView) : item.view === currentView
        );
        if (match) return `${entry.label} · ${match.label}`;
      }
    }
    const overrides: Record<string, string> = {
      settings: 'Church Settings',
      'app-settings': 'App Config',
      'global-admin': 'Global Admin',
      'ai-assistant': 'Pastor AI',
    };
    if (overrides[currentView]) return overrides[currentView];
    return currentView
      .replace(/-/g, ' ')
      .replace(/\b\w/g, c => c.toUpperCase());
  }, [navEntries, currentView]);

  useEffect(() => {
    document.title = `${currentViewTitle} | Pastoral Care for PCO`;
  }, [currentViewTitle]);

  const isDarkTheme = user.theme === 'dark';

  return (
    <div className="flex flex-col h-dvh bg-slate-50 dark:bg-slate-950 transition-colors duration-300">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[100] focus:px-4 focus:py-2 focus:rounded-lg focus:bg-indigo-600 focus:text-white focus:text-xs focus:font-semibold focus:shadow-lg"
      >
        Skip to main content
      </a>

      {/* Top Navigation Bar */}
      <header className="app-header-vt bg-slate-900 dark:bg-black text-white shadow-xl z-50 flex-none print:hidden pt-[env(safe-area-inset-top)]">
        <div className="flex items-center justify-between px-4 lg:px-6 py-3 gap-4">

            {/* Logo & Title */}
            <button
                type="button"
                className="flex items-center gap-3 cursor-pointer shrink-0 hover:opacity-90 transition-opacity text-left bg-transparent border-0 p-0"
                onClick={() => onNavigate('dashboard')}
                aria-label="Go to Dashboard"
            >
                <AppLogo size={36} />
                <div className="hidden lg:block leading-tight">
                    <span className="block font-black text-sm tracking-tight text-white">Pastoral Care</span>
                    <span className="block text-[11px] text-slate-400 uppercase font-bold tracking-wide">for PCO</span>
                </div>
            </button>

            {/* Main Navigation - Horizontal Scrollable */}
            <div className="relative flex-1 min-w-0">
              {/* Left scroll shadow/gradient indicator */}
              <div
                className={`absolute left-0 top-0 bottom-0 w-8 bg-gradient-to-r from-slate-900 dark:from-black to-transparent pointer-events-none z-10 transition-opacity duration-300 ${
                  showLeftScroll ? 'opacity-100' : 'opacity-0'
                }`}
              />
              {/* Right scroll shadow/gradient indicator */}
              <div
                className={`absolute right-0 top-0 bottom-0 w-8 bg-gradient-to-l from-slate-900 dark:from-black to-transparent pointer-events-none z-10 transition-opacity duration-300 ${
                  showRightScroll ? 'opacity-100' : 'opacity-0'
                }`}
              />
              <nav
                ref={navRef}
                data-tour="main-nav"
                className="flex-1 flex items-center gap-1.5 overflow-x-auto no-scrollbar mask-linear-fade px-2"
              >
                {navEntries.map(entry =>
                  entry.kind === 'link' ? (
                    <NavItem
                      key={entry.key}
                      icon={entry.icon}
                      label={entry.label}
                      active={currentView === entry.view}
                      onClick={() => onNavigate(entry.view)}
                      highlight={entry.highlight}
                    />
                  ) : (
                    <div
                      key={entry.key}
                      ref={el => { triggerRefs.current[entry.key] = el; }}
                      className="relative shrink-0"
                    >
                      <button
                        type="button"
                        onClick={(e) => handleTriggerClick(e, entry.key)}
                        aria-haspopup="menu"
                        aria-expanded={openMenu === entry.key}
                        className={`flex items-center gap-2 px-3.5 py-2 rounded-lg transition-all border ${
                          currentView.startsWith(entry.prefix)
                            ? 'bg-indigo-600 text-white shadow-lg shadow-indigo-600/30 ring-1 ring-indigo-500 border-transparent'
                            : 'text-slate-300 border-transparent hover:bg-slate-800 hover:text-white hover:border-slate-700'
                        }`}
                      >
                        <entry.icon size={16} strokeWidth={2.25} className="shrink-0" aria-hidden="true" />
                        <span className="text-xs font-semibold">{entry.label}</span>
                        <ChevronDown className={`w-3.5 h-3.5 opacity-60 transition-transform ${openMenu === entry.key ? 'rotate-180' : ''}`} strokeWidth={2.5} aria-hidden="true" />
                      </button>
                    </div>
                  )
                )}
              </nav>
            </div>

            {/* Active dropdown panel — clamped inside viewport; Tools uses a 2-column categorized layout */}
            {(() => {
              const entry = navEntries.find(e => e.kind === 'menu' && e.key === openMenu) as NavMenuConfig | undefined;
              const trigger = openMenu ? triggerRefs.current[openMenu] : null;
              if (!entry || !trigger) return null;
              const rect = trigger.getBoundingClientRect();
              const isCategorizedTools = entry.key === 'tools';
              const estWidth = isCategorizedTools ? 440 : 210;
              const clampedLeft = Math.max(12, Math.min(rect.left, window.innerWidth - estWidth - 12));
              const categoryOrder: ToolCategory[] = ['communicate', 'create', 'automate', 'library'];
              return (
                <div
                  role="menu"
                  aria-label={`${entry.label} navigation`}
                  className="nav-dropdown-panel animate-in fade-in slide-in-from-top-2 duration-150 ease-out"
                  ref={el => {
                    dropdownRef.current = el;
                    if (el) {
                      el.style.top = `${rect.bottom + 8}px`;
                      el.style.left = `${clampedLeft}px`;
                    }
                  }}
                >
                  {isCategorizedTools ? (
                    <div className="bg-slate-800 border border-slate-700 rounded-2xl shadow-2xl shadow-black/40 p-3 w-[440px] max-w-[calc(100vw-24px)] max-h-[calc(100dvh-84px)] overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {categoryOrder.map(cat => {
                        const catItems = entry.items.filter(item => item.category === cat);
                        if (catItems.length === 0) return null;
                        return (
                          <div key={cat} className="space-y-1">
                            <div className="px-2.5 pt-1 pb-0.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                              {CATEGORY_STYLES[cat].label}
                            </div>
                            {catItems.map(item => {
                              const active = item.activeMatch ? item.activeMatch(currentView) : currentView === item.view;
                              return (
                                <button
                                  type="button"
                                  key={item.view}
                                  role="menuitem"
                                  onClick={() => navigateFromMenu(item.view)}
                                  className={`flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs font-medium w-full text-left transition-all ${
                                    active
                                      ? 'bg-indigo-600 text-white'
                                      : 'text-slate-200 hover:bg-slate-700 hover:text-white'
                                  }`}
                                >
                                  <item.icon size={15} strokeWidth={2.25} className="shrink-0 opacity-85" aria-hidden="true" />
                                  <span>{item.label}</span>
                                </button>
                              );
                            })}
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="bg-slate-800 border border-slate-700 rounded-2xl shadow-2xl shadow-black/40 p-2 flex flex-col gap-0.5 min-w-[200px] max-h-[calc(100dvh-84px)] overflow-y-auto">
                      {entry.items.map(item => {
                        const active = item.activeMatch ? item.activeMatch(currentView) : currentView === item.view;
                        return (
                          <button
                            type="button"
                            key={item.view}
                            role="menuitem"
                            onClick={() => navigateFromMenu(item.view)}
                            className={`flex items-center gap-3 px-3.5 py-2 rounded-xl text-xs font-medium w-full text-left transition-all ${
                              active
                                ? 'bg-indigo-600 text-white'
                                : 'text-slate-200 hover:bg-slate-700 hover:text-white'
                            }`}
                          >
                            <item.icon size={15} strokeWidth={2.25} className="shrink-0 opacity-85" aria-hidden="true" />
                            <span>{item.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Right Side: User Controls */}
            <div className="flex items-center gap-3 shrink-0">

                {/* Context Switcher (Admin Only) */}
                {isSystemAdmin && allChurches && allChurches.length > 0 && (
                    <div className="hidden xl:block mr-2">
                        <select
                            value={church.id}
                            onChange={(e) => onSwitchChurch?.(e.target.value)}
                            className="bg-slate-800 text-white border border-slate-700 text-[10px] font-bold uppercase tracking-wide py-1.5 rounded-lg px-3 outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer max-w-[140px] truncate"
                            title="Switch Tenant Context"
                        >
                            {allChurches.map(c => (
                            <option key={c.id} value={c.id}>{c.name}</option>
                            ))}
                        </select>
                    </div>
                )}

                {/* Campus Selector (Multi-Campus Enabled) */}
                {church.multiCampusEnabled && campuses && campuses.length > 0 && (() => {
                    const isRestricted = user.allowedCampuses && user.allowedCampuses.length > 0 && !user.roles.includes('Church Admin');
                    const allowedCampusesList = isRestricted
                        ? campuses.filter(c => user.allowedCampuses?.includes(c.pcoId))
                        : campuses;

                    if (isRestricted && allowedCampusesList.length <= 1) {
                        const singleCampus = allowedCampusesList[0];
                        return singleCampus ? (
                            <div className="bg-slate-800 border border-slate-700 text-slate-300 text-[10px] font-bold uppercase tracking-wider py-1.5 px-3 rounded-lg flex items-center gap-1.5 max-w-[150px] truncate" title={`Restricted to ${singleCampus.name}`}>
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0"></span>
                                {singleCampus.name}
                            </div>
                        ) : null;
                    }

                    return (
                        <div className="flex items-center gap-1.5 mr-2">
                            <select
                                value={selectedCampusId}
                                onChange={(e) => setSelectedCampusId(e.target.value)}
                                className="bg-slate-800 text-white border border-slate-700 text-[10px] font-bold uppercase tracking-wide py-1.5 rounded-lg px-3 outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer max-w-[150px] truncate"
                                title="Select Campus"
                            >
                                {!isRestricted && <option value="all">All Campuses</option>}
                                {allowedCampusesList.map(c => (
                                    <option key={c.pcoId} value={c.pcoId}>{c.name}</option>
                                ))}
                            </select>
                        </div>
                    );
                })()}

                {/* Team Chat Slide-Over Drawer Button */}
                {hasPermission('tools-team-chat') && (
                <button
                    type="button"
                    onClick={() => setIsDrawerOpen(!isDrawerOpen)}
                    title="Team Chat & Widget Collaboration"
                    aria-label="Open Team Chat"
                    className={`relative flex items-center gap-1.5 px-3 h-8 rounded-full border transition-all ${
                        isDrawerOpen || currentView === 'tools-team-chat'
                            ? 'bg-indigo-600 border-indigo-500 text-white shadow-lg shadow-indigo-600/30'
                            : 'bg-slate-800 border-slate-700 text-slate-300 hover:text-white hover:bg-slate-700'
                    }`}
                >
                    <MessageSquare size={14} strokeWidth={2.5} />
                    <span className="hidden md:inline text-[10px] font-bold uppercase tracking-wider">Chat</span>
                    {totalUnreadCount > 0 && (
                        <span className="inline-flex items-center justify-center min-w-[16px] h-4 px-1 text-[9px] font-black rounded-full bg-rose-500 text-white animate-pulse">
                            {totalUnreadCount}
                        </span>
                    )}
                </button>
                )}

                {/* Command Palette Search Trigger (⌘K) */}
                <button
                    type="button"
                    onClick={() => setIsCommandOpen(true)}
                    title="Quick Search & Commands (⌘K)"
                    aria-label="Open Command Palette"
                    className="inline-flex items-center gap-2 px-2.5 h-8 rounded-full border bg-slate-800 border-slate-700 text-slate-300 hover:text-white hover:bg-slate-700 transition-all"
                >
                    <Search size={14} strokeWidth={2.5} aria-hidden="true" />
                    <span className="hidden lg:inline text-xs font-medium text-slate-400">Search…</span>
                    <kbd className="hidden lg:inline-flex items-center px-1.5 py-0.5 text-[10px] font-semibold text-slate-400 bg-slate-900 border border-slate-700 rounded">
                        ⌘K
                    </kbd>
                </button>

                {/* Compact PCO Sync Status Indicator */}
                <div
                    title={isSyncing ? 'Syncing Planning Center data...' : church.pcoConnected ? 'Planning Center Connected' : 'Planning Center Not Connected'}
                    aria-label={isSyncing ? 'Syncing Planning Center data' : church.pcoConnected ? 'Planning Center Connected' : 'Planning Center Not Connected'}
                    className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 h-8 rounded-full text-xs font-medium border ${
                        isSyncing
                            ? 'bg-blue-950/60 border-blue-800 text-blue-300'
                            : church.pcoConnected
                                ? 'bg-slate-800 border-slate-700 text-emerald-400'
                                : 'bg-slate-800 border-slate-700 text-slate-400'
                    }`}
                >
                    {isSyncing ? (
                        <span className="w-2 h-2 rounded-full bg-blue-400 animate-ping" />
                    ) : (
                        <span className={`w-2 h-2 rounded-full ${church.pcoConnected ? 'bg-emerald-400' : 'bg-slate-500'}`} />
                    )}
                    <span className="hidden xl:inline">{isSyncing ? 'Syncing…' : church.pcoConnected ? 'PCO' : 'No PCO'}</span>
                </div>

                {/* Today's Celebrations Button */}
                {onOpenCelebrations && (
                    <button
                        type="button"
                        onClick={onOpenCelebrations}
                        title={todayCelebrationsCount > 0 ? `Today's Celebrations (${todayCelebrationsCount})` : "Today's Celebrations"}
                        aria-label={todayCelebrationsCount > 0 ? `Open today's celebrations (${todayCelebrationsCount})` : "Open today's celebrations"}
                        className="relative w-8 h-8 flex items-center justify-center rounded-full border bg-slate-800 border-slate-700 text-slate-300 hover:text-amber-300 hover:bg-slate-700 transition-all"
                    >
                        <PartyPopper size={14} strokeWidth={2.5} aria-hidden="true" />
                        {todayCelebrationsCount > 0 && (
                            <span className="absolute -top-1 -right-1 inline-flex items-center justify-center min-w-[16px] h-4 px-1 text-[9px] font-black rounded-full bg-amber-500 text-white">
                                {todayCelebrationsCount}
                            </span>
                        )}
                    </button>
                )}

                {/* Light / Dark Theme Toggle */}
                {onUpdateTheme && (
                    <button
                        type="button"
                        onClick={() => onUpdateTheme(isDarkTheme ? 'traditional' : 'dark')}
                        title={isDarkTheme ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
                        aria-label={isDarkTheme ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
                        className="w-8 h-8 flex items-center justify-center rounded-full border bg-slate-800 border-slate-700 text-slate-300 hover:text-amber-300 hover:bg-slate-700 transition-all"
                    >
                        {isDarkTheme ? <Sun size={14} strokeWidth={2.5} /> : <Moon size={14} strokeWidth={2.5} />}
                    </button>
                )}

                {/* Settings Gear Icon */}
                {hasPermission('settings') && (
                    <button
                        onClick={() => onNavigate('settings')}
                        title="Settings"
                        aria-label="Settings"
                        className={`w-8 h-8 flex items-center justify-center rounded-full border transition-all ${
                            currentView === 'settings'
                                ? 'bg-indigo-600 border-indigo-500 text-white'
                                : 'bg-slate-800 border-slate-700 text-slate-400 hover:text-white hover:bg-slate-700'
                        }`}
                    >
                        <Settings size={14} strokeWidth={2.5} />
                    </button>
                )}

                {/* Profile Button */}
                <button
                    onClick={() => setIsEditingProfile(true)}
                    className="flex items-center gap-2 pl-1 pr-1 py-1 rounded-full bg-slate-800 hover:bg-slate-700 border border-slate-700 transition-colors group"
                    title="Edit Profile"
                    aria-label="Edit profile"
                >
                    <div className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-black shadow-lg ${isSystemAdmin ? 'bg-amber-500 text-white' : 'bg-indigo-600 text-white'}`}>
                        {user.name?.charAt(0) || '?'}
                    </div>
                    <span className="text-[10px] font-bold text-slate-300 group-hover:text-white pr-2 hidden md:block max-w-[100px] truncate">
                        {user.name.split(' ')[0]}
                    </span>
                </button>

                {/* Logout Button */}
                <button
                    onClick={onLogout}
                    className="w-8 h-8 flex items-center justify-center rounded-full bg-slate-800 hover:bg-rose-900/50 text-slate-400 hover:text-rose-400 border border-slate-700 hover:border-rose-900 transition-all"
                    title="Sign Out"
                    aria-label="Sign out"
                >
                    <LogOut size={14} strokeWidth={2.5} />
                </button>
            </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main
        id="main-content"
        tabIndex={-1}
        className={`flex-1 print:overflow-visible bg-slate-50 dark:bg-slate-950 transition-colors duration-300 relative focus:outline-none ${
          noPadding ? 'overflow-hidden flex flex-col min-h-0' : 'overflow-y-auto motion-safe:scroll-smooth'
        }`}
      >

        {/* Content Container */}
        {noPadding ? (
          <div className="flex-1 min-h-0 flex flex-col">
            {/* Sub-nav strip (e.g. SMS tabs) — only when subNavItems provided */}
            {subNavItems && subNavItems.length > 0 && (
              <div className="shrink-0 flex items-center gap-1 px-5 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-700 overflow-x-auto no-scrollbar">
                {subNavItems.map(item => (
                  <button
                    key={item.view}
                    onClick={() => onNavigate(item.view)}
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
            {children}
          </div>
        ) : (
          <div className="p-6 lg:p-10 max-w-[1600px] mx-auto print:p-0 print:max-w-none">
            {/* Sub-nav strip when inside padded container */}
            {subNavItems && subNavItems.length > 0 && (
              <div className="flex items-center gap-1 mb-4 border-b border-slate-200 dark:border-slate-700">
                {subNavItems.map(item => (
                  <button
                    key={item.view}
                    onClick={() => onNavigate(item.view)}
                    className={`flex items-center gap-2 px-4 py-2 text-sm font-semibold border-b-2 -mb-px transition shrink-0 ${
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
            {children}
          </div>
        )}
      </main>

      {/* User Profile Modal */}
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
            onUpdate={() => onRefreshUser && onRefreshUser()}
          />
      )}
    </div>
  );
};

interface NavItemProps {
  icon: LucideIcon;
  label: string;
  active?: boolean;
  onClick: () => void;
  highlight?: 'amber' | 'emerald';
}

const NavItem: React.FC<NavItemProps> = ({ icon: Icon, label, active, onClick, highlight }) => {
  let activeClass = 'bg-indigo-600 text-white shadow-lg shadow-indigo-600/30 ring-1 ring-indigo-500 border-transparent';

  if (highlight === 'amber') {
      activeClass = 'bg-amber-500 text-white shadow-lg shadow-amber-500/30 ring-1 ring-amber-400 border-transparent';
  } else if (highlight === 'emerald') {
      activeClass = 'bg-emerald-600 text-white shadow-lg shadow-emerald-600/30 ring-1 ring-emerald-500 border-transparent';
  }

  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex items-center gap-2 px-3.5 py-2 rounded-lg transition-all shrink-0 border ${
        active
        ? activeClass
        : 'text-slate-300 border-transparent hover:bg-slate-800 hover:text-white hover:border-slate-700'
      }`}
    >
      <Icon size={16} strokeWidth={2.25} className="shrink-0" aria-hidden="true" />
      <span className="text-xs font-semibold">{label}</span>
    </button>
  );
};

export default Layout;
