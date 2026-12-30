import React, { useState, useEffect, useRef, useMemo, useId } from 'react';
import {
    Ban, Trash2, ShieldOff, ShieldCheck, Loader2, Search, Plus, AlertTriangle, X,
} from 'lucide-react';
import { auth } from '../../services/firebase';
import { SmsBlockedNumber, SmsConversation } from '../../types';
import { formatPhone } from './smsUtils';

export function normalisePhoneE164(phone: string): string {
    const digits = String(phone || '').replace(/\D/g, '');
    if (!digits) return '';
    if (digits.length === 10) return `+1${digits}`;
    if (digits.length === 11 && digits.startsWith('1')) return `+${digits}`;
    return `+${digits}`;
}

export async function authedModerationFetch(path: string, init: RequestInit = {}): Promise<any> {
    const headers = new Headers(init.headers);
    if (!headers.has('Authorization')) {
        const token = await auth.currentUser?.getIdToken().catch(() => null);
        if (token) headers.set('Authorization', `Bearer ${token}`);
    }
    const res = await fetch(path, { ...init, headers });
    const text = await res.text();
    let data: any;
    try {
        data = JSON.parse(text);
    } catch {
        throw new Error(`Server error ${res.status}: ${text.slice(0, 120) || res.statusText}`);
    }
    if (!res.ok || !data.success) {
        throw new Error(data.error || `Request failed (${res.status})`);
    }
    return data;
}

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

// ─── Native <dialog> Modal Wrapper ────────────────────────────────────────────

const ModalDialog: React.FC<{
    open: boolean;
    onClose: () => void;
    title: string;
    canClose?: () => boolean;
    maxWidthClass?: string;
    children: React.ReactNode;
}> = ({ open, onClose, title, canClose, maxWidthClass = 'max-w-md', children }) => {
    const dialogRef = useRef<HTMLDialogElement>(null);
    const panelRef = useRef<HTMLDivElement>(null);
    const titleId = useId();
    const pressedOutsideRef = useRef(false);

    useEffect(() => {
        const d = dialogRef.current;
        if (!d) return;
        if (open && !d.open) d.showModal();
        if (!open && d.open) d.close();
    }, [open]);

    const requestClose = () => {
        if (canClose && !canClose()) return;
        onClose();
    };

    const isOutsidePanel = (e: React.PointerEvent<HTMLDialogElement>) => {
        const r = panelRef.current?.getBoundingClientRect();
        if (!r) return false;
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };

    return (
        <dialog
            ref={dialogRef}
            aria-labelledby={titleId}
            onCancel={e => {
                e.preventDefault();
                requestClose();
            }}
            onClose={() => {
                if (open) onClose();
            }}
            onPointerDown={e => {
                pressedOutsideRef.current = isOutsidePanel(e);
            }}
            onPointerUp={e => {
                if (pressedOutsideRef.current && isOutsidePanel(e)) requestClose();
                pressedOutsideRef.current = false;
            }}
            className={`sms-moderation-dialog m-auto w-[calc(100%-2rem)] ${maxWidthClass} p-0 border-0 bg-transparent text-inherit overflow-visible`}
        >
            {open && (
                <div
                    ref={panelRef}
                    className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 overflow-hidden flex flex-col max-h-[85vh]"
                >
                    <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 shrink-0">
                        <h2 id={titleId} className="text-base font-bold text-slate-900 dark:text-white truncate">
                            {title}
                        </h2>
                        <button
                            type="button"
                            onClick={requestClose}
                            aria-label="Close"
                            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                        >
                            <X size={16} />
                        </button>
                    </div>
                    <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain">{children}</div>
                </div>
            )}
        </dialog>
    );
};

// ─── Delete Thread Confirmation Dialog ────────────────────────────────────────

export const DeleteThreadDialog: React.FC<{
    open: boolean;
    conversation: SmsConversation | null;
    isAlreadyBlocked: boolean;
    busy: boolean;
    onConfirm: (opts: { alsoBlock: boolean }) => void;
    onClose: () => void;
}> = ({ open, conversation, isAlreadyBlocked, busy, onConfirm, onClose }) => {
    const [alsoBlock, setAlsoBlock] = useState(false);

    useEffect(() => {
        if (open) setAlsoBlock(false);
    }, [open, conversation?.id]);

    const label = conversation
        ? (conversation.personName || formatPhone(conversation.phoneNumber))
        : '';

    return (
        <ModalDialog open={open} onClose={onClose} title="Delete Message Thread" canClose={() => !busy}>
            {conversation && (
                <div className="p-5 space-y-4">
                    <div className="flex items-start gap-3 p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/60">
                        <AlertTriangle size={18} className="text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                        <div className="text-sm text-rose-900 dark:text-rose-100 leading-snug">
                            <p className="font-bold">Permanently delete the thread with {label}?</p>
                            <p className="text-xs text-rose-700 dark:text-rose-300 mt-1">
                                Every message in this conversation will be permanently removed for all staff.
                            </p>
                        </div>
                    </div>

                    {!isAlreadyBlocked && (
                        <label className="flex items-start gap-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 cursor-pointer select-none">
                            <input
                                type="checkbox"
                                checked={alsoBlock}
                                disabled={busy}
                                onChange={e => setAlsoBlock(e.target.checked)}
                                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-rose-600 focus:ring-rose-500"
                            />
                            <div className="min-w-0">
                                <p className="text-sm font-semibold text-slate-900 dark:text-white">
                                    Also block {formatPhone(conversation.phoneNumber)}
                                </p>
                                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                    Future texts and calls from this number will be silently blocked.
                                </p>
                            </div>
                        </label>
                    )}

                    <div className="flex justify-end gap-2 pt-1">
                        <button
                            type="button"
                            autoFocus
                            disabled={busy}
                            onClick={onClose}
                            className="px-4 py-2 rounded-xl text-sm font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 transition disabled:opacity-50"
                        >
                            Cancel
                        </button>
                        <button
                            type="button"
                            disabled={busy}
                            onClick={() => onConfirm({ alsoBlock })}
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-bold text-white bg-rose-600 hover:bg-rose-700 transition disabled:opacity-60"
                        >
                            {busy ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
                            {alsoBlock ? 'Block & Delete' : 'Delete Thread'}
                        </button>
                    </div>
                </div>
            )}
        </ModalDialog>
    );
};

// ─── Block Number Confirmation Dialog ─────────────────────────────────────────

export const BlockNumberDialog: React.FC<{
    open: boolean;
    conversation: SmsConversation | null;
    busy: boolean;
    onConfirm: (opts: { deleteThread: boolean; reason: string }) => void;
    onClose: () => void;
}> = ({ open, conversation, busy, onConfirm, onClose }) => {
    const [deleteThread, setDeleteThread] = useState(true);
    const [reason, setReason] = useState('Spam');

    useEffect(() => {
        if (open) {
            setDeleteThread(true);
            setReason('Spam');
        }
    }, [open, conversation?.id]);

    const formatted = conversation ? formatPhone(conversation.phoneNumber) : '';

    return (
        <ModalDialog open={open} onClose={onClose} title="Block Number" canClose={() => !busy}>
            {conversation && (
                <div className="p-5 space-y-4">
                    <div className="flex items-start gap-3 p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60">
                        <Ban size={18} className="text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                        <div className="text-sm text-amber-950 dark:text-amber-100 leading-snug">
                            <p className="font-bold">
                                Block {conversation.personName ? `${conversation.personName} (${formatted})` : formatted}?
                            </p>
                            <p className="text-xs text-amber-800 dark:text-amber-300 mt-1">
                                Future texts and calls from this number to your church will be silently dropped, and staff cannot send replies until unblocked.
                            </p>
                        </div>
                    </div>

                    <div>
                        <label
                            htmlFor="web-block-reason"
                            className="block text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-1.5"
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
                                            ? 'bg-indigo-600 text-white border-indigo-600'
                                            : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-indigo-400'
                                    }`}
                                >
                                    {preset}
                                </button>
                            ))}
                        </div>
                        <input
                            id="web-block-reason"
                            type="text"
                            maxLength={200}
                            value={reason}
                            disabled={busy}
                            onChange={e => setReason(e.target.value)}
                            placeholder="e.g. Spam, scam link, wrong number..."
                            className="w-full px-3 py-2 text-sm rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                    </div>

                    <label className="flex items-start gap-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 cursor-pointer select-none">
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
                                Permanently clears all messages from this spam thread.
                            </p>
                        </div>
                    </label>

                    <div className="flex justify-end gap-2 pt-1">
                        <button
                            type="button"
                            autoFocus
                            disabled={busy}
                            onClick={onClose}
                            className="px-4 py-2 rounded-xl text-sm font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 transition disabled:opacity-50"
                        >
                            Cancel
                        </button>
                        <button
                            type="button"
                            disabled={busy}
                            onClick={() => onConfirm({ deleteThread, reason })}
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-bold text-white bg-rose-600 hover:bg-rose-700 transition disabled:opacity-60"
                        >
                            {busy ? <Loader2 size={14} className="animate-spin" /> : <Ban size={14} />}
                            {deleteThread ? 'Block & Delete' : 'Block Number'}
                        </button>
                    </div>
                </div>
            )}
        </ModalDialog>
    );
};

// ─── Blocked Numbers Management Dialog ────────────────────────────────────────

export const BlockedNumbersDialog: React.FC<{
    open: boolean;
    churchId: string;
    blockedNumbers: SmsBlockedNumber[];
    loading: boolean;
    onChanged: () => void;
    onNotify: (msg: string, type?: 'success' | 'error') => void;
    onClose: () => void;
}> = ({ open, churchId, blockedNumbers, loading, onChanged, onNotify, onClose }) => {
    const [search, setSearch] = useState('');
    const [showAdd, setShowAdd] = useState(false);
    const [newPhone, setNewPhone] = useState('');
    const [newReason, setNewReason] = useState('Spam');
    const [deleteThreads, setDeleteThreads] = useState(true);
    const [adding, setAdding] = useState(false);
    const [unblockingId, setUnblockingId] = useState<string | null>(null);
    const [err, setErr] = useState<string | null>(null);

    useEffect(() => {
        if (open) {
            setSearch('');
            setShowAdd(false);
            setNewPhone('');
            setNewReason('Spam');
            setDeleteThreads(true);
            setErr(null);
        }
    }, [open]);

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

    const handleAdd = async (e: React.FormEvent) => {
        e.preventDefault();
        setErr(null);
        if (!newPhone.trim() || newPhone.replace(/\D/g, '').length < 5) {
            setErr('Enter a valid phone number (at least 5 digits).');
            return;
        }
        setAdding(true);
        try {
            const data = await authedModerationFetch('/api/messaging/block-number', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    churchId,
                    phoneNumber: newPhone.trim(),
                    reason: newReason.trim() || null,
                    deleteAllThreadsForNumber: deleteThreads,
                }),
            });
            setNewPhone('');
            setNewReason('Spam');
            setShowAdd(false);
            onChanged();
            onNotify(`Blocked ${formatPhone(data.blocked?.phoneNumber || newPhone)}`, 'success');
        } catch (e: any) {
            setErr(e?.message || 'Failed to block number');
        } finally {
            setAdding(false);
        }
    };

    const handleUnblock = async (item: SmsBlockedNumber) => {
        setUnblockingId(item.id);
        try {
            await authedModerationFetch('/api/messaging/unblock-number', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ churchId, phoneNumber: item.phoneNumber }),
            });
            onChanged();
            onNotify(`Unblocked ${formatPhone(item.phoneNumber)}`, 'success');
        } catch (e: any) {
            onNotify(e?.message || 'Failed to unblock number', 'error');
        } finally {
            setUnblockingId(null);
        }
    };

    return (
        <ModalDialog
            open={open}
            onClose={onClose}
            title={`Blocked Numbers${blockedNumbers.length > 0 ? ` (${blockedNumbers.length})` : ''}`}
            maxWidthClass="max-w-lg"
        >
            <div className="p-5 space-y-3.5">
                <div className="flex items-center justify-between gap-3">
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                        Blocked numbers are silently dropped across all church phone lines.
                    </p>
                    <button
                        type="button"
                        onClick={() => { setShowAdd(v => !v); setErr(null); }}
                        className="shrink-0 inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition"
                    >
                        <Plus size={13} /> {showAdd ? 'Close' : 'Add Number'}
                    </button>
                </div>

                {err && (
                    <div className="flex items-center gap-2 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-xs font-semibold text-rose-700 dark:text-rose-300">
                        <AlertTriangle size={14} className="shrink-0" />
                        <span>{err}</span>
                    </div>
                )}

                {showAdd && (
                    <form onSubmit={handleAdd} className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-2.5">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <input
                                type="tel"
                                value={newPhone}
                                onChange={e => setNewPhone(e.target.value)}
                                placeholder="(555) 123-4567"
                                required
                                className="px-3 py-2 text-sm rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                            />
                            <input
                                type="text"
                                value={newReason}
                                maxLength={200}
                                onChange={e => setNewReason(e.target.value)}
                                placeholder="Reason (optional)"
                                className="px-3 py-2 text-sm rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                            />
                        </div>
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                            <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer select-none">
                                <input
                                    type="checkbox"
                                    checked={deleteThreads}
                                    onChange={e => setDeleteThreads(e.target.checked)}
                                    className="h-4 w-4 rounded border-slate-300 text-rose-600 focus:ring-rose-500"
                                />
                                Also delete existing threads
                            </label>
                            <button
                                type="submit"
                                disabled={adding}
                                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition disabled:opacity-60"
                            >
                                {adding ? <Loader2 size={13} className="animate-spin" /> : <Ban size={13} />}
                                Block Number
                            </button>
                        </div>
                    </form>
                )}

                {blockedNumbers.length > 5 && (
                    <div className="relative">
                        <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                        <input
                            type="text"
                            value={search}
                            onChange={e => setSearch(e.target.value)}
                            placeholder="Search blocked numbers..."
                            className="w-full pl-9 pr-3 py-2 text-sm rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                    </div>
                )}

                {loading ? (
                    <div className="flex justify-center py-8 text-slate-400"><Loader2 size={20} className="animate-spin" /></div>
                ) : filtered.length === 0 ? (
                    <div className="text-center py-8 text-slate-400">
                        <ShieldOff size={28} className="mx-auto mb-2 opacity-40" />
                        <p className="text-sm font-semibold text-slate-600 dark:text-slate-300">
                            {blockedNumbers.length === 0 ? 'No blocked numbers' : 'No matching numbers'}
                        </p>
                    </div>
                ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                        {filtered.map(item => (
                            <div key={item.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                                <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-2 flex-wrap">
                                        <span className="text-sm font-bold text-slate-900 dark:text-white">
                                            {formatPhone(item.phoneNumber)}
                                        </span>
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
                                    <p className="text-[11px] text-slate-400">
                                        Blocked {item.blockedByName ? `by ${item.blockedByName} ` : ''}
                                        {formatRelativeTime(item.blockedAt)}
                                    </p>
                                </div>
                                <button
                                    type="button"
                                    disabled={unblockingId === item.id}
                                    onClick={() => handleUnblock(item)}
                                    className="shrink-0 inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-bold text-indigo-600 dark:text-indigo-400 bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-900/30 dark:hover:bg-indigo-900/50 border border-indigo-200/70 dark:border-indigo-800 transition disabled:opacity-50"
                                >
                                    {unblockingId === item.id ? <Loader2 size={12} className="animate-spin" /> : <ShieldCheck size={12} />}
                                    Unblock
                                </button>
                            </div>
                        ))}
                    </div>
                )}
            </div>
        </ModalDialog>
    );
};
