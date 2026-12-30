import React, { useState, useMemo } from 'react';
import {
    Ban, Trash2, ShieldOff, ShieldCheck, Loader2, Search, Plus, AlertTriangle, CheckCircle2,
} from 'lucide-react';
import { BottomSheet } from '../ui/BottomSheet';
import { SmsBlockedNumber, SmsConversation } from '../types';
import {
    blockPhoneNumber,
    unblockPhoneNumber,
    formatPhoneDisplay,
} from '../services/smsModerationService';

function formatRelativeTime(ts?: number | null): string {
    if (!ts) return '';
    const diffMs = Date.now() - ts;
    const mins = Math.floor(diffMs / 60_000);
    if (mins < 1) return 'just now';
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h ago`;
    const days = Math.floor(hrs / 24);
    if (days < 30) return `${days}d ago`;
    return new Date(ts).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
}

const REASON_PRESETS = ['Spam', 'Scam / Phishing', 'Wrong Number', 'Robocall'];

// ─── Thread Actions Sheet (⋮ menu in conversation header) ─────────────────────

interface ThreadActionsSheetProps {
    open: boolean;
    conversation: SmsConversation | null;
    isBlocked: boolean;
    onRequestBlock: (conv: SmsConversation) => void;
    onRequestUnblock: (conv: SmsConversation) => void;
    onRequestDelete: (conv: SmsConversation) => void;
    onClose: () => void;
}

export const ThreadActionsSheet: React.FC<ThreadActionsSheetProps> = ({
    open,
    conversation,
    isBlocked,
    onRequestBlock,
    onRequestUnblock,
    onRequestDelete,
    onClose,
}) => {
    const contactLabel = conversation
        ? (conversation.personName || formatPhoneDisplay(conversation.phoneNumber))
        : '';

    return (
        <BottomSheet open={open} onClose={onClose} title="Thread Options">
            {conversation && (
                <div className="px-4 pt-3 pb-6 space-y-3">
                    <div className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                            <p className="text-sm font-bold text-slate-900 dark:text-white truncate">{contactLabel}</p>
                            {conversation.personName && (
                                <p className="text-xs text-slate-400 truncate">{formatPhoneDisplay(conversation.phoneNumber)}</p>
                            )}
                        </div>
                        {isBlocked && (
                            <span className="shrink-0 text-[10px] font-bold uppercase tracking-wide text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-900/30 border border-rose-200 dark:border-rose-800 rounded-full px-2 py-0.5">
                                Blocked
                            </span>
                        )}
                    </div>

                    <div className="bg-slate-50 dark:bg-slate-800/50 rounded-2xl overflow-hidden divide-y divide-slate-200/70 dark:divide-slate-700/70 border border-slate-200/70 dark:border-slate-700/70">
                        {isBlocked ? (
                            <button
                                type="button"
                                onClick={() => {
                                    onClose();
                                    onRequestUnblock(conversation);
                                }}
                                className="w-full flex items-center gap-3.5 px-4 py-3.5 text-left hover:bg-slate-100 dark:hover:bg-slate-800 active:bg-slate-200/60 dark:active:bg-slate-700/60 transition"
                            >
                                <span className="w-9 h-9 rounded-xl bg-emerald-100 dark:bg-emerald-900/40 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                                    <ShieldCheck size={18} />
                                </span>
                                <div className="min-w-0 flex-1">
                                    <p className="text-sm font-bold text-slate-900 dark:text-white">Unblock Number</p>
                                    <p className="text-xs text-slate-500 dark:text-slate-400">Allow incoming texts and calls again</p>
                                </div>
                            </button>
                        ) : (
                            <button
                                type="button"
                                onClick={() => {
                                    onClose();
                                    onRequestBlock(conversation);
                                }}
                                className="w-full flex items-center gap-3.5 px-4 py-3.5 text-left hover:bg-rose-50/70 dark:hover:bg-rose-950/20 active:bg-rose-100/60 transition"
                            >
                                <span className="w-9 h-9 rounded-xl bg-amber-100 dark:bg-amber-900/40 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                                    <Ban size={18} />
                                </span>
                                <div className="min-w-0 flex-1">
                                    <p className="text-sm font-bold text-slate-900 dark:text-white">Block Number</p>
                                    <p className="text-xs text-slate-500 dark:text-slate-400">Silently block future texts and calls from this number</p>
                                </div>
                            </button>
                        )}

                        <button
                            type="button"
                            onClick={() => {
                                onClose();
                                onRequestDelete(conversation);
                            }}
                            className="w-full flex items-center gap-3.5 px-4 py-3.5 text-left hover:bg-rose-50/70 dark:hover:bg-rose-950/20 active:bg-rose-100/60 transition"
                        >
                            <span className="w-9 h-9 rounded-xl bg-rose-100 dark:bg-rose-900/40 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                                <Trash2 size={18} />
                            </span>
                            <div className="min-w-0 flex-1">
                                <p className="text-sm font-bold text-rose-600 dark:text-rose-400">Delete Thread</p>
                                <p className="text-xs text-slate-500 dark:text-slate-400">Permanently remove this conversation and all messages</p>
                            </div>
                        </button>
                    </div>
                </div>
            )}
        </BottomSheet>
    );
};

// ─── Delete Thread Confirmation Sheet ─────────────────────────────────────────

interface DeleteThreadConfirmSheetProps {
    open: boolean;
    conversation: SmsConversation | null;
    isAlreadyBlocked: boolean;
    busy: boolean;
    onConfirm: (opts: { alsoBlock: boolean }) => void;
    onClose: () => void;
}

export const DeleteThreadConfirmSheet: React.FC<DeleteThreadConfirmSheetProps> = ({
    open,
    conversation,
    isAlreadyBlocked,
    busy,
    onConfirm,
    onClose,
}) => {
    const [alsoBlock, setAlsoBlock] = useState(false);
    const resetKey = `${open}:${conversation?.id ?? ''}`;
    const [prevResetKey, setPrevResetKey] = useState(resetKey);
    if (resetKey !== prevResetKey) {
        setPrevResetKey(resetKey);
        if (open) setAlsoBlock(false);
    }

    const label = conversation
        ? (conversation.personName || formatPhoneDisplay(conversation.phoneNumber))
        : '';

    return (
        <BottomSheet
            open={open}
            onClose={onClose}
            title="Delete Message Thread"
            canClose={() => !busy}
        >
            {conversation && (
                <div className="px-4 pt-4 pb-6 space-y-4">
                    <div className="flex items-start gap-3 p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/60">
                        <AlertTriangle size={20} className="text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                        <div className="text-sm text-rose-900 dark:text-rose-100 leading-snug">
                            <p className="font-bold">
                                Permanently delete the thread with {label}?
                            </p>
                            <p className="text-xs text-rose-700 dark:text-rose-300 mt-1">
                                Every message in this conversation will be deleted for all church staff and cannot be recovered.
                            </p>
                        </div>
                    </div>

                    {!isAlreadyBlocked && (
                        <label className="flex items-start gap-3 p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 cursor-pointer select-none">
                            <input
                                type="checkbox"
                                checked={alsoBlock}
                                disabled={busy}
                                onChange={e => setAlsoBlock(e.target.checked)}
                                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-rose-600 focus:ring-rose-500"
                            />
                            <div className="min-w-0">
                                <p className="text-sm font-semibold text-slate-900 dark:text-white">
                                    Also block {formatPhoneDisplay(conversation.phoneNumber)}
                                </p>
                                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                    Future texts and calls from this number will be silently dropped.
                                </p>
                            </div>
                        </label>
                    )}

                    <div className="flex gap-2.5 pt-1">
                        <button
                            type="button"
                            autoFocus
                            disabled={busy}
                            onClick={onClose}
                            className="flex-1 py-3 px-4 rounded-xl text-sm font-bold text-slate-700 dark:text-slate-200 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 transition disabled:opacity-50"
                        >
                            Cancel
                        </button>
                        <button
                            type="button"
                            disabled={busy}
                            onClick={() => onConfirm({ alsoBlock })}
                            className="flex-1 flex items-center justify-center gap-2 py-3 px-4 rounded-xl text-sm font-bold text-white bg-rose-600 hover:bg-rose-700 active:scale-[0.99] transition shadow-sm disabled:opacity-60"
                        >
                            {busy ? (
                                <Loader2 size={16} className="animate-spin" />
                            ) : (
                                <Trash2 size={15} />
                            )}
                            {alsoBlock ? 'Block & Delete' : 'Delete Thread'}
                        </button>
                    </div>
                </div>
            )}
        </BottomSheet>
    );
};

// ─── Block Number Confirmation Sheet ──────────────────────────────────────────

interface BlockNumberConfirmSheetProps {
    open: boolean;
    conversation: SmsConversation | null;
    busy: boolean;
    onConfirm: (opts: { deleteThread: boolean; reason: string }) => void;
    onClose: () => void;
}

export const BlockNumberConfirmSheet: React.FC<BlockNumberConfirmSheetProps> = ({
    open,
    conversation,
    busy,
    onConfirm,
    onClose,
}) => {
    const [deleteThread, setDeleteThread] = useState(true);
    const [reason, setReason] = useState('Spam');
    const resetKey = `${open}:${conversation?.id ?? ''}`;
    const [prevResetKey, setPrevResetKey] = useState(resetKey);
    if (resetKey !== prevResetKey) {
        setPrevResetKey(resetKey);
        if (open) {
            setDeleteThread(true);
            setReason('Spam');
        }
    }

    const formatted = conversation ? formatPhoneDisplay(conversation.phoneNumber) : '';

    return (
        <BottomSheet
            open={open}
            onClose={onClose}
            title="Block Number"
            canClose={() => !busy}
        >
            {conversation && (
                <div className="px-4 pt-4 pb-6 space-y-4">
                    <div className="flex items-start gap-3 p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60">
                        <Ban size={20} className="text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                        <div className="text-sm text-amber-950 dark:text-amber-100 leading-snug">
                            <p className="font-bold">
                                Block {conversation.personName ? `${conversation.personName} (${formatted})` : formatted}?
                            </p>
                            <p className="text-xs text-amber-800 dark:text-amber-300 mt-1">
                                Future texts and calls from this number to your church will be silently blocked, and staff won&apos;t be able to message it until unblocked.
                            </p>
                        </div>
                    </div>

                    <div>
                        <label
                            htmlFor="block-reason-input"
                            className="block text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5"
                        >
                            Reason (optional)
                        </label>
                        <div className="flex flex-wrap gap-1.5 mb-2">
                            {REASON_PRESETS.map(preset => (
                                <button
                                    key={preset}
                                    type="button"
                                    disabled={busy}
                                    onClick={() => setReason(preset)}
                                    className={`px-2.5 py-1 rounded-full text-xs font-semibold border transition ${
                                        reason === preset
                                            ? 'bg-violet-600 text-white border-violet-600'
                                            : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-violet-400'
                                    }`}
                                >
                                    {preset}
                                </button>
                            ))}
                        </div>
                        <input
                            id="block-reason-input"
                            type="text"
                            maxLength={200}
                            value={reason}
                            disabled={busy}
                            onChange={e => setReason(e.target.value)}
                            placeholder="e.g. Spam, scam link, wrong number..."
                            className="w-full px-3 py-2 text-sm rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500"
                        />
                    </div>

                    <label className="flex items-start gap-3 p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 cursor-pointer select-none">
                        <input
                            type="checkbox"
                            checked={deleteThread}
                            disabled={busy}
                            onChange={e => setDeleteThread(e.target.checked)}
                            className="mt-0.5 h-4 w-4 rounded border-slate-300 text-rose-600 focus:ring-rose-500"
                        />
                        <div className="min-w-0">
                            <p className="text-sm font-semibold text-slate-900 dark:text-white">
                                Also delete this message thread
                            </p>
                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                Permanently clears all spam messages from the inbox.
                            </p>
                        </div>
                    </label>

                    <div className="flex gap-2.5 pt-1">
                        <button
                            type="button"
                            autoFocus
                            disabled={busy}
                            onClick={onClose}
                            className="flex-1 py-3 px-4 rounded-xl text-sm font-bold text-slate-700 dark:text-slate-200 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 transition disabled:opacity-50"
                        >
                            Cancel
                        </button>
                        <button
                            type="button"
                            disabled={busy}
                            onClick={() => onConfirm({ deleteThread, reason })}
                            className="flex-1 flex items-center justify-center gap-2 py-3 px-4 rounded-xl text-sm font-bold text-white bg-rose-600 hover:bg-rose-700 active:scale-[0.99] transition shadow-sm disabled:opacity-60"
                        >
                            {busy ? (
                                <Loader2 size={16} className="animate-spin" />
                            ) : (
                                <Ban size={15} />
                            )}
                            {deleteThread ? 'Block & Delete' : 'Block Number'}
                        </button>
                    </div>
                </div>
            )}
        </BottomSheet>
    );
};

// ─── Blocked Numbers Management Sheet ─────────────────────────────────────────

interface BlockedNumbersSheetProps {
    open: boolean;
    churchId: string;
    blockedNumbers: SmsBlockedNumber[];
    loading?: boolean;
    onClose: () => void;
    onNotify?: (msg: string, type?: 'success' | 'error') => void;
}

export const BlockedNumbersSheet: React.FC<BlockedNumbersSheetProps> = ({
    open,
    churchId,
    blockedNumbers,
    loading = false,
    onClose,
    onNotify,
}) => {
    const [search, setSearch] = useState('');
    const [showAddForm, setShowAddForm] = useState(false);
    const [newPhone, setNewPhone] = useState('');
    const [newReason, setNewReason] = useState('Spam');
    const [deleteExistingThreads, setDeleteExistingThreads] = useState(true);
    const [adding, setAdding] = useState(false);
    const [unblockingId, setUnblockingId] = useState<string | null>(null);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);
    const [statusMsg, setStatusMsg] = useState<string | null>(null);

    const [prevOpen, setPrevOpen] = useState(open);
    if (open !== prevOpen) {
        setPrevOpen(open);
        if (open) {
            setSearch('');
            setShowAddForm(false);
            setNewPhone('');
            setNewReason('Spam');
            setDeleteExistingThreads(true);
            setErrorMsg(null);
            setStatusMsg(null);
        }
    }

    const filtered = useMemo(() => {
        const q = search.trim().toLowerCase();
        if (!q) return blockedNumbers;
        const qDigits = q.replace(/\D/g, '');
        return blockedNumbers.filter(item =>
            item.phoneNumber.toLowerCase().includes(q) ||
            (qDigits && item.phoneNumber.replace(/\D/g, '').includes(qDigits)) ||
            (item.personName || '').toLowerCase().includes(q) ||
            (item.reason || '').toLowerCase().includes(q)
        );
    }, [blockedNumbers, search]);

    const notify = (msg: string, type: 'success' | 'error' = 'success') => {
        if (onNotify) {
            onNotify(msg, type);
        } else if (type === 'error') {
            setErrorMsg(msg);
        } else {
            setStatusMsg(msg);
            setTimeout(() => setStatusMsg(null), 3500);
        }
    };

    const handleAddManualBlock = async (e: React.FormEvent) => {
        e.preventDefault();
        setErrorMsg(null);
        const trimmed = newPhone.trim();
        if (!trimmed || trimmed.replace(/\D/g, '').length < 5) {
            setErrorMsg('Enter a valid phone number (at least 5 digits).');
            return;
        }
        setAdding(true);
        try {
            const { blocked, deletedConversationIds } = await blockPhoneNumber({
                churchId,
                phoneNumber: trimmed,
                reason: newReason.trim() || null,
                deleteAllThreadsForNumber: deleteExistingThreads,
            });
            setNewPhone('');
            setNewReason('Spam');
            setShowAddForm(false);
            const suffix = deletedConversationIds.length > 0
                ? ` and deleted ${deletedConversationIds.length} thread${deletedConversationIds.length === 1 ? '' : 's'}`
                : '';
            notify(`Blocked ${formatPhoneDisplay(blocked.phoneNumber)}${suffix}`, 'success');
        } catch (err: unknown) {
            setErrorMsg(err instanceof Error ? err.message : 'Failed to block number');
        } finally {
            setAdding(false);
        }
    };

    const handleUnblock = async (item: SmsBlockedNumber) => {
        setErrorMsg(null);
        setUnblockingId(item.id);
        try {
            await unblockPhoneNumber(churchId, item.phoneNumber);
            notify(`Unblocked ${formatPhoneDisplay(item.phoneNumber)}`, 'success');
        } catch (err: unknown) {
            notify(err instanceof Error ? err.message : 'Failed to unblock number', 'error');
        } finally {
            setUnblockingId(null);
        }
    };

    return (
        <BottomSheet
            open={open}
            onClose={onClose}
            title={`Blocked Numbers${blockedNumbers.length > 0 ? ` (${blockedNumbers.length})` : ''}`}
            headerAction={
                <button
                    type="button"
                    onClick={() => {
                        setShowAddForm(v => !v);
                        setErrorMsg(null);
                    }}
                    className="inline-flex items-center gap-1 text-xs font-bold text-violet-600 dark:text-violet-400 hover:text-violet-700"
                >
                    <Plus size={14} /> {showAddForm ? 'Close' : 'Add'}
                </button>
            }
        >
            <div className="px-4 pt-3 pb-6 space-y-3">
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    Blocked numbers are silently dropped for all church phone lines — no texts, calls, voicemails, or notifications will come through.
                </p>

                {errorMsg && (
                    <div className="flex items-center gap-2 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-xs font-semibold text-rose-700 dark:text-rose-300">
                        <AlertTriangle size={14} className="shrink-0" />
                        <span>{errorMsg}</span>
                    </div>
                )}

                {statusMsg && (
                    <div className="flex items-center gap-2 p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                        <CheckCircle2 size={14} className="shrink-0" />
                        <span>{statusMsg}</span>
                    </div>
                )}

                {/* Manual block number form */}
                {showAddForm && (
                    <form
                        onSubmit={handleAddManualBlock}
                        className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-2.5"
                    >
                        <p className="text-xs font-bold text-slate-800 dark:text-slate-200">Block a Phone Number</p>
                        <input
                            type="tel"
                            value={newPhone}
                            onChange={e => setNewPhone(e.target.value)}
                            placeholder="(555) 123-4567"
                            required
                            className="w-full px-3 py-2 text-sm rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500"
                        />
                        <input
                            type="text"
                            value={newReason}
                            maxLength={200}
                            onChange={e => setNewReason(e.target.value)}
                            placeholder="Reason (optional, e.g. Spam)"
                            className="w-full px-3 py-2 text-sm rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500"
                        />
                        <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer select-none">
                            <input
                                type="checkbox"
                                checked={deleteExistingThreads}
                                onChange={e => setDeleteExistingThreads(e.target.checked)}
                                className="h-4 w-4 rounded border-slate-300 text-rose-600 focus:ring-rose-500"
                            />
                            Also delete any existing threads from this number
                        </label>
                        <button
                            type="submit"
                            disabled={adding}
                            className="w-full flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition disabled:opacity-60"
                        >
                            {adding ? <Loader2 size={14} className="animate-spin" /> : <Ban size={14} />}
                            Block Number
                        </button>
                    </form>
                )}

                {/* Search when list grows */}
                {blockedNumbers.length > 5 && (
                    <div className="relative">
                        <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                        <input
                            type="text"
                            value={search}
                            onChange={e => setSearch(e.target.value)}
                            placeholder="Search blocked numbers..."
                            className="w-full pl-9 pr-3 py-2 text-sm rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500"
                        />
                    </div>
                )}

                {loading ? (
                    <div className="flex items-center justify-center py-10 text-slate-400">
                        <Loader2 size={20} className="animate-spin" />
                    </div>
                ) : filtered.length === 0 ? (
                    <div className="text-center py-10 px-4">
                        <ShieldOff size={32} className="mx-auto mb-2 text-slate-300 dark:text-slate-600" />
                        <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                            {blockedNumbers.length === 0 ? 'No blocked numbers' : 'No matching blocked numbers'}
                        </p>
                        <p className="text-xs text-slate-400 mt-1">
                            {blockedNumbers.length === 0
                                ? 'Block spam senders from any conversation or tap Add above.'
                                : 'Try a different phone number or search term.'}
                        </p>
                    </div>
                ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-2xl border border-slate-200/80 dark:border-slate-800 overflow-hidden bg-white dark:bg-slate-900">
                        {filtered.map(item => (
                            <div
                                key={item.id}
                                className="flex items-center justify-between gap-3 px-3.5 py-3"
                            >
                                <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-2 flex-wrap">
                                        <p className="text-sm font-bold text-slate-900 dark:text-white">
                                            {formatPhoneDisplay(item.phoneNumber)}
                                        </p>
                                        {item.reason && (
                                            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-rose-50 dark:bg-rose-900/30 text-rose-600 dark:text-rose-300 border border-rose-200/70 dark:border-rose-800">
                                                {item.reason}
                                            </span>
                                        )}
                                        {(item.blockedCount || 0) > 0 && (
                                            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
                                                {item.blockedCount} blocked
                                            </span>
                                        )}
                                    </div>
                                    {item.personName && (
                                        <p className="text-xs text-slate-600 dark:text-slate-300 truncate">{item.personName}</p>
                                    )}
                                    <p className="text-[11px] text-slate-400 mt-0.5">
                                        Blocked {item.blockedByName ? `by ${item.blockedByName} ` : ''}
                                        {formatRelativeTime(item.blockedAt)}
                                    </p>
                                </div>
                                <button
                                    type="button"
                                    disabled={unblockingId === item.id}
                                    onClick={() => handleUnblock(item)}
                                    className="shrink-0 px-3 py-1.5 rounded-xl text-xs font-bold text-violet-600 dark:text-violet-400 bg-violet-50 hover:bg-violet-100 dark:bg-violet-900/30 dark:hover:bg-violet-900/50 border border-violet-200/70 dark:border-violet-800 transition disabled:opacity-50"
                                >
                                    {unblockingId === item.id ? (
                                        <Loader2 size={13} className="animate-spin" />
                                    ) : (
                                        'Unblock'
                                    )}
                                </button>
                            </div>
                        ))}
                    </div>
                )}
            </div>
        </BottomSheet>
    );
};
