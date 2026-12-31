/**
 * Multi-Tenant Publishing, Custom Domains (Cloudflare for SaaS DNS Wizard),
 * Legacy 301 Redirects, and 1-Click Snapshot Rollback Panel.
 */
import React, { useMemo, useState } from 'react';
import {
  Globe,
  CheckCircle2,
  Clock,
  AlertCircle,
  RefreshCw,
  Trash2,
  Plus,
  RotateCcw,
  ExternalLink,
  ShieldCheck,
  Loader2,
  ArrowRight,
  Maximize2,
} from 'lucide-react';
import { getAuthJsonHeaders } from '../../services/authHeaders';
import { buildDomainDnsPlan } from '../../shared/siteDnsHelper';
import type { ChurchSiteConfig, SiteDomainEntry, SiteRedirectRule } from '../../types/siteBuilder';
import { DomainDnsSetupModal } from './DomainDnsSetupModal';

interface SiteDomainsPanelProps {
  churchId: string;
  config: ChurchSiteConfig;
  snapshots: Array<{ version: number; publishedAt: string; themeId: string; pageCount: number }>;
  subdomainBase: string;
  cnameTarget: string;
  rendererBaseUrl?: string;
  cloudflareConfigured?: boolean;
  onConfigChange: (updated: ChurchSiteConfig) => void;
  onRefreshStudio: () => Promise<void>;
}

export const SiteDomainsPanel: React.FC<SiteDomainsPanelProps> = ({
  churchId,
  config,
  snapshots,
  subdomainBase,
  cnameTarget,
  rendererBaseUrl = 'https://church-sites-420611303326.us-central1.run.app',
  cloudflareConfigured = false,
  onConfigChange,
  onRefreshStudio,
}) => {
  const [subdomainInput, setSubdomainInput] = useState(config.subdomain || '');
  const [savingSub, setSavingSub] = useState(false);

  const [newHostname, setNewHostname] = useState('');
  const [addingDomain, setAddingDomain] = useState(false);
  const [verifyingHost, setVerifyingHost] = useState<string | null>(null);
  const [rollingBackVer, setRollingBackVer] = useState<number | null>(null);
  const [statusMsg, setStatusMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [activeDnsHostname, setActiveDnsHostname] = useState<string | null>(null);
  const [modalVerifyFeedback, setModalVerifyFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [newFromPath, setNewFromPath] = useState('');
  const [newToPath, setNewToPath] = useState('/');

  const activeDnsDomain = useMemo(
    () => (config.domains || []).find(d => d.hostname === activeDnsHostname) || null,
    [config.domains, activeDnsHostname]
  );

  const openDnsModal = (hostname: string) => {
    setModalVerifyFeedback(null);
    setActiveDnsHostname(hostname);
  };

  const handleSaveSubdomain = async () => {
    setSavingSub(true);
    setStatusMsg(null);
    try {
      const headers = await getAuthJsonHeaders();
      const resp = await fetch('/api/site-builder/config', {
        method: 'PUT',
        headers,
        body: JSON.stringify({ churchId, patch: { subdomain: subdomainInput } }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Could not update subdomain');
      onConfigChange(json.config);
      setStatusMsg({ type: 'ok', text: `Subdomain updated to ${json.config.subdomain}.${subdomainBase}` });
    } catch (err: any) {
      setStatusMsg({ type: 'err', text: err?.message || 'Failed to save subdomain' });
    } finally {
      setSavingSub(false);
    }
  };

  const handleAddCustomDomain = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newHostname.trim()) return;
    setAddingDomain(true);
    setStatusMsg(null);
    try {
      const headers = await getAuthJsonHeaders();
      const resp = await fetch('/api/site-builder/domains', {
        method: 'POST',
        headers,
        body: JSON.stringify({ churchId, hostname: newHostname.trim() }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Failed to add custom domain');
      const added: SiteDomainEntry = json.domain;
      setNewHostname('');
      onConfigChange({
        ...config,
        domains: [
          ...(config.domains || []).filter(d => d.hostname !== added.hostname),
          added,
        ],
      });
      setModalVerifyFeedback(null);
      setActiveDnsHostname(added.hostname);
      setStatusMsg({
        type: 'ok',
        text: `Added ${added.hostname}. Follow the DNS setup popup to connect your domain.`,
      });
    } catch (err: any) {
      setStatusMsg({ type: 'err', text: err?.message || 'Failed to add domain' });
    } finally {
      setAddingDomain(false);
    }
  };

  const handleVerifyDomain = async (hostname: string) => {
    setVerifyingHost(hostname);
    setStatusMsg(null);
    setModalVerifyFeedback(null);
    try {
      const headers = await getAuthJsonHeaders();
      const resp = await fetch('/api/site-builder/domains/verify', {
        method: 'POST',
        headers,
        body: JSON.stringify({ churchId, hostname }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Verification check failed');
      const updated: SiteDomainEntry = json.domain;
      onConfigChange({
        ...config,
        domains: (config.domains || []).map(d => (d.hostname === updated.hostname ? updated : d)),
      });
      const feedback: { type: 'ok' | 'err'; text: string } = {
        type: updated.status === 'active' ? 'ok' : 'err',
        text:
          updated.status === 'active'
            ? `${hostname} is verified with active SSL!`
            : updated.status === 'pending_ssl'
            ? `DNS detected for ${hostname}! Cloudflare is issuing your SSL certificate — check again in a couple minutes.`
            : updated.errorMessage || `DNS records for ${hostname} are still propagating (${updated.status}). Check again in 5–15 minutes.`,
      };
      setStatusMsg(feedback);
      if (activeDnsHostname === hostname) {
        setModalVerifyFeedback(feedback);
      }
    } catch (err: any) {
      const feedback = { type: 'err' as const, text: err?.message || 'Verification failed' };
      setStatusMsg(feedback);
      if (activeDnsHostname === hostname) {
        setModalVerifyFeedback(feedback);
      }
    } finally {
      setVerifyingHost(null);
    }
  };

  const handleRemoveDomain = async (hostname: string) => {
    if (!confirm(`Remove custom domain "${hostname}"?`)) return;
    try {
      const headers = await getAuthJsonHeaders();
      const resp = await fetch(
        `/api/site-builder/domains/${encodeURIComponent(hostname)}?churchId=${encodeURIComponent(churchId)}`,
        {
          method: 'DELETE',
          headers,
        }
      );
      if (!resp.ok) {
        const json = await resp.json().catch(() => null);
        throw new Error(json?.error || 'Failed to remove domain');
      }
      if (activeDnsHostname === hostname) {
        setActiveDnsHostname(null);
      }
      onConfigChange({
        ...config,
        domains: (config.domains || []).filter(d => d.hostname !== hostname),
      });
    } catch (err: any) {
      setStatusMsg({ type: 'err', text: err?.message || 'Failed to remove domain' });
    }
  };

  const handleSaveRedirects = async (nextRedirects: SiteRedirectRule[]) => {
    try {
      const headers = await getAuthJsonHeaders();
      const resp = await fetch('/api/site-builder/config', {
        method: 'PUT',
        headers,
        body: JSON.stringify({ churchId, patch: { redirects: nextRedirects } }),
      });
      const json = await resp.json();
      if (resp.ok && json.config) onConfigChange(json.config);
    } catch {
      // ignore
    }
  };

  const handleRollback = async (version: number) => {
    if (!confirm(`Immediately roll back the live public website to published version v${version}?`)) return;
    setRollingBackVer(version);
    setStatusMsg(null);
    try {
      const headers = await getAuthJsonHeaders();
      const resp = await fetch(`/api/site-builder/rollback/${version}`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ churchId, restoreDrafts: false }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Rollback failed');
      await onRefreshStudio();
      setStatusMsg({ type: 'ok', text: `Live website rolled back to v${version}.` });
    } catch (err: any) {
      setStatusMsg({ type: 'err', text: err?.message || 'Rollback failed' });
    } finally {
      setRollingBackVer(null);
    }
  };

  const renderStatusBadge = (d: SiteDomainEntry) => {
    if (d.status === 'active') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold">
          <CheckCircle2 size={11} /> Live &amp; SSL Active
        </span>
      );
    }
    if (d.status === 'pending_ssl') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300 text-[10px] font-bold">
          <Clock size={11} /> Issuing SSL
        </span>
      );
    }
    if (d.status === 'error') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-red-100 dark:bg-red-900/40 text-red-700 dark:text-red-300 text-[10px] font-bold">
          <AlertCircle size={11} /> Needs Attention
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300 text-[10px] font-bold">
        <Clock size={11} /> Pending DNS
      </span>
    );
  };

  return (
    <div className="space-y-6">
      {statusMsg && (
        <div
          className={`p-3 rounded-xl text-xs font-medium border ${
            statusMsg.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
              : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-800 text-red-800 dark:text-red-300'
          }`}
        >
          {statusMsg.text}
        </div>
      )}

      {/* 1. Instant Subdomain */}
      <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/40 space-y-3">
        <div className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-100">
          <Globe size={14} className="text-indigo-500" /> Free Instant Subdomain
        </div>
        <div className="flex items-center gap-1.5">
          <input
            type="text"
            value={subdomainInput}
            onChange={e => setSubdomainInput(e.target.value)}
            className="flex-1 min-w-0 px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
          />
          <span className="text-[11px] font-mono text-slate-500 shrink-0">.{subdomainBase}</span>
        </div>
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={handleSaveSubdomain}
            disabled={savingSub}
            className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition disabled:opacity-50"
          >
            {savingSub ? 'Saving...' : 'Claim Subdomain'}
          </button>
          {config.subdomain && (
            <a
              href={
                cloudflareConfigured
                  ? `https://${config.subdomain}.${subdomainBase}`
                  : `${rendererBaseUrl.replace(/\/$/, '')}/s/${config.subdomain}`
              }
              target="_blank"
              rel="noopener noreferrer"
              className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 inline-flex items-center gap-1"
            >
              Open Live Site <ExternalLink size={11} />
            </a>
          )}
        </div>
        {!cloudflareConfigured && config.subdomain && (
          <p className="text-[10px] text-slate-500 leading-snug">
            Instant live URL: <span className="font-mono">{rendererBaseUrl}/s/{config.subdomain}</span>. Connect Cloudflare for SaaS to activate wildcard <code>.{subdomainBase}</code> &amp; custom domains.
          </p>
        )}
      </div>

      {/* 2. Custom Domains (Cloudflare for SaaS) */}
      <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 space-y-3.5">
        <div className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-100">
          <ShieldCheck size={14} className="text-emerald-500" /> Custom Domain (Auto-SSL)
        </div>
        <p className="text-[11px] text-slate-500 leading-relaxed">
          Connect your church&apos;s own domain (e.g. <code>www.vbcrowlett.com</code>). SSL certificates issue and renew automatically via Cloudflare for SaaS.
        </p>

        <form onSubmit={handleAddCustomDomain} className="flex gap-1.5">
          <input
            type="text"
            value={newHostname}
            onChange={e => setNewHostname(e.target.value)}
            placeholder="www.yourchurch.org"
            className="flex-1 min-w-0 px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
          />
          <button
            type="submit"
            disabled={addingDomain}
            className="px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-indigo-600 text-white text-xs font-bold inline-flex items-center gap-1 shrink-0"
          >
            {addingDomain ? <Loader2 size={12} className="animate-spin" /> : <Plus size={12} />} Add
          </button>
        </form>

        <div className="space-y-3">
          {(config.domains || []).map(d => {
            const plan = buildDomainDnsPlan(d, cnameTarget);
            const txtCount = plan.records.filter(r => r.type === 'TXT').length;
            return (
              <div
                key={d.hostname}
                className="p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="text-xs font-bold font-mono break-all leading-snug">{d.hostname}</span>
                  <div className="shrink-0">{renderStatusBadge(d)}</div>
                </div>

                {/* Compact DNS Record Summary + Prominent Popup Trigger */}
                <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 space-y-2">
                  <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                    <span className="px-1.5 py-0.5 rounded bg-indigo-100 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 font-mono font-bold">
                      CNAME ({plan.hostLabel})
                    </span>
                    {txtCount > 0 && (
                      <span className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 font-mono font-bold">
                        +{txtCount} TXT {txtCount === 1 ? 'record' : 'records'}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                    {d.status === 'active'
                      ? 'DNS records verified and HTTPS is live.'
                      : `Open full setup popup to copy your exact ${plan.records.length === 1 ? 'DNS record' : `${plan.records.length} DNS records`}.`}
                  </p>
                  {d.errorMessage && (
                    <p className="text-[10px] text-rose-600 dark:text-rose-400 leading-snug">
                      {d.errorMessage}
                    </p>
                  )}
                  <button
                    type="button"
                    onClick={() => openDnsModal(d.hostname)}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold shadow-xs transition"
                  >
                    <Maximize2 size={12} aria-hidden="true" />
                    View DNS Records &amp; Setup Guide
                  </button>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => handleVerifyDomain(d.hostname)}
                    disabled={verifyingHost === d.hostname}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-900/40 text-indigo-700 dark:text-indigo-300 text-[11px] font-bold hover:bg-indigo-100 transition disabled:opacity-50"
                  >
                    <RefreshCw size={11} className={verifyingHost === d.hostname ? 'animate-spin' : ''} />
                    Verify DNS &amp; SSL
                  </button>
                  <div className="flex items-center gap-1">
                    {d.status === 'active' && (
                      <a
                        href={`https://${d.hostname}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/30 transition"
                        title={`Open https://${d.hostname}`}
                        aria-label={`Open https://${d.hostname}`}
                      >
                        <ExternalLink size={13} />
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => handleRemoveDomain(d.hostname)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30 transition"
                      title="Remove domain"
                      aria-label={`Remove ${d.hostname}`}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 3. SEO 301 Redirects */}
      <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 space-y-3">
        <div className="text-xs font-bold text-slate-800 dark:text-slate-100">
          301 Legacy URL Redirects ({(config.redirects || []).length})
        </div>
        <p className="text-[11px] text-slate-500">
          Automatically preserves Google rankings from old page paths when switching domains.
        </p>
        <div className="space-y-1.5 max-h-40 overflow-y-auto">
          {(config.redirects || []).map(r => (
            <div
              key={r.id}
              className="flex items-center justify-between gap-2 text-[11px] font-mono px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800"
            >
              <span className="truncate flex items-center gap-1">
                {r.fromPath} <ArrowRight size={10} /> {r.toPath}
              </span>
              <button
                type="button"
                onClick={() =>
                  handleSaveRedirects((config.redirects || []).filter(item => item.id !== r.id))
                }
                className="text-slate-400 hover:text-red-500 shrink-0"
              >
                <Trash2 size={12} />
              </button>
            </div>
          ))}
        </div>
        <div className="flex gap-1.5">
          <input
            type="text"
            value={newFromPath}
            onChange={e => setNewFromPath(e.target.value)}
            placeholder="/old-path"
            className="w-1/2 px-2 py-1.5 text-[11px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
          />
          <input
            type="text"
            value={newToPath}
            onChange={e => setNewToPath(e.target.value)}
            placeholder="/visit"
            className="w-1/2 px-2 py-1.5 text-[11px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
          />
          <button
            type="button"
            onClick={() => {
              if (!newFromPath.trim()) return;
              const next: SiteRedirectRule[] = [
                ...(config.redirects || []),
                {
                  id: `redir_${Date.now()}`,
                  fromPath: newFromPath.startsWith('/') ? newFromPath.trim() : `/${newFromPath.trim()}`,
                  toPath: newToPath.startsWith('/') ? newToPath.trim() : `/${newToPath.trim()}`,
                  statusCode: 301,
                },
              ];
              handleSaveRedirects(next);
              setNewFromPath('');
            }}
            className="px-2.5 py-1.5 rounded-lg bg-slate-800 text-white text-[11px] font-bold shrink-0"
          >
            <Plus size={12} />
          </button>
        </div>
      </div>

      {/* 4. Published Snapshots & 1-Click Rollback */}
      <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 space-y-3">
        <div className="text-xs font-bold text-slate-800 dark:text-slate-100">
          Published History &amp; 1-Click Rollback
        </div>
        {snapshots.length === 0 ? (
          <p className="text-[11px] text-slate-500">
            No published snapshots yet. Click <strong>Publish Live</strong> in the top bar when ready.
          </p>
        ) : (
          <div className="space-y-2">
            {snapshots.map(s => (
              <div
                key={s.version}
                className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800 text-xs"
              >
                <div>
                  <div className="font-bold flex items-center gap-1.5">
                    v{s.version}
                    {config.publishedVersion === s.version && (
                      <span className="px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300 text-[9px] font-bold">
                        LIVE
                      </span>
                    )}
                  </div>
                  <div className="text-[10px] text-slate-500">
                    {new Date(s.publishedAt).toLocaleString()} · {s.themeId}
                  </div>
                </div>
                {config.publishedVersion !== s.version && (
                  <button
                    type="button"
                    onClick={() => handleRollback(s.version)}
                    disabled={rollingBackVer === s.version}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-600 text-[11px] font-semibold hover:bg-white dark:hover:bg-slate-700 transition"
                  >
                    <RotateCcw size={11} /> Restore
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {activeDnsDomain && (
        <DomainDnsSetupModal
          domain={activeDnsDomain}
          fallbackCnameTarget={cnameTarget}
          cloudflareConfigured={cloudflareConfigured}
          verifying={verifyingHost === activeDnsDomain.hostname}
          verifyFeedback={modalVerifyFeedback}
          onVerify={handleVerifyDomain}
          onClose={() => {
            setActiveDnsHostname(null);
            setModalVerifyFeedback(null);
          }}
        />
      )}
    </div>
  );
};
