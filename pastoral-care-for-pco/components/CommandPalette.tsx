import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Search, User as UserIcon, Wrench, LayoutDashboard, Moon, Sun,
  PartyPopper, MessageSquare, Sparkles, Settings, Clock, ArrowRight,
  Users, FolderKanban, Music, HandCoins, HeartHandshake, TrendingUp,
} from 'lucide-react';
import { ModalDialog } from './ModalDialog';
import { useTenantData } from '../contexts/TenantDataContext';
import { TOOL_META, type ToolId } from './tool-shell';

interface CommandItem {
  id: string;
  group: 'Recent' | 'People' | 'Navigation' | 'Tools' | 'Quick Actions';
  label: string;
  subtitle?: string;
  keywords?: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  run: () => void;
}

interface CommandPaletteProps {
  isOpen: boolean;
  onClose: () => void;
  onNavigate: (view: string) => void;
  hasPermission: (view: string) => boolean;
  isDarkTheme: boolean;
  onToggleTheme?: () => void;
  onOpenCelebrations?: () => void;
  onOpenTeamChat?: () => void;
  onOpenProfileSettings?: () => void;
}

const RECENT_STORAGE_KEY = 'pc_command_palette_recent_v1';

interface StoredRecent {
  id: string;
  label: string;
  subtitle?: string;
  kind: 'view' | 'person';
  target: string;
}

function loadRecents(): StoredRecent[] {
  try {
    const raw = localStorage.getItem(RECENT_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, 5) : [];
  } catch {
    return [];
  }
}

function saveRecent(entry: StoredRecent) {
  try {
    const prev = loadRecents().filter(r => r.id !== entry.id);
    localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify([entry, ...prev].slice(0, 5)));
  } catch {
    // ignore storage errors
  }
}

const NAV_DESTINATIONS: { view: string; label: string; subtitle: string; keywords: string; icon: React.ComponentType<{ size?: number; className?: string }> }[] = [
  { view: 'dashboard',          label: 'Dashboard',           subtitle: 'Executive Overview',      keywords: 'home overview pulse', icon: LayoutDashboard },
  { view: 'people',             label: 'People Overview',     subtitle: 'People',                  keywords: 'members directory congregation', icon: Users },
  { view: 'people-households',  label: 'Households',          subtitle: 'People',                  keywords: 'families', icon: Users },
  { view: 'people-risk',        label: 'At-Risk Members',     subtitle: 'People',                  keywords: 'risk attention disconnected', icon: Users },
  { view: 'people-reports',     label: 'People Reports',      subtitle: 'People',                  keywords: 'completeness export', icon: Users },
  { view: 'groups',             label: 'Groups',              subtitle: 'Groups',                  keywords: 'small groups attendance', icon: FolderKanban },
  { view: 'services',           label: 'Services Overview',   subtitle: 'Services',                keywords: 'volunteers worship plans', icon: Music },
  { view: 'giving',             label: 'Giving Overview',     subtitle: 'Giving',                  keywords: 'donations tithes finance', icon: HandCoins },
  { view: 'giving-batches',     label: 'Giving Batches',      subtitle: 'Giving',                  keywords: 'deposits quickbooks payouts', icon: HandCoins },
  { view: 'pastoral',           label: 'Pastoral Care',       subtitle: 'Care',                    keywords: 'notes prayer visits', icon: HeartHandshake },
  { view: 'pastoral-calendar',  label: 'Pastoral Calendar',   subtitle: 'Care',                    keywords: 'birthdays anniversaries schedule', icon: HeartHandshake },
  { view: 'metrics',            label: 'Metrics Dashboard',   subtitle: 'Metrics',                 keywords: 'benchmarks kpi', icon: TrendingUp },
  { view: 'pastor-ai',          label: 'Pastor AI Assistant', subtitle: 'AI Insights',             keywords: 'ask ai briefing chat', icon: Sparkles },
  { view: 'settings',           label: 'Settings',            subtitle: 'Organization & Admin',    keywords: 'team pco billing risk profiles', icon: Settings },
];

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  isOpen,
  onClose,
  onNavigate,
  hasPermission,
  isDarkTheme,
  onToggleTheme,
  onOpenCelebrations,
  onOpenTeamChat,
  onOpenProfileSettings,
}) => {
  const { people } = useTenantData();
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [recents, setRecents] = useState<StoredRecent[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setActiveIndex(0);
      setRecents(loadRecents());
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [isOpen]);

  const items = useMemo<CommandItem[]>(() => {
    const q = query.trim().toLowerCase();
    const results: CommandItem[] = [];

    const openView = (view: string, label: string, subtitle?: string) => {
      saveRecent({ id: `view:${view}`, label, subtitle, kind: 'view', target: view });
      onClose();
      onNavigate(view);
    };

    const openPerson = (personId: string, name: string, subtitle?: string) => {
      saveRecent({ id: `person:${personId}`, label: name, subtitle, kind: 'person', target: personId });
      onClose();
      window.dispatchEvent(new CustomEvent('openPersonProfile', { detail: personId }));
    };

    // 1. Recent items (when query is empty)
    if (!q && recents.length > 0) {
      for (const r of recents) {
        if (r.kind === 'view' && !hasPermission(r.target)) continue;
        results.push({
          id: `recent:${r.id}`,
          group: 'Recent',
          label: r.label,
          subtitle: r.subtitle,
          icon: Clock,
          run: () => (r.kind === 'person' ? openPerson(r.target, r.label, r.subtitle) : openView(r.target, r.label, r.subtitle)),
        });
      }
    }

    // 2. People matches (when user types >= 2 chars)
    if (q.length >= 2 && people.length > 0) {
      let matchedPeople = 0;
      for (const p of people) {
        if (matchedPeople >= 6) break;
        const name = (p.name || '').toLowerCase();
        const email = (p.email || '').toLowerCase();
        const phone = (p.phone || '').toLowerCase();
        if (name.includes(q) || email.includes(q) || phone.includes(q)) {
          const sub = [p.membership, p.email || p.phone].filter(Boolean).join(' · ');
          results.push({
            id: `person:${p.id}`,
            group: 'People',
            label: p.name,
            subtitle: sub || 'Member Profile',
            icon: UserIcon,
            run: () => openPerson(p.id, p.name, sub || 'Member Profile'),
          });
          matchedPeople++;
        }
      }
    }

    // 3. Tools (from TOOL_META)
    const toolIds = Object.keys(TOOL_META) as ToolId[];
    for (const tid of toolIds) {
      const meta = TOOL_META[tid];
      if (!hasPermission(meta.view)) continue;
      const haystack = `${meta.label} ${meta.description} ${meta.category}`.toLowerCase();
      if (!q || haystack.includes(q)) {
        results.push({
          id: `tool:${tid}`,
          group: 'Tools',
          label: meta.label,
          subtitle: meta.description,
          icon: meta.icon || Wrench,
          run: () => openView(meta.view, meta.label, 'Tool'),
        });
      }
    }

    // 4. Primary Navigation
    for (const nav of NAV_DESTINATIONS) {
      if (nav.view !== 'dashboard' && !hasPermission(nav.view)) continue;
      const haystack = `${nav.label} ${nav.subtitle} ${nav.keywords}`.toLowerCase();
      if (!q || haystack.includes(q)) {
        results.push({
          id: `nav:${nav.view}`,
          group: 'Navigation',
          label: nav.label,
          subtitle: nav.subtitle,
          icon: nav.icon,
          run: () => openView(nav.view, nav.label, nav.subtitle),
        });
      }
    }

    // 5. Quick Actions
    const actions: CommandItem[] = [];
    if (onToggleTheme) {
      actions.push({
        id: 'action:theme',
        group: 'Quick Actions',
        label: isDarkTheme ? 'Switch to Light Mode' : 'Switch to Dark Mode',
        subtitle: 'Appearance',
        keywords: 'theme dark light mode appearance',
        icon: isDarkTheme ? Sun : Moon,
        run: () => {
          onToggleTheme();
          onClose();
        },
      });
    }
    if (onOpenCelebrations) {
      actions.push({
        id: 'action:celebrations',
        group: 'Quick Actions',
        label: "Open Today's Celebrations",
        subtitle: 'Birthdays & Anniversaries',
        keywords: 'birthday anniversary party celebrate',
        icon: PartyPopper,
        run: () => {
          onClose();
          onOpenCelebrations();
        },
      });
    }
    if (onOpenTeamChat && hasPermission('tools-team-chat')) {
      actions.push({
        id: 'action:team-chat',
        group: 'Quick Actions',
        label: 'Open Team Chat Drawer',
        subtitle: 'Staff Collaboration',
        keywords: 'chat message staff team',
        icon: MessageSquare,
        run: () => {
          onClose();
          onOpenTeamChat();
        },
      });
    }
    if (onOpenProfileSettings) {
      actions.push({
        id: 'action:profile',
        group: 'Quick Actions',
        label: 'Account & Calling Preferences',
        subtitle: 'Your Profile',
        keywords: 'profile password email account',
        icon: Settings,
        run: () => {
          onClose();
          onOpenProfileSettings();
        },
      });
    }

    for (const act of actions) {
      const haystack = `${act.label} ${act.subtitle || ''} ${act.keywords || ''}`.toLowerCase();
      if (!q || haystack.includes(q)) {
        results.push(act);
      }
    }

    return results.slice(0, 14);
  }, [query, people, recents, hasPermission, isDarkTheme, onToggleTheme, onOpenCelebrations, onOpenTeamChat, onOpenProfileSettings, onNavigate, onClose]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  const clampedIndex = items.length > 0 ? Math.min(activeIndex, items.length - 1) : -1;

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (items.length > 0) setActiveIndex(i => (i + 1) % items.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (items.length > 0) setActiveIndex(i => (i - 1 + items.length) % items.length);
    } else if (e.key === 'Enter' && clampedIndex >= 0 && items[clampedIndex]) {
      e.preventDefault();
      items[clampedIndex].run();
    }
  };

  // Group items while preserving flat index for keyboard selection
  const grouped = useMemo(() => {
    const map = new Map<CommandItem['group'], { item: CommandItem; index: number }[]>();
    items.forEach((item, index) => {
      const list = map.get(item.group) || [];
      list.push({ item, index });
      map.set(item.group, list);
    });
    return Array.from(map.entries());
  }, [items]);

  return (
    <ModalDialog
      isOpen={isOpen}
      onClose={onClose}
      ariaLabel="Command Palette"
      panelClassName="max-w-xl p-0 overflow-hidden"
    >
      <div className="flex items-center gap-3 px-4 py-3.5 border-b border-slate-200 dark:border-slate-800">
        <Search size={18} className="text-slate-400 shrink-0" aria-hidden="true" />
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-expanded="true"
          aria-controls="command-palette-list"
          aria-activedescendant={clampedIndex >= 0 ? `cmd-opt-${items[clampedIndex].id}` : undefined}
          aria-label="Search people, tools, pages, and actions"
          value={query}
          onChange={e => setQuery(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Jump to a person, tool, page, or action…"
          className="flex-1 bg-transparent text-base sm:text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none"
        />
        <kbd className="hidden sm:inline-flex items-center px-1.5 py-0.5 text-[10px] font-semibold text-slate-400 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded">
          ESC
        </kbd>
      </div>

      <div
        id="command-palette-list"
        role="listbox"
        className="max-h-[60dvh] overflow-y-auto overscroll-contain p-2 space-y-3"
      >
        {grouped.length === 0 ? (
          <div className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
            No matching people, tools, or pages found.
          </div>
        ) : (
          grouped.map(([groupName, entries]) => (
            <div key={groupName}>
              <div className="px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                {groupName}
              </div>
              <div className="space-y-0.5">
                {entries.map(({ item, index }) => {
                  const Icon = item.icon;
                  const isActive = index === clampedIndex;
                  return (
                    <button
                      key={item.id}
                      id={`cmd-opt-${item.id}`}
                      type="button"
                      role="option"
                      aria-selected={isActive}
                      onMouseEnter={() => setActiveIndex(index)}
                      onClick={item.run}
                      className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left transition-colors ${
                        isActive
                          ? 'bg-indigo-600 text-white'
                          : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      <Icon size={16} className={`shrink-0 ${isActive ? 'text-white' : 'text-slate-400'}`} />
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-medium truncate">{item.label}</div>
                        {item.subtitle && (
                          <div className={`text-xs truncate ${isActive ? 'text-indigo-100' : 'text-slate-500 dark:text-slate-400'}`}>
                            {item.subtitle}
                          </div>
                        )}
                      </div>
                      {isActive && <ArrowRight size={14} className="shrink-0 opacity-80" aria-hidden="true" />}
                    </button>
                  );
                })}
              </div>
            </div>
          ))
        )}
      </div>

      <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-950/60 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
        <span>Type a person&apos;s name or tool to jump instantly</span>
        <span className="hidden sm:inline">↑↓ Navigate · ↵ Open</span>
      </div>
    </ModalDialog>
  );
};
