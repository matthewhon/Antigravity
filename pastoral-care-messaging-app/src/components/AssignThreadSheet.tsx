import React, { useMemo, useState, useEffect } from 'react';
import { Check, Loader2, Search, UserCheck, UserMinus } from 'lucide-react';
import { BottomSheet } from '../ui/BottomSheet';
import { SmsConversation, User } from '../types';

interface AssignThreadSheetProps {
    open: boolean;
    conversation: SmsConversation | null;
    users: User[];
    loadingUsers?: boolean;
    currentUser: User;
    onAssign: (assignee: User | null) => void;
    onClose: () => void;
}

function formatPhone(phone: string): string {
    const digits = phone.replace(/\D/g, '');
    if (digits.length === 11 && digits.startsWith('1')) {
        return `(${digits.slice(1, 4)}) ${digits.slice(4, 7)}-${digits.slice(7)}`;
    }
    if (digits.length === 10) {
        return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
    }
    return phone;
}

function getInitials(name: string): string {
    const parts = (name || '').trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return '?';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export const AssignThreadSheet: React.FC<AssignThreadSheetProps> = ({
    open,
    conversation,
    users,
    loadingUsers = false,
    currentUser,
    onAssign,
    onClose,
}) => {
    const [search, setSearch] = useState('');

    // Reset search whenever the sheet opens for a new conversation
    useEffect(() => {
        if (open) setSearch('');
    }, [open, conversation?.id]);

    const currentAssigneeId = conversation?.assignedTo || null;
    const isAssignedToMe = currentAssigneeId === currentUser.id;

    const sortedUsers = useMemo(() => {
        const q = search.trim().toLowerCase();
        return [...users]
            .filter(u => !q || (u.name || '').toLowerCase().includes(q) || (u.email || '').toLowerCase().includes(q))
            .sort((a, b) => {
                if (a.id === currentUser.id) return -1;
                if (b.id === currentUser.id) return 1;
                return (a.name || a.email || '').localeCompare(b.name || b.email || '');
            });
    }, [users, search, currentUser.id]);

    const handleSelect = (assignee: User | null) => {
        onAssign(assignee);
        onClose();
    };

    const contactLabel = conversation
        ? (conversation.personName || formatPhone(conversation.phoneNumber))
        : '';

    return (
        <BottomSheet open={open} onClose={onClose} title="Assign Thread">
            <div className="px-4 pt-3 pb-5 space-y-3">
                {/* Thread context */}
                {conversation && (
                    <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-100 dark:border-slate-800">
                        <div className="min-w-0">
                            <p className="text-xs font-bold text-slate-900 dark:text-white truncate">{contactLabel}</p>
                            {conversation.personName && (
                                <p className="text-[11px] text-slate-400 truncate">{formatPhone(conversation.phoneNumber)}</p>
                            )}
                        </div>
                        <span className="shrink-0 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-200/70 dark:bg-slate-700 text-slate-600 dark:text-slate-300">
                            {currentAssigneeId
                                ? (isAssignedToMe
                                    ? 'Assigned to you'
                                    : (users.find(u => u.id === currentAssigneeId)?.name || conversation.assignedToName || 'Assigned'))
                                : 'Unassigned'}
                        </span>
                    </div>
                )}

                {/* Quick actions */}
                {(!isAssignedToMe || currentAssigneeId) && (
                    <div className="flex gap-2">
                        {!isAssignedToMe && (
                            <button
                                type="button"
                                onClick={() => handleSelect(currentUser)}
                                className="flex-1 flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-violet-600 hover:bg-violet-700 active:scale-[0.99] text-white text-xs font-bold transition shadow-sm"
                            >
                                <UserCheck size={14} /> Assign to Me
                            </button>
                        )}
                        {currentAssigneeId && (
                            <button
                                type="button"
                                onClick={() => handleSelect(null)}
                                className="flex-1 flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 active:scale-[0.99] text-slate-700 dark:text-slate-200 text-xs font-bold transition"
                            >
                                <UserMinus size={14} /> Unassign
                            </button>
                        )}
                    </div>
                )}

                {/* Search (for churches with larger staff lists) */}
                {users.length > 6 && (
                    <div className="relative">
                        <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                        <input
                            type="text"
                            value={search}
                            onChange={e => setSearch(e.target.value)}
                            placeholder="Search team members..."
                            className="w-full pl-8 pr-3 py-2 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500"
                        />
                    </div>
                )}

                {/* Staff list */}
                <div className="space-y-1">
                    <p className="text-[10px] font-black uppercase tracking-widest text-slate-400 px-1 pb-0.5">
                        Team Members
                    </p>
                    {loadingUsers ? (
                        <div className="flex items-center justify-center py-8 text-slate-400">
                            <Loader2 size={20} className="animate-spin" />
                        </div>
                    ) : sortedUsers.length === 0 ? (
                        <p className="text-center py-6 text-xs text-slate-400">
                            No matching team members found.
                        </p>
                    ) : (
                        sortedUsers.map(u => {
                            const isSelected = currentAssigneeId === u.id;
                            const isMe = u.id === currentUser.id;
                            return (
                                <button
                                    key={u.id}
                                    type="button"
                                    onClick={() => handleSelect(u)}
                                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left transition active:scale-[0.99] ${
                                        isSelected
                                            ? 'bg-violet-50 dark:bg-violet-900/30 text-violet-700 dark:text-violet-300 ring-1 ring-violet-200 dark:ring-violet-700/60'
                                            : 'hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200'
                                    }`}
                                >
                                    <div
                                        className={`w-9 h-9 rounded-full flex items-center justify-center text-xs font-black shrink-0 ${
                                            isSelected
                                                ? 'bg-violet-600 text-white'
                                                : 'bg-violet-100 dark:bg-violet-900/40 text-violet-700 dark:text-violet-300'
                                        }`}
                                    >
                                        {getInitials(u.name || u.email)}
                                    </div>
                                    <div className="flex-1 min-w-0">
                                        <p className="text-sm font-semibold truncate">
                                            {u.name || u.email}
                                            {isMe && (
                                                <span className="ml-1.5 text-[11px] font-medium text-slate-400">(You)</span>
                                            )}
                                        </p>
                                        {u.email && u.name && (
                                            <p className="text-[11px] text-slate-400 truncate">{u.email}</p>
                                        )}
                                    </div>
                                    {isSelected && (
                                        <span className="w-6 h-6 rounded-full bg-violet-600 text-white flex items-center justify-center shrink-0">
                                            <Check size={13} strokeWidth={2.8} />
                                        </span>
                                    )}
                                </button>
                            );
                        })
                    )}
                </div>
            </div>
        </BottomSheet>
    );
};
