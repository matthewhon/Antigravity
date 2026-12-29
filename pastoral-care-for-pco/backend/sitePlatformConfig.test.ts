/**
 * Unit tests for Website Builder platform config resolution precedence
 * (Firestore system/settings > process.env > defaults) and normalization.
 */
import assert from 'node:assert/strict';
import {
  DEFAULT_CHURCH_SITES_RENDERER_URL,
  DEFAULT_SITE_SUBDOMAIN_BASE,
  normalizeDomainSetting,
  normalizeServiceUrl,
  resolveSitePlatformConfigFromSources,
} from './sitePlatformConfig';

// 1. Defaults when neither Firestore nor env is set
const defaults = resolveSitePlatformConfigFromSources({}, {});
assert.equal(defaults.cloudflareConfigured, false);
assert.equal(defaults.subdomainBase, DEFAULT_SITE_SUBDOMAIN_BASE);
assert.equal(defaults.cnameTarget, `sites.${DEFAULT_SITE_SUBDOMAIN_BASE}`);
assert.equal(defaults.rendererBaseUrl, DEFAULT_CHURCH_SITES_RENDERER_URL);
assert.equal(defaults.scannerWorkerUrl, '');
assert.equal(defaults.scannerWorkerSecret, '');
assert.equal(defaults.sources.cloudflareApiToken, 'none');
assert.equal(defaults.sources.subdomainBase, 'default');

// 2. Environment variable fallback when Firestore fields are blank
const fromEnv = resolveSitePlatformConfigFromSources(
  { cloudflareApiToken: '   ' },
  {
    CLOUDFLARE_API_TOKEN: 'cf_env_tok',
    CLOUDFLARE_ZONE_ID: '0123456789abcdef0123456789abcdef',
    SITE_SUBDOMAIN_BASE: 'mychurchsites.org',
    CHURCH_SITES_RENDERER_URL: 'https://renderer.example.com/',
    SITE_SCANNER_WORKER_URL: 'https://scanner.example.com/',
    SITE_SCANNER_WORKER_SECRET: 'env_secret_123',
    GEMINI_API_KEY: 'AIza_env',
  }
);
assert.equal(fromEnv.cloudflareConfigured, true);
assert.equal(fromEnv.cloudflareApiToken, 'cf_env_tok');
assert.equal(fromEnv.subdomainBase, 'mychurchsites.org');
assert.equal(fromEnv.cnameTarget, 'sites.mychurchsites.org');
assert.equal(fromEnv.rendererBaseUrl, 'https://renderer.example.com');
assert.equal(fromEnv.scannerWorkerUrl, 'https://scanner.example.com');
assert.equal(fromEnv.scannerWorkerSecret, 'env_secret_123');
assert.equal(fromEnv.geminiConfigured, true);
assert.equal(fromEnv.youtubeConfigured, false);
assert.equal(fromEnv.sources.cloudflareApiToken, 'env');
assert.equal(fromEnv.sources.subdomainBase, 'env');
assert.equal(fromEnv.sources.cnameTarget, 'default');

// 3. Firestore system/settings overrides environment variables and normalizes inputs
const fromFs = resolveSitePlatformConfigFromSources(
  {
    cloudflareApiToken: ' cf_fs_tok ',
    cloudflareZoneId: ' fedcba9876543210fedcba9876543210 ',
    siteSubdomainBase: 'https://Churches.Barnabas.App/foo',
    siteCnameTarget: 'origin.barnabas.app.',
    churchSitesRendererUrl: 'sites-run.example.com/',
    siteScannerWorkerUrl: 'https://worker-fs.example.com///',
    siteScannerWorkerSecret: ' fs_secret ',
    youtubeApiKey: 'yt_fs_key',
  },
  {
    CLOUDFLARE_API_TOKEN: 'cf_env_tok',
    CLOUDFLARE_ZONE_ID: '0123456789abcdef0123456789abcdef',
    SITE_SUBDOMAIN_BASE: 'env.org',
  }
);
assert.equal(fromFs.cloudflareApiToken, 'cf_fs_tok');
assert.equal(fromFs.cloudflareZoneId, 'fedcba9876543210fedcba9876543210');
assert.equal(fromFs.subdomainBase, 'churches.barnabas.app');
assert.equal(fromFs.cnameTarget, 'origin.barnabas.app');
assert.equal(fromFs.rendererBaseUrl, 'https://sites-run.example.com');
assert.equal(fromFs.scannerWorkerUrl, 'https://worker-fs.example.com');
assert.equal(fromFs.scannerWorkerSecret, 'fs_secret');
assert.equal(fromFs.youtubeConfigured, true);
assert.equal(fromFs.sources.cloudflareApiToken, 'firestore');
assert.equal(fromFs.sources.cnameTarget, 'firestore');
assert.equal(fromFs.sources.rendererBaseUrl, 'firestore');

// 4. Normalization edge cases
assert.equal(normalizeDomainSetting('  HTTPS://Sites.Example.ORG:443/path '), 'sites.example.org');
assert.equal(normalizeServiceUrl('https://a.run.app///'), 'https://a.run.app');
assert.equal(normalizeServiceUrl(''), '');

console.log('✓ All sitePlatformConfig tests passed!');
