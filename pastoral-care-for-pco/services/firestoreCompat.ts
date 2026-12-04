/**
 * firestoreCompat.ts
 *
 * Drop-in wrapper over the modular Firebase Web SDK (`firebase/firestore`) that
 * transparently routes calls to the Firebase Admin SDK when running on the
 * Node.js backend (`typeof window === 'undefined'` and `globalThis.__getAdminFirestoreDb`
 * has been registered by `server.ts`).
 *
 * Why this exists:
 *   Shared services like `services/firestoreService.ts`, `services/activePeopleService.ts`,
 *   and `services/pcoWebhookService.ts` are imported both by the React frontend AND by
 *   server-side jobs (`syncScheduler.ts`, `emailScheduler.ts`, `POST /pco/sync`).
 *   On the server there is no signed-in Firebase Auth user, so the Web Client SDK is
 *   rejected by Firestore Security Rules (`PERMISSION_DENIED`). Routing server-side
 *   calls through the Admin SDK bypasses client rules safely while keeping browser
 *   behavior 100% identical.
 *
 * Note: This file intentionally does NOT import `firebase-admin` so it remains
 * completely safe for Vite browser bundles.
 */

import {
  collection as clientCollection,
  query as clientQuery,
  where as clientWhere,
  getDocs as clientGetDocs,
  getDoc as clientGetDoc,
  doc as clientDoc,
  setDoc as clientSetDoc,
  updateDoc as clientUpdateDoc,
  deleteDoc as clientDeleteDoc,
  addDoc as clientAddDoc,
  limit as clientLimit,
  writeBatch as clientWriteBatch,
  orderBy as clientOrderBy,
  deleteField as clientDeleteField,
  onSnapshot as clientOnSnapshot,
  runTransaction as clientRunTransaction,
  type Unsubscribe,
} from 'firebase/firestore';

export type { Unsubscribe };

type AdminConstraint =
  | { __adminConstraint: 'where'; field: any; op: any; value: any }
  | { __adminConstraint: 'orderBy'; field: any; direction?: any }
  | { __adminConstraint: 'limit'; count: number };

function getAdminDb(): any | null {
  if (typeof window !== 'undefined') return null;
  const getter = (globalThis as any).__getAdminFirestoreDb;
  if (typeof getter === 'function') {
    return getter();
  }
  return (globalThis as any).__adminFirestoreDb || null;
}

/**
 * Wraps an Admin SDK DocumentSnapshot so `.exists()` works as a method
 * (matching the Firebase Web v10 SDK API, whereas Admin SDK exposes `.exists` as a boolean).
 */
function wrapAdminDocSnap(snap: any): any {
  if (!snap) return snap;
  return {
    id: snap.id,
    ref: snap.ref,
    metadata: snap.metadata,
    exists: () => Boolean(snap.exists),
    data: () => snap.data(),
    get: (fieldPath: any) => snap.get(fieldPath),
  };
}

function wrapAdminQuerySnap(snap: any): any {
  if (!snap) return snap;
  const wrappedDocs = snap.docs.map((d: any) => wrapAdminDocSnap(d));
  return {
    docs: wrappedDocs,
    empty: snap.empty,
    size: snap.size,
    forEach: (cb: (doc: any) => void) => wrappedDocs.forEach(cb),
  };
}

export const collection = ((dbOrRef: any, path: string, ...pathSegments: string[]) => {
  const adminDb = getAdminDb();
  if (!adminDb) {
    return (clientCollection as any)(dbOrRef, path, ...pathSegments);
  }
  const fullPath = [path, ...pathSegments].filter(Boolean).join('/');
  // If called with an Admin DocumentReference (e.g. collection(docRef, 'messages'))
  if (dbOrRef && typeof dbOrRef.collection === 'function' && typeof dbOrRef.path === 'string') {
    return dbOrRef.collection(fullPath);
  }
  return adminDb.collection(fullPath);
}) as typeof clientCollection;

export const doc = ((dbOrRef: any, path?: string, ...pathSegments: string[]) => {
  const adminDb = getAdminDb();
  if (!adminDb) {
    return (clientDoc as any)(dbOrRef, ...(path !== undefined ? [path, ...pathSegments] : []));
  }
  // Auto-ID form: doc(collectionRef)
  if (path === undefined && dbOrRef && typeof dbOrRef.doc === 'function') {
    return dbOrRef.doc();
  }
  const relPath = [path, ...pathSegments].filter(Boolean).join('/');
  // Called with an Admin CollectionReference or DocumentReference
  if (dbOrRef && typeof dbOrRef.path === 'string') {
    return adminDb.doc(`${dbOrRef.path}/${relPath}`);
  }
  return adminDb.doc(relPath);
}) as typeof clientDoc;

export const where = ((fieldPath: any, opStr: any, value: any) => {
  if (!getAdminDb()) {
    return (clientWhere as any)(fieldPath, opStr, value);
  }
  return { __adminConstraint: 'where', field: fieldPath, op: opStr, value } as AdminConstraint;
}) as typeof clientWhere;

export const orderBy = ((fieldPath: any, directionStr?: any) => {
  if (!getAdminDb()) {
    return (clientOrderBy as any)(fieldPath, directionStr);
  }
  return { __adminConstraint: 'orderBy', field: fieldPath, direction: directionStr } as AdminConstraint;
}) as typeof clientOrderBy;

export const limit = ((limitCount: number) => {
  if (!getAdminDb()) {
    return clientLimit(limitCount);
  }
  return { __adminConstraint: 'limit', count: limitCount } as AdminConstraint;
}) as typeof clientLimit;

export const query = ((baseQuery: any, ...constraints: any[]) => {
  if (!getAdminDb()) {
    return (clientQuery as any)(baseQuery, ...constraints);
  }
  let q = baseQuery;
  for (const c of constraints) {
    if (!c || !c.__adminConstraint) continue;
    if (c.__adminConstraint === 'where') {
      q = q.where(c.field, c.op, c.value);
    } else if (c.__adminConstraint === 'orderBy') {
      q = c.direction ? q.orderBy(c.field, c.direction) : q.orderBy(c.field);
    } else if (c.__adminConstraint === 'limit') {
      q = q.limit(c.count);
    }
  }
  return q;
}) as typeof clientQuery;

export const getDocs = (async (q: any) => {
  if (!getAdminDb()) {
    return clientGetDocs(q);
  }
  const snap = await q.get();
  return wrapAdminQuerySnap(snap);
}) as typeof clientGetDocs;

export const getDoc = (async (ref: any) => {
  if (!getAdminDb()) {
    return clientGetDoc(ref);
  }
  const snap = await ref.get();
  return wrapAdminDocSnap(snap);
}) as typeof clientGetDoc;

export const setDoc = (async (ref: any, data: any, options?: any) => {
  if (!getAdminDb()) {
    return options !== undefined ? clientSetDoc(ref, data, options) : clientSetDoc(ref, data);
  }
  return options !== undefined ? ref.set(data, options) : ref.set(data);
}) as typeof clientSetDoc;

export const updateDoc = (async (ref: any, data: any, ...rest: any[]) => {
  if (!getAdminDb()) {
    return (clientUpdateDoc as any)(ref, data, ...rest);
  }
  return ref.update(data, ...rest);
}) as typeof clientUpdateDoc;

export const deleteDoc = (async (ref: any) => {
  if (!getAdminDb()) {
    return clientDeleteDoc(ref);
  }
  return ref.delete();
}) as typeof clientDeleteDoc;

export const addDoc = (async (colRef: any, data: any) => {
  if (!getAdminDb()) {
    return clientAddDoc(colRef, data);
  }
  return colRef.add(data);
}) as typeof clientAddDoc;

export const writeBatch = ((db: any) => {
  const adminDb = getAdminDb();
  if (!adminDb) {
    return clientWriteBatch(db);
  }
  return adminDb.batch();
}) as typeof clientWriteBatch;

export const deleteField = (() => {
  if (!getAdminDb()) {
    return clientDeleteField();
  }
  const FieldValue = (globalThis as any).__adminFieldValue;
  if (FieldValue && typeof FieldValue.delete === 'function') {
    return FieldValue.delete();
  }
  return clientDeleteField();
}) as typeof clientDeleteField;

export const runTransaction = (async (db: any, updateFunction: (tx: any) => Promise<any>) => {
  const adminDb = getAdminDb();
  if (!adminDb) {
    return clientRunTransaction(db, updateFunction);
  }
  return adminDb.runTransaction(async (adminTx: any) => {
    const compatTx = {
      get: async (ref: any) => wrapAdminDocSnap(await adminTx.get(ref)),
      set: (ref: any, data: any, options?: any) =>
        options !== undefined ? adminTx.set(ref, data, options) : adminTx.set(ref, data),
      update: (ref: any, data: any, ...rest: any[]) => adminTx.update(ref, data, ...rest),
      delete: (ref: any) => adminTx.delete(ref),
    };
    return updateFunction(compatTx);
  });
}) as typeof clientRunTransaction;

export const onSnapshot = clientOnSnapshot;
