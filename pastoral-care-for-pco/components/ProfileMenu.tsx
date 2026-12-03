import React from 'react';
import { Sun, Moon, Settings, User as UserIcon, LogOut } from 'lucide-react';
import { Church, User } from '../types';

interface ProfileMenuProps {
  user: User;
  church: Church;
  isSystemAdmin: boolean;
  isDarkTheme: boolean;
  isSyncing?: boolean;
  hasSettingsPermission: boolean;
  onToggleTheme?: () => void;
  onOpenAccountSettings: () => void;
  onOpenOrgSettings: () => void;
  onLogout: () => void;
  panelRef: React.RefObject<HTMLDivElement | null>;
  style?: React.CSSProperties;
}

export const ProfileMenu: React.FC<ProfileMenuProps> = ({
  user,
  church,
  isSystemAdmin,
  isDarkTheme,
  isSyncing,
  hasSettingsPermission,
  onToggleTheme,
  onOpenAccountSettings,
  onOpenOrgSettings,
  onLogout,
  panelRef,
  style,
}) => {
  return (
    <div
      ref={panelRef}
      role="menu"
      aria-label="Account and preferences"
      style={style}
      className="fixed z-[9999] animate-in fade-in slide-in-from-top-2 duration-150 ease-out"
    >
      <div className="bg-slate-800 border border-slate-700 rounded-2xl shadow-2xl shadow-black/50 w-64 overflow-hidden text-slate-200">
        {/* Identity Header */}
        <div className="px-4 py-3 border-b border-slate-700/80">
          <div className="text-sm font-semibold text-white truncate">{user.name}</div>
          <div className="text-xs text-slate-400 truncate mt-0.5">{church.name}</div>
          {isSystemAdmin && (
            <span className="inline-block mt-1.5 text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30">
              Global Admin
            </span>
          )}
        </div>

        {/* PCO Sync Status Row */}
        <div className="px-4 py-2.5 border-b border-slate-700/80 flex items-center justify-between text-xs">
          <span className="text-slate-400">Planning Center</span>
          <span className={`inline-flex items-center gap-1.5 font-medium ${
            isSyncing
              ? 'text-blue-300'
              : church.pcoConnected
                ? 'text-emerald-400'
                : 'text-slate-400'
          }`}>
            <span className={`w-2 h-2 rounded-full ${
              isSyncing
                ? 'bg-blue-400 animate-ping'
                : church.pcoConnected
                  ? 'bg-emerald-400'
                  : 'bg-slate-500'
            }`} />
            {isSyncing ? 'Syncing…' : church.pcoConnected ? 'Connected' : 'Not Connected'}
          </span>
        </div>

        {/* Actions */}
        <div className="p-1.5 space-y-0.5">
          {onToggleTheme && (
            <button
              type="button"
              role="menuitem"
              onClick={onToggleTheme}
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-slate-200 hover:bg-slate-700/80 hover:text-white transition-colors text-left"
            >
              {isDarkTheme ? <Sun size={15} className="text-amber-300 shrink-0" aria-hidden="true" /> : <Moon size={15} className="text-indigo-300 shrink-0" aria-hidden="true" />}
              <span>{isDarkTheme ? 'Switch to Light Mode' : 'Switch to Dark Mode'}</span>
            </button>
          )}

          <button
            type="button"
            role="menuitem"
            onClick={onOpenAccountSettings}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-slate-200 hover:bg-slate-700/80 hover:text-white transition-colors text-left"
          >
            <UserIcon size={15} className="text-slate-400 shrink-0" aria-hidden="true" />
            <span>Account &amp; Calling Preferences</span>
          </button>

          {hasSettingsPermission && (
            <button
              type="button"
              role="menuitem"
              onClick={onOpenOrgSettings}
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-slate-200 hover:bg-slate-700/80 hover:text-white transition-colors text-left"
            >
              <Settings size={15} className="text-slate-400 shrink-0" aria-hidden="true" />
              <span>Organization Settings</span>
            </button>
          )}
        </div>

        {/* Sign Out */}
        <div className="p-1.5 border-t border-slate-700/80">
          <button
            type="button"
            role="menuitem"
            onClick={onLogout}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-rose-300 hover:bg-rose-950/60 hover:text-rose-200 transition-colors text-left"
          >
            <LogOut size={15} className="shrink-0" aria-hidden="true" />
            <span>Sign Out</span>
          </button>
        </div>
      </div>
    </div>
  );
};
