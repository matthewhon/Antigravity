import { Capacitor } from '@capacitor/core';
import { apiFetch, DEFAULT_API_BASE } from './apiClient';
import { firestore } from './firestoreService';
import type { SmsBlockedNumber } from '../types';

export const BLOCKED_NUMBERS_CHANGED_EVENT = 'smsBlockedNumbersChanged';

let cachedApiBase: string | null = null;

async function resolveApiBase(): Promise<string> {
    if (cachedApiBase !== null) return cachedApiBase;
    try {
        const s = await firestore.getSystemSettings();
        if (s.apiBaseUrl) {
            cachedApiBase = s.apiBaseUrl.replace(/\/$/, '');
            return cachedApiBase;
        }
    } catch {
        // Fall through to default
    }
    cachedApiBase = Capacitor.isNativePlatform() ? DEFAULT_API_BASE : '';
    return cachedApiBase;
}

async function parseJsonResponse(res: Response): Promise<Record<string, unknown>> {
    const text = await res.text();
    try {
        return JSON.parse(text) as Record<string, unknown>;
    } catch {
        throw new Error(`Server error ${res.status}: ${text.slice(0, 120) || res.statusText}`);
    }
}

export function normalisePhoneE164(phone: string): string {
    const digits = String(phone || '').replace(/\D/g, '');
    if (!digits) return '';
    if (digits.length === 10) return `+1${digits}`;
    if (digits.length === 11 && digits.startsWith('1')) return `+${digits}`;
    return `+${digits}`;
}

export function formatPhoneDisplay(phone: string): string {
    const digits = String(phone || '').replace(/\D/g, '');
    if (digits.length === 11 && digits.startsWith('1')) {
        return `(${digits.slice(1, 4)}) ${digits.slice(4, 7)}-${digits.slice(7)}`;
    }
    if (digits.length === 10) {
        return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
    }
    return phone;
}

/**
 * Evict local cached messages/conversations/read-state entries for deleted thread(s).
 */
export function clearConversationLocalCaches(churchId: string, conversationIds: string[]): void {
    if (!conversationIds.length) return;
    const idSet = new Set(conversationIds);
    try {
        for (const convId of conversationIds) {
            localStorage.removeItem(`messages_cache_v1_${churchId}_${convId}`);
        }
        for (let i = localStorage.length - 1; i >= 0; i--) {
            const k = localStorage.key(i);
            if (!k) continue;
            if (k.startsWith(`conversations_cache_v1_${churchId}_`)) {
                try {
                    const raw = localStorage.getItem(k);
                    if (raw) {
                        const list: unknown = JSON.parse(raw);
                        if (Array.isArray(list)) {
                            const filtered = list.filter((c) => {
                                const id = (c as { id?: string } | null)?.id;
                                return !id || !idSet.has(id);
                            });
                            localStorage.setItem(k, JSON.stringify(filtered));
                        }
                    }
                } catch {
                    // ignore corrupt cache entry
                }
            } else if (k.startsWith(`sms_last_read_conv_${churchId}_`)) {
                const val = localStorage.getItem(k);
                if (val && idSet.has(val)) {
                    localStorage.removeItem(k);
                }
            } else if (k.startsWith(`sms_last_read_at_${churchId}_`)) {
                try {
                    const raw = localStorage.getItem(k);
                    if (raw) {
                        const map = JSON.parse(raw);
                        if (map && typeof map === 'object') {
                            let changed = false;
                            for (const convId of conversationIds) {
                                if (convId in map) {
                                    delete map[convId];
                                    changed = true;
                                }
                            }
                            if (changed) localStorage.setItem(k, JSON.stringify(map));
                        }
                    }
                } catch {
                    // ignore
                }
            }
        }
    } catch {
        // localStorage may be unavailable
    }
}

export async function deleteConversationThread(
    churchId: string,
    conversationId: string
): Promise<{ deletedMessages: number; deletedSuggestions: number }> {
    const base = await resolveApiBase();
    const res = await apiFetch(`${base}/api/messaging/delete-conversation`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ churchId, conversationId }),
    });
    const data = await parseJsonResponse(res);
    if (!res.ok || !data.success) {
        throw new Error(String(data.error || `Failed to delete conversation (${res.status})`));
    }
    clearConversationLocalCaches(churchId, [conversationId]);
    return {
        deletedMessages: Number(data.deletedMessages ?? 0),
        deletedSuggestions: Number(data.deletedSuggestions ?? 0),
    };
}

export async function blockPhoneNumber(params: {
    churchId: string;
    phoneNumber: string;
    personName?: string | null;
    reason?: string | null;
    deleteConversationId?: string | null;
    deleteAllThreadsForNumber?: boolean;
}): Promise<{ blocked: SmsBlockedNumber; deletedConversationIds: string[] }> {
    const base = await resolveApiBase();
    const res = await apiFetch(`${base}/api/messaging/block-number`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            churchId: params.churchId,
            phoneNumber: params.phoneNumber,
            personName: params.personName ?? null,
            reason: params.reason ?? null,
            deleteConversationId: params.deleteConversationId ?? null,
            deleteAllThreadsForNumber: Boolean(params.deleteAllThreadsForNumber),
        }),
    });
    const data = await parseJsonResponse(res);
    if (!res.ok || !data.success) {
        throw new Error(String(data.error || `Failed to block number (${res.status})`));
    }
    const deletedIds: string[] = Array.isArray(data.deletedConversationIds)
        ? (data.deletedConversationIds as string[])
        : [];
    if (deletedIds.length > 0) {
        clearConversationLocalCaches(params.churchId, deletedIds);
    }
    window.dispatchEvent(new CustomEvent(BLOCKED_NUMBERS_CHANGED_EVENT, { detail: { churchId: params.churchId } }));
    return { blocked: data.blocked as SmsBlockedNumber, deletedConversationIds: deletedIds };
}

export async function unblockPhoneNumber(churchId: string, phoneNumber: string): Promise<void> {
    const base = await resolveApiBase();
    const res = await apiFetch(`${base}/api/messaging/unblock-number`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ churchId, phoneNumber }),
    });
    const data = await parseJsonResponse(res);
    if (!res.ok || !data.success) {
        throw new Error(String(data.error || `Failed to unblock number (${res.status})`));
    }
    window.dispatchEvent(new CustomEvent(BLOCKED_NUMBERS_CHANGED_EVENT, { detail: { churchId } }));
}

export async function fetchBlockedNumbers(churchId: string): Promise<SmsBlockedNumber[]> {
    const base = await resolveApiBase();
    const res = await apiFetch(`${base}/api/messaging/blocked-numbers?churchId=${encodeURIComponent(churchId)}`);
    const data = await parseJsonResponse(res);
    if (!res.ok || !data.success) {
        throw new Error(String(data.error || `Failed to fetch blocked numbers (${res.status})`));
    }
    return Array.isArray(data.blockedNumbers) ? (data.blockedNumbers as SmsBlockedNumber[]) : [];
}
