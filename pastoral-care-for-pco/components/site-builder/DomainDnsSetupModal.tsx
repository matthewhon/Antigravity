/**
 * Spacious native <dialog> popup showing exact DNS records required to connect
 * a church's custom domain (Cloudflare for SaaS), with 1-click Copy buttons for
 * every field, relative vs. full Host clarity, registrar gotchas, and live DNS
 * verification right inside the modal.
 */
import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardCopy,
  Clock,
  Copy,
  ExternalLink,
  Globe,
  Info,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { buildDomainDnsPlan } from '../../shared/siteDnsHelper';
import type { SiteDomainEntry } from '../../types/siteBuilder';

interface DomainDnsSetupModalProps {
  domain: SiteDomainEntry;
  fallbackCnameTarget: string;
  cloudflareConfigured?: boolean;
  verifying: boolean;
  verifyFeedback?: { type: 'ok' | 'err'; text: string } | null;
  onVerify: (hostname: string) => Promise<void>;
  onClose: () => void;
}

export const DomainDnsSetupModal: React.FC<DomainDnsSetupModalProps> = ({
  domain,
  fallbackCnameTarget,
  cloudflareConfigured = false,
  verifying,
  verifyFeedback,
  onVerify,
  onClose,
}) => {
  const titleId = useId();
  const tableCaptionId = useId();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [statusAnnouncement, setStatusAnnouncement] = useState('');

  const plan = useMemo(
    () => buildDomainDnsPlan(domain, fallbackCnameTarget),
    [domain, fallbackCnameTarget]
  );

  // Open native modal <dialog> on mount & wire Safari light-dismiss fallback
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (!dialog.open) {
      dialog.showModal();
    }

    const handleClose = () => {
      dialog.returnValue = '';
      onClose();
    };
    dialog.addEventListener('close', handleClose);

    let cleanupLightDismiss: (() => void) | undefined;
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      const isOutside = (e: PointerEvent) => {
        const rect = dialog.getBoundingClientRect();
        return (
          e.clientX < rect.left ||
          e.clientX > rect.right ||
          e.clientY < rect.top ||
          e.clientY > rect.bottom
        );
      };
      let pressedOutside = false;
      const onPointerDown = (e: PointerEvent) => {
        pressedOutside = isOutside(e);
      };
      const onPointerUp = (e: PointerEvent) => {
        if (pressedOutside && isOutside(e)) {
          dialog.close();
        }
        pressedOutside = false;
      };
      dialog.addEventListener('pointerdown', onPointerDown);
      dialog.addEventListener('pointerup', onPointerUp);
      cleanupLightDismiss = () => {
        dialog.removeEventListener('pointerdown', onPointerDown);
        dialog.removeEventListener('pointerup', onPointerUp);
      };
    }

    return () => {
      dialog.removeEventListener('close', handleClose);
      cleanupLightDismiss?.();
    };
  }, [onClose]);

  const requestClose = () => {
    const dialog = dialogRef.current;
    if (dialog?.open) {
      dialog.close();
    } else {
      onClose();
    }
  };

  const copyField = async (id: string, value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(id);
      setStatusAnnouncement(`Copied ${label}`);
      window.setTimeout(() => {
        setCopiedId(prev => (prev === id ? null : prev));
      }, 2200);
    } catch {
      setStatusAnnouncement(`Could not copy ${label}. Please select and copy it manually.`);
    }
  };

  const renderStatusPill = () => {
    if (domain.status === 'active') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-xs font-bold">
          <CheckCircle2 size={13} aria-hidden="true" /> Live &amp; SSL Active
        </span>
      );
    }
    if (domain.status === 'pending_ssl') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-blue-100 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 text-xs font-bold">
          <Clock size={13} aria-hidden="true" /> Issuing SSL Certificate
        </span>
      );
    }
    if (domain.status === 'error') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 text-xs font-bold">
          <AlertCircle size={13} aria-hidden="true" /> Needs Attention
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-xs font-bold">
        <Clock size={13} aria-hidden="true" /> Pending DNS Setup
      </span>
    );
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      className="dns-setup-dialog"
      {...({ closedby: 'any' } as any)}
    >
      <div className="w-full max-h-[min(90dvh,54rem)] bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col">
        <div className="sr-only" aria-live="polite" aria-atomic="true">
          {statusAnnouncement}
        </div>

        {/* ── Modal Header ──────────────────────────────────────────── */}
        <div className="shrink-0 px-5 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-950/60 flex items-start justify-between gap-4">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-indigo-100 dark:bg-indigo-950/70 text-indigo-600 dark:text-indigo-400 shrink-0">
                <Globe size={15} aria-hidden="true" />
              </span>
              <h1
                id={titleId}
                className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white tracking-tight break-all"
              >
                DNS Setup for <span className="font-mono text-indigo-600 dark:text-indigo-400">{plan.hostname}</span>
              </h1>
              {renderStatusPill()}
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Add {plan.records.length === 1 ? 'this DNS record' : `these ${plan.records.length} DNS records`} at your domain provider (GoDaddy, Cloudflare, Namecheap, Squarespace, etc.) to connect your church website with automatic HTTPS.
            </p>
          </div>
          <button
            type="button"
            onClick={requestClose}
            aria-label="Close DNS setup instructions"
            className="p-2 rounded-xl text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800 transition shrink-0"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        {/* ── Scrollable Body ───────────────────────────────────────── */}
        <div className="flex-1 overflow-y-auto px-5 sm:px-6 py-5 space-y-5">
          {/* Verification feedback / active status / error banner */}
          {verifyFeedback && (
            <div
              className={`p-3.5 rounded-xl border text-xs font-medium flex items-start gap-2.5 ${
                verifyFeedback.type === 'ok'
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                  : 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
              }`}
            >
              {verifyFeedback.type === 'ok' ? (
                <CheckCircle2 size={16} className="shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              ) : (
                <AlertCircle size={16} className="shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
              )}
              <span>{verifyFeedback.text}</span>
            </div>
          )}

          {!verifyFeedback && domain.status === 'active' && (
            <div className="p-3.5 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-xs text-emerald-900 dark:text-emerald-200 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 font-semibold">
                <ShieldCheck size={16} className="text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
                <span>DNS is verified and your SSL certificate is active. Your church website is live!</span>
              </div>
              <a
                href={`https://${plan.hostname}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-bold text-emerald-700 dark:text-emerald-300 underline hover:opacity-80"
              >
                Visit https://{plan.hostname} <ExternalLink size={12} aria-hidden="true" />
              </a>
            </div>
          )}

          {!verifyFeedback && domain.status === 'pending_ssl' && (
            <div className="p-3.5 rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 text-xs text-blue-900 dark:text-blue-200 flex items-start gap-2.5">
              <Clock size={16} className="text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                Your domain is connected and Cloudflare is issuing your automatic SSL certificate. This usually finishes in 1–5 minutes — click <strong>Verify DNS &amp; SSL</strong> again shortly.
              </span>
            </div>
          )}

          {domain.errorMessage && !verifyFeedback && (
            <div className="p-3.5 rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-800 dark:text-rose-200 flex items-start gap-2.5">
              <AlertCircle size={16} className="text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <div className="font-bold">Last verification check</div>
                <div className="mt-0.5">{domain.errorMessage}</div>
              </div>
            </div>
          )}

          {!cloudflareConfigured && (
            <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-xs text-slate-700 dark:text-slate-300 flex items-start gap-2.5">
              <Info size={15} className="text-indigo-500 shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                Automatic SSL via Cloudflare for SaaS is not configured on this platform yet, so verification checks the CNAME record directly.
              </span>
            </div>
          )}

          {/* 3-Step Quick Overview */}
          <ol className="grid sm:grid-cols-3 gap-2.5">
            {[
              {
                step: '1',
                title: 'Open DNS settings',
                desc: `Sign in where ${plan.rootDomain} DNS is managed (GoDaddy, Cloudflare, Namecheap, Squarespace).`,
              },
              {
                step: '2',
                title: `Add ${plan.records.length === 1 ? 'the DNS record' : `all ${plan.records.length} records`}`,
                desc: 'Copy each Name / Host and Value below. Remove any conflicting A or CNAME on the same host.',
              },
              {
                step: '3',
                title: 'Verify & activate SSL',
                desc: 'Wait 5–15 minutes for DNS propagation, then click Verify DNS & SSL below.',
              },
            ].map(item => (
              <li
                key={item.step}
                className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-800/40 flex items-start gap-2.5"
              >
                <span className="w-5 h-5 rounded-full bg-indigo-600 text-white text-[11px] font-extrabold flex items-center justify-center shrink-0 mt-0.5">
                  {item.step}
                </span>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-900 dark:text-white">{item.title}</div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5 leading-snug">
                    {item.desc}
                  </p>
                </div>
              </li>
            ))}
          </ol>

          {/* ── Records Table Card ──────────────────────────────────── */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden bg-white dark:bg-slate-950/40">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/80 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 id={tableCaptionId} className="text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                  DNS Records to Add ({plan.records.length})
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  Use the <strong>Name / Host</strong> column for GoDaddy, Cloudflare, Namecheap &amp; Squarespace (they add <code className="font-mono">.{plan.rootDomain}</code> automatically).
                </p>
              </div>
              <button
                type="button"
                onClick={() => copyField('all-summary', plan.plainTextSummary, 'all DNS instructions')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 transition shrink-0"
              >
                {copiedId === 'all-summary' ? (
                  <>
                    <Check size={13} className="text-emerald-500" aria-hidden="true" /> Copied All
                  </>
                ) : (
                  <>
                    <ClipboardCopy size={13} aria-hidden="true" /> Copy All for Email / IT
                  </>
                )}
              </button>
            </div>

            <div
              tabIndex={0}
              role="region"
              aria-labelledby={tableCaptionId}
              className="dns-table-wrapper"
            >
              <table className="dns-records-table text-left">
                <thead>
                  <tr className="bg-slate-100/80 dark:bg-slate-900 text-[10px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    <th scope="col" className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 w-36">
                      Type
                    </th>
                    <th scope="col" className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800">
                      Name / Host
                    </th>
                    <th scope="col" className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800">
                      Value / Points To
                    </th>
                    <th scope="col" className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 w-44">
                      TTL &amp; Proxy
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {plan.records.map(rec => {
                    const hostCopyId = `${rec.id}-host`;
                    const fqdnCopyId = `${rec.id}-fqdn`;
                    const valCopyId = `${rec.id}-val`;
                    const showFqdn = rec.fqdn !== rec.host;

                    return (
                      <tr key={rec.id} className="align-top hover:bg-slate-50/70 dark:hover:bg-slate-900/40 transition-colors">
                        {/* Type + Purpose */}
                        <th scope="row" className="px-4 py-3.5 font-normal">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`inline-flex items-center px-2.5 py-0.5 rounded-md font-mono text-xs font-extrabold ${
                                rec.type === 'CNAME'
                                  ? 'bg-indigo-100 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800'
                                  : 'bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800'
                              }`}
                            >
                              {rec.type}
                            </span>
                            {rec.required && (
                              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                Required
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-300 mt-1.5">
                            {rec.purpose}
                          </div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                            {rec.description}
                          </p>
                        </th>

                        {/* Name / Host */}
                        <td className="px-4 py-3.5">
                          <div className="flex items-start justify-between gap-2 p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                            <code className="font-mono text-xs font-bold text-slate-900 dark:text-white break-all select-all">
                              {rec.host}
                            </code>
                            <button
                              type="button"
                              onClick={() => copyField(hostCopyId, rec.host, `${rec.type} Name / Host`)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-indigo-400 text-[11px] font-bold text-slate-700 dark:text-slate-200 transition shrink-0"
                              aria-label={`Copy ${rec.type} Name ${rec.host}`}
                            >
                              {copiedId === hostCopyId ? (
                                <>
                                  <Check size={12} className="text-emerald-500" aria-hidden="true" /> Copied
                                </>
                              ) : (
                                <>
                                  <Copy size={12} aria-hidden="true" /> Copy
                                </>
                              )}
                            </button>
                          </div>
                          {showFqdn && (
                            <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                              <span className="break-all">
                                Full name:{' '}
                                <code className="font-mono text-slate-700 dark:text-slate-300 select-all">
                                  {rec.fqdn}
                                </code>
                              </span>
                              <button
                                type="button"
                                onClick={() => copyField(fqdnCopyId, rec.fqdn, `${rec.type} full name`)}
                                className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline shrink-0"
                                aria-label={`Copy full name ${rec.fqdn}`}
                              >
                                {copiedId === fqdnCopyId ? 'Copied!' : 'Copy full'}
                              </button>
                            </div>
                          )}
                        </td>

                        {/* Value / Points To */}
                        <td className="px-4 py-3.5">
                          <div className="flex items-start justify-between gap-2 p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                            <code className="font-mono text-xs font-bold text-slate-900 dark:text-white break-all select-all">
                              {rec.value}
                            </code>
                            <button
                              type="button"
                              onClick={() => copyField(valCopyId, rec.value, `${rec.type} Value`)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-indigo-400 text-[11px] font-bold text-slate-700 dark:text-slate-200 transition shrink-0"
                              aria-label={`Copy ${rec.type} Value ${rec.value}`}
                            >
                              {copiedId === valCopyId ? (
                                <>
                                  <Check size={12} className="text-emerald-500" aria-hidden="true" /> Copied
                                </>
                              ) : (
                                <>
                                  <Copy size={12} aria-hidden="true" /> Copy
                                </>
                              )}
                            </button>
                          </div>
                        </td>

                        {/* TTL & Proxy */}
                        <td className="px-4 py-3.5 text-xs">
                          <div className="font-semibold text-slate-800 dark:text-slate-200">{rec.ttl}</div>
                          {rec.proxyNote && (
                            <div className="mt-1.5 inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-slate-100 dark:bg-slate-800 text-[11px] font-semibold text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                              <span
                                className="w-2 h-2 rounded-full bg-slate-400 shrink-0"
                                aria-hidden="true"
                              />
                              <span>{rec.proxyNote}</span>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* ── Context-Aware Root / www Guidance ──────────────────── */}
          {plan.isApex ? (
            <div className="p-4 rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/80 dark:bg-amber-950/30 flex items-start gap-3">
              <AlertTriangle size={18} className="text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="text-xs text-amber-950 dark:text-amber-200 space-y-1.5 leading-relaxed">
                <div className="font-extrabold">Using a root domain ({plan.hostname} without &quot;www&quot;)</div>
                <p>
                  Some registrars (like <strong>GoDaddy</strong>, <strong>Squarespace</strong>, and <strong>Namecheap BasicDNS</strong>) do not allow a <code className="font-mono font-bold">CNAME</code> record on <code className="font-mono font-bold">@</code>. Root <code className="font-mono font-bold">CNAME</code> / <code className="font-mono font-bold">ALIAS</code> works on <strong>Cloudflare</strong>, <strong>Porkbun</strong>, <strong>DNSimple</strong>, and <strong>Route 53</strong>.
                </p>
                <p>
                  If your registrar rejects <code className="font-mono font-bold">CNAME @</code>, add{' '}
                  <strong className="font-mono">www.{plan.hostname}</strong> as your custom domain here instead, and turn on Domain Forwarding in your registrar from{' '}
                  <span className="font-mono">{plan.hostname}</span> &rarr;{' '}
                  <span className="font-mono">https://www.{plan.hostname}</span>.
                </p>
              </div>
            </div>
          ) : plan.isWww ? (
            <div className="p-3.5 rounded-xl border border-indigo-200/80 dark:border-indigo-900/60 bg-indigo-50/60 dark:bg-indigo-950/25 flex items-start gap-2.5 text-xs text-indigo-950 dark:text-indigo-200 leading-relaxed">
              <Info size={16} className="text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <strong>Optional tip for visitors who skip &quot;www&quot;:</strong> In your registrar&apos;s Forwarding settings, forward{' '}
                <code className="font-mono font-semibold">{plan.rootDomain}</code> &rarr;{' '}
                <code className="font-mono font-semibold">https://{plan.hostname}</code> (301 Permanent) so both addresses open your church website cleanly.
              </div>
            </div>
          ) : null}

          {/* ── Quick Registrar Gotchas ─────────────────────────────── */}
          <div className="grid sm:grid-cols-3 gap-3 text-xs">
            <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/30 space-y-1">
              <div className="font-bold text-slate-900 dark:text-white">Cloudflare DNS Users</div>
              <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                Set the <code className="font-mono font-semibold">CNAME</code> proxy toggle to{' '}
                <strong>DNS Only (gray cloud)</strong> — not Proxied (orange cloud) — so SSL activation succeeds.
              </p>
            </div>
            <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/30 space-y-1">
              <div className="font-bold text-slate-900 dark:text-white">Replace Conflicting Records</div>
              <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                If you already have an old <code className="font-mono font-semibold">A</code> or{' '}
                <code className="font-mono font-semibold">CNAME</code> record for{' '}
                <code className="font-mono font-semibold">{plan.hostLabel}</code>, edit or delete it first — DNS only allows one CNAME per host.
              </p>
            </div>
            <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/30 space-y-1">
              <div className="font-bold text-slate-900 dark:text-white">Propagation Time</div>
              <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                Most DNS updates appear in <strong>5–15 minutes</strong> (occasionally up to 24 hours). Click{' '}
                <strong>Verify DNS &amp; SSL</strong> anytime to re-check.
              </p>
            </div>
          </div>
        </div>

        {/* ── Modal Footer ──────────────────────────────────────────── */}
        <div className="shrink-0 px-5 sm:px-6 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-950/60 flex flex-wrap items-center justify-between gap-3">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            {domain.lastCheckedAt ? (
              <span>Last checked: {new Date(domain.lastCheckedAt).toLocaleString()}</span>
            ) : (
              <span>Ready to verify once records are saved at your registrar.</span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void onVerify(domain.hostname)}
              disabled={verifying}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-xs transition disabled:opacity-50"
            >
              <RefreshCw size={13} className={verifying ? 'animate-spin' : ''} aria-hidden="true" />
              {verifying ? 'Checking DNS & SSL…' : 'Verify DNS & SSL'}
            </button>
            <button
              type="button"
              onClick={requestClose}
              className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 transition"
            >
              Done
            </button>
          </div>
        </div>
      </div>
    </dialog>
  );
};
