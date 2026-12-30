import { FieldValue } from 'firebase-admin/firestore';
import { getDb } from './firebase';
import { createServerLogger } from '../services/logService';

// ─── Phone Normalisation & Blocklist Helpers ──────────────────────────────────

/**
 * Normalise a phone number string to E.164 format.
 * Returns empty string if no digits are present.
 * Matches the normalisation used in smsInbound.ts, smsSend.ts, and voiceWebhooks.ts.
 */
export function normalisePhoneE164(phone: string): string {
    const digits = String(phone || '').replace(/\D/g, '');
    if (!digits) return '';
    if (digits.length === 10) return `+1${digits}`;
    if (digits.length === 11 && digits.startsWith('1')) return `+${digits}`;
    return `+${digits}`;
}

/**
 * Deterministic Firestore document ID for a church-scoped blocked number.
 * Returns null if churchId or phone is invalid (fewer than 5 digits).
 */
export function blockedNumberDocId(churchId: string, phone: string): string | null {
    const cleanChurch = String(churchId || '').trim();
    if (!cleanChurch) return null;
    const e164 = normalisePhoneE164(phone);
    const digits = e164.replace(/\+/g, '');
    if (digits.length < 5) return null;
    return `${cleanChurch}_${digits}`;
}

/**
 * Check whether a phone number is blocked for the given church.
 * Single O(1) document lookup — safe for hot inbound SMS / Voice webhook paths.
 * Fails open (returns false) on transient Firestore errors so legitimate traffic is never dropped.
 */
export async function isNumberBlocked(db: any, churchId: string, phone: string): Promise<boolean> {
    const docId = blockedNumberDocId(churchId, phone);
    if (!docId) return false;
    try {
        const snap = await db.collection('smsBlockedNumbers').doc(docId).get();
        return Boolean(snap?.exists);
    } catch (err: any) {
        console.warn(`[smsModeration] isNumberBlocked lookup failed for ${docId}:`, err?.message || err);
        return false;
    }
}

/**
 * Best-effort increment of blocked attempt counters when an inbound SMS or call is dropped.
 */
export async function recordBlockedAttempt(db: any, churchId: string, phone: string): Promise<void> {
    const docId = blockedNumberDocId(churchId, phone);
    if (!docId) return;
    try {
        await db.collection('smsBlockedNumbers').doc(docId).update({
            blockedCount: FieldValue.increment(1),
            lastBlockedAt: Date.now(),
        });
    } catch {
        // Non-fatal — document may have been unblocked concurrently
    }
}

// ─── Permissions Helpers ──────────────────────────────────────────────────────

export function isChurchOrSystemAdmin(userData: any): boolean {
    const roles: string[] = Array.isArray(userData?.roles) ? userData.roles : [];
    return (
        roles.includes('System Administration') ||
        roles.includes('Church Admin') ||
        userData?.role === 'admin' ||
        userData?.role === 'super_admin'
    );
}

/**
 * Verify a user has Messaging access (Admin or Messaging role).
 */
export function hasMessagingRole(userData: any): boolean {
    if (!userData) return false;
    if (isChurchOrSystemAdmin(userData)) return true;
    const roles: string[] = Array.isArray(userData.roles) ? userData.roles : [];
    return roles.includes('Messaging');
}

/**
 * Verify a user can manage a specific SMS number's inbox conversations.
 */
export function canUserAccessNumberInbox(userId: string, userData: any, numberData?: any | null): boolean {
    if (!hasMessagingRole(userData)) return false;
    if (isChurchOrSystemAdmin(userData)) return true;
    if (!numberData) return true;

    const allowedUserIds: string[] = Array.isArray(numberData.allowedUserIds) ? numberData.allowedUserIds : [];
    if (allowedUserIds.length > 0 && !allowedUserIds.includes(userId)) {
        return false;
    }
    const inboxUserIds: string[] = Array.isArray(numberData.permissions?.inboxUserIds)
        ? numberData.permissions.inboxUserIds
        : [];
    if (inboxUserIds.length > 0 && !inboxUserIds.includes(userId)) {
        return false;
    }
    return true;
}

// ─── Recursive Conversation Deletion ──────────────────────────────────────────

async function deleteSubcollectionDocs(db: any, colRef: any, chunkSize = 400): Promise<number> {
    let totalDeleted = 0;
    while (true) {
        const snap = await colRef.limit(chunkSize).get();
        if (!snap || snap.empty || !snap.docs?.length) break;

        const batch = db.batch();
        for (const d of snap.docs) {
            batch.delete(d.ref);
        }
        await batch.commit();
        totalDeleted += snap.docs.length;

        if (snap.docs.length < chunkSize) break;
    }
    return totalDeleted;
}

/**
 * Permanently deletes an smsConversations document along with all of its
 * `messages` and `aiSuggestions` subcollection documents, plus any matching
 * `smsRegistrationProgress` record so deleted threads never resurrect stale messages.
 */
export async function deleteConversationRecursive(
    db: any,
    conversationId: string
): Promise<{ deletedMessages: number; deletedSuggestions: number }> {
    const convRef = db.collection('smsConversations').doc(conversationId);
    const deletedMessages = await deleteSubcollectionDocs(db, convRef.collection('messages'));
    const deletedSuggestions = await deleteSubcollectionDocs(db, convRef.collection('aiSuggestions'));
    await convRef.delete();

    // Clean up any in-flight event registration session tied to this conversation ID
    try {
        const regRef = db.collection('smsRegistrationProgress').doc(conversationId);
        const regSnap = await regRef.get();
        if (regSnap?.exists) {
            await regRef.delete();
        }
    } catch {
        // Non-fatal
    }

    return { deletedMessages, deletedSuggestions };
}

/**
 * Find all existing conversation documents for a given churchId + normalised phone
 * across all church SMS numbers and the legacy single-number ID format.
 * Uses direct document reads so no extra composite index on (churchId, phoneNumber) is required.
 */
async function findChurchConversationsForPhone(
    db: any,
    churchId: string,
    normalisedPhone: string
): Promise<{ id: string; ref: any; data: any }[]> {
    const digits = normalisedPhone.replace(/\+/g, '');
    const candidateIds = new Set<string>([`${churchId}_${digits}`]);

    try {
        const numbersSnap = await db.collection('smsNumbers').where('churchId', '==', churchId).get();
        if (numbersSnap?.docs) {
            for (const d of numbersSnap.docs) {
                candidateIds.add(`${churchId}_${d.id}_${digits}`);
            }
        }
    } catch {
        // Fall through with legacy candidate ID
    }

    const found: { id: string; ref: any; data: any }[] = [];
    const snaps = await Promise.all(
        Array.from(candidateIds).map((id) => db.collection('smsConversations').doc(id).get())
    );
    for (const snap of snaps) {
        if (snap?.exists && snap.data()?.churchId === churchId) {
            found.push({ id: snap.id, ref: snap.ref, data: snap.data() });
        }
    }
    return found;
}

async function isOwnChurchNumber(db: any, churchId: string, normalisedPhone: string): Promise<boolean> {
    try {
        const [numSnap, churchSnap] = await Promise.all([
            db.collection('smsNumbers')
                .where('churchId', '==', churchId)
                .where('phoneNumber', '==', normalisedPhone)
                .limit(1)
                .get(),
            db.collection('churches').doc(churchId).get(),
        ]);
        if (numSnap && !numSnap.empty) return true;
        const legacyPhone = churchSnap?.exists ? churchSnap.data()?.smsSettings?.smsPhoneNumber : null;
        if (legacyPhone && normalisePhoneE164(legacyPhone) === normalisedPhone) return true;
    } catch {
        // Non-fatal
    }
    return false;
}

async function loadCallerContext(db: any, req: any): Promise<{ uid: string; userData: any; displayName: string }> {
    const uid = String(req.authUser?.uid || '');
    const userSnap = uid ? await db.collection('users').doc(uid).get() : null;
    const userData = userSnap?.exists ? userSnap.data() : null;
    const displayName = String(
        userData?.name || req.authUser?.name || userData?.email || req.authUser?.email || 'Staff'
    ).trim();
    return { uid, userData, displayName };
}

// ─── Express Handlers ─────────────────────────────────────────────────────────

/**
 * POST /api/messaging/delete-conversation
 * Body: { churchId, conversationId }
 * Permanently deletes a message thread and all its subcollections (`messages`, `aiSuggestions`).
 */
export const handleDeleteConversation = async (req: any, res: any) => {
    const { churchId, conversationId } = req.body || {};
    if (!churchId || !conversationId) {
        return res.status(400).json({ error: 'Missing churchId or conversationId' });
    }

    const db = getDb();
    const log = createServerLogger(db);

    try {
        const { uid, userData, displayName } = await loadCallerContext(db, req);
        if (!hasMessagingRole(userData)) {
            return res.status(403).json({ error: 'Forbidden: Messaging permission required' });
        }

        const convId = String(conversationId).trim();
        const convSnap = await db.collection('smsConversations').doc(convId).get();
        if (!convSnap.exists) {
            return res.json({ success: true, conversationId: convId, alreadyDeleted: true, deletedMessages: 0, deletedSuggestions: 0 });
        }

        const convData = convSnap.data() || {};
        if (convData.churchId !== churchId) {
            return res.status(403).json({ error: 'Forbidden: Conversation does not belong to this church' });
        }

        // Enforce per-number inbox permissions for non-admin staff
        const convNumberId = convData.smsNumberId || convData.twilioNumberId || convData.inboxId || null;
        if (convNumberId && !isChurchOrSystemAdmin(userData)) {
            const numSnap = await db.collection('smsNumbers').doc(String(convNumberId)).get();
            if (numSnap.exists && !canUserAccessNumberInbox(uid, userData, numSnap.data())) {
                return res.status(403).json({ error: 'Forbidden: You do not have inbox access for this phone number' });
            }
        }

        const { deletedMessages, deletedSuggestions } = await deleteConversationRecursive(db, convId);

        log.info(
            `[Moderation] Deleted conversation ${convId} (${convData.phoneNumber || 'unknown'}, ${deletedMessages} msgs) by ${displayName}`,
            'system',
            { churchId, conversationId: convId, phoneNumber: convData.phoneNumber || null, deletedMessages, deletedSuggestions, deletedBy: uid },
            churchId
        );

        return res.json({
            success: true,
            conversationId: convId,
            deletedMessages,
            deletedSuggestions,
        });
    } catch (err: any) {
        log.error(`[Moderation] delete-conversation failed: ${err?.message || err}`, 'system', { churchId, conversationId }, churchId);
        return res.status(500).json({ error: err?.message || 'Failed to delete conversation' });
    }
};

/**
 * POST /api/messaging/block-number
 * Body: { churchId, phoneNumber, reason?, personName?, deleteConversationId?, deleteAllThreadsForNumber? }
 * Adds a phone number to the church's blocklist, marks matching conversations as blocked,
 * and optionally deletes the spam conversation thread(s).
 */
export const handleBlockNumber = async (req: any, res: any) => {
    const {
        churchId,
        phoneNumber,
        reason,
        personName,
        deleteConversationId,
        deleteAllThreadsForNumber = false,
    } = req.body || {};

    if (!churchId || !phoneNumber) {
        return res.status(400).json({ error: 'Missing churchId or phoneNumber' });
    }

    const normalisedPhone = normalisePhoneE164(String(phoneNumber));
    const docId = blockedNumberDocId(String(churchId), normalisedPhone);
    if (!docId) {
        return res.status(400).json({ error: 'Please enter a valid phone number (at least 5 digits).' });
    }

    const db = getDb();
    const log = createServerLogger(db);

    try {
        const { uid, userData, displayName } = await loadCallerContext(db, req);
        if (!hasMessagingRole(userData)) {
            return res.status(403).json({ error: 'Forbidden: Messaging permission required' });
        }

        if (await isOwnChurchNumber(db, String(churchId), normalisedPhone)) {
            return res.status(400).json({ error: 'You cannot block one of your own church phone numbers.' });
        }

        const blockRef = db.collection('smsBlockedNumbers').doc(docId);
        const existingBlockSnap = await blockRef.get();
        const existingBlock = existingBlockSnap.exists ? existingBlockSnap.data() || {} : null;

        const now = Date.now();
        const cleanReason = typeof reason === 'string' && reason.trim()
            ? reason.trim().slice(0, 200)
            : (existingBlock?.reason ?? null);
        const cleanPersonName = typeof personName === 'string' && personName.trim()
            ? personName.trim().slice(0, 120)
            : (existingBlock?.personName ?? null);

        const blockedRecord = {
            id: docId,
            churchId: String(churchId),
            phoneNumber: normalisedPhone,
            personName: cleanPersonName,
            reason: cleanReason,
            blockedAt: existingBlock?.blockedAt || now,
            blockedBy: existingBlock?.blockedBy || uid || null,
            blockedByName: existingBlock?.blockedByName || displayName,
            blockedCount: typeof existingBlock?.blockedCount === 'number' ? existingBlock.blockedCount : 0,
            lastBlockedAt: existingBlock?.lastBlockedAt ?? null,
        };

        await blockRef.set(blockedRecord, { merge: true });

        const deletedConversationIds: string[] = [];
        const deletedSet = new Set<string>();

        // Delete explicitly requested conversation thread if provided
        if (deleteConversationId) {
            const targetId = String(deleteConversationId).trim();
            const targetSnap = await db.collection('smsConversations').doc(targetId).get();
            if (targetSnap.exists && targetSnap.data()?.churchId === churchId) {
                const convData = targetSnap.data() || {};
                const convNumberId = convData.smsNumberId || convData.twilioNumberId || convData.inboxId || null;
                let allowed = true;
                if (convNumberId && !isChurchOrSystemAdmin(userData)) {
                    const numSnap = await db.collection('smsNumbers').doc(String(convNumberId)).get();
                    if (numSnap.exists && !canUserAccessNumberInbox(uid, userData, numSnap.data())) {
                        allowed = false;
                    }
                }
                if (allowed) {
                    await deleteConversationRecursive(db, targetId);
                    deletedConversationIds.push(targetId);
                    deletedSet.add(targetId);
                }
            }
        }

        // Sync or delete remaining conversations for this phone number in this church
        const matchingConvs = await findChurchConversationsForPhone(db, String(churchId), normalisedPhone);
        for (const conv of matchingConvs) {
            if (deletedSet.has(conv.id)) continue;
            if (deleteAllThreadsForNumber) {
                const convNumberId = conv.data?.smsNumberId || conv.data?.twilioNumberId || conv.data?.inboxId || null;
                let allowed = true;
                if (convNumberId && !isChurchOrSystemAdmin(userData)) {
                    const numSnap = await db.collection('smsNumbers').doc(String(convNumberId)).get();
                    if (numSnap.exists && !canUserAccessNumberInbox(uid, userData, numSnap.data())) {
                        allowed = false;
                    }
                }
                if (allowed) {
                    await deleteConversationRecursive(db, conv.id);
                    deletedConversationIds.push(conv.id);
                    deletedSet.add(conv.id);
                    continue;
                }
            }
            await conv.ref.update({ isBlocked: true }).catch(() => {});
        }

        log.info(
            `[Moderation] Blocked number ${normalisedPhone} for church ${churchId} by ${displayName}` +
            (deletedConversationIds.length > 0 ? ` (deleted ${deletedConversationIds.length} thread(s))` : ''),
            'system',
            { churchId, phoneNumber: normalisedPhone, reason: cleanReason, deletedConversationIds, blockedBy: uid },
            churchId
        );

        return res.json({
            success: true,
            blocked: blockedRecord,
            deletedConversationIds,
        });
    } catch (err: any) {
        log.error(`[Moderation] block-number failed: ${err?.message || err}`, 'system', { churchId, phoneNumber }, churchId);
        return res.status(500).json({ error: err?.message || 'Failed to block number' });
    }
};

/**
 * POST /api/messaging/unblock-number
 * Body: { churchId, phoneNumber }
 * Removes a phone number from the church's blocklist and clears isBlocked on matching threads.
 */
export const handleUnblockNumber = async (req: any, res: any) => {
    const { churchId, phoneNumber } = req.body || {};
    if (!churchId || !phoneNumber) {
        return res.status(400).json({ error: 'Missing churchId or phoneNumber' });
    }

    const normalisedPhone = normalisePhoneE164(String(phoneNumber));
    const docId = blockedNumberDocId(String(churchId), normalisedPhone);
    if (!docId) {
        return res.status(400).json({ error: 'Invalid phone number' });
    }

    const db = getDb();
    const log = createServerLogger(db);

    try {
        const { uid, userData, displayName } = await loadCallerContext(db, req);
        if (!hasMessagingRole(userData)) {
            return res.status(403).json({ error: 'Forbidden: Messaging permission required' });
        }

        await db.collection('smsBlockedNumbers').doc(docId).delete().catch(() => {});

        const matchingConvs = await findChurchConversationsForPhone(db, String(churchId), normalisedPhone);
        await Promise.all(
            matchingConvs.map((conv) => conv.ref.update({ isBlocked: false }).catch(() => {}))
        );

        log.info(
            `[Moderation] Unblocked number ${normalisedPhone} for church ${churchId} by ${displayName}`,
            'system',
            { churchId, phoneNumber: normalisedPhone, unblockedBy: uid },
            churchId
        );

        return res.json({
            success: true,
            phoneNumber: normalisedPhone,
        });
    } catch (err: any) {
        log.error(`[Moderation] unblock-number failed: ${err?.message || err}`, 'system', { churchId, phoneNumber }, churchId);
        return res.status(500).json({ error: err?.message || 'Failed to unblock number' });
    }
};

/**
 * GET /api/messaging/blocked-numbers?churchId=...
 * Returns all blocked numbers for the church sorted newest-first.
 */
export const handleListBlockedNumbers = async (req: any, res: any) => {
    const churchId = String(req.query?.churchId || req.body?.churchId || '').trim();
    if (!churchId) {
        return res.status(400).json({ error: 'Missing churchId' });
    }

    const db = getDb();
    try {
        const { userData } = await loadCallerContext(db, req);
        if (!hasMessagingRole(userData)) {
            return res.status(403).json({ error: 'Forbidden: Messaging permission required' });
        }

        const snap = await db.collection('smsBlockedNumbers')
            .where('churchId', '==', churchId)
            .get();

        const blockedNumbers = snap.docs
            .map((d: any) => ({ id: d.id, ...d.data() }))
            .sort((a: any, b: any) => (b.blockedAt || 0) - (a.blockedAt || 0));

        return res.json({ success: true, blockedNumbers });
    } catch (err: any) {
        console.error('[Moderation] list blocked numbers failed:', err?.message || err);
        return res.status(500).json({ error: err?.message || 'Failed to load blocked numbers' });
    }
};
