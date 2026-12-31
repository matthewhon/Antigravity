/**
 * Cloudflare for SaaS (Custom Hostnames) + Subdomain + Edge Cache Purge service.
 *
 * Reads configuration live from Firestore `system/settings` (via System Configuration -> Integrations)
 * with fallback to environment variables:
 * - CLOUDFLARE_API_TOKEN      : API token with Zone -> SSL and Certificates:Edit + Cache Purge + Zone:Read
 * - CLOUDFLARE_ZONE_ID        : Cloudflare Zone ID for your SaaS fallback domain (e.g. barnabassites.com)
 * - SITE_CNAME_TARGET         : Fallback origin CNAME target shown to churches (default: sites.barnabassites.com)
 * - SITE_SUBDOMAIN_BASE       : Base domain for instant tenant subdomains (default: barnabassites.com)
 */
import { getDb } from './firebase';
import {
  DEFAULT_SITE_SUBDOMAIN_BASE,
  getSitePlatformConfig,
} from './sitePlatformConfig';
import { isValidCustomHostname, isValidSubdomain, normalizeSubdomain } from '../shared/siteValidation';
import type { DomainVerificationStatus, SiteDomainEntry } from '../types/siteBuilder';

export const SITE_SUBDOMAIN_BASE = (process.env.SITE_SUBDOMAIN_BASE || DEFAULT_SITE_SUBDOMAIN_BASE).toLowerCase();
export const SITE_CNAME_TARGET = (process.env.SITE_CNAME_TARGET || `sites.${SITE_SUBDOMAIN_BASE}`).toLowerCase();

async function getCloudflareCreds(): Promise<{ token: string; zoneId: string } | null> {
  const cfg = await getSitePlatformConfig();
  if (!cfg.cloudflareApiToken || !cfg.cloudflareZoneId) return null;
  return { token: cfg.cloudflareApiToken, zoneId: cfg.cloudflareZoneId };
}

function mapCloudflareStatus(cfData: any): {
  status: DomainVerificationStatus;
  sslStatus: string;
  errorMessage?: string;
} {
  const hostStatus = String(cfData?.status || '').toLowerCase();
  const sslStatus = String(cfData?.ssl?.status || '').toLowerCase();
  const errors: string[] = [
    ...(Array.isArray(cfData?.verification_errors) ? cfData.verification_errors : []),
    ...(Array.isArray(cfData?.ssl?.validation_errors)
      ? cfData.ssl.validation_errors.map((e: any) => e?.message).filter(Boolean)
      : []),
  ];

  if (hostStatus === 'active' && sslStatus === 'active') {
    return { status: 'active', sslStatus };
  }
  if (errors.length > 0 && (hostStatus === 'moved' || sslStatus === 'validation_timed_out')) {
    return { status: 'error', sslStatus, errorMessage: errors.join('; ') };
  }
  if (hostStatus === 'active' && sslStatus !== 'active') {
    return { status: 'pending_ssl', sslStatus: sslStatus || 'initializing' };
  }
  return { status: 'pending_dns', sslStatus: sslStatus || 'pending_validation' };
}

/**
 * Registers a church's custom domain with Cloudflare for SaaS and writes a pending
 * `site_domains/{hostname}` routing record (with strict tenant ownership guard).
 */
export async function addTenantCustomDomain(
  churchId: string,
  rawHostname: string
): Promise<SiteDomainEntry> {
  const check = isValidCustomHostname(rawHostname);
  if (!check.ok) throw new Error(check.error);
  const hostname = check.hostname;

  const cfg = await getSitePlatformConfig();
  if (hostname.endsWith(`.${cfg.subdomainBase}`) || hostname === cfg.subdomainBase) {
    throw new Error(`Use the Subdomain setting instead of adding a ${cfg.subdomainBase} custom domain.`);
  }

  const db = getDb();
  const domainRef = db.collection('site_domains').doc(hostname);
  const existing = await domainRef.get();
  if (existing.exists && existing.data()?.churchId && existing.data()?.churchId !== churchId) {
    throw new Error(`The domain "${hostname}" is already claimed by another church account.`);
  }

  const now = new Date().toISOString();
  let entry: SiteDomainEntry = {
    hostname,
    isPrimary: false,
    status: 'pending_dns',
    cnameTarget: cfg.cnameTarget,
    lastCheckedAt: now,
  };

  const cf = cfg.cloudflareConfigured
    ? { token: cfg.cloudflareApiToken, zoneId: cfg.cloudflareZoneId }
    : null;
  if (cf) {
    const resp = await fetch(
      `https://api.cloudflare.com/client/v4/zones/${cf.zoneId}/custom_hostnames`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${cf.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          hostname,
          ssl: {
            method: 'http',
            type: 'dv',
            settings: {
              min_tls_version: '1.2',
              http2: 'on',
            },
          },
        }),
      }
    );
    const json: any = await resp.json();
    if (!resp.ok || !json?.success) {
      const msg = json?.errors?.[0]?.message || `Cloudflare API error (${resp.status})`;
      throw new Error(msg);
    }
    const result = json.result;
    const mapped = mapCloudflareStatus(result);
    const sslTxtRecord = Array.isArray(result.ssl?.validation_records)
      ? result.ssl.validation_records.find(
          (r: any) =>
            r?.txt_name &&
            r?.txt_value &&
            (r.txt_name !== result.ownership_verification?.name ||
              r.txt_value !== result.ownership_verification?.value)
        )
      : null;
    entry = {
      ...entry,
      cfHostnameId: result.id,
      status: mapped.status,
      sslStatus: mapped.sslStatus,
      ...(result.ownership_verification?.name
        ? { txtVerificationName: result.ownership_verification.name }
        : {}),
      ...(result.ownership_verification?.value
        ? { txtVerificationValue: result.ownership_verification.value }
        : {}),
      ...(sslTxtRecord
        ? {
            sslValidationName: String(sslTxtRecord.txt_name),
            sslValidationValue: String(sslTxtRecord.txt_value),
          }
        : {}),
      ...(mapped.errorMessage ? { errorMessage: mapped.errorMessage } : {}),
      ...(mapped.status === 'active' ? { verifiedAt: now } : {}),
    };
  } else {
    // Dev / pre-Cloudflare mode: generate deterministic TXT record for manual DNS testing
    entry.txtVerificationName = `_barnabas-verify.${hostname}`;
    entry.txtVerificationValue = `barnabas-site=${churchId}`;
    entry.sslStatus = 'awaiting_cloudflare_config';
  }

  await domainRef.set(
    {
      hostname,
      churchId,
      kind: 'custom',
      status: entry.status,
      cfHostnameId: entry.cfHostnameId || null,
      updatedAt: now,
    },
    { merge: true }
  );

  // Append/update entry on church_sites/{churchId}
  const siteRef = db.collection('church_sites').doc(churchId);
  const siteSnap = await siteRef.get();
  const currentDomains: SiteDomainEntry[] = Array.isArray(siteSnap.data()?.domains)
    ? siteSnap.data()!.domains
    : [];
  const savedEntry: SiteDomainEntry = {
    ...entry,
    isPrimary: currentDomains.length === 0,
  };
  const nextDomains = [
    ...currentDomains.filter(d => d.hostname !== hostname),
    savedEntry,
  ];
  await siteRef.set({ domains: nextDomains, updatedAt: now }, { merge: true });

  return savedEntry;
}

/**
 * Checks Cloudflare Custom Hostname DNS & SSL verification status and updates Firestore.
 */
export async function verifyTenantCustomDomain(
  churchId: string,
  rawHostname: string
): Promise<SiteDomainEntry> {
  const check = isValidCustomHostname(rawHostname);
  if (!check.ok) throw new Error(check.error);
  const hostname = check.hostname;

  const db = getDb();
  const siteRef = db.collection('church_sites').doc(churchId);
  const siteSnap = await siteRef.get();
  const domains: SiteDomainEntry[] = Array.isArray(siteSnap.data()?.domains)
    ? siteSnap.data()!.domains
    : [];

  const target = domains.find(d => d.hostname === hostname);
  if (!target) throw new Error(`Domain "${hostname}" is not configured for this church.`);

  const now = new Date().toISOString();
  let updated: SiteDomainEntry = { ...target, lastCheckedAt: now };

  const cfg = await getSitePlatformConfig();
  const cf = cfg.cloudflareConfigured
    ? { token: cfg.cloudflareApiToken, zoneId: cfg.cloudflareZoneId }
    : null;
  if (cf && target.cfHostnameId) {
    const resp = await fetch(
      `https://api.cloudflare.com/client/v4/zones/${cf.zoneId}/custom_hostnames/${target.cfHostnameId}`,
      {
        method: 'GET',
        headers: { Authorization: `Bearer ${cf.token}` },
      }
    );
    const json: any = await resp.json();
    if (resp.ok && json?.success && json.result) {
      const mapped = mapCloudflareStatus(json.result);
      const nextTxtName = json.result.ownership_verification?.name || updated.txtVerificationName;
      const nextTxtValue = json.result.ownership_verification?.value || updated.txtVerificationValue;
      const sslTxtRecord = Array.isArray(json.result.ssl?.validation_records)
        ? json.result.ssl.validation_records.find(
            (r: any) =>
              r?.txt_name &&
              r?.txt_value &&
              (r.txt_name !== nextTxtName || r.txt_value !== nextTxtValue)
          )
        : null;
      const nextSslName = sslTxtRecord ? String(sslTxtRecord.txt_name) : updated.sslValidationName;
      const nextSslValue = sslTxtRecord ? String(sslTxtRecord.txt_value) : updated.sslValidationValue;
      updated = {
        ...updated,
        status: mapped.status,
        sslStatus: mapped.sslStatus,
        ...(nextTxtName ? { txtVerificationName: nextTxtName } : {}),
        ...(nextTxtValue ? { txtVerificationValue: nextTxtValue } : {}),
        ...(nextSslName ? { sslValidationName: nextSslName } : {}),
        ...(nextSslValue ? { sslValidationValue: nextSslValue } : {}),
        ...(mapped.errorMessage ? { errorMessage: mapped.errorMessage } : { errorMessage: undefined }),
        ...(mapped.status === 'active' && !updated.verifiedAt ? { verifiedAt: now } : {}),
      };
      if (!mapped.errorMessage) {
        delete updated.errorMessage;
      }
    }
  } else {
    // Fallback DNS CNAME check via Node dns.promises when Cloudflare creds aren't set yet
    try {
      const dns = await import('dns/promises');
      const cnames = await dns.resolveCname(hostname).catch(() => [] as string[]);
      const matches = cnames.some(c => c.toLowerCase().replace(/\.$/, '') === cfg.cnameTarget);
      if (matches) {
        updated.status = 'active';
        updated.sslStatus = 'cname_verified';
        updated.verifiedAt = updated.verifiedAt || now;
        updated.errorMessage = undefined;
      } else {
        updated.status = 'pending_dns';
        updated.errorMessage = `CNAME not yet pointing to ${cfg.cnameTarget}. Found: ${cnames.join(', ') || 'none'}`;
      }
    } catch {
      updated.status = 'pending_dns';
    }
  }

  const nextDomains = domains.map(d => (d.hostname === hostname ? updated : d));
  await siteRef.set({ domains: nextDomains, updatedAt: now }, { merge: true });
  await db.collection('site_domains').doc(hostname).set(
    {
      hostname,
      churchId,
      kind: 'custom',
      status: updated.status,
      updatedAt: now,
    },
    { merge: true }
  );

  return updated;
}

export async function removeTenantCustomDomain(churchId: string, rawHostname: string): Promise<void> {
  const check = isValidCustomHostname(rawHostname);
  if (!check.ok) throw new Error(check.error);
  const hostname = check.hostname;

  const db = getDb();
  const siteRef = db.collection('church_sites').doc(churchId);
  const siteSnap = await siteRef.get();
  const domains: SiteDomainEntry[] = Array.isArray(siteSnap.data()?.domains)
    ? siteSnap.data()!.domains
    : [];
  const target = domains.find(d => d.hostname === hostname);

  const cf = await getCloudflareCreds();
  if (cf && target?.cfHostnameId) {
    await fetch(
      `https://api.cloudflare.com/client/v4/zones/${cf.zoneId}/custom_hostnames/${target.cfHostnameId}`,
      {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${cf.token}` },
      }
    ).catch(() => {});
  }

  const domainSnap = await db.collection('site_domains').doc(hostname).get();
  if (domainSnap.exists && domainSnap.data()?.churchId === churchId) {
    await db.collection('site_domains').doc(hostname).delete();
  }

  const nextDomains = domains.filter(d => d.hostname !== hostname);
  await siteRef.set({ domains: nextDomains, updatedAt: new Date().toISOString() }, { merge: true });
}

/**
 * Atomically claims a platform subdomain (`{slug}.barnabassites.com`) in Firestore.
 */
export async function claimTenantSubdomain(churchId: string, rawSlug: string): Promise<string> {
  const slug = normalizeSubdomain(rawSlug);
  const check = isValidSubdomain(slug);
  if (!check.ok) throw new Error(check.error);

  const cfg = await getSitePlatformConfig();
  const fullHost = `${slug}.${cfg.subdomainBase}`;
  const db = getDb();

  await db.runTransaction(async tx => {
    const newDomRef = db.collection('site_domains').doc(fullHost);
    const newDomSnap = await tx.get(newDomRef);
    if (newDomSnap.exists && newDomSnap.data()?.churchId !== churchId) {
      throw new Error(`Subdomain "${slug}" is already taken. Please try another.`);
    }

    const siteRef = db.collection('church_sites').doc(churchId);
    const siteSnap = await tx.get(siteRef);
    const oldSlug = siteSnap.data()?.subdomain;
    if (oldSlug && oldSlug !== slug) {
      const oldHost = `${oldSlug}.${cfg.subdomainBase}`;
      tx.delete(db.collection('site_domains').doc(oldHost));
    }

    const now = new Date().toISOString();
    tx.set(
      newDomRef,
      {
        hostname: fullHost,
        churchId,
        kind: 'subdomain',
        status: 'active',
        updatedAt: now,
      },
      { merge: true }
    );
    tx.set(siteRef, { subdomain: slug, updatedAt: now }, { merge: true });
  });

  return slug;
}

/**
 * Purges Cloudflare edge cache for a church website after publishing or rolling back.
 *
 * Uses explicit URL purging (`files`, supported on ALL Cloudflare plans including Free/Pro/Business)
 * alongside best-effort Enterprise `tags` purging so published updates appear live immediately.
 */
export async function purgeCloudflareSiteCache(
  churchId: string,
  urls: string[] = []
): Promise<boolean> {
  const cf = await getCloudflareCreds();
  if (!cf) return false;

  const cleanUrls = Array.from(
    new Set(
      urls
        .map(u => String(u || '').trim())
        .filter(u => /^https?:\/\//i.test(u))
    )
  );

  let anyPurged = false;
  const endpoint = `https://api.cloudflare.com/client/v4/zones/${cf.zoneId}/purge_cache`;
  const headers = {
    Authorization: `Bearer ${cf.token}`,
    'Content-Type': 'application/json',
  };

  // 1. Explicit URL purge (works on Free, Pro, Business, and Enterprise plans; max 30 files/call)
  for (let i = 0; i < cleanUrls.length; i += 30) {
    const chunk = cleanUrls.slice(i, i + 30);
    try {
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({ files: chunk }),
      });
      if (resp.ok) {
        anyPurged = true;
      } else {
        const errBody = await resp.text().catch(() => '');
        console.warn('[SiteDomainService] Cloudflare URL cache purge returned', resp.status, errBody.slice(0, 200));
      }
    } catch (err: any) {
      console.warn('[SiteDomainService] Cloudflare URL cache purge failed:', err?.message || err);
    }
  }

  // 2. Tag purge (Enterprise plans only — best-effort companion)
  try {
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({ tags: [`site-${churchId}`] }),
    });
    if (resp.ok) anyPurged = true;
  } catch (err: any) {
    console.warn('[SiteDomainService] Cloudflare tag cache purge failed:', err?.message || err);
  }

  return anyPurged;
}

export interface CloudflareTestResult {
  success: boolean;
  message: string;
  zone?: { id: string; name: string; status: string; plan?: string };
  customHostnames?: { accessible: boolean; totalCount?: number; error?: string };
  fallbackOrigin?: { configured: boolean; origin?: string; status?: string; error?: string };
}

/**
 * Verifies Cloudflare API Token, Zone access, Cloudflare for SaaS Custom Hostnames,
 * and Fallback Origin configuration for System Administration diagnostics.
 */
export async function testCloudflareConfig(override?: {
  apiToken?: string;
  zoneId?: string;
}): Promise<CloudflareTestResult> {
  const cfg = await getSitePlatformConfig();
  const token = String(override?.apiToken || '').trim() || cfg.cloudflareApiToken;
  const zoneId = String(override?.zoneId || '').trim() || cfg.cloudflareZoneId;

  if (!token || !zoneId) {
    return {
      success: false,
      message: 'Please provide both a Cloudflare API Token and Zone ID before testing.',
    };
  }

  if (!/^[a-zA-Z0-9_-]{8,64}$/.test(zoneId)) {
    return {
      success: false,
      message: 'Cloudflare Zone ID format looks invalid (expected a 32-character hexadecimal ID).',
    };
  }

  const cfFetch = async (path: string) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      const resp = await fetch(`https://api.cloudflare.com/client/v4/zones/${encodeURIComponent(zoneId)}${path}`, {
        method: 'GET',
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
      });
      const json: any = await resp.json().catch(() => null);
      return { status: resp.status, ok: resp.ok, json };
    } finally {
      clearTimeout(timer);
    }
  };

  try {
    let zone: CloudflareTestResult['zone'] | undefined;
    const zoneRes = await cfFetch('');
    if (zoneRes.status === 401) {
      const errMsg = zoneRes.json?.errors?.[0]?.message || 'Invalid or expired Cloudflare API Token.';
      return { success: false, message: `Authentication failed: ${errMsg}` };
    }
    if (zoneRes.ok && zoneRes.json?.success && zoneRes.json?.result) {
      zone = {
        id: zoneRes.json.result.id,
        name: zoneRes.json.result.name,
        status: zoneRes.json.result.status,
        plan: zoneRes.json.result.plan?.name,
      };
    } else if (zoneRes.status === 404) {
      return {
        success: false,
        message: 'Cloudflare Zone ID not found. Double-check the Zone ID in the Cloudflare Dashboard sidebar.',
      };
    }

    const chRes = await cfFetch('/custom_hostnames?per_page=1');
    if (chRes.status === 401) {
      const errMsg = chRes.json?.errors?.[0]?.message || 'Invalid Cloudflare API Token.';
      return { success: false, message: `Authentication failed: ${errMsg}` };
    }

    const customHostnames: CloudflareTestResult['customHostnames'] =
      chRes.ok && chRes.json?.success
        ? {
            accessible: true,
            totalCount: Number(chRes.json?.result_info?.total_count ?? 0),
          }
        : {
            accessible: false,
            error:
              chRes.json?.errors?.[0]?.message ||
              `HTTP ${chRes.status} — ensure Cloudflare for SaaS is enabled on this zone and token has "Zone → SSL and Certificates: Edit".`,
          };

    let fallbackOrigin: CloudflareTestResult['fallbackOrigin'] = { configured: false };
    if (customHostnames.accessible) {
      const fbRes = await cfFetch('/custom_hostnames/fallback_origin');
      if (fbRes.ok && fbRes.json?.success && fbRes.json?.result?.origin) {
        fallbackOrigin = {
          configured: true,
          origin: fbRes.json.result.origin,
          status: fbRes.json.result.status,
        };
      } else {
        fallbackOrigin = {
          configured: false,
          error:
            fbRes.json?.errors?.[0]?.message ||
            'No Fallback Origin set yet in Cloudflare → SSL/TLS → Custom Hostnames.',
        };
      }
    }

    if (!customHostnames.accessible) {
      return {
        success: false,
        zone,
        customHostnames,
        fallbackOrigin,
        message: zone
          ? `Connected to zone "${zone.name}", but Custom Hostnames failed: ${customHostnames.error}`
          : `Cloudflare Custom Hostnames check failed: ${customHostnames.error}`,
      };
    }

    const zoneLabel = zone ? `"${zone.name}" (${zone.status})` : `zone ${zoneId.slice(0, 8)}…`;
    if (fallbackOrigin.configured) {
      return {
        success: true,
        zone,
        customHostnames,
        fallbackOrigin,
        message: `Connected to Cloudflare ${zoneLabel}. Cloudflare for SaaS is active (${customHostnames.totalCount} custom hostnames) with Fallback Origin "${fallbackOrigin.origin}" (${fallbackOrigin.status}).`,
      };
    }

    return {
      success: true,
      zone,
      customHostnames,
      fallbackOrigin,
      message: `Connected to Cloudflare ${zoneLabel} and Custom Hostnames API is ready, but no Fallback Origin is configured yet. Set your Fallback Origin under SSL/TLS → Custom Hostnames in Cloudflare.`,
    };
  } catch (err: any) {
    return {
      success: false,
      message: `Could not reach Cloudflare API: ${err?.message || 'Network timeout'}`,
    };
  }
}
