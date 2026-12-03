import React from 'react';
import { Star, type LucideIcon } from 'lucide-react';
import { CATEGORY_STYLES, type ToolCategory } from './tool-shell';

export interface NavLeaf {
  view: string;
  icon: LucideIcon;
  label: string;
  category?: ToolCategory;
  activeMatch?: (currentView: string) => boolean;
}

export interface NavLink {
  kind: 'link';
  key: string;
  view: string;
  icon: LucideIcon;
  label: string;
  highlight?: 'amber';
}

export interface NavMenuConfig {
  kind: 'menu';
  key: string;
  icon: LucideIcon;
  label: string;
  prefix: string;
  items: NavLeaf[];
}

export type NavEntry = NavLink | NavMenuConfig;

export interface FavoriteTarget {
  view: string;
  label: string;
}

interface AppMenuPanelProps {
  navEntries: NavEntry[];
  currentView: string;
  favorites: string[];
  onToggleFavorite: (view: string) => void;
  onSelectView: (view: string) => void;
  hasSettingsPermission: boolean;
  panelRef: React.RefObject<HTMLDivElement | null>;
  style?: React.CSSProperties;
}

export const AppMenuPanel: React.FC<AppMenuPanelProps> = ({
  navEntries,
  currentView,
  favorites,
  onToggleFavorite,
  onSelectView,
  hasSettingsPermission,
  panelRef,
  style,
}) => {
  const toolsEntry = navEntries.find((e): e is NavMenuConfig => e.kind === 'menu' && e.key === 'tools');
  const ministryEntries = navEntries.filter(
    e => e.key !== 'tools' && e.key !== 'global-admin' && e.key !== 'app-settings'
  );
  const adminEntries = navEntries.filter(
    e => e.key === 'global-admin' || e.key === 'app-settings'
  );

  const isEntryActive = (entry: NavEntry) => {
    if (entry.kind === 'link') return currentView === entry.view;
    return currentView.startsWith(entry.prefix);
  };

  const getEntryDefaultView = (entry: NavEntry) =>
    entry.kind === 'link' ? entry.view : (entry.items[0]?.view || entry.key);

  const toolCategoriesCol2: ToolCategory[] = ['communicate', 'automate'];
  const toolCategoriesCol3: ToolCategory[] = ['create', 'library'];

  const renderToolGroup = (cat: ToolCategory) => {
    if (!toolsEntry) return null;
    const catItems = toolsEntry.items.filter(item => item.category === cat);
    if (catItems.length === 0) return null;
    return (
      <div key={cat} className="space-y-1">
        <div className="px-2.5 pt-1 pb-0.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          {CATEGORY_STYLES[cat].label}
        </div>
        {catItems.map(item => {
          const active = item.activeMatch ? item.activeMatch(currentView) : currentView === item.view;
          const isFav = favorites.includes(item.view);
          return (
            <div key={item.view} className="group flex items-center gap-1">
              <button
                type="button"
                role="menuitem"
                onClick={() => onSelectView(item.view)}
                className={`flex-1 flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs font-medium text-left transition-all ${
                  active
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-200 hover:bg-slate-700/80 hover:text-white'
                }`}
              >
                <item.icon size={15} strokeWidth={2.25} className="shrink-0 opacity-85" aria-hidden="true" />
                <span className="truncate">{item.label}</span>
              </button>
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); onToggleFavorite(item.view); }}
                title={isFav ? `Unpin ${item.label}` : `Pin ${item.label} to top bar`}
                aria-label={isFav ? `Unpin ${item.label}` : `Pin ${item.label}`}
                aria-pressed={isFav}
                className={`p-1.5 rounded-lg transition-all ${
                  isFav
                    ? 'text-amber-400 opacity-100'
                    : 'text-slate-500 opacity-0 group-hover:opacity-100 focus:opacity-100 [@media(hover:none)]:opacity-100 hover:text-amber-300'
                }`}
              >
                <Star size={13} fill={isFav ? 'currentColor' : 'none'} aria-hidden="true" />
              </button>
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div
      ref={panelRef}
      role="menu"
      aria-label="All sections navigation"
      style={style}
      className="fixed z-[9999] animate-in fade-in slide-in-from-top-2 duration-150 ease-out"
    >
      <div className="bg-slate-800 border border-slate-700 rounded-2xl shadow-2xl shadow-black/50 p-4 w-[700px] max-w-[calc(100vw-24px)] max-h-[calc(100dvh-84px)] overflow-y-auto overscroll-contain">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {/* Column 1: Ministry + Admin */}
          <div className="space-y-4">
            <div className="space-y-1">
              <div className="px-2.5 pt-1 pb-0.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Ministry
              </div>
              {ministryEntries.map(entry => {
                const active = isEntryActive(entry);
                const targetView = getEntryDefaultView(entry);
                const isFav = favorites.includes(targetView);
                return (
                  <div key={entry.key} className="group flex items-center gap-1">
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => onSelectView(targetView)}
                      className={`flex-1 flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs font-medium text-left transition-all ${
                        active
                          ? 'bg-indigo-600 text-white'
                          : 'text-slate-200 hover:bg-slate-700/80 hover:text-white'
                      }`}
                    >
                      <entry.icon size={15} strokeWidth={2.25} className="shrink-0 opacity-85" aria-hidden="true" />
                      <span className="truncate">{entry.label}</span>
                    </button>
                    {targetView !== 'dashboard' && (
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); onToggleFavorite(targetView); }}
                        title={isFav ? `Unpin ${entry.label}` : `Pin ${entry.label} to top bar`}
                        aria-label={isFav ? `Unpin ${entry.label}` : `Pin ${entry.label}`}
                        aria-pressed={isFav}
                        className={`p-1.5 rounded-lg transition-all ${
                          isFav
                            ? 'text-amber-400 opacity-100'
                            : 'text-slate-500 opacity-0 group-hover:opacity-100 focus:opacity-100 [@media(hover:none)]:opacity-100 hover:text-amber-300'
                        }`}
                      >
                        <Star size={13} fill={isFav ? 'currentColor' : 'none'} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            {(adminEntries.length > 0 || hasSettingsPermission) && (
              <div className="space-y-1 pt-2 border-t border-slate-700/70">
                <div className="px-2.5 pt-1 pb-0.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Admin
                </div>
                {adminEntries.map(entry => {
                  const targetView = getEntryDefaultView(entry);
                  const active = isEntryActive(entry);
                  return (
                    <button
                      key={entry.key}
                      type="button"
                      role="menuitem"
                      onClick={() => onSelectView(targetView)}
                      className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs font-medium text-left transition-all ${
                        active
                          ? 'bg-amber-500 text-white'
                          : 'text-slate-200 hover:bg-slate-700/80 hover:text-white'
                      }`}
                    >
                      <entry.icon size={15} strokeWidth={2.25} className="shrink-0 opacity-85" aria-hidden="true" />
                      <span className="truncate">{entry.label}</span>
                    </button>
                  );
                })}
                {hasSettingsPermission && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => onSelectView('settings')}
                    className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs font-medium text-left transition-all ${
                      currentView === 'settings'
                        ? 'bg-indigo-600 text-white'
                        : 'text-slate-200 hover:bg-slate-700/80 hover:text-white'
                    }`}
                  >
                    <span className="w-[15px] text-center opacity-85" aria-hidden="true">⚙</span>
                    <span>Organization Settings</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Column 2: Tools (Communicate + Automate) */}
          {toolsEntry && (
            <div className="space-y-4">
              {toolCategoriesCol2.map(renderToolGroup)}
            </div>
          )}

          {/* Column 3: Tools (Create & Publish + Library) */}
          {toolsEntry && (
            <div className="space-y-4">
              {toolCategoriesCol3.map(renderToolGroup)}
            </div>
          )}
        </div>

        <div className="mt-4 pt-3 border-t border-slate-700/70 flex items-center justify-between text-[11px] text-slate-400">
          <span>Star up to 3 favorites to pin them to the top bar</span>
          <span className="hidden sm:inline">Tip: Press ⌘K to search people &amp; tools</span>
        </div>
      </div>
    </div>
  );
};
