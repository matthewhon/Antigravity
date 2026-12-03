import React, { useMemo, useState } from 'react';
import {
    Users,
    Sparkles,
    TrendingUp,
    UserCheck,
    SlidersHorizontal,
    RefreshCw,
    AlertCircle,
    CheckCircle2,
    ChevronDown,
    ChevronUp,
    X,
} from 'lucide-react';
import { useTenantData } from '../../contexts/TenantDataContext';
import {
    calculateChurchHealthEvaluation,
    GrowthMetricResult,
    HealthMetricResult,
    HealthMetricStatus,
} from '../../services/churchHealthService';
import { syncAttendanceHistory } from '../../services/pcoSyncService';
import { firestore } from '../../services/firestoreService';
import { Church, ChurchHealthBenchmarks } from '../../types';
import { ChurchHealthBenchmarksSettingsView } from '../ChurchHealthBenchmarksSettingsView';

interface ChurchHealthScorecardWidgetProps {
    church?: Church | null;
    onUpdateChurch?: (updates: Partial<Church>) => void;
    canEditBenchmarks?: boolean;
}

const STATUS_BADGE_STYLES: Record<HealthMetricStatus, string> = {
    excellent:
        'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
    healthy:
        'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/20',
    good: 'bg-sky-500/10 text-sky-700 dark:text-sky-400 border-sky-500/20',
    below_target:
        'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30',
    poor: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30',
    insufficient_data:
        'bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-300 dark:border-slate-700',
};

const BAR_FILL_STYLES: Record<HealthMetricStatus, string> = {
    excellent: 'bg-emerald-500',
    healthy: 'bg-emerald-500',
    good: 'bg-sky-500',
    below_target: 'bg-amber-500',
    poor: 'bg-rose-500',
    insufficient_data: 'bg-slate-300 dark:bg-slate-700',
};

const METRIC_ICONS = {
    groups_per_100: Users,
    group_freshness: Sparkles,
    annual_growth: TrendingUp,
    visitor_involvement: UserCheck,
};

const GrowthTierBar: React.FC<{
    metric: GrowthMetricResult;
    benchmarks: ChurchHealthBenchmarks;
}> = ({ metric, benchmarks }) => {
    // Visual scale from -2% to max(14%, excellentMax + 3%)
    const minScale = -2;
    const maxScale = Math.max(14, benchmarks.growthExcellentMaxPct + 3);
    const toPct = (v: number) =>
        Math.max(0, Math.min(100, ((v - minScale) / (maxScale - minScale)) * 100));

    const poorEnd = toPct(benchmarks.growthPoorMaxPct);
    const goodStart = toPct(benchmarks.growthGoodMinPct);
    const excStart = toPct(benchmarks.growthExcellentMinPct);
    const healthyLine = toPct(benchmarks.growthHealthyTargetPct);
    const markerPos = metric.actualValue !== null ? toPct(metric.actualValue) : null;

    return (
        <div className="space-y-1.5">
            <div className="relative h-2.5 w-full rounded-full overflow-hidden bg-slate-100 dark:bg-slate-800 flex">
                {/* Poor band */}
                <div
                    className="h-full bg-rose-400/80 dark:bg-rose-500/70"
                    style={{ width: `${poorEnd}%` }}
                />
                {/* Below target band (2-5.9%) */}
                <div
                    className="h-full bg-amber-400/80 dark:bg-amber-500/70"
                    style={{ width: `${Math.max(0, goodStart - poorEnd)}%` }}
                />
                {/* Good band (6-8.9%) */}
                <div
                    className="h-full bg-sky-400/80 dark:bg-sky-500/70"
                    style={{ width: `${Math.max(0, excStart - goodStart)}%` }}
                />
                {/* Excellent band (9%+) */}
                <div
                    className="h-full bg-emerald-500/85"
                    style={{ width: `${Math.max(0, 100 - excStart)}%` }}
                />
                {/* Healthy target tick */}
                <div
                    title={`Healthy target: ${benchmarks.growthHealthyTargetPct}%`}
                    className="absolute top-0 bottom-0 w-0.5 bg-slate-900 dark:bg-white z-10"
                    style={{ left: `${healthyLine}%` }}
                />
                {/* Actual value dot */}
                {markerPos !== null && (
                    <div
                        title={`Current: ${metric.formattedActual}`}
                        className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full bg-white dark:bg-slate-950 border-[2.5px] border-indigo-600 dark:border-indigo-400 shadow z-20"
                        style={{ left: `${markerPos}%` }}
                    />
                )}
            </div>
            <div className="flex justify-between text-[9px] font-bold uppercase tracking-wider text-slate-400">
                <span>Poor &lt;{benchmarks.growthPoorMaxPct}%</span>
                <span>
                    Good {benchmarks.growthGoodMinPct}–{benchmarks.growthGoodMaxPct}%
                </span>
                <span>
                    Exc {benchmarks.growthExcellentMinPct}–{benchmarks.growthExcellentMaxPct}%+
                </span>
            </div>
        </div>
    );
};

export const ChurchHealthScorecardWidget: React.FC<ChurchHealthScorecardWidgetProps> = ({
    church: churchProp,
    onUpdateChurch,
    canEditBenchmarks = false,
}) => {
    const {
        church: contextChurch,
        groups = [],
        attendance = [],
        people = [],
        checkIns = [],
        teams = [],
        campuses = [],
        selectedCampusId,
        setAttendance,
    } = useTenantData();

    const church = churchProp || contextChurch;
    const [expandedId, setExpandedId] = useState<string | null>(null);
    const [showConfigModal, setShowConfigModal] = useState(false);
    const [isBackfilling, setIsBackfilling] = useState(false);
    const [backfillError, setBackfillError] = useState<string | null>(null);

    const evaluation = useMemo(
        () =>
            calculateChurchHealthEvaluation({
                benchmarks: church?.churchHealthBenchmarks,
                groups,
                attendance,
                people,
                checkIns,
                teams,
                activePeopleCount: church?.activePeopleCount ?? null,
                campusId: selectedCampusId,
            }),
        [
            church?.churchHealthBenchmarks,
            church?.activePeopleCount,
            groups,
            attendance,
            people,
            checkIns,
            teams,
            selectedCampusId,
        ]
    );

    const activeCampusName = useMemo(() => {
        if (!selectedCampusId || selectedCampusId === 'all') return null;
        return campuses.find(c => c.pcoId === selectedCampusId || c.id === selectedCampusId)?.name || null;
    }, [campuses, selectedCampusId]);

    const handleBackfill = async () => {
        if (!church?.id || isBackfilling) return;
        setIsBackfilling(true);
        setBackfillError(null);
        try {
            await syncAttendanceHistory(church.id, 450);
            const refreshed = await firestore.getAttendance(church.id);
            setAttendance(refreshed);
        } catch (e: any) {
            setBackfillError(e?.message || 'Unable to sync historical attendance.');
        } finally {
            setIsBackfilling(false);
        }
    };

    const renderProgress = (metric: HealthMetricResult) => {
        if (metric.id === 'annual_growth') {
            return (
                <GrowthTierBar
                    metric={metric as GrowthMetricResult}
                    benchmarks={evaluation.benchmarks}
                />
            );
        }
        const pct =
            metric.actualValue !== null && metric.targetValue > 0
                ? Math.min(100, Math.max(0, (metric.actualValue / metric.targetValue) * 100))
                : 0;
        return (
            <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div
                    className={`h-full rounded-full transition-all duration-500 ${BAR_FILL_STYLES[metric.status]}`}
                    style={{ width: `${pct}%` }}
                />
            </div>
        );
    };

    return (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-[2rem] p-6 shadow-sm space-y-5">
            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                    <div className="flex items-center gap-2.5 flex-wrap">
                        <h3 className="text-lg font-black text-slate-900 dark:text-white tracking-tight">
                            Church Health Benchmarks
                        </h3>
                        <span
                            className={`text-[10px] font-black uppercase tracking-wider px-2.5 py-0.5 rounded-full border ${STATUS_BADGE_STYLES[evaluation.overallStatus]}`}
                        >
                            {evaluation.evaluableCount > 0
                                ? `${evaluation.healthyCount} of ${evaluation.evaluableCount} Healthy`
                                : 'Awaiting Data'}
                        </span>
                        {activeCampusName && (
                            <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-300 border border-indigo-200/60 dark:border-indigo-800">
                                {activeCampusName}
                            </span>
                        )}
                    </div>
                    <p className="text-xs text-slate-400 mt-0.5">
                        Live evaluation against your church’s customizable small group, growth, and visitor assimilation targets.
                    </p>
                </div>

                {canEditBenchmarks && onUpdateChurch && (
                    <button
                        type="button"
                        onClick={() => setShowConfigModal(true)}
                        className="self-start sm:self-auto flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 text-slate-700 dark:text-slate-200 hover:text-indigo-600 dark:hover:text-indigo-300 border border-slate-200/80 dark:border-slate-700 text-xs font-bold transition-colors"
                    >
                        <SlidersHorizontal className="w-3.5 h-3.5" />
                        Adjust Benchmarks
                    </button>
                )}
            </div>

            {/* 4 Metric Cards */}
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
                {evaluation.metrics.map(metric => {
                    const Icon = METRIC_ICONS[metric.id];
                    const isExpanded = expandedId === metric.id;
                    return (
                        <div
                            key={metric.id}
                            className="flex flex-col justify-between p-4 rounded-2xl bg-slate-50/80 dark:bg-slate-850 border border-slate-100 dark:border-slate-800 space-y-3"
                        >
                            <div className="space-y-3">
                                <div className="flex items-start justify-between gap-2">
                                    <div className="flex items-center gap-2 min-w-0">
                                        <span className="p-1.5 rounded-lg bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 shrink-0">
                                            <Icon className="w-4 h-4" />
                                        </span>
                                        <span className="text-xs font-bold text-slate-700 dark:text-slate-200 leading-tight">
                                            {metric.label}
                                        </span>
                                    </div>
                                    <span
                                        className={`shrink-0 text-[10px] font-black uppercase tracking-wide px-2 py-0.5 rounded-full border ${STATUS_BADGE_STYLES[metric.status]}`}
                                    >
                                        {metric.statusLabel}
                                    </span>
                                </div>

                                <div className="flex items-baseline justify-between gap-2">
                                    <span className="text-3xl font-black tracking-tight tabular-nums text-slate-900 dark:text-white">
                                        {metric.formattedActual}
                                    </span>
                                    <span className="text-[11px] font-bold text-slate-400 dark:text-slate-500">
                                        Target: {metric.formattedTarget}
                                    </span>
                                </div>

                                {renderProgress(metric)}

                                <p className="text-[11px] font-medium text-slate-600 dark:text-slate-300 leading-snug">
                                    {metric.gapSummary}
                                </p>

                                {metric.id === 'annual_growth' &&
                                    metric.status === 'insufficient_data' &&
                                    church?.pcoConnected && (
                                        <div className="pt-1">
                                            <button
                                                type="button"
                                                onClick={handleBackfill}
                                                disabled={isBackfilling}
                                                className="w-full flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold transition-colors disabled:opacity-50"
                                            >
                                                <RefreshCw
                                                    className={`w-3.5 h-3.5 ${isBackfilling ? 'animate-spin' : ''}`}
                                                />
                                                {isBackfilling
                                                    ? 'Syncing 15-Mo History...'
                                                    : 'Sync 15-Mo PCO History'}
                                            </button>
                                            {backfillError && (
                                                <p className="text-[10px] text-rose-500 font-bold mt-1">
                                                    {backfillError}
                                                </p>
                                            )}
                                        </div>
                                    )}

                                {metric.dataNote && (
                                    <div className="flex items-start gap-1.5 text-[10px] text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-900/50 rounded-xl p-2">
                                        <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                                        <span>{metric.dataNote}</span>
                                    </div>
                                )}
                            </div>

                            {metric.detailLines.length > 0 && (
                                <div className="pt-2 border-t border-slate-200/60 dark:border-slate-800">
                                    <button
                                        type="button"
                                        onClick={() => setExpandedId(isExpanded ? null : metric.id)}
                                        className="w-full flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-400 hover:text-indigo-500 transition-colors"
                                    >
                                        <span>Details</span>
                                        {isExpanded ? (
                                            <ChevronUp className="w-3.5 h-3.5" />
                                        ) : (
                                            <ChevronDown className="w-3.5 h-3.5" />
                                        )}
                                    </button>
                                    {isExpanded && (
                                        <ul className="mt-2 space-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                                            {metric.detailLines.map((line, i) => (
                                                <li key={i} className="flex items-start gap-1.5">
                                                    <CheckCircle2 className="w-3 h-3 text-indigo-400 shrink-0 mt-0.5" />
                                                    <span>{line}</span>
                                                </li>
                                            ))}
                                        </ul>
                                    )}
                                </div>
                            )}
                        </div>
                    );
                })}
            </div>

            {/* Inline Benchmark Editor Modal */}
            {showConfigModal && onUpdateChurch && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4">
                    <div className="relative w-full max-w-4xl max-h-[90vh] overflow-y-auto bg-white dark:bg-slate-900 rounded-[2rem] border border-slate-200 dark:border-slate-800 shadow-2xl p-6 md:p-8">
                        <button
                            type="button"
                            onClick={() => setShowConfigModal(false)}
                            className="absolute top-5 right-5 p-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 hover:text-slate-900 dark:hover:text-white transition-colors"
                            title="Close"
                        >
                            <X className="w-4 h-4" />
                        </button>
                        <ChurchHealthBenchmarksSettingsView
                            compact
                            settings={church?.churchHealthBenchmarks}
                            onSave={next => {
                                onUpdateChurch({ churchHealthBenchmarks: next });
                            }}
                        />
                    </div>
                </div>
            )}
        </div>
    );
};

export default ChurchHealthScorecardWidget;
