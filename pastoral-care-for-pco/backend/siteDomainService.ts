/**
 * Cloudflare for SaaS (Custom Hostnames) + Subdomain + Edge Cache Purge service.
 *
 * Environment variables (optional in dev; required for automated SSL in production):
 * - CLOUDFLARE_API_TOKEN      : API token with Zone -> SSL and Certificates:Edit + Cache Purge
 * - CLOUDFLARE_ZONE_ID        : Cloudflare Zone ID for your SaaS fallback domain (e.g. barnabassites.com)
 * - SITE_CNAME_TARGET         : Fallback origin CNAME target shown to churches (default: sites.barnabassites.com)
 * - SITE_SUBDOMAIN_BASE       : Base domain for instant tenant subdomains (default: barnabassites.com)
 */
import { getDb } from './firebase';
import { isValidCustomHostname, isValidSubdomain, normalizeSubdomain } from '../shared/siteValidation';
import type { DomainVerificationStatus, SiteDomainEntry } from '../types/siteBuilder';

export const SITE_SUBDOMAIN_BASE = (process.env.SITE_SUBDOMAIN_BASE || 'barnabassites.com').toLowerCase();
export const SITE_CNAME_TARGET = (process.env.SITE_CNAME_TARGET || `sites.${SITE_SUBDOMAIN_BASE}`).toLowerCase();

function getCloudflareCreds(): { token: string; zoneId: string } | null {
  const token = process.env.CLOUDFLARE_API_TOKEN?.trim();
  const zoneId = process.env.CLOUDFLARE_ZONE_ID?.trim();
  if (!token || !zoneId) return null;
  return { token, zoneId };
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

  if (hostname.endsWith(`.${SITE_SUBDOMAIN_BASE}`) || hostname === SITE_SUBDOMAIN_BASE) {
    throw new Error(`Use the Subdomain setting instead of adding a ${SITE_SUBDOMAIN_BASE} custom domain.`);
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
    cnameTarget: SITE_CNAME_TARGET,
    lastCheckedAt: now,
  };

  const cf = getCloudflareCreds();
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
    entry = {
      ...entry,
      cfHostnameId: result.id,
      status: mapped.status,
      sslStatus: mapped.sslStatus,
      txtVerificationName: result.ownership_verification?.name,
      txtVerificationValue: result.ownership_verification?.value,
      errorMessage: mapped.errorMessage,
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
  const nextDomains = [
    ...currentDomains.filter(d => d.hostname !== hostname),
    { ...entry, isPrimary: currentDomains.length === 0 },
  ];
  await siteRef.set({ domains: nextDomains, updatedAt: now }, { merge: true });

  return entry;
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

  const cf = getCloudflareCreds();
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
      updated = {
        ...updated,
        status: mapped.status,
        sslStatus: mapped.sslStatus,
        txtVerificationName: json.result.ownership_verification?.name || updated.txtVerificationName,
        txtVerificationValue: json.result.ownership_verification?.value || updated.txtVerificationValue,
        errorMessage: mapped.errorMessage,
        ...(mapped.status === 'active' && !updated.verifiedAt ? { verifiedAt: now } : {}),
      };
    }
  } else {
    // Fallback DNS CNAME check via Node dns.promises when Cloudflare creds aren't set yet
    try {
      const dns = await import('dns/promises');
      const cnames = await dns.resolveCname(hostname).catch(() => [] as string[]);
      const matches = cnames.some(c => c.toLowerCase().replace(/\.$/, '') === SITE_CNAME_TARGET);
      if (matches) {
        updated.status = 'active';
        updated.sslStatus = 'cname_verified';
        updated.verifiedAt = updated.verifiedAt || now;
        updated.errorMessage = undefined;
      } else {
        updated.status = 'pending_dns';
        updated.errorMessage = `CNAME not yet pointing to ${SITE_CNAME_TARGET}. Found: ${cnames.join(', ') || 'none'}`;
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

  const cf = getCloudflareCreds();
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

  const fullHost = `${slug}.${SITE_SUBDOMAIN_BASE}`;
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
      const oldHost = `${oldSlug}.${SITE_SUBDOMAIN_BASE}`;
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
 * Purges Cloudflare edge cache entries tagged with `site-{churchId}` after publishing.
 */
export async function purgeCloudflareSiteCache(churchId: string): Promise<boolean> {
  const cf = getCloudflareCreds();
  if (!cf) return false;
  try {
    const resp = await fetch(
      `https://api.cloudflare.com/client/v4/zones/${cf.zoneId}/purge_cache`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${cf.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ tags: [`site-${churchId}`] }),
      }
    );
    return resp.ok;
  } catch (err: any) {
    console.warn('[SiteDomainService] Cloudflare cache purge failed:', err?.message || err);
    return false;
  }
}
