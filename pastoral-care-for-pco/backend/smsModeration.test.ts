import assert from 'node:assert/strict';
import {
    normalisePhoneE164,
    blockedNumberDocId,
    isNumberBlocked,
    hasMessagingRole,
    canUserAccessNumberInbox,
    deleteConversationRecursive,
} from './smsModeration';

// 1. Phone normalisation
assert.equal(normalisePhoneE164('(555) 123-4567'), '+15551234567');
assert.equal(normalisePhoneE164('1-555-123-4567'), '+15551234567');
assert.equal(normalisePhoneE164('+15551234567'), '+15551234567');
assert.equal(normalisePhoneE164('72345'), '+72345');
assert.equal(normalisePhoneE164('+44 7911 123456'), '+447911123456');
assert.equal(normalisePhoneE164('   '), '');

// 2. Deterministic block doc IDs
assert.equal(blockedNumberDocId('church_1', '(555) 123-4567'), 'church_1_15551234567');
assert.equal(blockedNumberDocId('church_1', '+15551234567'), 'church_1_15551234567');
assert.equal(blockedNumberDocId('church_1', '72345'), 'church_1_72345');
assert.equal(blockedNumberDocId('church_1', '1234'), null, 'Numbers shorter than 5 digits should be rejected');
assert.equal(blockedNumberDocId('', '5551234567'), null, 'Missing churchId should be rejected');

// 3. Role & per-number inbox access checks
assert.equal(hasMessagingRole({ roles: ['Church Admin'] }), true);
assert.equal(hasMessagingRole({ roles: ['System Administration'] }), true);
assert.equal(hasMessagingRole({ roles: ['Messaging'] }), true);
assert.equal(hasMessagingRole({ roles: ['Pastor'] }), false);
assert.equal(hasMessagingRole(null), false);

assert.equal(
    canUserAccessNumberInbox('u1', { roles: ['Messaging'] }, { allowedUserIds: [], permissions: { inboxUserIds: [] } }),
    true
);
assert.equal(
    canUserAccessNumberInbox('u1', { roles: ['Messaging'] }, { allowedUserIds: ['u2'] }),
    false
);
assert.equal(
    canUserAccessNumberInbox('u1', { roles: ['Messaging'] }, { allowedUserIds: ['u1'], permissions: { inboxUserIds: ['u2'] } }),
    false
);
assert.equal(
    canUserAccessNumberInbox('admin1', { roles: ['Church Admin'] }, { allowedUserIds: ['u2'], permissions: { inboxUserIds: ['u2'] } }),
    true,
    'Church Admin always has inbox access'
);

// 4. In-memory Firestore mock for isNumberBlocked and deleteConversationRecursive
class MockFirestore {
    docs = new Map<string, any>();

    collection(path: string) {
        return new MockCollection(this, path);
    }

    batch() {
        const ops: (() => void)[] = [];
        return {
            delete: (ref: MockDocRef) => {
                ops.push(() => this.docs.delete(ref.path));
            },
            commit: async () => {
                ops.forEach((fn) => fn());
            },
        };
    }
}

class MockCollection {
    constructor(private db: MockFirestore, private path: string) {}
    doc(id: string) {
        return new MockDocRef(this.db, `${this.path}/${id}`, id);
    }
    limit(n: number) {
        return {
            get: async () => {
                const prefix = `${this.path}/`;
                const matched: { id: string; ref: MockDocRef; data: () => any }[] = [];
                for (const [k, v] of this.db.docs.entries()) {
                    if (k.startsWith(prefix) && !k.slice(prefix.length).includes('/')) {
                        const id = k.slice(prefix.length);
                        matched.push({ id, ref: new MockDocRef(this.db, k, id), data: () => v });
                        if (matched.length >= n) break;
                    }
                }
                return { empty: matched.length === 0, docs: matched };
            },
        };
    }
}

class MockDocRef {
    constructor(private db: MockFirestore, public path: string, public id: string) {}
    collection(sub: string) {
        return new MockCollection(this.db, `${this.path}/${sub}`);
    }
    async get() {
        const exists = this.db.docs.has(this.path);
        return { exists, id: this.id, ref: this, data: () => this.db.docs.get(this.path) };
    }
    async set(data: any) {
        this.db.docs.set(this.path, data);
    }
    async delete() {
        this.db.docs.delete(this.path);
    }
}

async function runAsyncTests() {
    const db = new MockFirestore();

    // isNumberBlocked returns false before blocking, true after blocking (regardless of phone format)
    assert.equal(await isNumberBlocked(db, 'c1', '+15559876543'), false);
    await db.collection('smsBlockedNumbers').doc('c1_15559876543').set({
        id: 'c1_15559876543',
        churchId: 'c1',
        phoneNumber: '+15559876543',
        blockedAt: Date.now(),
    });
    assert.equal(await isNumberBlocked(db, 'c1', '(555) 987-6543'), true);
    assert.equal(await isNumberBlocked(db, 'c1', '+15559876543'), true);
    assert.equal(await isNumberBlocked(db, 'c2', '+15559876543'), false, 'Blocklist is isolated per church');

    // deleteConversationRecursive removes >400 messages, aiSuggestions, registration progress, and parent doc
    const convId = 'c1_num1_15559876543';
    await db.collection('smsConversations').doc(convId).set({ id: convId, churchId: 'c1', phoneNumber: '+15559876543' });
    for (let i = 0; i < 450; i++) {
        await db.collection('smsConversations').doc(convId).collection('messages').doc(`m_${i}`).set({ body: `spam ${i}` });
    }
    await db.collection('smsConversations').doc(convId).collection('aiSuggestions').doc('s_1').set({ suggestedBody: 'hi' });
    await db.collection('smsRegistrationProgress').doc(convId).set({ status: 'in_progress' });
    // Unrelated conversation must remain untouched
    await db.collection('smsConversations').doc('c1_num1_15550001111').set({ id: 'c1_num1_15550001111', churchId: 'c1' });
    await db.collection('smsConversations').doc('c1_num1_15550001111').collection('messages').doc('keep_1').set({ body: 'hello' });

    const res = await deleteConversationRecursive(db, convId);
    assert.equal(res.deletedMessages, 450);
    assert.equal(res.deletedSuggestions, 1);
    assert.equal(db.docs.has(`smsConversations/${convId}`), false);
    assert.equal(db.docs.has(`smsRegistrationProgress/${convId}`), false);
    assert.equal(db.docs.has('smsConversations/c1_num1_15550001111'), true);
    assert.equal(db.docs.has('smsConversations/c1_num1_15550001111/messages/keep_1'), true);

    console.log('All smsModeration tests passed!');
}

runAsyncTests().catch((err) => {
    console.error(err);
    process.exit(1);
});
