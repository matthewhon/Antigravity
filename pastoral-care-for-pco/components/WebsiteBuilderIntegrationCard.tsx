import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  AlertTriangle,
  Eye,
  EyeOff,
  Copy,
  Sparkles,
  Globe,
  ShieldCheck,
  Server,
  ScanSearch,
  RefreshCw,
  ArrowRight,
  KeyRound,
  Terminal,
} from 'lucide-react';
import type { SystemSettings } from '../types';
import { getAuthJsonHeaders } from '../services/authHeaders';

const DEFAULT_SUBDOMAIN_BASE = 'barnabassites.com';
const DEFAULT_RENDERER_URL = 'https://church-sites-420611303326.us-central1.run.app';
const CLOUDFLARE_PERMS_TEXT =
  'Zone → SSL and Certificates: Edit | Zone → Cache Purge: Purge | Zone → Zone: Read';

interface AdminStatusResponse {
  cloudflareConfigured: boolean;
  subdomainBase: string;
  cnameTarget: string;
  rendererBaseUrl: string;
  scannerWorkerConfigured: boolean;
  scannerSecretConfigured: boolean;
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

interface CloudflareTestResponse {
  success: boolean;
  message: string;
  zone?: { id: string; name: string; status: string; plan?: string };
  customHostnames?: { accessible: boolean; totalCount?: number; error?: string };
  fallbackOrigin?: { configured: boolean; origin?: string; status?: string; error?: string };
}

interface ServiceTestResponse {
  success: boolean;
  message: string;
  service?: string;
  latencyMs?: number;
  authStatus?: string;
}

interface WebsiteBuilderIntegrationCardProps {
  settings: SystemSettings;
  isSaving: boolean;
  onChange: (key: keyof SystemSettings, value: any) => void;
  onSave: () => Promise<void>;
  onNotify: (msg: { type: 'success' | 'error'; text: string }) => void;
  onNavigateToConfiguration: () => void;
}

export const WebsiteBuilderIntegrationCard: React.FC<WebsiteBuilderIntegrationCardProps> = ({
  settings,
  isSaving,
  onChange,
  onSave,
  onNotify,
  onNavigateToConfiguration,
}) => {
  const [runtimeStatus, setRuntimeStatus] = useState<AdminStatusResponse | null>(null);
  const [showCfToken, setShowCfToken] = useState(false);
  const [showScannerSecret, setShowScannerSecret] = useState(false);

  const [testingCf, setTestingCf] = useState(false);
  const [cfTestResult, setCfTestResult] = useState<CloudflareTestResponse | null>(null);

  const [testingRenderer, setTestingRenderer] = useState(false);
  const [rendererTestResult, setRendererTestResult] = useState<ServiceTestResponse | null>(null);

  const [testingScanner, setTestingScanner] = useState(false);
  const [scannerTestResult, setScannerTestResult] = useState<ServiceTestResponse | null>(null);

  const loadRuntimeStatus = async () => {
    try {
      const headers = await getAuthJsonHeaders();
      const resp = await fetch('/api/site-builder/admin/status', { headers });
      if (resp.ok) {
        const data = (await resp.json()) as AdminStatusResponse;
        setRuntimeStatus(data);
      }
    } catch {
      // Non-fatal — form still functions via Firestore settings
    }
  };

  useEffect(() => {
    loadRuntimeStatus();
  }, []);

  const effectiveSubdomainBase =
    (settings.siteSubdomainBase || '').trim().toLowerCase() ||
    runtimeStatus?.subdomainBase ||
    DEFAULT_SUBDOMAIN_BASE;
  const defaultCnameTarget = `sites.${effectiveSubdomainBase}`;

  const hasCloudflareToken = Boolean(
    settings.cloudflareApiToken?.trim() || runtimeStatus?.sources?.cloudflareApiToken === 'env'
  );
  const hasCloudflareZone = Boolean(
    settings.cloudflareZoneId?.trim() || runtimeStatus?.sources?.cloudflareZoneId === 'env'
  );
  const isCloudflareConfigured = hasCloudflareToken && hasCloudflareZone;

  const isGeminiConfigured = Boolean(settings.geminiApiKey?.trim() || runtimeStatus?.geminiConfigured);
  const isYoutubeConfigured = Boolean(settings.youtubeApiKey?.trim() || runtimeStatus?.youtubeConfigured);
  const hasScannerWorker = Boolean(
    settings.siteScannerWorkerUrl?.trim() || runtimeStatus?.scannerWorkerConfigured
  );

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      onNotify({ type: 'success', text: `${label} copied to clipboard!` });
    } catch {
      onNotify({ type: 'error', text: `Could not copy ${label} to clipboard.` });
    }
  };

  const generateScannerSecret = () => {
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    const hex = Array.from(bytes)
      .map(b => b.toString(16).padStart(2, '0'))
      .join('');
    onChange('siteScannerWorkerSecret', hex);
    setShowScannerSecret(true);
    setScannerTestResult(null);
  };

  const handleTestCloudflare = async () => {
    setTestingCf(true);
    setCfTestResult(null);
    try {
      const headers = await getAuthJsonHeaders();
      const resp = await fetch('/api/site-builder/admin/test-cloudflare', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          apiToken: settings.cloudflareApiToken || '',
          zoneId: settings.cloudflareZoneId || '',
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as CloudflareTestResponse;
      if (!resp.ok) {
        setCfTestResult({
          success: false,
          message: (data as any).error || data.message || `Cloudflare check failed (HTTP ${resp.status}).`,
        });
        return;
      }
      setCfTestResult(data);
    } catch (err: any) {
      setCfTestResult({
        success: false,
        message: err?.message || 'Failed to test Cloudflare credentials.',
      });
    } finally {
      setTestingCf(false);
    }
  };

  const handleTestRenderer = async () => {
    setTestingRenderer(true);
    setRendererTestResult(null);
    try {
      const headers = await getAuthJsonHeaders();
      const resp = await fetch('/api/site-builder/admin/test-renderer', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          url: settings.churchSitesRendererUrl || DEFAULT_RENDERER_URL,
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as ServiceTestResponse;
      setRendererTestResult({
        success: Boolean(resp.ok && data.success),
        message: data.message || (data as any).error || `HTTP ${resp.status}`,
        service: data.service,
        latencyMs: data.latencyMs,
      });
    } catch (err: any) {
      setRendererTestResult({
        success: false,
        message: err?.message || 'Failed to check public renderer health.',
      });
    } finally {
      setTestingRenderer(false);
    }
  };

  const handleTestScanner = async () => {
    setTestingScanner(true);
    setScannerTestResult(null);
    try {
      const headers = await getAuthJsonHeaders();
      const resp = await fetch('/api/site-builder/admin/test-scanner', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          url: settings.siteScannerWorkerUrl || '',
          secret: settings.siteScannerWorkerSecret || '',
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as ServiceTestResponse;
      setScannerTestResult({
        success: Boolean(resp.ok && data.success),
        message: data.message || (data as any).error || `HTTP ${resp.status}`,
        service: data.service,
        latencyMs: data.latencyMs,
        authStatus: data.authStatus,
      });
    } catch (err: any) {
      setScannerTestResult({
        success: false,
        message: err?.message || 'Failed to check Playwright scanner worker.',
      });
    } finally {
      setTestingScanner(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSave();
    await loadRuntimeStatus();
  };

  const envBadge = (source?: string, hasFirestoreVal?: boolean) => {
    if (!hasFirestoreVal && source === 'env') {
      return (
        <span className="ml-2 inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-100 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800 normal-case">
          Active via Cloud Run env
        </span>
      );
    }
    return null;
  };

  const scannerUpdateCommand = settings.siteScannerWorkerSecret?.trim()
    ? `gcloud run services update site-scanner-worker --region us-central1 --project pastoral-care-for-pco --update-env-vars SITE_SCANNER_WORKER_SECRET=${settings.siteScannerWorkerSecret.trim()}`
    : '';

  return (
    <form
      onSubmit={handleSubmit}
      aria-labelledby="website-builder-integration-heading"
      className="bg-white dark:bg-slate-900 p-10 rounded-[3rem] border border-slate-100 dark:border-slate-800 shadow-sm space-y-8"
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-slate-100 dark:border-slate-800">
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-orange-500/10 flex items-center justify-center text-orange-600 dark:text-orange-400 shadow-inner shrink-0">
            <Globe size={24} aria-hidden="true" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3
                id="website-builder-integration-heading"
                className="text-xl font-black text-slate-900 dark:text-white"
              >
                AI Church Website Builder
              </h3>
              <span className="text-[10px] font-bold uppercase tracking-wider bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 px-2.5 py-0.5 rounded-full">
                Cloudflare for SaaS &amp; Hosting
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Global infrastructure for custom church domains with automatic SSL, wildcard subdomains, edge cache
              purging, public site rendering, and Playwright JS website scanning.
            </p>
          </div>
        </div>
        <div className="shrink-0">
          {isCloudflareConfigured ? (
            <span className="inline-flex items-center gap-1.5 text-[10px] font-black bg-emerald-600 text-white px-3.5 py-1.5 rounded-full shadow-sm">
              <CheckCircle2 size={12} aria-hidden="true" />
              CLOUDFLARE + HOSTING ACTIVE
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-[10px] font-black bg-amber-500 text-white px-3.5 py-1.5 rounded-full shadow-sm">
              <AlertTriangle size={12} aria-hidden="true" />
              INSTANT /s/ MODE — ADD CLOUDFLARE
            </span>
          )}
        </div>
      </div>

      {/* Shared Platform Prerequisites Strip */}
      <div className="bg-slate-50 dark:bg-slate-800/60 rounded-2xl p-5 border border-slate-200/80 dark:border-slate-700/80">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
          <h4 className="text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-300 flex items-center gap-2">
            <KeyRound size={14} aria-hidden="true" className="text-indigo-500" />
            <span>Shared Platform APIs (Managed in Configuration Tab)</span>
          </h4>
          <button
            type="button"
            onClick={onNavigateToConfiguration}
            className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline self-start sm:self-auto focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 rounded"
          >
            <span>Open Configuration Tab</span>
            <ArrowRight size={12} aria-hidden="true" />
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div className="p-3.5 bg-white dark:bg-slate-900 rounded-xl border border-slate-200/70 dark:border-slate-800 flex items-start justify-between gap-3">
            <div>
              <p className="font-bold text-slate-900 dark:text-white">Gemini API Key</p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                AI site extraction &amp; in-editor copy rewrite.
              </p>
            </div>
            {isGeminiConfigured ? (
              <span className="inline-flex items-center gap-1 shrink-0 text-[10px] font-black px-2.5 py-1 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 size={11} aria-hidden="true" /> Ready
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 shrink-0 text-[10px] font-black px-2.5 py-1 rounded-full bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300">
                <AlertTriangle size={11} aria-hidden="true" /> Required
              </span>
            )}
          </div>

          <div className="p-3.5 bg-white dark:bg-slate-900 rounded-xl border border-slate-200/70 dark:border-slate-800 flex items-start justify-between gap-3">
            <div>
              <p className="font-bold text-slate-900 dark:text-white">YouTube Data API v3</p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                45-sermon import &amp; Shorts duration filter.
              </p>
            </div>
            {isYoutubeConfigured ? (
              <span className="inline-flex items-center gap-1 shrink-0 text-[10px] font-black px-2.5 py-1 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 size={11} aria-hidden="true" /> Ready
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 shrink-0 text-[10px] font-black px-2.5 py-1 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300">
                RSS Fallback
              </span>
            )}
          </div>

          <div className="p-3.5 bg-white dark:bg-slate-900 rounded-xl border border-slate-200/70 dark:border-slate-800 flex items-start justify-between gap-3">
            <div>
              <p className="font-bold text-slate-900 dark:text-white">JS Scanner Mode</p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                {hasScannerWorker
                  ? 'Playwright Chromium worker enabled.'
                  : 'Built-in HTTP crawler (optional Playwright below).'}
              </p>
            </div>
            {hasScannerWorker ? (
              <span className="inline-flex items-center gap-1 shrink-0 text-[10px] font-black px-2.5 py-1 rounded-full bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300">
                Playwright
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 shrink-0 text-[10px] font-black px-2.5 py-1 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                Built-in HTTP
              </span>
            )}
          </div>
        </div>
      </div>

      {/* 4-Step Cloudflare for SaaS Setup Guide */}
      <div className="bg-slate-50 dark:bg-slate-800/60 rounded-2xl p-6 border border-slate-200/80 dark:border-slate-700/80">
        <h4 className="text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-300 mb-4 flex items-center gap-2">
          <Sparkles size={14} aria-hidden="true" className="text-orange-500" />
          <span>Cloudflare for SaaS &amp; Hosting Setup Guide</span>
        </h4>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
          <div className="p-4 bg-white dark:bg-slate-900 rounded-xl border border-slate-200/60 dark:border-slate-800 space-y-2">
            <div className="flex items-center gap-2 font-black text-slate-900 dark:text-white">
              <span className="w-5 h-5 rounded-full bg-orange-100 dark:bg-orange-900/50 text-orange-700 dark:text-orange-300 flex items-center justify-center text-[10px]">
                1
              </span>
              <span>Add SaaS Zone</span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
              Add your SaaS domain (e.g. <code>{effectiveSubdomainBase}</code>) in{' '}
              <a
                href="https://dash.cloudflare.com"
                target="_blank"
                rel="noopener noreferrer"
                className="text-indigo-600 dark:text-indigo-400 underline font-bold"
              >
                dash.cloudflare.com
              </a>{' '}
              and enable <strong>SSL/TLS → Custom Hostnames</strong> (free up to 100 church domains).
            </p>
          </div>

          <div className="p-4 bg-white dark:bg-slate-900 rounded-xl border border-slate-200/60 dark:border-slate-800 space-y-2">
            <div className="flex items-center gap-2 font-black text-slate-900 dark:text-white">
              <span className="w-5 h-5 rounded-full bg-orange-100 dark:bg-orange-900/50 text-orange-700 dark:text-orange-300 flex items-center justify-center text-[10px]">
                2
              </span>
              <span>Fallback Origin &amp; DNS</span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
              In Cloudflare DNS, point proxied <code>sites</code> and wildcard <code>*</code> records to your{' '}
              <code>church-sites</code> Cloud Run host, then set <code>{defaultCnameTarget}</code> as your{' '}
              <strong>Fallback Origin</strong>.
            </p>
          </div>

          <div className="p-4 bg-white dark:bg-slate-900 rounded-xl border border-slate-200/60 dark:border-slate-800 space-y-2">
            <div className="flex items-center gap-2 font-black text-slate-900 dark:text-white">
              <span className="w-5 h-5 rounded-full bg-orange-100 dark:bg-orange-900/50 text-orange-700 dark:text-orange-300 flex items-center justify-center text-[10px]">
                3
              </span>
              <span>Create API Token</span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
              Create a custom token scoped to your SaaS zone with:
            </p>
            <div className="flex items-center gap-1.5">
              <code className="text-[10px] font-mono bg-slate-100 dark:bg-slate-800 px-2 py-1 rounded text-slate-700 dark:text-slate-300 truncate">
                SSL &amp; Certs:Edit, Cache Purge, Zone:Read
              </code>
              <button
                type="button"
                onClick={() => copyText(CLOUDFLARE_PERMS_TEXT, 'Cloudflare token permissions')}
                className="px-2 py-1 bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600 rounded text-[10px] font-bold shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
              >
                Copy
              </button>
            </div>
          </div>

          <div className="p-4 bg-white dark:bg-slate-900 rounded-xl border border-slate-200/60 dark:border-slate-800 space-y-2">
            <div className="flex items-center gap-2 font-black text-slate-900 dark:text-white">
              <span className="w-5 h-5 rounded-full bg-orange-100 dark:bg-orange-900/50 text-orange-700 dark:text-orange-300 flex items-center justify-center text-[10px]">
                4
              </span>
              <span>Verify &amp; Save</span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
              Paste your Zone ID, API Token, and Cloud Run URLs below, click the test buttons to verify connectivity,
              and click <strong>Save Website Builder Settings</strong>.
            </p>
          </div>
        </div>
      </div>

      {/* Section A: Cloudflare for SaaS */}
      <fieldset className="space-y-5 border-0 p-0 m-0">
        <legend className="text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-300 mb-4 flex items-center gap-2">
          <ShieldCheck size={14} aria-hidden="true" className="text-orange-500" />
          <span>Cloudflare for SaaS (Custom Domains, Wildcard Subdomains &amp; Cache Purge)</span>
        </legend>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Cloudflare API Token */}
          <div>
            <label
              htmlFor="wb-cloudflare-api-token"
              className="block text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400 tracking-wide mb-2"
            >
              Cloudflare API Token
              {envBadge(runtimeStatus?.sources?.cloudflareApiToken, Boolean(settings.cloudflareApiToken?.trim()))}
            </label>
            <div className="relative">
              <input
                id="wb-cloudflare-api-token"
                name="cloudflareApiToken"
                type={showCfToken ? 'text' : 'password'}
                value={settings.cloudflareApiToken || ''}
                onChange={e => {
                  onChange('cloudflareApiToken', e.target.value);
                  setCfTestResult(null);
                }}
                placeholder="Paste scoped Cloudflare API Token..."
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                aria-describedby="wb-cf-token-hint"
                className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl pl-4 pr-11 py-2.5 font-mono text-xs text-slate-900 dark:text-white focus:ring-2 focus:ring-orange-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-500 transition-all"
              />
              <button
                type="button"
                onClick={() => setShowCfToken(v => !v)}
                aria-pressed={showCfToken}
                aria-label={showCfToken ? 'Hide Cloudflare API Token' : 'Show Cloudflare API Token'}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-orange-500"
              >
                {showCfToken ? (
                  <EyeOff size={15} aria-hidden="true" />
                ) : (
                  <Eye size={15} aria-hidden="true" />
                )}
              </button>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1.5">
              <span id="wb-cf-token-hint">
                Requires Zone SSL &amp; Certificates (Edit), Cache Purge (Purge), and Zone (Read).
              </span>{' '}
              <a
                href="https://dash.cloudflare.com/profile/api-tokens"
                target="_blank"
                rel="noopener noreferrer"
                className="underline text-indigo-600 dark:text-indigo-400 font-semibold"
              >
                Create token →
              </a>
            </p>
          </div>

          {/* Cloudflare Zone ID */}
          <div>
            <label
              htmlFor="wb-cloudflare-zone-id"
              className="block text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400 tracking-wide mb-2"
            >
              Cloudflare Zone ID
              {envBadge(runtimeStatus?.sources?.cloudflareZoneId, Boolean(settings.cloudflareZoneId?.trim()))}
            </label>
            <input
              id="wb-cloudflare-zone-id"
              name="cloudflareZoneId"
              type="text"
              value={settings.cloudflareZoneId || ''}
              onChange={e => {
                onChange('cloudflareZoneId', e.target.value);
                setCfTestResult(null);
              }}
              placeholder="32-character Zone ID (e.g. 023e105f4ecef8ad9ca31a8372d0c353)"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              aria-describedby="wb-cf-zone-hint"
              className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-2.5 font-mono text-xs text-slate-900 dark:text-white focus:ring-2 focus:ring-orange-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-500 transition-all"
            />
            <p id="wb-cf-zone-hint" className="text-[11px] text-slate-500 dark:text-slate-400 mt-1.5">
              Found on your domain&apos;s Overview page in Cloudflare under the right-hand <strong>API</strong> sidebar.
            </p>
          </div>

          {/* Base Subdomain Domain */}
          <div>
            <label
              htmlFor="wb-subdomain-base"
              className="block text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400 tracking-wide mb-2"
            >
              Instant Subdomain Base Domain
              {envBadge(runtimeStatus?.sources?.subdomainBase, Boolean(settings.siteSubdomainBase?.trim()))}
            </label>
            <input
              id="wb-subdomain-base"
              name="siteSubdomainBase"
              type="text"
              value={settings.siteSubdomainBase || ''}
              onChange={e => onChange('siteSubdomainBase', e.target.value)}
              placeholder={DEFAULT_SUBDOMAIN_BASE}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              aria-describedby="wb-subdomain-hint"
              className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-2.5 font-mono text-xs text-slate-900 dark:text-white focus:ring-2 focus:ring-orange-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-500 transition-all"
            />
            <p id="wb-subdomain-hint" className="text-[11px] text-slate-500 dark:text-slate-400 mt-1.5">
              Free tenant subdomains resolve as{' '}
              <code className="bg-slate-100 dark:bg-slate-800 px-1 rounded">
                {'{church-slug}'}.{effectiveSubdomainBase}
              </code>
              . Leave blank for <code>{DEFAULT_SUBDOMAIN_BASE}</code>.
            </p>
          </div>

          {/* Fallback Origin / CNAME Target */}
          <div>
            <label
              htmlFor="wb-cname-target"
              className="block text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400 tracking-wide mb-2"
            >
              Custom Domain CNAME Target (Fallback Origin)
              {envBadge(runtimeStatus?.sources?.cnameTarget, Boolean(settings.siteCnameTarget?.trim()))}
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                id="wb-cname-target"
                name="siteCnameTarget"
                type="text"
                value={settings.siteCnameTarget || ''}
                onChange={e => onChange('siteCnameTarget', e.target.value)}
                placeholder={defaultCnameTarget}
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                aria-describedby="wb-cname-hint"
                className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-2.5 font-mono text-xs text-slate-900 dark:text-white focus:ring-2 focus:ring-orange-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-500 transition-all"
              />
              <div className="flex gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => onChange('siteCnameTarget', defaultCnameTarget)}
                  className="px-3 py-2 bg-orange-50 dark:bg-orange-950/40 text-orange-700 dark:text-orange-300 hover:bg-orange-100 dark:hover:bg-orange-900/50 rounded-xl text-xs font-bold transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-500"
                >
                  Use Default
                </button>
                <button
                  type="button"
                  onClick={() =>
                    copyText(settings.siteCnameTarget?.trim() || defaultCnameTarget, 'CNAME target')
                  }
                  aria-label="Copy CNAME target"
                  className="px-3 py-2 bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600 rounded-xl text-xs font-bold transition-colors whitespace-nowrap inline-flex items-center gap-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
                >
                  <Copy size={12} aria-hidden="true" />
                  <span>Copy</span>
                </button>
              </div>
            </div>
            <p id="wb-cname-hint" className="text-[11px] text-slate-500 dark:text-slate-400 mt-1.5">
              DNS target shown to churches in Website Studio&apos;s Custom Domain wizard (must match your Cloudflare
              Fallback Origin).
            </p>
          </div>
        </div>

        {/* Test Cloudflare Action Bar */}
        <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleTestCloudflare}
            disabled={testingCf || !isCloudflareConfigured}
            className="inline-flex items-center gap-2 px-4 py-2.5 bg-orange-600 hover:bg-orange-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-bold rounded-xl transition-all shadow-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-600"
          >
            <RefreshCw size={13} aria-hidden="true" className={testingCf ? 'animate-spin' : ''} />
            <span>{testingCf ? 'Testing Cloudflare API...' : 'Test Cloudflare Connection'}</span>
          </button>

          {cfTestResult && (
            <span
              className={`text-[10px] font-black px-3 py-1 rounded-full uppercase tracking-wider border ${
                cfTestResult.success
                  ? 'bg-emerald-100 dark:bg-emerald-950/80 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                  : 'bg-rose-100 dark:bg-rose-950/80 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800'
              }`}
            >
              {cfTestResult.success ? '✓ Verified with Cloudflare' : '✕ Verification Failed'}
            </span>
          )}
        </div>

        {/* Cloudflare Test Result Banner */}
        {cfTestResult && (
          <div
            role="status"
            aria-live="polite"
            className={`p-4 rounded-xl border text-xs leading-relaxed space-y-2 ${
              cfTestResult.success
                ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-900 dark:text-rose-200'
            }`}
          >
            <div className="flex items-start gap-2.5">
              {cfTestResult.success ? (
                <CheckCircle2 size={16} aria-hidden="true" className="shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <AlertTriangle size={16} aria-hidden="true" className="shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
              )}
              <p className="font-semibold">{cfTestResult.message}</p>
            </div>
            {(cfTestResult.zone || cfTestResult.customHostnames || cfTestResult.fallbackOrigin) && (
              <div className="flex flex-wrap gap-2 pl-6 pt-1">
                {cfTestResult.zone && (
                  <span className="text-[11px] font-mono bg-white/80 dark:bg-slate-900/70 px-2.5 py-1 rounded-lg border border-black/5 dark:border-white/10">
                    Zone: <strong>{cfTestResult.zone.name}</strong> ({cfTestResult.zone.status})
                  </span>
                )}
                {cfTestResult.customHostnames && (
                  <span className="text-[11px] font-mono bg-white/80 dark:bg-slate-900/70 px-2.5 py-1 rounded-lg border border-black/5 dark:border-white/10">
                    Custom Hostnames:{' '}
                    <strong>
                      {cfTestResult.customHostnames.accessible
                        ? `Active (${cfTestResult.customHostnames.totalCount ?? 0})`
                        : 'Unavailable'}
                    </strong>
                  </span>
                )}
                {cfTestResult.fallbackOrigin && (
                  <span className="text-[11px] font-mono bg-white/80 dark:bg-slate-900/70 px-2.5 py-1 rounded-lg border border-black/5 dark:border-white/10">
                    Fallback Origin:{' '}
                    <strong>
                      {cfTestResult.fallbackOrigin.configured
                        ? `${cfTestResult.fallbackOrigin.origin} (${cfTestResult.fallbackOrigin.status})`
                        : 'Not set'}
                    </strong>
                  </span>
                )}
              </div>
            )}
          </div>
        )}
      </fieldset>

      {/* Section B: Cloud Run Services (Public Renderer & Playwright Scanner Worker) */}
      <fieldset className="space-y-6 pt-6 border-t border-slate-100 dark:border-slate-800 border-x-0 border-b-0 p-0 m-0">
        <legend className="text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-300 mb-4 flex items-center gap-2">
          <Server size={14} aria-hidden="true" className="text-indigo-500" />
          <span>Cloud Run Microservices (Public Renderer &amp; Playwright AI Scanner)</span>
        </legend>

        {/* Public Renderer Row */}
        <div className="p-5 rounded-2xl bg-slate-50/80 dark:bg-slate-800/40 border border-slate-200/70 dark:border-slate-700/70 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <label
                htmlFor="wb-renderer-url"
                className="block text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400 tracking-wide"
              >
                Public Website Renderer URL (<code className="normal-case">church-sites</code>)
                {envBadge(
                  runtimeStatus?.sources?.rendererBaseUrl,
                  Boolean(settings.churchSitesRendererUrl?.trim())
                )}
              </label>
            </div>
            <button
              type="button"
              onClick={handleTestRenderer}
              disabled={testingRenderer}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-[11px] font-bold rounded-xl transition-colors self-start sm:self-auto focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
            >
              <RefreshCw size={12} aria-hidden="true" className={testingRenderer ? 'animate-spin' : ''} />
              <span>{testingRenderer ? 'Checking...' : 'Test Renderer Health'}</span>
            </button>
          </div>

          <div className="flex flex-col sm:flex-row gap-2">
            <input
              id="wb-renderer-url"
              name="churchSitesRendererUrl"
              type="url"
              value={settings.churchSitesRendererUrl || ''}
              onChange={e => {
                onChange('churchSitesRendererUrl', e.target.value);
                setRendererTestResult(null);
              }}
              placeholder={DEFAULT_RENDERER_URL}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              aria-describedby="wb-renderer-hint"
              className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-2.5 font-mono text-xs text-slate-900 dark:text-white focus:ring-2 focus:ring-indigo-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 transition-all"
            />
            <button
              type="button"
              onClick={() => onChange('churchSitesRendererUrl', DEFAULT_RENDERER_URL)}
              className="px-3.5 py-2 bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600 rounded-xl text-xs font-bold transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
            >
              Use Default
            </button>
          </div>

          <p id="wb-renderer-hint" className="text-[11px] text-slate-500 dark:text-slate-400">
            Serves published church websites from immutable snapshots (both instant <code>/s/:subdomain</code> URLs
            and Cloudflare custom domains).
          </p>

          {rendererTestResult && (
            <div
              role="status"
              aria-live="polite"
              className={`p-3 rounded-xl border text-xs flex items-start gap-2 ${
                rendererTestResult.success
                  ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                  : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
              }`}
            >
              {rendererTestResult.success ? (
                <CheckCircle2 size={14} aria-hidden="true" className="shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle size={14} aria-hidden="true" className="shrink-0 mt-0.5" />
              )}
              <span className="font-semibold">{rendererTestResult.message}</span>
            </div>
          )}
        </div>

        {/* Playwright Scanner Worker Row */}
        <div className="p-5 rounded-2xl bg-slate-50/80 dark:bg-slate-800/40 border border-slate-200/70 dark:border-slate-700/70 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ScanSearch size={15} aria-hidden="true" className="text-indigo-500" />
              <span className="text-xs font-black text-slate-800 dark:text-slate-100">
                Playwright Site Scanner Worker (<code className="font-mono">site-scanner-worker</code>)
              </span>
              <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300">
                Optional
              </span>
            </div>
            <button
              type="button"
              onClick={handleTestScanner}
              disabled={testingScanner || !hasScannerWorker}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-[11px] font-bold rounded-xl transition-colors self-start sm:self-auto focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
            >
              <RefreshCw size={12} aria-hidden="true" className={testingScanner ? 'animate-spin' : ''} />
              <span>{testingScanner ? 'Testing Worker...' : 'Test Scanner & Secret'}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Scanner Worker URL */}
            <div>
              <label
                htmlFor="wb-scanner-url"
                className="block text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400 tracking-wide mb-2"
              >
                Scanner Worker URL
                {envBadge(
                  runtimeStatus?.sources?.scannerWorkerUrl,
                  Boolean(settings.siteScannerWorkerUrl?.trim())
                )}
              </label>
              <input
                id="wb-scanner-url"
                name="siteScannerWorkerUrl"
                type="url"
                value={settings.siteScannerWorkerUrl || ''}
                onChange={e => {
                  onChange('siteScannerWorkerUrl', e.target.value);
                  setScannerTestResult(null);
                }}
                placeholder="https://site-scanner-worker-420611303326.us-central1.run.app"
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                aria-describedby="wb-scanner-url-hint"
                className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-2.5 font-mono text-xs text-slate-900 dark:text-white focus:ring-2 focus:ring-indigo-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 transition-all"
              />
              <p id="wb-scanner-url-hint" className="text-[11px] text-slate-500 dark:text-slate-400 mt-1.5">
                Renders JS-heavy church websites (Wix, GoHighLevel, Squarespace, Subsplash) via Chromium. Leave blank
                to use the built-in static HTTP crawler.
              </p>
            </div>

            {/* Scanner Worker Secret */}
            <div>
              <label
                htmlFor="wb-scanner-secret"
                className="block text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400 tracking-wide mb-2"
              >
                Shared Secret (<code>X-Scanner-Secret</code>)
                {envBadge(
                  runtimeStatus?.sources?.scannerWorkerSecret,
                  Boolean(settings.siteScannerWorkerSecret?.trim())
                )}
              </label>
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <input
                    id="wb-scanner-secret"
                    name="siteScannerWorkerSecret"
                    type={showScannerSecret ? 'text' : 'password'}
                    value={settings.siteScannerWorkerSecret || ''}
                    onChange={e => {
                      onChange('siteScannerWorkerSecret', e.target.value);
                      setScannerTestResult(null);
                    }}
                    placeholder="Generate or paste shared secret..."
                    autoComplete="off"
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    aria-describedby="wb-scanner-secret-hint"
                    className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl pl-4 pr-20 py-2.5 font-mono text-xs text-slate-900 dark:text-white focus:ring-2 focus:ring-indigo-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 transition-all"
                  />
                  <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-0.5">
                    <button
                      type="button"
                      onClick={() => setShowScannerSecret(v => !v)}
                      aria-pressed={showScannerSecret}
                      aria-label={showScannerSecret ? 'Hide Scanner Worker Secret' : 'Show Scanner Worker Secret'}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-indigo-500"
                    >
                      {showScannerSecret ? (
                        <EyeOff size={14} aria-hidden="true" />
                      ) : (
                        <Eye size={14} aria-hidden="true" />
                      )}
                    </button>
                    {settings.siteScannerWorkerSecret && (
                      <button
                        type="button"
                        onClick={() =>
                          copyText(settings.siteScannerWorkerSecret || '', 'Scanner Worker Secret')
                        }
                        aria-label="Copy Scanner Worker Secret"
                        className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-indigo-500"
                      >
                        <Copy size={14} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={generateScannerSecret}
                  className="shrink-0 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 px-3 py-2 rounded-xl font-bold text-xs hover:bg-indigo-100 dark:hover:bg-indigo-900/60 transition-colors whitespace-nowrap border border-indigo-200 dark:border-indigo-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
                >
                  Generate
                </button>
              </div>
              <p id="wb-scanner-secret-hint" className="text-[11px] text-slate-500 dark:text-slate-400 mt-1.5">
                Must match the <code>SITE_SCANNER_WORKER_SECRET</code> environment variable on your{' '}
                <code>site-scanner-worker</code> Cloud Run service.
              </p>
            </div>
          </div>

          {/* Sync helper for Cloud Run env var */}
          {scannerUpdateCommand && (
            <div className="p-3.5 rounded-xl bg-slate-900 text-slate-100 border border-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0 flex items-start gap-2.5">
                <Terminal size={14} aria-hidden="true" className="text-emerald-400 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Sync Secret to Cloud Run Worker
                  </p>
                  <code className="block text-[11px] font-mono text-emerald-300 truncate mt-0.5">
                    gcloud run services update site-scanner-worker --region us-central1 --update-env-vars
                    SITE_SCANNER_WORKER_SECRET=
                    {showScannerSecret ? settings.siteScannerWorkerSecret?.trim() : '••••••••••••••••'}
                  </code>
                </div>
              </div>
              <button
                type="button"
                onClick={() => copyText(scannerUpdateCommand, 'gcloud update command')}
                className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold text-white border border-slate-600 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
              >
                <Copy size={12} aria-hidden="true" />
                <span>Copy Command</span>
              </button>
            </div>
          )}

          {scannerTestResult && (
            <div
              role="status"
              aria-live="polite"
              className={`p-3 rounded-xl border text-xs flex items-start gap-2 ${
                scannerTestResult.success
                  ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                  : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
              }`}
            >
              {scannerTestResult.success ? (
                <CheckCircle2 size={14} aria-hidden="true" className="shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle size={14} aria-hidden="true" className="shrink-0 mt-0.5" />
              )}
              <span className="font-semibold">{scannerTestResult.message}</span>
            </div>
          )}
        </div>
      </fieldset>

      {/* Architecture Notes */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
        <div className="p-4 rounded-2xl bg-orange-50/60 dark:bg-orange-950/20 border border-orange-100 dark:border-orange-900/40">
          <p className="text-orange-800 dark:text-orange-300 font-bold text-xs mb-1">
            Automatic SSL &amp; Custom Domains
          </p>
          <p className="text-[11px] text-orange-800/80 dark:text-orange-300/80 leading-relaxed">
            When churches connect their own domain (e.g. <code>www.gracechurch.org</code>), Cloudflare for SaaS
            verifies ownership and provisions/renews DV SSL certificates automatically.
          </p>
        </div>

        <div className="p-4 rounded-2xl bg-indigo-50/60 dark:bg-indigo-950/20 border border-indigo-100 dark:border-indigo-900/40">
          <p className="text-indigo-800 dark:text-indigo-300 font-bold text-xs mb-1">
            Sunday-Morning Edge Resilience
          </p>
          <p className="text-[11px] text-indigo-800/80 dark:text-indigo-300/80 leading-relaxed">
            Published sites serve from immutable snapshots with <code>stale-if-error=86400</code> and per-church{' '}
            <code>Cache-Tag</code> headers, purged automatically on publish or 1-click rollback.
          </p>
        </div>

        <div className="p-4 rounded-2xl bg-emerald-50/60 dark:bg-emerald-950/20 border border-emerald-100 dark:border-emerald-900/40">
          <p className="text-emerald-800 dark:text-emerald-300 font-bold text-xs mb-1">
            Instant Live Updates
          </p>
          <p className="text-[11px] text-emerald-800/80 dark:text-emerald-300/80 leading-relaxed">
            Saving here writes to Firestore <code>system/settings</code> and takes effect immediately across Website
            Studio and <code>church-sites</code> without redeploying Cloud Run.
          </p>
        </div>
      </div>

      {/* Save Action Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-4 border-t border-slate-100 dark:border-slate-800">
        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          Saved to global system configuration and applied across all church websites (with Cloud Run environment
          variables as fallbacks).
        </p>
        <button
          type="submit"
          disabled={isSaving}
          className="bg-indigo-600 hover:bg-indigo-700 text-white px-8 py-3 rounded-xl font-black text-xs uppercase tracking-wider transition-all disabled:opacity-50 shadow-md shadow-indigo-500/20 flex items-center justify-center gap-2 shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
        >
          {isSaving ? (
            <>
              <span className="animate-spin inline-block w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full" />
              <span>Saving...</span>
            </>
          ) : (
            <span>Save Website Builder Settings</span>
          )}
        </button>
      </div>
    </form>
  );
};
