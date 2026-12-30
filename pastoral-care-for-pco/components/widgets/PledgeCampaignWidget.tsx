import React, { useEffect, useState, useMemo } from 'react';
import { 
  Target, Award, Calendar, DollarSign, Users, Clock, ArrowRight, 
  CheckCircle2, Sparkles, Heart, AlertCircle, Loader2, X, ExternalLink 
} from 'lucide-react';
import { format, differenceInDays, addMonths } from 'date-fns';
import {
  sanitizePledgeActionHref,
  sanitizePledgeCustomButtons,
} from '../../shared/siteToolHelpers';
import type { PledgeCampaignCustomButton } from '../../types/siteBuilder';

const apiBaseUrl = typeof window !== 'undefined' && window.location.origin && window.location.origin !== 'null'
  ? window.location.origin
  : (process.env.NODE_ENV === 'production'
    ? 'https://pastoralcare.barnabassoftware.com'
    : 'http://localhost:8080');

export const formatShortDate = (val?: string | number | Date | null): string => {
  if (!val) return '';
  try {
    if (typeof val === 'string') {
      const clean = val.trim();
      const isoMatch = clean.match(/^(\d{4})-(\d{2})-(\d{2})/);
      if (isoMatch) {
        const [, yyyy, mm, dd] = isoMatch;
        return `${mm}/${dd}/${yyyy.slice(-2)}`;
      }
    }
    const d = new Date(val);
    if (isNaN(d.getTime())) return String(val);
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    const yy = String(d.getFullYear()).slice(-2);
    return `${mm}/${dd}/${yy}`;
  } catch {
    return String(val);
  }
};

interface PledgeCampaignWidgetProps {
  churchId: string;
  campaignId?: string;
  graphicStyle?: 'progress_bar' | 'thermometer' | 'radial_gauge' | 'card_hero' | 'minimal';
  progressBasis?: 'both' | 'received' | 'pledged';
  color?: string;
  theme?: string;
  givingEmbedMode?: 'modal' | 'direct_link' | 'inline';
  showGivingButton?: boolean;
  givingButtonText?: string;
  givingButtonUrl?: string;
  pledgeButtonText?: string;
  allowOnlinePledging?: boolean;
  customButtons?: PledgeCampaignCustomButton[];
  showBanner?: boolean;
  showCountdown?: boolean;
  showDates?: boolean;
  showMilestones?: boolean;
  apiBaseUrl?: string;
  onNavigate?: (href: string) => void;
  scale?: string;
}

export function PledgeCampaignWidget({
  churchId,
  campaignId,
  graphicStyle: propGraphicStyle,
  progressBasis: propProgressBasis,
  color: propColor,
  theme: propTheme,
  givingEmbedMode: propGivingEmbedMode,
  showGivingButton: propShowGivingButton,
  givingButtonText: propGivingButtonText,
  givingButtonUrl: propGivingButtonUrl,
  pledgeButtonText: propPledgeButtonText,
  allowOnlinePledging: propAllowOnlinePledging,
  customButtons: propCustomButtons,
  showBanner = true,
  showCountdown = true,
  showDates = true,
  showMilestones = true,
  apiBaseUrl: propApiBaseUrl,
  onNavigate,
}: PledgeCampaignWidgetProps) {
  const effectiveApiBase = propApiBaseUrl !== undefined ? propApiBaseUrl : apiBaseUrl;
  const params = new URLSearchParams(typeof window !== 'undefined' ? window.location.search : '');
  const activeCampaignId = campaignId || params.get('campaignId') || '';
  
  const [campaign, setCampaign] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Pledge Form Modal State
  const [showPledgeModal, setShowPledgeModal] = useState(false);
  const [pledgeForm, setPledgeForm] = useState({
    firstName: '',
    lastName: '',
    email: '',
    phone: '',
    pledgeType: 'monthly' as 'one_time' | 'monthly',
    amount: '500',
    monthlyAmount: '100',
    durationMonths: 12,
    customDuration: '',
    jointGiverType: 'none',
    notes: ''
  });
  const [isSubmittingPledge, setIsSubmittingPledge] = useState(false);
  const [pledgeSubmitted, setPledgeSubmitted] = useState(false);
  const [submittedSummary, setSubmittedSummary] = useState('');
  const [pledgeError, setPledgeError] = useState<string | null>(null);

  // Load Church Center modal script if in modal mode
  useEffect(() => {
    const existing = document.querySelector('script[src="https://js.churchcenter.com/modal/v1"]');
    if (!existing) {
      const s = document.createElement('script');
      s.src = 'https://js.churchcenter.com/modal/v1';
      s.async = true;
      document.body.appendChild(s);
    }
  }, []);

  // Fetch campaign data with background polling & visibility sync
  useEffect(() => {
    let isMounted = true;

    const fetchCampaign = async (isSilent = false) => {
      if (!isSilent) setLoading(true);
      try {
        const url = activeCampaignId && activeCampaignId !== 'dynamic'
          ? `${effectiveApiBase}/api/public/pledge-campaign/${churchId}/${activeCampaignId}`
          : `${effectiveApiBase}/api/public/pledge-campaigns/${churchId}`;
        
        const res = await fetch(url, { cache: 'no-store' });
        const data = await res.json();
        if (!res.ok || data.error) throw new Error(data.error || 'Failed to load campaign');

        if (!isMounted) return;

        if (Array.isArray(data)) {
          const selected = activeCampaignId 
            ? data.find(c => String(c.id) === String(activeCampaignId)) || data[0]
            : data[0];
          setCampaign(selected || null);
        } else {
          setCampaign(data);
        }
      } catch (e: any) {
        if (!isSilent && isMounted) {
          setError(e.message);
        }
      } finally {
        if (!isSilent && isMounted) {
          setLoading(false);
        }
      }
    };

    // Initial load
    fetchCampaign(false);

    // Periodic silent auto-refresh every 60 seconds to keep live metrics synced
    const intervalId = setInterval(() => {
      fetchCampaign(true);
    }, 60000);

    // Refresh immediately when user returns to or focuses the tab
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        fetchCampaign(true);
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      isMounted = false;
      clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [churchId, activeCampaignId, effectiveApiBase]);

  // Color & mode themes
  const color = propColor || params.get('color') || campaign?.colorTheme || 'indigo';
  const theme = propTheme || params.get('theme') || campaign?.themeMode || campaign?.theme || 'light';
  const isDark = theme === 'dark';
  const COLOR_THEMES: Record<string, { bg: string; text: string; ring: string; border: string; bar: string; glow: string }> = {
    indigo: { bg: 'bg-indigo-600', text: 'text-indigo-600 dark:text-indigo-400', ring: 'ring-indigo-500', border: 'border-indigo-500', bar: 'from-indigo-600 to-indigo-400', glow: 'shadow-indigo-500/20' },
    blue:   { bg: 'bg-blue-600',   text: 'text-blue-600 dark:text-blue-400',     ring: 'ring-blue-500',   border: 'border-blue-500',   bar: 'from-blue-600 to-blue-400',     glow: 'shadow-blue-500/20' },
    emerald:{ bg: 'bg-emerald-600',text: 'text-emerald-600 dark:text-emerald-400', ring: 'ring-emerald-500',border: 'border-emerald-500',bar: 'from-emerald-600 to-emerald-400', glow: 'shadow-emerald-500/20' },
    amber:  { bg: 'bg-amber-600',  text: 'text-amber-600 dark:text-amber-400',   ring: 'ring-amber-500',  border: 'border-amber-500',  bar: 'from-amber-600 to-amber-400',   glow: 'shadow-amber-500/20' },
    rose:   { bg: 'bg-rose-600',   text: 'text-rose-600 dark:text-rose-400',     ring: 'ring-rose-500',   border: 'border-rose-500',   bar: 'from-rose-600 to-rose-400',     glow: 'shadow-rose-500/20' },
    violet: { bg: 'bg-violet-600', text: 'text-violet-600 dark:text-violet-400', ring: 'ring-violet-500', border: 'border-violet-500', bar: 'from-violet-600 to-violet-400', glow: 'shadow-violet-500/20' },
  };
  const activeTheme = COLOR_THEMES[color] || COLOR_THEMES.indigo;

  const graphicStyle = propGraphicStyle || params.get('graphicStyle') || campaign?.graphicStyle || 'progress_bar';
  const rawBasis = propProgressBasis || params.get('progressBasis') || campaign?.progressBasis || 'both';
  const progressBasis: 'both' | 'received' | 'pledged' =
    rawBasis === 'received' || rawBasis === 'pledged' ? rawBasis : 'both';
  const givingBtnText = propGivingButtonText || params.get('givingBtnText') || campaign?.givingButtonText || 'Give to Campaign';
  const pledgeBtnText = propPledgeButtonText || params.get('pledgeBtnText') || campaign?.pledgeButtonText || 'Pledge Now';
  const allowPledges = propAllowOnlinePledging ?? (params.get('allowPledges') !== 'false' && campaign?.allowOnlinePledging !== false);
  const customGiveUrl = sanitizePledgeActionHref(propGivingButtonUrl || params.get('givingButtonUrl') || campaign?.givingButtonUrl);
  const effectiveGiveUrl = customGiveUrl || sanitizePledgeActionHref(campaign?.churchCenterUrl) || 'https://churchcenter.com/giving';
  const showGivingBtn =
    propShowGivingButton ??
    (params.get('showGivingButton') !== 'false' && campaign?.showGivingButton !== false);
  const rawGivingMode = propGivingEmbedMode || params.get('givingMode') || campaign?.givingEmbedMode || 'modal';
  const givingMode = customGiveUrl && !/churchcenter\.com/i.test(customGiveUrl) ? 'direct_link' : rawGivingMode;
  const customButtons = useMemo(() => {
    if (Array.isArray(propCustomButtons) && propCustomButtons.length > 0) {
      return sanitizePledgeCustomButtons(propCustomButtons);
    }
    return sanitizePledgeCustomButtons(campaign?.customButtons);
  }, [propCustomButtons, campaign?.customButtons]);

  // Calculations
  const goalDollars = (campaign?.goalCents || 0) / 100;
  const pledgedDollars = (campaign?.totalPledgedCents || 0) / 100;
  const receivedDollars = (campaign?.totalReceivedCents || 0) / 100;

  const pledgedPercentNum = goalDollars > 0 ? Math.min(100, Math.round((pledgedDollars / goalDollars) * 100)) : 0;
  const receivedPercentNum = goalDollars > 0 ? Math.min(100, Math.round((receivedDollars / goalDollars) * 100)) : 0;
  const pledgedPercentStr = goalDollars > 0 ? ((pledgedDollars / goalDollars) * 100).toFixed(1) : '0';
  const receivedPercentStr = goalDollars > 0 ? ((receivedDollars / goalDollars) * 100).toFixed(1) : '0';

  // Real-time live countdown calculation (years, months, days, hours, minutes, seconds)
  const [timeLeft, setTimeLeft] = useState<{
    years: number;
    months: number;
    totalMonths: number;
    days: number;
    hours: number;
    minutes: number;
    seconds: number;
    hasEnded: boolean;
    formatted: string;
  } | null>(null);

  useEffect(() => {
    const endRaw = campaign?.endDate || campaign?.endsAt;
    if (!endRaw) {
      setTimeLeft(null);
      return;
    }

    let targetDate: Date;
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(endRaw).trim())) {
      const [y, m, d] = String(endRaw).trim().split('-').map(Number);
      targetDate = new Date(y, m - 1, d, 23, 59, 59, 999);
    } else {
      targetDate = new Date(endRaw);
    }

    if (isNaN(targetDate.getTime())) {
      setTimeLeft(null);
      return;
    }

    const updateCountdown = () => {
      const now = new Date();
      const diffMs = targetDate.getTime() - now.getTime();

      if (diffMs <= 0) {
        setTimeLeft({
          years: 0,
          months: 0,
          totalMonths: 0,
          days: 0,
          hours: 0,
          minutes: 0,
          seconds: 0,
          hasEnded: true,
          formatted: 'Campaign Ended'
        });
        return;
      }

      let temp = new Date(now.getTime());
      let totalMonths = 0;

      while (true) {
        const next = addMonths(temp, 1);
        if (next.getTime() <= targetDate.getTime()) {
          temp = next;
          totalMonths++;
        } else {
          break;
        }
      }

      const remainingMs = targetDate.getTime() - temp.getTime();
      const totalRemainingSeconds = Math.floor(remainingMs / 1000);
      const days = Math.floor(totalRemainingSeconds / (3600 * 24));
      const hours = Math.floor((totalRemainingSeconds % (3600 * 24)) / 3600);
      const minutes = Math.floor((totalRemainingSeconds % 3600) / 60);
      const seconds = totalRemainingSeconds % 60;

      const years = Math.floor(totalMonths / 12);
      const months = totalMonths % 12;

      const parts: string[] = [];
      if (years > 0) parts.push(`${years}y`);
      if (months > 0 || (years > 0 && (days > 0 || hours > 0))) parts.push(`${months}mo`);
      if (days > 0 || totalMonths > 0) parts.push(`${days}d`);
      parts.push(`${hours}h`);
      parts.push(`${String(minutes).padStart(2, '0')}m`);
      parts.push(`${String(seconds).padStart(2, '0')}s`);

      setTimeLeft({
        years,
        months,
        totalMonths,
        days,
        hours,
        minutes,
        seconds,
        hasEnded: false,
        formatted: parts.join(' ')
      });
    };

    updateCountdown();
    const interval = setInterval(updateCountdown, 1000);
    return () => clearInterval(interval);
  }, [campaign?.endDate, campaign?.endsAt]);

  // Current commitment calculation in form
  const effectiveMonths = pledgeForm.durationMonths || 1;
  const effectiveMonthlyAmount = parseFloat(pledgeForm.monthlyAmount) || 0;
  const calculatedTotalCommitment = pledgeForm.pledgeType === 'monthly'
    ? effectiveMonthlyAmount * effectiveMonths
    : (parseFloat(pledgeForm.amount) || 0);

  const handlePledgeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmittingPledge(true);
    setPledgeError(null);

    try {
      const payload = {
        firstName: pledgeForm.firstName,
        lastName: pledgeForm.lastName,
        email: pledgeForm.email,
        phone: pledgeForm.phone,
        pledgeType: pledgeForm.pledgeType,
        amount: String(calculatedTotalCommitment),
        monthlyAmount: pledgeForm.pledgeType === 'monthly' ? effectiveMonthlyAmount : null,
        durationMonths: pledgeForm.pledgeType === 'monthly' ? effectiveMonths : null,
        jointGiverType: pledgeForm.jointGiverType,
        notes: pledgeForm.notes
      };

      const res = await fetch(`${effectiveApiBase}/api/public/pledge-campaign/${churchId}/${campaign.id}/pledge`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok || data.error) throw new Error(data.error || 'Failed to submit pledge');

      const summaryText = pledgeForm.pledgeType === 'monthly'
        ? `$${effectiveMonthlyAmount.toFixed(2)}/month for ${effectiveMonths} months ($${calculatedTotalCommitment.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} total commitment)`
        : `$${calculatedTotalCommitment.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} one-time pledge`;

      setSubmittedSummary(summaryText);
      setPledgeSubmitted(true);

      // Update local state numbers
      const addedCents = Math.round(calculatedTotalCommitment * 100);
      setCampaign((prev: any) => ({
        ...prev,
        totalPledgedCents: (prev.totalPledgedCents || 0) + addedCents,
        pledgeCount: (prev.pledgeCount || 0) + 1
      }));
    } catch (err: any) {
      setPledgeError(err.message || 'Submission failed');
    } finally {
      setIsSubmittingPledge(false);
    }
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center p-12 text-slate-400">
        <Loader2 size={32} className="animate-spin mb-3 text-indigo-500" />
        <span className="text-sm font-medium">Loading Campaign Pledges...</span>
      </div>
    );
  }

  if (error || !campaign) {
    return (
      <div className="p-8 text-center border-2 border-dashed border-rose-200 dark:border-rose-900/30 rounded-2xl bg-rose-50 dark:bg-rose-900/10">
        <AlertCircle size={32} className="mx-auto text-rose-500 mb-2" />
        <h3 className="font-bold text-rose-700 dark:text-rose-400">Campaign Not Found</h3>
        <p className="text-xs text-rose-600 dark:text-rose-300 mt-1">{error || 'Please select an active pledge campaign.'}</p>
      </div>
    );
  }

  const heroImage = campaign.bannerUrl || campaign.imageUrl || null;
  const showReceived = progressBasis !== 'pledged';
  const showPledged = progressBasis !== 'received';
  const focusDollars = progressBasis === 'pledged' ? pledgedDollars : receivedDollars;
  const focusPctNum = progressBasis === 'pledged' ? pledgedPercentNum : receivedPercentNum;
  const focusPctStr = progressBasis === 'pledged' ? pledgedPercentStr : receivedPercentStr;
  const focusLabel = progressBasis === 'pledged' ? 'Pledged' : 'Given';

  const handleLinkNav = (e: React.MouseEvent, href: string, openInNewTab?: boolean) => {
    if (!openInNewTab && onNavigate && href.startsWith('/')) {
      e.preventDefault();
      onNavigate(href);
    }
  };

  const renderActionButtons = (compact = false) => {
    const padCls = compact ? 'py-2.5 px-4 text-xs rounded-xl' : 'py-4 px-6 text-base rounded-2xl';
    const hasPrimary = allowPledges || showGivingBtn;
    const hasAny = hasPrimary || customButtons.length > 0;
    if (!hasAny) return null;

    const btnButtons = customButtons.filter(b => b.style !== 'link');
    const linkButtons = customButtons.filter(b => b.style === 'link');

    return (
      <div className={compact ? 'space-y-2' : 'space-y-3 pt-4 border-t border-slate-200 dark:border-slate-800'}>
        {(hasPrimary || btnButtons.length > 0) && (
          <div className={`flex flex-wrap items-center ${compact ? 'gap-2' : 'gap-3'}`}>
            {allowPledges && (
              <button
                type="button"
                onClick={() => { setShowPledgeModal(true); setPledgeSubmitted(false); }}
                className={`${compact ? '' : 'flex-1 min-w-[180px]'} ${padCls} text-white font-extrabold transition shadow-lg flex items-center justify-center gap-2 hover:opacity-95 ${activeTheme.bg}`}
              >
                <Heart size={compact ? 14 : 18} /> {pledgeBtnText}
              </button>
            )}

            {showGivingBtn && (
              givingMode === 'modal' ? (
                <a
                  href={effectiveGiveUrl}
                  data-open-in-church-center-modal="true"
                  className={`${compact ? '' : 'flex-1 min-w-[180px]'} ${padCls} bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 text-white font-extrabold transition shadow-md flex items-center justify-center gap-2 text-center`}
                >
                  <DollarSign size={compact ? 14 : 18} className="text-emerald-400" /> {givingBtnText}
                </a>
              ) : (
                <a
                  href={effectiveGiveUrl}
                  target={/^https?:\/\//i.test(effectiveGiveUrl) ? '_blank' : undefined}
                  rel={/^https?:\/\//i.test(effectiveGiveUrl) ? 'noopener noreferrer' : undefined}
                  onClick={e => handleLinkNav(e, effectiveGiveUrl, /^https?:\/\//i.test(effectiveGiveUrl))}
                  className={`${compact ? '' : 'flex-1 min-w-[180px]'} ${padCls} bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 text-white font-extrabold transition shadow-md flex items-center justify-center gap-2 text-center`}
                >
                  <ExternalLink size={compact ? 14 : 18} className="text-emerald-400" /> {givingBtnText}
                </a>
              )
            )}

            {btnButtons.map(btn => {
              const cls =
                btn.style === 'primary'
                  ? `${activeTheme.bg} text-white shadow-md hover:opacity-95`
                  : btn.style === 'secondary'
                  ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white border border-slate-200 dark:border-slate-700 hover:bg-slate-200/80 dark:hover:bg-slate-700'
                  : 'border-2 border-slate-300 dark:border-slate-600 text-slate-800 dark:text-slate-100 hover:border-slate-400 dark:hover:border-slate-400';
              return (
                <a
                  key={btn.id}
                  href={btn.href}
                  target={btn.openInNewTab ? '_blank' : undefined}
                  rel={btn.openInNewTab ? 'noopener noreferrer' : undefined}
                  onClick={e => handleLinkNav(e, btn.href, btn.openInNewTab)}
                  className={`${padCls} ${cls} font-bold transition flex items-center justify-center gap-1.5 text-center`}
                >
                  <span>{btn.label}</span>
                  {btn.openInNewTab ? <ExternalLink size={compact ? 12 : 15} /> : <ArrowRight size={compact ? 12 : 15} />}
                </a>
              );
            })}
          </div>
        )}

        {linkButtons.length > 0 && (
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-1">
            {linkButtons.map(btn => (
              <a
                key={btn.id}
                href={btn.href}
                target={btn.openInNewTab ? '_blank' : undefined}
                rel={btn.openInNewTab ? 'noopener noreferrer' : undefined}
                onClick={e => handleLinkNav(e, btn.href, btn.openInNewTab)}
                className={`inline-flex items-center gap-1 text-xs font-bold underline underline-offset-4 hover:opacity-80 transition ${activeTheme.text}`}
              >
                <span>{btn.label}</span>
                {btn.openInNewTab ? <ExternalLink size={12} /> : <ArrowRight size={12} />}
              </a>
            ))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className={`w-full max-w-4xl mx-auto rounded-3xl overflow-hidden shadow-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 transition-all ${isDark ? 'dark text-white' : 'text-slate-900'}`}>
      {/* ─── Hero / Header Section (omitted in compact minimal mode) ── */}
      {showBanner && graphicStyle !== 'minimal' && (
      <div className={`relative overflow-hidden bg-slate-950 text-white ${graphicStyle === 'card_hero' ? 'min-h-[270px]' : 'min-h-[220px]'} flex flex-col justify-end p-6 md:p-8`}>
        {heroImage ? (
          <div className="absolute inset-0 z-0">
            <img src={heroImage} alt={campaign.name} className="w-full h-full object-cover opacity-45" />
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/60 to-slate-950/20" />
          </div>
        ) : (
          <div className="absolute inset-0 z-0 bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-950" />
        )}

        <div className="relative z-10 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-black uppercase tracking-wider bg-white/15 backdrop-blur-md border border-white/20 text-white">
              <Sparkles size={13} className="text-amber-400" /> Pledge Campaign
            </span>
            {campaign.fundName && (
              <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-bold bg-black/40 backdrop-blur-md border border-white/10 text-slate-200">
                <Target size={13} className="text-indigo-400" /> {campaign.fundName}
              </span>
            )}
            {showDates && (campaign.startDate || campaign.endDate || campaign.startsAt || campaign.endsAt) && (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-black/40 backdrop-blur-md border border-white/10 text-slate-300">
                <Calendar size={13} className="text-indigo-300" /> 
                {formatShortDate(campaign.startDate || campaign.startsAt) || 'Open'} → {formatShortDate(campaign.endDate || campaign.endsAt) || 'Ongoing'}
              </span>
            )}
            {showCountdown && timeLeft !== null && (
              <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold backdrop-blur-md border ${
                timeLeft.hasEnded
                  ? 'bg-rose-950/60 border-rose-500/30 text-rose-300'
                  : 'bg-black/40 border-white/10 text-amber-300'
              }`}>
                <Clock size={13} className={timeLeft.hasEnded ? 'text-rose-400' : 'text-amber-400 animate-pulse'} />
                <span className="font-mono font-black">{timeLeft.formatted}</span>
              </span>
            )}
          </div>

          <h1 className="text-2xl sm:text-4xl font-black tracking-tight drop-shadow-md text-white">
            {campaign.headline || campaign.name}
          </h1>

          {campaign.description && (
            <p className="text-sm sm:text-base text-slate-300 max-w-2xl leading-relaxed font-normal line-clamp-3">
              {campaign.description.replace(/<[^>]+>/g, '')}
            </p>
          )}
        </div>
      </div>
      )}

      {/* ─── Main Progress & Graphics Body ─────────────────────────── */}
      <div className={graphicStyle === 'minimal' ? 'p-5 sm:p-6 space-y-4' : 'p-6 md:p-8 space-y-8'}>

        {/* 0. VISUAL GRAPHIC: COMPACT MINIMAL BAR */}
        {graphicStyle === 'minimal' && (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg sm:text-xl font-black text-slate-900 dark:text-white">
                    {campaign.headline || campaign.name}
                  </h2>
                  {showCountdown && timeLeft && !timeLeft.hasEnded && (
                    <span className="text-[11px] font-mono font-bold px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300">
                      {timeLeft.formatted}
                    </span>
                  )}
                </div>
                <div className="text-xs font-bold text-slate-500 dark:text-slate-400 mt-0.5">
                  {showReceived && <span className="text-emerald-600 dark:text-emerald-400">${Math.round(receivedDollars).toLocaleString()} Given ({receivedPercentStr}%)</span>}
                  {showReceived && showPledged && ' · '}
                  {showPledged && <span className="text-indigo-600 dark:text-indigo-400">${Math.round(pledgedDollars).toLocaleString()} Pledged ({pledgedPercentStr}%)</span>}
                  {goalDollars > 0 && ` of $${Math.round(goalDollars).toLocaleString()}`}
                </div>
              </div>
              <div className="text-2xl font-black text-slate-900 dark:text-white shrink-0">
                {focusPctStr}%
              </div>
            </div>

            <div className="relative w-full h-3.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden border border-slate-200 dark:border-slate-700">
              {showPledged && pledgedPercentNum > 0 && (
                <div
                  className="absolute inset-y-0 left-0 rounded-full bg-indigo-400/50 dark:bg-indigo-500/45 transition-all duration-700"
                  style={{ width: `${Math.min(100, Math.max(4, pledgedPercentNum))}%` }}
                />
              )}
              {showReceived && receivedPercentNum > 0 && (
                <div
                  className={`relative h-full rounded-full bg-gradient-to-r ${activeTheme.bar} transition-all duration-700`}
                  style={{ width: `${Math.min(100, Math.max(4, receivedPercentNum))}%` }}
                />
              )}
            </div>
          </div>
        )}
        
        {/* 1. VISUAL GRAPHIC: GIVING THERMOMETER */}
        {graphicStyle === 'thermometer' && (
          <div className="bg-slate-50 dark:bg-slate-800/60 p-6 md:p-8 rounded-2xl border border-slate-200 dark:border-slate-700 flex flex-col md:flex-row items-center gap-8">
            {/* SVG Thermometer */}
            <div className="relative w-32 h-72 shrink-0 flex items-center justify-center">
              <svg viewBox="0 0 100 240" className="w-full h-full filter drop-shadow-lg">
                {/* Outer Glass Tube */}
                <rect x="35" y="20" width="30" height="160" rx="15" fill={isDark ? '#334155' : '#e2e8f0'} stroke={isDark ? '#475569' : '#cbd5e1'} strokeWidth="2" />
                {/* Outer Glass Bulb */}
                <circle cx="50" cy="195" r="30" fill={isDark ? '#334155' : '#e2e8f0'} stroke={isDark ? '#475569' : '#cbd5e1'} strokeWidth="2" />
                
                {/* Mercury Liquid Fill */}
                <defs>
                  <linearGradient id="mercuryGrad" x1="0" y1="1" x2="0" y2="0">
                    <stop offset="0%" stopColor="#10b981" />
                    <stop offset="100%" stopColor="#34d399" />
                  </linearGradient>
                  <linearGradient id="pledgeGrad" x1="0" y1="1" x2="0" y2="0">
                    <stop offset="0%" stopColor="#6366f1" />
                    <stop offset="100%" stopColor="#818cf8" />
                  </linearGradient>
                </defs>

                {/* Bulb Liquid */}
                <circle cx="50" cy="195" r="24" fill={progressBasis === 'pledged' ? 'url(#pledgeGrad)' : 'url(#mercuryGrad)'} />

                {/* Pledged Column */}
                {showPledged && pledgedPercentNum > 0 && (
                  <rect 
                    x="40" 
                    y={170 - (Math.min(100, pledgedPercentNum) / 100) * 140} 
                    width="20" 
                    height={(Math.min(100, pledgedPercentNum) / 100) * 140 + 10} 
                    rx="10" 
                    fill="url(#pledgeGrad)" 
                    opacity={progressBasis === 'pledged' ? '1' : '0.6'}
                    className="transition-all duration-1000"
                  />
                )}

                {/* Given / Received Liquid */}
                {showReceived && receivedPercentNum > 0 && (
                  <rect 
                    x="40" 
                    y={170 - (Math.min(100, receivedPercentNum) / 100) * 140} 
                    width="20" 
                    height={(Math.min(100, receivedPercentNum) / 100) * 140 + 10} 
                    rx="10" 
                    fill="url(#mercuryGrad)" 
                    className="transition-all duration-1000"
                  />
                )}

                {/* Tick marks */}
                {[0, 25, 50, 75, 100].map((t) => {
                  const y = 170 - (t / 100) * 140;
                  return (
                    <g key={t}>
                      <line x1="68" y1={y} x2="78" y2={y} stroke={isDark ? '#64748b' : '#94a3b8'} strokeWidth="2" />
                      <text x="82" y={y + 3} fontSize="8" fontWeight="bold" fill={isDark ? '#94a3b8' : '#64748b'}>{t}%</text>
                    </g>
                  );
                })}
              </svg>
            </div>

            {/* Thermometer Stats Breakdown */}
            <div className="flex-1 space-y-4 text-center md:text-left">
              <div>
                <span className="text-xs font-extrabold uppercase tracking-widest text-emerald-600 dark:text-emerald-400">
                  {progressBasis === 'pledged' ? 'Total Pledged Toward Goal' : 'Total Given Toward Fund'}
                </span>
                <div className="text-4xl sm:text-5xl font-black text-slate-900 dark:text-white tracking-tight mt-1">
                  ${Math.round(focusDollars).toLocaleString()}
                </div>
                <div className="flex flex-wrap items-center justify-center md:justify-start gap-2 mt-2">
                  {showReceived && (
                    <span className="text-sm font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/50 px-2.5 py-1 rounded-lg border border-emerald-200 dark:border-emerald-800">
                      {receivedPercentStr}% Given
                    </span>
                  )}
                  {showPledged && (
                    <span className="text-sm font-bold text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/50 px-2.5 py-1 rounded-lg border border-indigo-200 dark:border-indigo-800">
                      {pledgedPercentStr}% Pledged
                    </span>
                  )}
                  <span className="text-sm text-slate-500 dark:text-slate-400">
                    Target: <strong>${Math.round(goalDollars).toLocaleString()}</strong>
                  </span>
                </div>
              </div>

              {/* Stats Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 pt-4 border-t border-slate-200 dark:border-slate-700">
                {showPledged && (
                  <div className="p-3 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                    <div className="text-[10px] font-bold text-slate-400 uppercase">Total Pledged</div>
                    <div className="text-lg font-black text-indigo-600 dark:text-indigo-400 mt-0.5">${Math.round(pledgedDollars).toLocaleString()}</div>
                  </div>
                )}
                <div className="p-3 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                  <div className="text-[10px] font-bold text-slate-400 uppercase">Pledges Count</div>
                  <div className="text-lg font-black text-slate-800 dark:text-slate-200 mt-0.5">{campaign.pledgeCount || 0}</div>
                </div>
                <div className="p-3 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 col-span-2 sm:col-span-1">
                  <div className="text-[10px] font-bold text-slate-400 uppercase">Goal Target</div>
                  <div className="text-lg font-black text-slate-800 dark:text-slate-200 mt-0.5">${Math.round(goalDollars).toLocaleString()}</div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* 2. VISUAL GRAPHIC: PROGRESS BAR & HERO CARD */}
        {(graphicStyle === 'progress_bar' || graphicStyle === 'card_hero') && (
          <div className="space-y-5">
            {graphicStyle === 'card_hero' && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {showReceived && (
                  <div className="p-4 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/80 dark:border-emerald-900/50 text-center">
                    <span className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">Money Given ({receivedPercentStr}%)</span>
                    <div className="text-2xl sm:text-3xl font-black text-emerald-700 dark:text-emerald-300 mt-1">${Math.round(receivedDollars).toLocaleString()}</div>
                  </div>
                )}
                {showPledged && (
                  <div className="p-4 rounded-2xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200/80 dark:border-indigo-900/50 text-center">
                    <span className="text-[10px] font-extrabold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">Total Pledged ({pledgedPercentStr}%)</span>
                    <div className="text-2xl sm:text-3xl font-black text-indigo-700 dark:text-indigo-300 mt-1">${Math.round(pledgedDollars).toLocaleString()}</div>
                  </div>
                )}
                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-center">
                  <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">Campaign Goal · {campaign.pledgeCount || 0} Pledges</span>
                  <div className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white mt-1">${Math.round(goalDollars).toLocaleString()}</div>
                </div>
              </div>
            )}

            {graphicStyle === 'progress_bar' && (
              <div className="flex flex-col sm:flex-row justify-between sm:items-end gap-3">
                <div>
                  <span className="text-xs font-black uppercase tracking-wider text-slate-400">
                    {progressBasis === 'received' ? 'Campaign Giving Progress' : progressBasis === 'pledged' ? 'Campaign Pledge Progress' : 'Campaign Giving & Pledge Progress'}
                  </span>
                  <div className="text-3xl sm:text-4xl font-black text-slate-900 dark:text-white mt-0.5">
                    {showReceived && (
                      <>
                        ${Math.round(receivedDollars).toLocaleString()}{' '}
                        <span className="text-base sm:text-lg font-medium text-slate-400">Given</span>
                      </>
                    )}
                    {showReceived && showPledged && ' · '}
                    {showPledged && (
                      <>
                        <span className={showReceived ? 'text-xl sm:text-2xl font-black text-indigo-600 dark:text-indigo-400' : ''}>
                          ${Math.round(pledgedDollars).toLocaleString()}
                        </span>{' '}
                        <span className="text-base sm:text-lg font-medium text-slate-400">Pledged</span>
                      </>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  {showReceived && (
                    <div className="text-right">
                      <span className="text-xl sm:text-2xl font-black text-emerald-600 dark:text-emerald-400">{receivedPercentStr}%</span>
                      <span className="block text-[10px] uppercase font-bold text-slate-400">Given</span>
                    </div>
                  )}
                  {showPledged && (
                    <div className={`text-right ${showReceived ? 'border-l pl-3 border-slate-200 dark:border-slate-700' : ''}`}>
                      <span className="text-xl sm:text-2xl font-black text-indigo-600 dark:text-indigo-400">{pledgedPercentStr}%</span>
                      <span className="block text-[10px] uppercase font-bold text-slate-400">Pledged</span>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Dual Multi-layer Progress Bar */}
            <div className="space-y-1.5">
              <div className="relative w-full h-8 bg-slate-100 dark:bg-slate-800 rounded-full p-1 border border-slate-200 dark:border-slate-700 overflow-hidden shadow-inner flex items-center">
                {showPledged && pledgedPercentNum > 0 && (
                  <div 
                    className={`absolute top-1 bottom-1 left-1 rounded-full transition-all duration-1000 ${
                      progressBasis === 'pledged'
                        ? `bg-gradient-to-r ${activeTheme.bar} shadow-md`
                        : 'bg-indigo-400/40 dark:bg-indigo-500/40 border-r-2 border-indigo-500'
                    }`}
                    style={{ width: `calc(${Math.min(100, Math.max(4, pledgedPercentNum))}% - 8px)` }}
                  />
                )}
                {showReceived && receivedPercentNum > 0 && (
                  <div 
                    className={`relative h-full rounded-full bg-gradient-to-r ${activeTheme.bar} transition-all duration-1000 shadow-md flex items-center justify-end pr-2`}
                    style={{ width: `${Math.min(100, Math.max(5, receivedPercentNum))}%` }}
                  >
                    <div className="w-2 h-2 rounded-full bg-white animate-ping" />
                  </div>
                )}
              </div>

              <div className="flex justify-between items-center text-[11px] font-bold text-slate-400 px-1">
                <div className="flex items-center gap-3">
                  {showReceived && (
                    <span className="flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                      <span className="w-2 h-2 rounded-full bg-emerald-500" /> Given: ${Math.round(receivedDollars).toLocaleString()}
                    </span>
                  )}
                  {showPledged && (
                    <span className="flex items-center gap-1 text-indigo-600 dark:text-indigo-400">
                      <span className="w-2 h-2 rounded-full bg-indigo-500" /> Pledged: ${Math.round(pledgedDollars).toLocaleString()}
                    </span>
                  )}
                </div>
                <span>Goal: ${Math.round(goalDollars).toLocaleString()}</span>
              </div>
            </div>
          </div>
        )}

        {/* 3. VISUAL GRAPHIC: RADIAL GAUGE */}
        {graphicStyle === 'radial_gauge' && (
          <div className="flex flex-col sm:flex-row items-center justify-around gap-6 p-6 bg-slate-50 dark:bg-slate-800/50 rounded-2xl border border-slate-200 dark:border-slate-700">
            <div className="relative w-48 h-48 flex items-center justify-center">
              <svg className="w-full h-full transform -rotate-90" viewBox="0 0 120 120">
                <circle cx="60" cy="60" r="50" stroke="currentColor" strokeWidth="12" className={`${isDark ? 'text-slate-700' : 'text-slate-200'} fill-none`} />
                {showPledged && (
                  <circle 
                    cx="60" 
                    cy="60" 
                    r="50" 
                    stroke="currentColor" 
                    strokeWidth="12" 
                    strokeDasharray="314.159" 
                    strokeDashoffset={314.159 - (314.159 * Math.min(100, pledgedPercentNum)) / 100}
                    strokeLinecap="round" 
                    className={`${progressBasis === 'pledged' ? 'text-indigo-500 dark:text-indigo-400' : 'text-indigo-300 dark:text-indigo-500/50'} fill-none transition-all duration-1000`}
                  />
                )}
                {showReceived && (
                  <circle 
                    cx="60" 
                    cy="60" 
                    r="50" 
                    stroke="currentColor" 
                    strokeWidth="12" 
                    strokeDasharray="314.159" 
                    strokeDashoffset={314.159 - (314.159 * Math.min(100, receivedPercentNum)) / 100}
                    strokeLinecap="round" 
                    className="text-emerald-500 dark:text-emerald-400 fill-none transition-all duration-1000"
                  />
                )}
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="text-3xl font-black text-slate-900 dark:text-white">{focusPctStr}%</span>
                <span className="text-[10px] font-extrabold uppercase text-emerald-600 dark:text-emerald-400 tracking-wider">{focusLabel}</span>
              </div>
            </div>

            <div className="space-y-3 text-center sm:text-left">
              <div>
                <span className="text-xs font-bold text-slate-400 uppercase">{progressBasis === 'pledged' ? 'Total Pledged' : 'Given Toward Fund'}</span>
                <div className="text-3xl font-black text-emerald-600 dark:text-emerald-400">${Math.round(focusDollars).toLocaleString()}</div>
              </div>
              <div className="grid grid-cols-2 gap-4">
                {showPledged && progressBasis !== 'pledged' && (
                  <div>
                    <span className="text-[11px] font-bold text-slate-400 uppercase">Pledged ({pledgedPercentStr}%)</span>
                    <div className="text-lg font-black text-indigo-600 dark:text-indigo-400">${Math.round(pledgedDollars).toLocaleString()}</div>
                  </div>
                )}
                <div>
                  <span className="text-[11px] font-bold text-slate-400 uppercase">Target Goal</span>
                  <div className="text-lg font-bold text-slate-700 dark:text-slate-300">${Math.round(goalDollars).toLocaleString()}</div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ─── Campaign Milestones Timeline (If defined) ───────────────── */}
        {showMilestones && graphicStyle !== 'minimal' && campaign.milestones && campaign.milestones.length > 0 && (
          <div className="space-y-3 pt-2">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
              <Award size={14} className="text-amber-500" /> Campaign Milestones
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
              {campaign.milestones.map((m: any, idx: number) => {
                const targetAmt = parseFloat(m.amount) || 0;
                const isReached = Math.max(pledgedDollars, receivedDollars) >= targetAmt;
                return (
                  <div 
                    key={idx} 
                    className={`p-3.5 rounded-xl border flex items-center gap-3 transition ${
                      isReached 
                        ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800' 
                        : 'bg-slate-50 dark:bg-slate-800/40 border-slate-200 dark:border-slate-700 opacity-75'
                    }`}
                  >
                    <div className={`p-2 rounded-lg ${isReached ? 'bg-emerald-500 text-white' : 'bg-slate-200 dark:bg-slate-700 text-slate-400'}`}>
                      <CheckCircle2 size={16} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-bold text-slate-900 dark:text-white truncate">{m.title}</div>
                      <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">${targetAmt.toLocaleString()}</div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ─── Call to Action Buttons + Custom Buttons & Links ────────── */}
        {renderActionButtons(graphicStyle === 'minimal')}
      </div>

      {/* ─── Pledge Modal (Take Pledges & Send to PCO Giving) ─────────── */}
      {showPledgeModal && (
        <div className={`fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm animate-in fade-in duration-200 ${isDark ? 'dark' : ''}`}>
          <div className="bg-white dark:bg-slate-900 rounded-3xl w-full max-w-lg p-6 sm:p-8 shadow-2xl border border-slate-200 dark:border-slate-800 relative max-h-[90vh] overflow-y-auto">
            <button 
              onClick={() => setShowPledgeModal(false)} 
              className="absolute top-5 right-5 text-slate-400 hover:text-slate-600 dark:hover:text-white p-1 rounded-full transition"
            >
              <X size={20} />
            </button>

            {pledgeSubmitted ? (
              <div className="text-center py-8 space-y-4 animate-in zoom-in-95">
                <div className="w-16 h-16 bg-emerald-100 dark:bg-emerald-950/50 text-emerald-600 rounded-full flex items-center justify-center mx-auto shadow-inner">
                  <CheckCircle2 size={36} />
                </div>
                <h3 className="text-2xl font-black text-slate-900 dark:text-white">Thank You for Your Pledge!</h3>
                <p className="text-sm text-slate-600 dark:text-slate-300 max-w-sm mx-auto leading-relaxed">
                  Your pledge commitment towards <strong>{campaign.name}</strong> has been securely recorded:
                </p>
                <div className="p-3.5 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-2xl text-emerald-800 dark:text-emerald-300 font-bold text-sm">
                  {submittedSummary}
                </div>
                <button
                  onClick={() => setShowPledgeModal(false)}
                  className="w-full py-3 bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 text-white font-bold rounded-xl text-sm transition"
                >
                  Close
                </button>
              </div>
            ) : (
              <form onSubmit={handlePledgeSubmit} className="space-y-4">
                <div>
                  <span className="text-[11px] font-extrabold uppercase tracking-widest text-indigo-600 dark:text-indigo-400">Make a Commitment</span>
                  <h3 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white mt-0.5">{campaign.name}</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Choose a one-time gift or monthly pledge for a set number of months.
                  </p>
                </div>

                {pledgeError && (
                  <div className="p-3 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 rounded-xl text-xs text-rose-600 dark:text-rose-400 flex items-center gap-2">
                    <AlertCircle size={14} className="shrink-0" /> {pledgeError}
                  </div>
                )}

                {/* Pledge Commitment Type Toggle */}
                <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 dark:bg-slate-800 rounded-2xl">
                  <button
                    type="button"
                    onClick={() => setPledgeForm({ ...pledgeForm, pledgeType: 'monthly' })}
                    className={`py-2 px-3 text-xs font-black rounded-xl transition text-center flex items-center justify-center gap-1.5 ${
                      pledgeForm.pledgeType === 'monthly'
                        ? 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-indigo-400 shadow-sm'
                        : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                  >
                    <Calendar size={13} /> Monthly Pledge
                  </button>
                  <button
                    type="button"
                    onClick={() => setPledgeForm({ ...pledgeForm, pledgeType: 'one_time' })}
                    className={`py-2 px-3 text-xs font-black rounded-xl transition text-center flex items-center justify-center gap-1.5 ${
                      pledgeForm.pledgeType === 'one_time'
                        ? 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-indigo-400 shadow-sm'
                        : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                  >
                    <DollarSign size={13} /> One-Time Gift
                  </button>
                </div>

                {/* Monthly Recurring Form Section */}
                {pledgeForm.pledgeType === 'monthly' ? (
                  <div className="space-y-3 p-4 bg-indigo-50/50 dark:bg-indigo-950/20 border border-indigo-100 dark:border-indigo-900/40 rounded-2xl">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">Monthly Amount ($) *</label>
                        <div className="relative">
                          <span className="absolute left-3.5 top-2 font-black text-slate-400 text-sm">$</span>
                          <input 
                            type="number" 
                            required 
                            min="1" 
                            step="any"
                            value={pledgeForm.monthlyAmount}
                            onChange={e => setPledgeForm({ ...pledgeForm, monthlyAmount: e.target.value })}
                            placeholder="100.00" 
                            className="w-full pl-7 pr-3 py-2 border border-slate-200 dark:border-slate-700 rounded-xl text-base font-black bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:ring-2 focus:ring-indigo-500 outline-none"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">Duration (Months) *</label>
                        <input 
                          type="number" 
                          required 
                          min="1" 
                          max="120"
                          value={pledgeForm.durationMonths}
                          onChange={e => setPledgeForm({ ...pledgeForm, durationMonths: parseInt(e.target.value, 10) || 1 })}
                          className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 rounded-xl text-base font-black bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:ring-2 focus:ring-indigo-500 outline-none"
                        />
                      </div>
                    </div>

                    {/* Duration Quick Preset Chips */}
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        { label: '6 Mos', months: 6 },
                        { label: '12 Mos (1 Yr)', months: 12 },
                        { label: '24 Mos (2 Yrs)', months: 24 },
                        { label: '36 Mos (3 Yrs)', months: 36 },
                        { label: '48 Mos (4 Yrs)', months: 48 },
                      ].map(chip => (
                        <button
                          key={chip.months}
                          type="button"
                          onClick={() => setPledgeForm({ ...pledgeForm, durationMonths: chip.months })}
                          className={`px-2.5 py-1 text-[11px] font-bold rounded-lg border transition ${
                            pledgeForm.durationMonths === chip.months
                              ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                              : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-slate-300'
                          }`}
                        >
                          {chip.label}
                        </button>
                      ))}
                    </div>

                    {/* Live Total Commitment Calculation Card */}
                    <div className="p-3 bg-white dark:bg-slate-800 border border-indigo-100 dark:border-indigo-800 rounded-xl flex items-center justify-between shadow-sm">
                      <div className="text-xs">
                        <span className="text-slate-400 block text-[10px] font-bold uppercase">Total Campaign Commitment</span>
                        <span className="font-semibold text-slate-600 dark:text-slate-300">
                          ${(parseFloat(pledgeForm.monthlyAmount) || 0).toFixed(2)}/mo × {pledgeForm.durationMonths || 1} mos
                        </span>
                      </div>
                      <div className="text-right">
                        <span className="text-base font-black text-indigo-600 dark:text-indigo-400">
                          ${calculatedTotalCommitment.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </span>
                      </div>
                    </div>
                  </div>
                ) : (
                  /* One-Time Gift Section */
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">One-Time Pledge Amount ($) *</label>
                    <div className="relative">
                      <span className="absolute left-3.5 top-2.5 font-black text-slate-400 text-base">$</span>
                      <input 
                        type="number" 
                        required 
                        min="1" 
                        step="any"
                        value={pledgeForm.amount}
                        onChange={e => setPledgeForm({ ...pledgeForm, amount: e.target.value })}
                        placeholder="500.00" 
                        className="w-full pl-8 pr-4 py-2.5 border border-slate-200 dark:border-slate-700 rounded-xl text-lg font-black bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:ring-2 focus:ring-indigo-500 outline-none"
                      />
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">First Name *</label>
                    <input 
                      type="text" 
                      required 
                      value={pledgeForm.firstName}
                      onChange={e => setPledgeForm({ ...pledgeForm, firstName: e.target.value })}
                      placeholder="John" 
                      className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 rounded-xl text-sm bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white font-medium focus:ring-2 focus:ring-indigo-500 outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">Last Name *</label>
                    <input 
                      type="text" 
                      required 
                      value={pledgeForm.lastName}
                      onChange={e => setPledgeForm({ ...pledgeForm, lastName: e.target.value })}
                      placeholder="Doe" 
                      className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 rounded-xl text-sm bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white font-medium focus:ring-2 focus:ring-indigo-500 outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">Email Address *</label>
                    <input 
                      type="email" 
                      required 
                      value={pledgeForm.email}
                      onChange={e => setPledgeForm({ ...pledgeForm, email: e.target.value })}
                      placeholder="john@example.com" 
                      className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 rounded-xl text-sm bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white font-medium focus:ring-2 focus:ring-indigo-500 outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">Phone Number</label>
                    <input 
                      type="tel" 
                      value={pledgeForm.phone}
                      onChange={e => setPledgeForm({ ...pledgeForm, phone: e.target.value })}
                      placeholder="(555) 000-0000" 
                      className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 rounded-xl text-sm bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white font-medium focus:ring-2 focus:ring-indigo-500 outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">Pledge As</label>
                  <select
                    value={pledgeForm.jointGiverType}
                    onChange={e => setPledgeForm({ ...pledgeForm, jointGiverType: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 rounded-xl text-sm bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white font-medium focus:ring-2 focus:ring-indigo-500 outline-none"
                  >
                    <option value="none">Individual</option>
                    <option value="joint">Joint / Household</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">Optional Notes</label>
                  <textarea
                    rows={2}
                    value={pledgeForm.notes}
                    onChange={e => setPledgeForm({ ...pledgeForm, notes: e.target.value })}
                    placeholder="In memory of, or dedicated to..."
                    className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 rounded-xl text-xs bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:ring-2 focus:ring-indigo-500 outline-none"
                  />
                </div>

                <button
                  type="submit"
                  disabled={isSubmittingPledge || calculatedTotalCommitment <= 0}
                  className={`w-full py-3.5 px-6 rounded-2xl font-black text-sm text-white transition flex items-center justify-center gap-2 shadow-lg disabled:opacity-50 ${activeTheme.bg}`}
                >
                  {isSubmittingPledge ? (
                    <>
                      <Loader2 size={16} className="animate-spin" /> Recording Pledge in Planning Center...
                    </>
                  ) : (
                    <>
                      <Heart size={16} /> Submit Pledge (${calculatedTotalCommitment.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })})
                    </>
                  )}
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
