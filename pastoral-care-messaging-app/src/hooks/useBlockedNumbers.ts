import { useState, useEffect, useMemo, useCallback } from 'react';
import { collection, query, where, onSnapshot } from 'firebase/firestore';
import { db } from '../services/firebase';
import { SmsBlockedNumber } from '../types';
import {
    BLOCKED_NUMBERS_CHANGED_EVENT,
    fetchBlockedNumbers,
    normalisePhoneE164,
} from '../services/smsModerationService';

/**
 * Real-time list of church-blocked phone numbers.
 * Uses a single-field Firestore query (no composite index needed) with automatic
 * fallback to the authenticated REST endpoint if Firestore rules are not yet deployed.
 */
export function useBlockedNumbers(churchId: string | null | undefined) {
    const isReady = Boolean(churchId);
    const [blockedNumbers, setBlockedNumbers] = useState<SmsBlockedNumber[]>([]);
    const [loading, setLoading] = useState<boolean>(isReady);

    // React 19 concurrent-safe reset when churchId changes
    const key = churchId ?? '';
    const [prevKey, setPrevKey] = useState(key);
    if (key !== prevKey) {
        setPrevKey(key);
        setBlockedNumbers([]);
        setLoading(Boolean(churchId));
    }

    const refresh = useCallback(async () => {
        if (!churchId) return;
        try {
            const list = await fetchBlockedNumbers(churchId);
            setBlockedNumbers(list);
        } catch (err) {
            console.warn('[useBlockedNumbers] REST refresh failed:', err);
        } finally {
            setLoading(false);
        }
    }, [churchId]);

    useEffect(() => {
        if (!churchId) return;

        let cancelled = false;
        let usingFallback = false;

        const q = query(
            collection(db, 'smsBlockedNumbers'),
            where('churchId', '==', churchId)
        );

        const unsub = onSnapshot(
            q,
            snap => {
                if (cancelled) return;
                const list = snap.docs
                    .map(d => ({ id: d.id, ...d.data() } as SmsBlockedNumber))
                    .sort((a, b) => (b.blockedAt || 0) - (a.blockedAt || 0));
                setBlockedNumbers(list);
                setLoading(false);
            },
            err => {
                if (cancelled) return;
                console.warn('[useBlockedNumbers] onSnapshot failed, falling back to API:', err?.code || err?.message);
                usingFallback = true;
                refresh();
            }
        );

        const handleChanged = (e: Event) => {
            const detail = (e as CustomEvent)?.detail;
            if (detail?.churchId && detail.churchId !== churchId) return;
            if (usingFallback) {
                refresh();
            }
        };
        window.addEventListener(BLOCKED_NUMBERS_CHANGED_EVENT, handleChanged);

        return () => {
            cancelled = true;
            unsub();
            window.removeEventListener(BLOCKED_NUMBERS_CHANGED_EVENT, handleChanged);
        };
    }, [churchId, refresh]);

    const activeList = useMemo(
        () => (isReady ? blockedNumbers : []),
        [isReady, blockedNumbers]
    );

    const blockedPhoneSet = useMemo(() => {
        const set = new Set<string>();
        activeList.forEach(b => {
            const norm = normalisePhoneE164(b.phoneNumber);
            if (norm) set.add(norm);
        });
        return set;
    }, [activeList]);

    const isPhoneBlocked = useCallback(
        (phone: string | null | undefined): boolean => {
            if (!phone) return false;
            const norm = normalisePhoneE164(phone);
            return norm ? blockedPhoneSet.has(norm) : false;
        },
        [blockedPhoneSet]
    );

    return {
        blockedNumbers: activeList,
        blockedPhoneSet,
        isPhoneBlocked,
        loading: isReady ? loading : false,
        refresh,
    };
}
