import { RestClient } from '@signalwire/compatibility-api';
import https from 'https';
import { getDb } from './firebase';

/**
 * Sanitize the SignalWire Space URL to prevent malformed API URLs.
 * Handles common admin input mistakes:
 *   - "https://demo.signalwire.com" → "demo.signalwire.com"
 *   - "demo.signalwire.com/"        → "demo.signalwire.com"
 *   - "  demo.signalwire.com  "      → "demo.signalwire.com"
 *
 * Per SignalWire Core API Base URL spec, the space URL is just the hostname
 * (e.g., "demo.signalwire.com"), and the scheme is added by the caller.
 */
function sanitizeSpaceUrl(raw: string): string {
    return raw
        .trim()
        .replace(/^https?:\/\//i, '')   // Strip scheme if accidentally included
        .replace(/\/+$/, '');            // Strip trailing slashes
}

/**
 * Returns a SignalWire RestClient initialised with credentials stored in
 * Firestore system/settings.  The client exposes the same API surface as the
 * Twilio Node.js SDK — messages.create(), incomingPhoneNumbers.create(),
 * availablePhoneNumbers(), etc. — so all existing call patterns work unchanged.
 */
export async function getSignalWireClient(): Promise<any> {
    if (process.env.MOCK_SMS === 'true') {
        return {
            messages: {
                create: async (params: any) => {
                    console.log('--- [MOCK SMS SENT] ---');
                    console.log('To:', params.to);
                    console.log('From:', params.from);
                    console.log('Body:', params.body);
                    console.log('------------------------');
                    return { sid: 'mock_sid_' + Math.random().toString(36).slice(2, 10), status: 'sent' };
                }
            }
        };
    }

    const snap = await getDb().doc('system/settings').get();
    const data  = snap.data() || {};

    const projectId = (data.signalwireProjectId  || '').trim();
    const apiToken  = (data.signalwireApiToken   || '').trim();
    const spaceUrl  = sanitizeSpaceUrl(data.signalwireSpaceUrl || '');

    if (!projectId || !apiToken || !spaceUrl) {
        throw new Error(
            'SignalWire credentials are not fully configured in System Settings. ' +
            'Please set signalwireProjectId, signalwireApiToken, and signalwireSpaceUrl.'
        );
    }

    return RestClient(projectId, apiToken, { signalwireSpaceUrl: spaceUrl });
}

/**
 * Validates that the configured SignalWire API token has the minimum required
 * permissions. Call on server startup to catch misconfiguration early.
 * Required token scopes: messaging, numbers, management.
 */
export async function validateSignalWireCredentials(): Promise<{ valid: boolean; error?: string }> {
    try {
        if (process.env.MOCK_SMS === 'true') return { valid: true };
        // Minimal read-only call to verify the token works and has number-read scope
        await listIncomingPhoneNumbers({ limit: 1 });
        return { valid: true };
    } catch (e: any) {
        if (e.status === 401 || e.message?.includes('401')) {
            return {
                valid: false,
                error: 'SignalWire API token is invalid or missing required scopes (messaging, numbers, management). '
                     + 'Check API Credentials in the SignalWire Dashboard.',
            };
        }
        return { valid: false, error: e.message };
    }
}

/** Read the webhook base URL (same logic as before, provider-neutral field first). */
export async function getSmsWebhookBaseUrl(): Promise<string | null> {
    try {
        const snap = await getDb().doc('system/settings').get();
        const data  = snap.data() || {};
        const base  = (
            data.smsWebhookBaseUrl  ||   // new field name
            data.twilioWebhookBaseUrl || // legacy fallback during transition
            data.apiBaseUrl             ||
            process.env.SERVER_BASE_URL ||
            ''
        ).replace(/\/$/, '');
        if (!base || !base.startsWith('https://')) return null;
        return base;
    } catch {
        return null;
    }
}

/**
 * Returns the SignalWire Signing Key used to verify inbound webhook signatures.
 * Found in SignalWire Dashboard → API → API Credentials → Signing Key.
 * Store in Firestore system/settings as "signalwireSigningKey".
 * Returns null if not yet configured (signature validation will be skipped with a warning).
 */
export async function getSignalWireSigningKey(): Promise<string | null> {
    try {
        const snap = await getDb().doc('system/settings').get();
        const key  = (snap.data() || {}).signalwireSigningKey || '';
        return key.trim() || null;
    } catch {
        return null;
    }
}

/**
 * Returns the per-church TCR Campaign ID stored in the church's own smsSettings.
 * Falls back to the global system-level signalwireCampaignId for legacy tenants
 * that haven't yet completed per-tenant registration.
 */
export async function getChurchCampaignId(churchId: string): Promise<string | null> {
    try {
        const db = getDb();

        // Prefer per-church campaign ID
        const churchSnap = await db.collection('churches').doc(churchId).get();
        const churchCampaignId = ((churchSnap.data() || {}).smsSettings?.campaignId || '').trim();
        if (churchCampaignId) return churchCampaignId;

        // Legacy fallback: global shared campaign from System Settings
        const sysSnap = await db.doc('system/settings').get();
        const globalCampaignId = ((sysSnap.data() || {}).signalwireCampaignId || '').trim();
        return globalCampaignId || null;
    } catch {
        return null;
    }
}

/**
 * @deprecated Use getChurchCampaignId(churchId) for per-tenant campaigns.
 * Kept for backward compatibility — reads the global shared campaign ID from System Settings.
 */
export async function getSignalWireCampaignId(): Promise<string | null> {
    try {
        const snap = await getDb().doc('system/settings').get();
        const id   = (snap.data() || {}).signalwireCampaignId || '';
        return id.trim() || null;
    } catch {
        return null;
    }
}

// ─── System Settings helpers ─────────────────────────────────────────────────

async function getSystemSettings(): Promise<Record<string, any>> {
    const snap = await getDb().doc('system/settings').get();
    return snap.data() || {};
}

// ─── Generic authenticated HTTPS call to SignalWire REST ─────────────────────

/**
 * Makes an authenticated REST API call to the SignalWire Compatibility REST API.
 * Base URL: https://{spaceUrl}/api/rest/...
 * Auth: HTTP Basic with projectId:apiToken
 */
export async function callSignalWireApi(
    path: string,
    method: 'GET' | 'POST' | 'DELETE' = 'POST',
    body?: Record<string, unknown>
): Promise<any> {
    const data      = await getSystemSettings();
    const projectId = (data.signalwireProjectId || '').trim();
    const apiToken  = (data.signalwireApiToken  || '').trim();
    const spaceUrl  = sanitizeSpaceUrl(data.signalwireSpaceUrl || '');

    if (!projectId || !apiToken || !spaceUrl) {
        throw new Error('SignalWire credentials are not fully configured in System Settings.');
    }

    return _httpsRequest(`https://${spaceUrl}/api/rest${path}`, method, projectId, apiToken, body);
}

/**
 * Makes an authenticated REST API call to the SignalWire Campaign Registry (10DLC) API.
 * Base URL: https://{spaceUrl}/api/relay/rest/registry/beta/...
 * Auth: HTTP Basic with projectId:apiToken
 *
 * @see https://developer.signalwire.com/rest/signalwire-rest/endpoints/campaign-registry/
 */
export async function callRegistryApi(
    path: string,
    method: 'GET' | 'POST' | 'DELETE' = 'POST',
    body?: Record<string, unknown>
): Promise<any> {
    const data      = await getSystemSettings();
    const projectId = (data.signalwireProjectId || '').trim();
    const apiToken  = (data.signalwireApiToken  || '').trim();
    const spaceUrl  = sanitizeSpaceUrl(data.signalwireSpaceUrl || '');

    if (!projectId || !apiToken || !spaceUrl) {
        throw new Error('SignalWire credentials are not fully configured in System Settings.');
    }

    return _httpsRequest(
        `https://${spaceUrl}/api/relay/rest/registry/beta${path}`,
        method,
        projectId,
        apiToken,
        body
    );
}

/**
 * Fetches all pages from a paginated SignalWire REST endpoint.
 * Follows the `links.next` pattern per the Core API paging spec:
 *   { "links": { "self": "...", "next": "...", ... }, "data": [...] }
 *
 * @param path  Initial path (e.g. '/brands')
 * @returns     Flat array of all items across all pages
 */
export async function callRegistryApiPaginated(
    path: string,
): Promise<any[]> {
    const allData: any[] = [];
    let currentPath: string | null = path;

    while (currentPath) {
        const result = await callRegistryApi(currentPath, 'GET');
        if (Array.isArray(result.data)) {
            allData.push(...result.data);
        } else if (result.data) {
            allData.push(result.data);
        }
        // Follow the pagination link if present; stop if there's no next page
        currentPath = result.links?.next || null;
    }

    return allData;
}

/**
 * Downloads a SignalWire MMS media URL with HTTP Basic auth and returns the
 * raw buffer and content-type.  Used to re-host inbound MMS attachments in
 * Firebase Storage so they are accessible without SignalWire credentials.
 *
 * SignalWire's redirect chain for MMS media:
 *   1. Authenticated GET to /api/laml/.../Media/...
 *   2. 302 → https://files.signalwire.com/.../message-media/xxxx.smil
 *   3. The .smil file contains a relative <img src="actualfile.JPG"> reference
 *   4. Actual image at https://files.signalwire.com/.../message-media/actualfile.JPG
 *
 * @param mediaUrl  The raw SignalWire MediaUrl (e.g. https://space.signalwire.com/api/laml/…)
 * @returns  { buffer, contentType } or throws on error
 */
export async function fetchSignalWireMedia(
    mediaUrl: string
): Promise<{ buffer: Buffer; contentType: string }> {
    const data      = await getSystemSettings();
    const projectId = (data.signalwireProjectId || '').trim();
    const apiToken  = (data.signalwireApiToken  || '').trim();

    if (!projectId || !apiToken) {
        throw new Error('SignalWire credentials are not configured — cannot fetch media.');
    }

    const authHeader = 'Basic ' + Buffer.from(`${projectId}:${apiToken}`).toString('base64');

    async function fetchFollowRedirects(currentUrl: string, depth = 0): Promise<{ buffer: Buffer; contentType: string }> {
        if (depth > 5) {
            throw new Error(`Too many redirects fetching SignalWire media (${currentUrl})`);
        }

        const urlObj = new URL(currentUrl);
        // Only send Basic Auth to SignalWire LAML API endpoints (api.signalwire.com or *.signalwire.com/api/laml)
        // NEVER send Authorization header to CDN / S3 pre-signed storage hosts (files.*.signalwire.com, s3.amazonaws.com, etc.)
        const isLamlApi = urlObj.pathname.includes('/api/laml/') || (urlObj.hostname.endsWith('.signalwire.com') && !urlObj.hostname.startsWith('files.'));
        const withAuth = isLamlApi;

        const res = await new Promise<{ statusCode: number; contentType: string; location?: string; buffer: Buffer }>((resolve, reject) => {
            const req = https.request({
                hostname: urlObj.hostname,
                path:     urlObj.pathname + urlObj.search,
                method:   'GET',
                headers:  withAuth ? { Authorization: authHeader } : {},
            }, (res) => {
                const statusCode = res.statusCode || 0;
                const contentType = ((res.headers['content-type'] || 'application/octet-stream').split(';')[0]).trim();
                const location = res.headers.location as string | undefined;

                if (statusCode === 301 || statusCode === 302 || statusCode === 307 || statusCode === 308) {
                    res.resume();
                    const nextUrl = location
                        ? (location.startsWith('http') ? location : new URL(location, currentUrl).href)
                        : null;
                    if (!nextUrl) {
                        return reject(new Error(`Redirect HTTP ${statusCode} without location header`));
                    }
                    resolve({ statusCode, contentType, location: nextUrl, buffer: Buffer.alloc(0) });
                    return;
                }

                if (statusCode >= 400) {
                    res.resume();
                    return reject(new Error(`HTTP ${statusCode} fetching ${currentUrl}`));
                }

                const chunks: Buffer[] = [];
                res.on('data', (c: Buffer) => chunks.push(c));
                res.on('end', () => resolve({ statusCode, contentType, buffer: Buffer.concat(chunks) }));
                res.on('error', reject);
            });
            req.on('error', reject);
            req.end();
        });

        if (res.location) {
            return fetchFollowRedirects(res.location, depth + 1);
        }

        // If the fetched file is a SMIL playlist XML, parse out the actual media URL
        if (res.contentType.includes('smil') || currentUrl.endsWith('.smil')) {
            const smilText = res.buffer.toString('utf8');
            const srcMatch = smilText.match(/<img[^>]+src="([^"]+)"/i)
                          || smilText.match(/<video[^>]+src="([^"]+)"/i)
                          || smilText.match(/<audio[^>]+src="([^"]+)"/i)
                          || smilText.match(/<ref[^>]+src="([^"]+)"/i);
            if (!srcMatch) {
                throw new Error(`Could not parse media URL from SMIL: ${smilText.slice(0, 200)}`);
            }
            const actualUrl = srcMatch[1].startsWith('http')
                ? srcMatch[1]
                : new URL(srcMatch[1], currentUrl).href;

            return fetchFollowRedirects(actualUrl, depth + 1);
        }

        return { buffer: res.buffer, contentType: res.contentType };
    }

    return fetchFollowRedirects(mediaUrl);
}


/** Shared HTTPS request helper with Basic auth. */
function _httpsRequest(
    url: string,
    method: 'GET' | 'POST' | 'DELETE',
    username: string,
    password: string,
    body?: Record<string, unknown>
): Promise<any> {
    const authHeader = 'Basic ' + Buffer.from(`${username}:${password}`).toString('base64');
    const payload    = body ? JSON.stringify(body) : undefined;

    return new Promise((resolve, reject) => {
        const urlObj  = new URL(url);
        const options = {
            hostname: urlObj.hostname,
            path:     urlObj.pathname + urlObj.search,
            method,
            headers: {
                'Authorization': authHeader,
                'Content-Type':  'application/json',
                'Accept':        'application/json',
                ...(payload ? { 'Content-Length': Buffer.byteLength(payload).toString() } : {}),
            },
        };

        const req = https.request(options, (res) => {
            let raw = '';
            res.on('data', (chunk) => { raw += chunk; });
            res.on('end', () => {
                if (!raw.trim() && (res.statusCode || 0) < 400) {
                    resolve({});
                    return;
                }
                try {
                    const parsed = JSON.parse(raw);
                    if ((res.statusCode || 0) >= 400) {
                        reject(new Error(
                            `SignalWire API ${method} ${urlObj.pathname} returned ${res.statusCode}: ${JSON.stringify(parsed)}`
                        ));
                    } else {
                        resolve(parsed);
                    }
                } catch {
                    reject(new Error(
                        `SignalWire API non-JSON response (${res.statusCode}): ${raw.slice(0, 200)}`
                    ));
                }
            });
        });

        req.on('error', reject);
        if (payload) req.write(payload);
        req.end();
    });
}

// ─── Phone Number Search & Listing (Direct REST, avoids SDK Page deserializer bugs) ──

export interface AvailablePhoneNumberResult {
    phoneNumber:  string;
    friendlyName: string;
    locality:     string;
    region:       string;
    isoCountry:   string;
}

export interface SearchAvailableNumbersOptions {
    areaCode?:   string | number;
    inLocality?: string;
    inRegion?:   string;
    smsEnabled?: boolean;
    limit?:      number;
}

function formatE164Friendly(phoneNumber: string): string {
    const digits = phoneNumber.replace(/\D/g, '');
    if (digits.length === 11 && digits.startsWith('1')) {
        return `(${digits.slice(1, 4)}) ${digits.slice(4, 7)}-${digits.slice(7)}`;
    }
    if (digits.length === 10) {
        return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
    }
    return phoneNumber;
}

async function getSignalWireCredentials(): Promise<{ projectId: string; apiToken: string; spaceUrl: string }> {
    const data      = await getSystemSettings();
    const projectId = (data.signalwireProjectId || '').trim();
    const apiToken  = (data.signalwireApiToken  || '').trim();
    const spaceUrl  = sanitizeSpaceUrl(data.signalwireSpaceUrl || '');

    if (!projectId || !apiToken || !spaceUrl) {
        throw new Error(
            'SignalWire credentials are not fully configured in System Settings. ' +
            'Please set signalwireProjectId, signalwireApiToken, and signalwireSpaceUrl.'
        );
    }
    return { projectId, apiToken, spaceUrl };
}

/**
 * Searches available US local phone numbers via SignalWire's REST API directly,
 * bypassing `@signalwire/compatibility-api`'s `Page.loadPage` deserializer which
 * throws "Page Records cannot be deserialized" when SignalWire returns 0 or >1
 * non-meta top-level keys. Falls back to the native Relay REST search endpoint
 * if the LaML Compatibility endpoint fails.
 */
export async function searchAvailablePhoneNumbers(
    opts: SearchAvailableNumbersOptions
): Promise<AvailablePhoneNumberResult[]> {
    const { projectId, apiToken, spaceUrl } = await getSignalWireCredentials();
    const limit = opts.limit ?? 100;

    // 1. Primary: SignalWire Compatibility API (LaML) directly over HTTPS
    const lamlParams = new URLSearchParams();
    if (opts.areaCode)              lamlParams.set('AreaCode', String(opts.areaCode).trim());
    if (opts.inLocality)            lamlParams.set('InLocality', opts.inLocality.trim());
    if (opts.inRegion)              lamlParams.set('InRegion', opts.inRegion.trim().toUpperCase());
    if (opts.smsEnabled !== false)  lamlParams.set('SmsEnabled', 'true');
    if (limit)                      lamlParams.set('PageSize', String(limit));

    const lamlUrl = `https://${spaceUrl}/api/laml/2010-04-01/Accounts/${encodeURIComponent(projectId)}/AvailablePhoneNumbers/US/Local.json?${lamlParams.toString()}`;

    try {
        const res = await _httpsRequest(lamlUrl, 'GET', projectId, apiToken);
        const rawList: any[] =
            Array.isArray(res?.available_phone_numbers) ? res.available_phone_numbers :
            Array.isArray(res?.data)                    ? res.data :
            Array.isArray(res)                          ? res :
            [];

        return rawList
            .map((n: any): AvailablePhoneNumberResult => {
                const phoneNumber = n.phone_number || n.phoneNumber || n.e164 || '';
                return {
                    phoneNumber,
                    friendlyName: n.friendly_name || n.friendlyName || formatE164Friendly(phoneNumber),
                    locality:     n.locality || n.city || '',
                    region:       n.region || '',
                    isoCountry:   n.iso_country || n.isoCountry || n.country_code || 'US',
                };
            })
            .filter(n => Boolean(n.phoneNumber))
            .slice(0, limit);
    } catch (lamlErr: any) {
        // 2. Fallback: SignalWire Native Relay REST phone number search
        const nativeParams = new URLSearchParams();
        nativeParams.set('number_type', 'local');
        if (opts.areaCode)   nativeParams.set('areacode', String(opts.areaCode).trim());
        if (opts.inLocality) nativeParams.set('city', opts.inLocality.trim());
        if (opts.inRegion)   nativeParams.set('region', opts.inRegion.trim().toUpperCase());
        if (limit)           nativeParams.set('max_results', String(Math.min(limit, 100)));

        const nativeUrl = `https://${spaceUrl}/api/relay/rest/phone_numbers/search?${nativeParams.toString()}`;
        try {
            const res = await _httpsRequest(nativeUrl, 'GET', projectId, apiToken);
            const rawList: any[] = Array.isArray(res?.data) ? res.data : [];

            return rawList
                .filter((n: any) => opts.smsEnabled === false || n.capabilities?.sms !== false)
                .map((n: any): AvailablePhoneNumberResult => {
                    const phoneNumber = n.e164 || n.phone_number || n.number || '';
                    return {
                        phoneNumber,
                        friendlyName: n.friendly_name || formatE164Friendly(phoneNumber),
                        locality:     n.city || n.locality || '',
                        region:       n.region || '',
                        isoCountry:   n.country_code || n.iso_country || 'US',
                    };
                })
                .filter(n => Boolean(n.phoneNumber))
                .slice(0, limit);
        } catch {
            // Re-throw the original LaML error if native fallback also failed
            throw lamlErr;
        }
    }
}

/**
 * Lists incoming phone numbers on the SignalWire project directly via REST,
 * bypassing `@signalwire/compatibility-api`'s `Page.loadPage` deserializer.
 */
export async function listIncomingPhoneNumbers(
    opts: { phoneNumber?: string; limit?: number } = {}
): Promise<Array<{ sid: string; phoneNumber: string; friendlyName: string; raw: any }>> {
    const { projectId, apiToken, spaceUrl } = await getSignalWireCredentials();
    const params = new URLSearchParams();
    if (opts.phoneNumber) params.set('PhoneNumber', opts.phoneNumber);
    if (opts.limit)       params.set('PageSize', String(opts.limit));

    const qs  = params.toString();
    const url = `https://${spaceUrl}/api/laml/2010-04-01/Accounts/${encodeURIComponent(projectId)}/IncomingPhoneNumbers.json${qs ? `?${qs}` : ''}`;
    const res = await _httpsRequest(url, 'GET', projectId, apiToken);

    const rawList: any[] =
        Array.isArray(res?.incoming_phone_numbers) ? res.incoming_phone_numbers :
        Array.isArray(res?.data)                   ? res.data :
        Array.isArray(res)                         ? res :
        [];

    return rawList.map((n: any) => ({
        sid:          n.sid || n.id || '',
        phoneNumber:  n.phone_number || n.phoneNumber || n.number || '',
        friendlyName: n.friendly_name || n.friendlyName || '',
        raw:          n,
    }));
}

// ─── 10DLC Brand Registration ─────────────────────────────────────────────────

export interface BrandRegistrationPayload {
    legalName:       string;   // company_name
    ein:             string;
    legalEntityType: 'PRIVATE_PROFIT' | 'PUBLIC_PROFIT' | 'NON_PROFIT' | 'GOVERNMENT' | 'SOLE_PROPRIETOR';
    contactEmail:    string;
    contactPhone:    string;
    website:         string;
    address:         string;
    city:            string;
    state:           string;
    zip:             string;
}

/**
 * Register a 10DLC Brand for a church tenant via the SignalWire Campaign Registry API.
 * Writes brandId and brandStatus to churches/{churchId}.smsSettings on success.
 *
 * POST /api/relay/rest/registry/beta/brands
 */
export async function registerTenantBrand(
    churchId: string,
    payload: BrandRegistrationPayload
): Promise<{ brandId: string; status: string }> {
    const db = getDb();

    const result = await callRegistryApi('/brands', 'POST', {
        name:                payload.legalName,
        company_name:        payload.legalName,
        contact_email:       payload.contactEmail,
        contact_phone:       payload.contactPhone,
        ein_issuing_country: 'United States',
        legal_entity_type:   payload.legalEntityType,
        ein:                 payload.ein,
        company_address:     `${payload.address}, ${payload.city}, ${payload.state} ${payload.zip}`,
        company_website:     payload.website,
    });

    const brandId = result.id || result.brand_id || '';
    const status  = result.state || result.status || 'pending';

    await db.collection('churches').doc(churchId).update({
        'smsSettings.brandId':              brandId,
        'smsSettings.brandStatus':          status.toLowerCase(),
        'smsSettings.brandLegalName':       payload.legalName,
        'smsSettings.brandEin':             payload.ein,
        'smsSettings.brandLegalEntityType': payload.legalEntityType,
        'smsSettings.brandContactEmail':    payload.contactEmail,
        'smsSettings.brandContactPhone':    payload.contactPhone,
        'smsSettings.brandWebsite':         payload.website,
        'smsSettings.brandAddress':         payload.address,
        'smsSettings.brandCity':            payload.city,
        'smsSettings.brandState':           payload.state,
        'smsSettings.brandZip':             payload.zip,
        'smsSettings.brandSubmittedAt':     Date.now(),
    });

    return { brandId, status };
}

/**
 * Check the current status of a church's 10DLC Brand registration.
 * GET /api/relay/rest/registry/beta/brands/:brandId
 * Updates churches/{churchId}.smsSettings.brandStatus in Firestore.
 */
export async function checkBrandStatus(churchId: string, brandId: string): Promise<{ status: string; raw: any }> {
    const result = await callRegistryApi(`/brands/${brandId}`, 'GET');
    const status = (result.state || result.status || 'pending').toLowerCase();

    await getDb().collection('churches').doc(churchId).update({
        'smsSettings.brandStatus': status,
    });

    return { status, raw: result };
}

// ─── 10DLC Campaign Registration ──────────────────────────────────────────────

export interface CampaignRegistrationPayload {
    brandId:         string;
    name:            string;
    usecase:         string;   // e.g. 'MIXED', 'CUSTOMER_CARE', '2FA'
    subUsecases?:    string[]; // Required if usecase is 'MIXED' or 'LOW_VOLUME'
    description:     string;
    sample1:         string;
    sample2?:        string;
    sample3?:        string;
    sample4?:        string;
    sample5?:        string;
    messageFlow:     string;   // opt-in description
    optOutMessage:   string;
    optInMessage?:   string;
    helpMessage:     string;
    consentFormUrl?: string;
    firstMessageConfirmation?: string;
}

/**
 * Register a 10DLC Campaign for a church tenant.
 * Writes campaignId and campaignStatus to churches/{churchId}.smsSettings on success.
 *
 * POST /api/relay/rest/registry/beta/brands/:brandId/campaigns
 */
export async function registerTenantCampaign(
    churchId: string,
    payload: CampaignRegistrationPayload
): Promise<{ campaignId: string; status: string }> {
    const db = getDb();

    const baseUrl = await getSmsWebhookBaseUrl();
    const webhookUrl = baseUrl ? `${baseUrl}/api/messaging/campaign-status` : undefined;

    const body: Record<string, unknown> = {
        name:              payload.name,
        brand_id:          payload.brandId,
        sms_use_case:      payload.usecase,
        description:       payload.description,
        sample1:           payload.sample1,
        message_flow:      payload.consentFormUrl ? `${payload.messageFlow}\n\nConsent Form Link: ${payload.consentFormUrl}` : payload.messageFlow,
        opt_out_message:   payload.optOutMessage,
        help_message:      payload.helpMessage,
        terms_and_conditions: true,
        number_pooling_required: false,
        direct_lending: false,
        embedded_link: true,
        embedded_phone: true,
        age_gated_content: false,
        lead_generation: false,
    };
    if (payload.optInMessage) body.opt_in_message = payload.optInMessage;
    if (payload.sample2) body.sample2 = payload.sample2;
    if (payload.sample3) body.sample3 = payload.sample3;
    if (payload.sample4) body.sample4 = payload.sample4;
    if (payload.sample5) body.sample5 = payload.sample5;
    if (payload.subUsecases && payload.subUsecases.length > 0) body.sub_use_cases = payload.subUsecases;
    if (webhookUrl) body.webhook_url = webhookUrl;

    const result = await callRegistryApi(`/brands/${payload.brandId}/campaigns`, 'POST', body);

    const campaignId = result.id || result.campaign_id || '';
    const status     = result.state || result.status || 'pending';

    const updateData: Record<string, any> = {
        'smsSettings.campaignId':          campaignId,
        'smsSettings.campaignStatus':       status.toLowerCase(),
        'smsSettings.campaignUsecase':      payload.usecase,
        'smsSettings.campaignSubUsecases':  payload.subUsecases || [],
        'smsSettings.campaignDescription':  payload.description,
        'smsSettings.campaignSample1':     payload.sample1,
        'smsSettings.campaignSample2':     payload.sample2 || null,
        'smsSettings.campaignMessageFlow': payload.messageFlow,
        'smsSettings.campaignSubmittedAt': Date.now(),
    };
    if (payload.firstMessageConfirmation) {
        updateData['smsSettings.firstMessageConfirmation'] = payload.firstMessageConfirmation;
    }

    await db.collection('churches').doc(churchId).update(updateData);

    return { campaignId, status };
}

/**
 * Check the current status of a church's 10DLC Campaign registration.
 * GET /api/relay/rest/registry/beta/campaigns/:campaignId
 * Updates churches/{churchId}.smsSettings.campaignStatus in Firestore.
 */
export async function checkCampaignStatus(churchId: string, campaignId: string): Promise<{ status: string; raw: any }> {
    const result = await callRegistryApi(`/campaigns/${campaignId}`, 'GET');
    const status = (result.state || result.status || 'pending').toLowerCase();

    await getDb().collection('churches').doc(churchId).update({
        'smsSettings.campaignStatus': status,
    });

    return { status, raw: result };
}

/**
 * Assign phone numbers to a church's TCR campaign.
 * POST /api/relay/rest/registry/beta/campaigns/:campaignId/orders
 *
 * @param campaignId  The church's own TCR Campaign UUID
 * @param phoneNumbers  Array of E.164 phone numbers to assign
 */
export async function assignNumbersToCampaign(
    campaignId: string,
    phoneNumbers: string[]
): Promise<{ orderId: string; status: string }> {
    const baseUrl = await getSmsWebhookBaseUrl();
    const webhookUrl = baseUrl ? `${baseUrl}/api/messaging/assignment-status` : undefined;

    const body: Record<string, unknown> = {
        phone_numbers: phoneNumbers,
    };
    if (webhookUrl) body.webhook_url = webhookUrl;

    const result = await callRegistryApi(`/campaigns/${campaignId}/orders`, 'POST', body);

    const orderId = result.id || result.order_id || '';
    const status  = result.state || result.status || 'pending';

    return { orderId, status };
}

/**
 * Check the status of a specific campaign number assignment order.
 * GET /api/relay/rest/registry/beta/campaigns/:campaignId/orders/:orderId
 */
export async function checkAssignmentOrder(campaignId: string, orderId: string): Promise<{ status: string; raw: any }> {
    const result = await callRegistryApi(`/campaigns/${campaignId}/orders/${orderId}`, 'GET');
    const status = (result.state || result.status || 'pending').toLowerCase();
    return { status, raw: result };
}

// ─── Voice / Call Fabric WebRTC Helpers ──────────────────────────────────────

/** Base URL for voice webhooks (shares the same public backend base URL as SMS). */
export async function getVoiceWebhookBaseUrl(): Promise<string | null> {
    return getSmsWebhookBaseUrl();
}

/**
 * Ensures a SignalWire Call Fabric Subscriber exists for a Firebase user and
 * mints a short-lived WebRTC Subscriber Token for `@signalwire/js`.
 */
export async function mintVoiceSubscriberToken(params: {
    userId: string;
    churchId: string;
    displayName?: string;
    email?: string;
}): Promise<{ token: string; spaceUrl: string; reference: string }> {
    const data = await getSystemSettings();
    const projectId = (data.signalwireProjectId || '').trim();
    const apiToken  = (data.signalwireApiToken  || '').trim();
    const spaceUrl  = sanitizeSpaceUrl(data.signalwireSpaceUrl || '');

    if (!projectId || !apiToken || !spaceUrl) {
        throw new Error('SignalWire credentials are not fully configured in System Settings.');
    }

    const reference = `church_${params.churchId}_user_${params.userId}`;
    const tokensUrl = `https://${spaceUrl}/api/fabric/subscribers/tokens`;

    try {
        const tokenRes = await _httpsRequest(tokensUrl, 'POST', projectId, apiToken, { reference });
        if (tokenRes?.token) {
            return { token: tokenRes.token, spaceUrl, reference };
        }
    } catch (err: any) {
        // Subscriber may not exist yet — create it and retry token minting
        if (!String(err?.message || '').includes('404') && !String(err?.message || '').includes('not found')) {
            throw err;
        }
    }

    const subscribersUrl = `https://${spaceUrl}/api/fabric/subscribers`;
    await _httpsRequest(subscribersUrl, 'POST', projectId, apiToken, {
        reference,
        email: params.email || `${params.userId}@pastoralcare.local`,
        first_name: params.displayName || 'Staff',
        last_name: params.churchId
    }).catch(() => {
        // Ignore if already exists due to race
    });

    const tokenRes = await _httpsRequest(tokensUrl, 'POST', projectId, apiToken, { reference });
    if (!tokenRes?.token) {
        throw new Error('SignalWire did not return a subscriber token.');
    }
    return { token: tokenRes.token, spaceUrl, reference };
}


