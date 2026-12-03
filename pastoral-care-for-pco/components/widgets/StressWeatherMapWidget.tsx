import React, { useMemo, useState } from 'react';
import {
  Activity,
  HeartHandshake,
  Send,
  CheckCircle2,
  UserPlus,
  Sparkles,
  ShieldAlert,
  Clock,
  Inbox,
} from 'lucide-react';
import {
  LifeStressEvent,
  LifeStressAssessment,
  LifeStressSettings,
  PcoPerson,
  User,
} from '../../types';
import {
  computeCongregationalStressSummary,
  computeAllPersonStressSummaries,
  getStressTierMeta,
  lifeStressService,
} from '../../services/lifeStressService';
import { LIFE_STRESS_CATEGORIES } from '../../constants/holmesRaheScale';
import { WidgetWrapper } from '../SharedUI';

interface StressWeatherMapWidgetProps {
  churchId: string;
  events: LifeStressEvent[];
  assessments: LifeStressAssessment[];
  allPeople: PcoPerson[];
  settings?: Partial<LifeStressSettings> | null;
  currentUser: User;
  onRefresh: () => void;
  onSendCheckIn: () => void;
  onOpenPersonProfile?: (personId: string) => void;
  onRemove?: () => void;
}

export const StressWeatherMapWidget: React.FC<StressWeatherMapWidgetProps> = ({
  churchId,
  events,
  assessments,
  allPeople,
  settings,
  currentUser,
  onRefresh,
  onSendCheckIn,
  onOpenPersonProfile,
  onRemove,
}) => {
  const [activeTab, setActiveTab] = useState<'overview' | 'flagged' | 'inbox'>('overview');
  const [processingId, setProcessingId] = useState<string | null>(null);

  const congSummary = useMemo(
    () => computeCongregationalStressSummary(events, allPeople.length, settings),
    [events, allPeople.length, settings]
  );

  const flaggedPeople = useMemo(() => {
    const all = Object.values(computeAllPersonStressSummaries(events, settings));
    const order = { urgent: 0, priority: 1, moderate: 2, low: 3 };
    return all
      .filter((s) => s.needsPastoralCare)
      .sort((a, b) => order[a.tier] - order[b.tier] || b.rollingLcu - a.rollingLcu);
  }, [events, settings]);

  const pendingAssessments = useMemo(
    () => assessments.filter((a) => !a.reviewedAt),
    [assessments]
  );

  // Ministry group recommendations based on top congregational stress categories
  const ministryRecommendations = useMemo(() => {
    const recs: Array<{ title: string; detail: string; emoji: string }> = [];
    const c = congSummary.categoryCounts;
    if (c.loss_grief >= 2) {
      recs.push({
        emoji: '🕊️',
        title: 'Consider GriefShare or Loss Support',
        detail: `${c.loss_grief} active grief & loss events across the church.`,
      });
    }
    if (c.family_marriage >= 3) {
      recs.push({
        emoji: '🏠',
        title: 'Marriage & Family Care Focus',
        detail: `${c.family_marriage} active family/marriage transitions logged.`,
      });
    }
    if (c.work_finance >= 3) {
      recs.push({
        emoji: '💼',
        title: 'Financial Peace / Benevolence Spotlight',
        detail: `${c.work_finance} active work or financial stress events.`,
      });
    }
    if (c.health >= 3) {
      recs.push({
        emoji: '🩺',
        title: 'Meal Train & Hospital Care Mobilization',
        detail: `${c.health} active health or caregiving events.`,
      });
    }
    return recs;
  }, [congSummary.categoryCounts]);

  const maxCategoryCount = Math.max(
    1,
    ...(Object.values(congSummary.categoryCounts) as number[])
  );

  const handleImportAssessment = async (a: LifeStressAssessment) => {
    setProcessingId(a.id);
    try {
      // Match to existing PCO person by personId, email, or name
      const matched =
        (a.personId && allPeople.find((p) => p.id === a.personId)) ||
        (a.email && allPeople.find((p) => p.email?.toLowerCase() === a.email?.toLowerCase())) ||
        allPeople.find((p) => p.name.toLowerCase() === a.name.toLowerCase());

      if (matched) {
        await lifeStressService.importAssessmentToPerson(
          a,
          matched.id,
          matched.name,
          currentUser.id,
          currentUser.name
        );
      } else {
        await lifeStressService.markAssessmentReviewed(a.id, currentUser.name, false);
      }
      onRefresh();
    } catch (err) {
      console.error('Failed to process assessment:', err);
    } finally {
      setProcessingId(null);
    }
  };

  const handleMarkReviewed = async (a: LifeStressAssessment) => {
    setProcessingId(a.id);
    try {
      await lifeStressService.markAssessmentReviewed(a.id, currentUser.name, false);
      onRefresh();
    } finally {
      setProcessingId(null);
    }
  };

  const content = (
    <div className="space-y-4">
      {/* Header action bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex bg-slate-100 dark:bg-slate-800 p-1 rounded-xl">
          <button
            type="button"
            onClick={() => setActiveTab('overview')}
            className={`px-3 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
              activeTab === 'overview'
                ? 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-white shadow-sm'
                : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            Weather Map
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('flagged')}
            className={`px-3 py-1 rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'flagged'
                ? 'bg-white dark:bg-slate-700 text-rose-600 dark:text-white shadow-sm'
                : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            Care Queue
            {flaggedPeople.length > 0 && (
              <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300">
                {flaggedPeople.length}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('inbox')}
            className={`px-3 py-1 rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'inbox'
                ? 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-white shadow-sm'
                : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            Check-Ins
            {pendingAssessments.length > 0 && (
              <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                {pendingAssessments.length}
              </span>
            )}
          </button>
        </div>

        <button
          type="button"
          onClick={onSendCheckIn}
          className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
        >
          <Send className="w-3.5 h-3.5" />
          Send Life Check-In
        </button>
      </div>

      {/* TAB 1: Overview / Weather Map */}
      {activeTab === 'overview' && (
        <div className="space-y-4">
          {/* KPI Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="p-3 rounded-xl bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200/70 dark:border-rose-900">
              <p className="text-[10px] font-bold uppercase text-rose-600 dark:text-rose-400">Urgent (300+)</p>
              <p className="text-2xl font-black text-rose-700 dark:text-rose-300">{congSummary.tierCounts.urgent}</p>
            </div>
            <div className="p-3 rounded-xl bg-orange-50/70 dark:bg-orange-950/30 border border-orange-200/70 dark:border-orange-900">
              <p className="text-[10px] font-bold uppercase text-orange-600 dark:text-orange-400">Priority Acute</p>
              <p className="text-2xl font-black text-orange-700 dark:text-orange-300">{congSummary.tierCounts.priority}</p>
            </div>
            <div className="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-900">
              <p className="text-[10px] font-bold uppercase text-amber-600 dark:text-amber-400">Elevated (150+)</p>
              <p className="text-2xl font-black text-amber-700 dark:text-amber-300">{congSummary.tierCounts.moderate}</p>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700">
              <p className="text-[10px] font-bold uppercase text-slate-500">Avg LCU (Tracked)</p>
              <p className="text-2xl font-black text-slate-900 dark:text-white">{congSummary.averageLcuOfTracked}</p>
            </div>
          </div>

          {/* Category Distribution */}
          <div className="space-y-2">
            <p className="text-[11px] font-black uppercase tracking-wider text-slate-400">
              Active Life Events by Category ({congSummary.windowMonths}-Mo Rolling)
            </p>
            {congSummary.totalActiveEvents === 0 ? (
              <div className="p-5 rounded-xl bg-slate-50 dark:bg-slate-800/40 text-center text-xs text-slate-500">
                No Holmes-Rahe life events logged yet. Open any person’s profile to log an event or send a confidential Life Season Check-In.
              </div>
            ) : (
              <div className="space-y-2">
                {LIFE_STRESS_CATEGORIES.map((cat) => {
                  const count = congSummary.categoryCounts[cat.id] || 0;
                  const pct = Math.round((count / maxCategoryCount) * 100);
                  return (
                    <div key={cat.id} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-700 dark:text-slate-300">
                          {cat.emoji} {cat.label}
                        </span>
                        <span className="font-black text-slate-900 dark:text-white">{count}</span>
                      </div>
                      <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all duration-500"
                          style={{ width: `${pct}%`, backgroundColor: cat.color }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Ministry Recommendations */}
          {ministryRecommendations.length > 0 && (
            <div className="p-3.5 rounded-xl bg-indigo-50/60 dark:bg-indigo-950/30 border border-indigo-200/70 dark:border-indigo-900 space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-black text-indigo-800 dark:text-indigo-300">
                <Sparkles className="w-3.5 h-3.5" />
                Congregational Care Insights
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {ministryRecommendations.map((r, idx) => (
                  <div key={idx} className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-indigo-100 dark:border-indigo-900/60">
                    <p className="text-xs font-bold text-slate-900 dark:text-white">
                      {r.emoji} {r.title}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">{r.detail}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: Flagged Care Queue */}
      {activeTab === 'flagged' && (
        <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
          {flaggedPeople.length === 0 ? (
            <div className="text-center py-8 space-y-1.5">
              <CheckCircle2 className="w-8 h-8 mx-auto text-emerald-500 opacity-80" />
              <p className="text-xs font-bold text-slate-700 dark:text-slate-300">
                No members currently above pastoral care stress thresholds.
              </p>
            </div>
          ) : (
            flaggedPeople.map((s) => {
              const meta = getStressTierMeta(s.tier);
              return (
                <div
                  key={s.personId}
                  className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200/70 dark:border-slate-700 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        onClick={() => onOpenPersonProfile?.(s.personId)}
                        className="text-xs font-black text-slate-900 dark:text-white hover:text-indigo-600 dark:hover:text-indigo-400 cursor-pointer"
                      >
                        {s.personName}
                      </button>
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${meta.badgeClass}`}>
                        {meta.shortLabel} · {s.rollingLcu} LCU
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {s.activeEvents.slice(0, 2).map((e) => e.eventLabel).join(' • ')}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenPersonProfile?.(s.personId)}
                    className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 shrink-0 cursor-pointer"
                  >
                    Care Plan
                  </button>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* TAB 3: Public Self-Check Submissions Inbox */}
      {activeTab === 'inbox' && (
        <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
          {pendingAssessments.length === 0 ? (
            <div className="text-center py-8 space-y-1.5">
              <Inbox className="w-8 h-8 mx-auto text-slate-400 opacity-70" />
              <p className="text-xs font-bold text-slate-600 dark:text-slate-300">
                All Life Season Check-Ins have been reviewed.
              </p>
            </div>
          ) : (
            pendingAssessments.map((a) => {
              const meta = getStressTierMeta(a.tier);
              const isBusy = processingId === a.id;
              return (
                <div
                  key={a.id}
                  className="p-3 rounded-xl bg-white dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-black text-slate-900 dark:text-white">{a.name}</span>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${meta.badgeClass}`}>
                          {a.totalLcu} LCU · {meta.shortLabel}
                        </span>
                        {a.wantsPastoralCare && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-600 text-white flex items-center gap-1">
                            <ShieldAlert className="w-3 h-3" /> Requested Care ({a.preferredContactMethod || 'any'})
                          </span>
                        )}
                      </div>
                      <p className="text-[10px] text-slate-400 flex items-center gap-1 mt-0.5">
                        <Clock className="w-3 h-3" />
                        {new Date(a.submittedAt).toLocaleDateString()} • {a.selectedEventIds.length} events selected
                      </p>
                    </div>
                  </div>
                  {a.memberNote && (
                    <p className="text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-900 p-2 rounded-lg italic">
                      “{a.memberNote}”
                    </p>
                  )}
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleMarkReviewed(a)}
                      className="px-2.5 py-1 rounded-lg text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                    >
                      Mark Reviewed
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleImportAssessment(a)}
                      className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-indigo-600 text-white hover:bg-indigo-700 flex items-center gap-1 cursor-pointer"
                    >
                      <UserPlus className="w-3 h-3" />
                      {isBusy ? 'Saving...' : 'Import to Profile'}
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );

  if (onRemove) {
    return (
      <WidgetWrapper
        title="Holmes-Rahe Stress Weather Map"
        subtitle="12-Month Rolling Life Change Units & Pastoral Care Radar"
        onRemove={onRemove}
        icon={<HeartHandshake className="w-4 h-4 text-rose-500" />}
      >
        {content}
      </WidgetWrapper>
    );
  }

  return (
    <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
      <div className="flex items-center gap-2.5">
        <div className="w-8 h-8 rounded-xl bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 flex items-center justify-center">
          <Activity className="w-4 h-4" />
        </div>
        <div>
          <h4 className="text-sm font-black text-slate-900 dark:text-white">
            Holmes-Rahe Stress Weather Map
          </h4>
          <p className="text-[11px] text-slate-400">
            12-Month Rolling Life Change Units &amp; Pastoral Care Radar
          </p>
        </div>
      </div>
      {content}
    </div>
  );
};
