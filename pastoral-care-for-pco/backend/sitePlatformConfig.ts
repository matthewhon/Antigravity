/**
 * Shared runtime configuration resolver for the AI Church Website Builder (Website Studio).
 *
 * Reads Global App Settings from Firestore `system/settings` as the primary source,
 * falling back cleanly to Cloud Run environment variables (`process.env`) and defaults.
 * Changes made in System Configuration -> Integrations take effect immediately without redeploys.
 */
import { getDb } from './firebase';

export const DEFAULT_SITE_SUBDOMAIN_BASE = 'barnabassites.com';
export const DEFAULT_CHURCH_SITES_RENDERER_URL = 'https://church-sites-420611303326.us-central1.run.app';

export interface SitePlatformConfig {
  cloudflareApiToken: string;
  cloudflareZoneId: string;
  cloudflareConfigured: boolean;
  subdomainBase: string;
  cnameTarget: string;
  rendererBaseUrl: string;
  scannerWorkerUrl: string;
  scannerWorkerSecret: string;
  geminiConfigured: boolean;
  youtubeConfigured: boolean;
  sources: {
    cloudflareApiToken: 'firestore' | 'env' | 'none';
    cloudflareZoneId: 'firestore' | 'env' | 'none';
    subdomainBase: 'firestore' | 'env' | 'default';
    cnameTarget: 'firestore' | 'env' | 'default';
    rendererBaseUrl: 'firestore' | 'env' | 'default';
    scannerWorkerUrl: 'firestore' | 'env' | 'none';
    scannerWorkerSecret: 'firestore' | 'env' | 'none';
    geminiApiKey: 'firestore' | 'env' | 'none';
    youtubeApiKey: 'firestore' | 'env' | 'none';
  };
}

export function normalizeDomainSetting(raw?: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '')
    .replace(/:\d+$/, '')
    .replace(/^\.+|\.+$/g, '');
}

export function normalizeServiceUrl(raw?: string): string {
  const trimmed = String(raw || '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

export function resolveSitePlatformConfigFromSources(
  docData: Record<string, any> = {},
  env: Record<string, string | undefined> = process.env
): SitePlatformConfig {
  const fsCfToken = String(docData.cloudflareApiToken || '').trim();
  const envCfToken = String(env.CLOUDFLARE_API_TOKEN || '').trim();
  const cloudflareApiToken = fsCfToken || envCfToken;

  const fsCfZone = String(docData.cloudflareZoneId || '').trim();
  const envCfZone = String(env.CLOUDFLARE_ZONE_ID || '').trim();
  const cloudflareZoneId = fsCfZone || envCfZone;

  const fsSubBase = normalizeDomainSetting(docData.siteSubdomainBase);
  const envSubBase = normalizeDomainSetting(env.SITE_SUBDOMAIN_BASE);
  const subdomainBase = fsSubBase || envSubBase || DEFAULT_SITE_SUBDOMAIN_BASE;

  const fsCname = normalizeDomainSetting(docData.siteCnameTarget);
  const envCname = normalizeDomainSetting(env.SITE_CNAME_TARGET);
  const cnameTarget = fsCname || envCname || `sites.${subdomainBase}`;

  const fsRenderer = normalizeServiceUrl(docData.churchSitesRendererUrl);
  const envRenderer = normalizeServiceUrl(env.CHURCH_SITES_RENDERER_URL);
  const rendererBaseUrl = fsRenderer || envRenderer || DEFAULT_CHURCH_SITES_RENDERER_URL;

  const fsScannerUrl = normalizeServiceUrl(docData.siteScannerWorkerUrl);
  const envScannerUrl = normalizeServiceUrl(env.SITE_SCANNER_WORKER_URL);
  const scannerWorkerUrl = fsScannerUrl || envScannerUrl;

  const fsScannerSecret = String(docData.siteScannerWorkerSecret || '').trim();
  const envScannerSecret = String(env.SITE_SCANNER_WORKER_SECRET || '').trim();
  const scannerWorkerSecret = fsScannerSecret || envScannerSecret;

  const fsGemini = String(docData.geminiApiKey || '').trim();
  const envGemini = String(env.GEMINI_API_KEY || env.API_KEY || '').trim();

  const fsYoutube = String(docData.youtubeApiKey || '').trim();
  const envYoutube = String(env.YOUTUBE_API_KEY || '').trim();

  return {
    cloudflareApiToken,
    cloudflareZoneId,
    cloudflareConfigured: Boolean(cloudflareApiToken && cloudflareZoneId),
    subdomainBase,
    cnameTarget,
    rendererBaseUrl,
    scannerWorkerUrl,
    scannerWorkerSecret,
    geminiConfigured: Boolean(fsGemini || envGemini),
    youtubeConfigured: Boolean(fsYoutube || envYoutube),
    sources: {
      cloudflareApiToken: fsCfToken ? 'firestore' : envCfToken ? 'env' : 'none',
      cloudflareZoneId: fsCfZone ? 'firestore' : envCfZone ? 'env' : 'none',
      subdomainBase: fsSubBase ? 'firestore' : envSubBase ? 'env' : 'default',
      cnameTarget: fsCname ? 'firestore' : envCname ? 'env' : 'default',
      rendererBaseUrl: fsRenderer ? 'firestore' : envRenderer ? 'env' : 'default',
      scannerWorkerUrl: fsScannerUrl ? 'firestore' : envScannerUrl ? 'env' : 'none',
      scannerWorkerSecret: fsScannerSecret ? 'firestore' : envScannerSecret ? 'env' : 'none',
      geminiApiKey: fsGemini ? 'firestore' : envGemini ? 'env' : 'none',
      youtubeApiKey: fsYoutube ? 'firestore' : envYoutube ? 'env' : 'none',
    },
  };
}

/**
 * Reads live Website Builder platform settings from Firestore `system/settings`,
 * with graceful fallback to environment variables.
 */
export async function getSitePlatformConfig(): Promise<SitePlatformConfig> {
  let docData: Record<string, any> = {};
  try {
    const snap = await getDb().doc('system/settings').get();
    if (snap.exists) {
      docData = (snap.data() as Record<string, any>) || {};
    }
  } catch (err: any) {
    console.warn('[SitePlatformConfig] Failed to read system/settings; using env fallback:', err?.message || err);
  }
  return resolveSitePlatformConfigFromSources(docData, process.env);
}
