import { auth } from './firebase';

export const DEFAULT_API_BASE = 'https://pastoralcare.barnabassoftware.com';

/**
 * Returns a Headers object with the current Firebase user's ID token attached
 * as an `Authorization: Bearer <token>` header when signed in.
 */
export async function buildAuthHeaders(extra?: HeadersInit): Promise<Headers> {
    const headers = new Headers(extra);
    if (!headers.has('Authorization')) {
        const token = await auth.currentUser?.getIdToken().catch(() => null);
        if (token) {
            headers.set('Authorization', `Bearer ${token}`);
        }
    }
    return headers;
}

/**
 * Drop-in wrapper around `fetch` that automatically attaches the Firebase
 * Bearer token when the user is signed in.
 */
export async function apiFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
    const headers = await buildAuthHeaders(init.headers);
    return fetch(input, { ...init, headers });
}
