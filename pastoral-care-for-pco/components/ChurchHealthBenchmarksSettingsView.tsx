import React, { useEffect, useMemo, useState } from 'react';
import {
    ChurchHealthBenchmarks,
    DEFAULT_CHURCH_HEALTH_BENCHMARKS,
} from '../types';
import { resolveChurchHealthBenchmarks } from '../services/churchHealthService';
import { syncAttendanceHistory } from '../services/pcoSyncService';
import { firestore } from '../services/firestoreService';
import { useTenantData } from '../contexts/TenantDataContext';
import { RefreshCw, RotateCcw, CheckCircle2, AlertTriangle } from 'lucide-react';

interface ChurchHealthBenchmarksSettingsViewProps {
    settings?: ChurchHealthBenchmarks;
    onSave: (next: ChurchHealthBenchmarks) => void;
    compact?: boolean;
}

const formatMonthsHelper = (months: number): string => {
    if (months <= 0) return '0 months';
    if (months % 12 === 0) {
        const yrs = months / 12;
        return `${yrs} ${yrs === 1 ? 'year' : 'years'}`;
    }
    return `${months} months`;
};

const formatRatioHelper = (pct: number): string => {
    if (pct <= 0) return '0%';
    const denom = 100 / pct;
    const rounded = Math.round(denom * 10) / 10;
    return `1 of every ${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)} groups`;
};

export const ChurchHealthBenchmarksSettingsView: React.FC<ChurchHealthBenchmarksSettingsViewProps> = ({
    settings,
    onSave,
    compact = false,
}) => {
    const { church, groups = [], setAttendance } = useTenantData();
    const [local, setLocal] = useState<ChurchHealthBenchmarks>(() =>
        resolveChurchHealthBenchmarks(settings)
    );
    const [isDirty, setIsDirty] = useState(false);
    const [savedFlash, setSavedFlash] = useState(false);
    const [isBackfilling, setIsBackfilling] = useState(false);
    const [backfillMsg, setBackfillMsg] = useState<string | null>(null);

    useEffect(() => {
        setLocal(resolveChurchHealthBenchmarks(settings));
        setIsDirty(false);
    }, [settings]);

    const availableGroupTypes = useMemo(() => {
        return Array.from(
            new Set<string>(
                groups
                    .filter(g => !g.archivedAt && g.groupTypeName)
                    .map(g => g.groupTypeName.trim())
                    .filter(Boolean)
            )
        ).sort((a, b) => a.localeCompare(b));
    }, [groups]);

    const validationError = useMemo(() => {
        if (local.groupsPer100Target <= 0) return 'Small groups per 100 target must be greater than 0.';
        if (local.newGroupRatioTargetPct < 1 || local.newGroupRatioTargetPct > 100) {
            return 'New groups target percentage must be between 1% and 100%.';
        }
        if (local.newGroupMaxAgeMonths < 1) return 'New group age window must be at least 1 month.';
        if (local.growthPoorMaxPct >= local.growthGoodMinPct) {
            return 'Poor growth ceiling must be lower than Good growth minimum.';
        }
        if (local.growthGoodMinPct > local.growthGoodMaxPct) {
            return 'Good growth minimum cannot exceed Good growth maximum.';
        }
        if (local.growthGoodMaxPct >= local.growthExcellentMinPct) {
            return 'Good growth maximum must be lower than Excellent growth minimum.';
        }
        if (local.growthExcellentMinPct > local.growthExcellentMaxPct) {
            return 'Excellent growth minimum cannot exceed Excellent growth maximum.';
        }
        if (local.visitorInvolvementTargetPct < 1 || local.visitorInvolvementTargetPct > 100) {
            return 'Visitor involvement target must be between 1% and 100%.';
        }
        const anyCriteria = Object.values(local.involvementCriteria).some(Boolean);
        if (!anyCriteria) {
            return 'Select at least one visitor involvement criterion.';
        }
        return null;
    }, [local]);

    const updateField = <K extends keyof ChurchHealthBenchmarks>(
        key: K,
        value: ChurchHealthBenchmarks[K]
    ) => {
        setLocal(prev => ({ ...prev, [key]: value }));
        setIsDirty(true);
        setSavedFlash(false);
    };

    const toggleGroupType = (typeName: string) => {
        const current = local.includedGroupTypes || [];
        const exists = current.includes(typeName);
        const next = exists ? current.filter(t => t !== typeName) : [...current, typeName];
        updateField('includedGroupTypes', next);
    };

    const toggleCriterion = (key: keyof ChurchHealthBenchmarks['involvementCriteria']) => {
        setLocal(prev => ({
            ...prev,
            involvementCriteria: {
                ...prev.involvementCriteria,
                [key]: !prev.involvementCriteria[key],
            },
        }));
        setIsDirty(true);
        setSavedFlash(false);
    };

    const handleResetDefaults = () => {
        setLocal({
            ...DEFAULT_CHURCH_HEALTH_BENCHMARKS,
            involvementCriteria: { ...DEFAULT_CHURCH_HEALTH_BENCHMARKS.involvementCriteria },
        });
        setIsDirty(true);
        setSavedFlash(false);
    };

    const handleSave = () => {
        if (validationError) return;
        onSave(local);
        setIsDirty(false);
        setSavedFlash(true);
        setTimeout(() => setSavedFlash(false), 2500);
    };

    const handleBackfillAttendance = async () => {
        if (!church?.id || isBackfilling) return;
        setIsBackfilling(true);
        setBackfillMsg(null);
        try {
            await syncAttendanceHistory(church.id, 450);
            const refreshed = await firestore.getAttendance(church.id);
            setAttendance(refreshed);
            setBackfillMsg(`Synced 15 months of attendance (${refreshed.length} daily records).`);
        } catch (e: any) {
            setBackfillMsg(`Backfill failed: ${e?.message || 'Check PCO connection.'}`);
        } finally {
            setIsBackfilling(false);
        }
    };

    return (
        <div
            className={
                compact
                    ? 'space-y-6'
                    : 'bg-slate-50 dark:bg-slate-900 p-8 rounded-[3rem] border border-slate-200 dark:border-slate-800 mt-8 transition-colors'
            }
        >
            {/* Header */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
                <div>
                    <h3 className="text-2xl font-black text-slate-900 dark:text-white tracking-tight">
                        Church Health Benchmarks
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 font-bold uppercase tracking-wide mt-1">
                        Customize Evaluation Targets for Small Groups, Growth & Visitor Assimilation
                    </p>
                </div>
                <div className="flex items-center gap-3 flex-wrap">
                    <button
                        type="button"
                        onClick={handleResetDefaults}
                        className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 font-bold text-xs hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
                    >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Reset Defaults
                    </button>
                    <button
                        type="button"
                        onClick={handleSave}
                        disabled={!isDirty || Boolean(validationError)}
                        className="flex items-center gap-1.5 bg-indigo-600 text-white px-6 py-2.5 rounded-xl font-bold text-xs uppercase tracking-wide hover:bg-indigo-700 transition-all disabled:opacity-50 disabled:cursor-not-allowed shadow-lg shadow-indigo-200 dark:shadow-none"
                    >
                        {savedFlash ? (
                            <>
                                <CheckCircle2 className="w-4 h-4" /> Saved
                            </>
                        ) : (
                            'Save Benchmarks'
                        )}
                    </button>
                </div>
            </div>

            {validationError && (
                <div className="mb-6 flex items-center gap-2.5 p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 text-rose-700 dark:text-rose-300 text-xs font-bold">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>{validationError}</span>
                </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* 1. Small Groups per 100 Attenders */}
                <div className="bg-white dark:bg-slate-850 p-6 rounded-3xl border border-slate-100 dark:border-slate-800 shadow-sm space-y-5">
                    <div>
                        <h4 className="font-black text-indigo-900 dark:text-indigo-300">
                            1. Small Groups per 100 Attenders
                        </h4>
                        <p className="text-xs text-slate-400 mt-0.5">
                            Default benchmark: 7 small groups for every 100 average weekly attenders.
                        </p>
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                        <div>
                            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                                Target Groups / 100
                            </label>
                            <input
                                type="number"
                                step="0.5"
                                min="0.5"
                                value={local.groupsPer100Target}
                                onChange={e => updateField('groupsPer100Target', Number(e.target.value))}
                                className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2.5 text-sm font-black text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-indigo-500"
                            />
                        </div>
                        <div>
                            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                                Attendance Avg Window (Wks)
                            </label>
                            <input
                                type="number"
                                min="4"
                                max="52"
                                value={local.attendanceWindowWeeks}
                                onChange={e => updateField('attendanceWindowWeeks', Number(e.target.value))}
                                className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2.5 text-sm font-black text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-indigo-500"
                            />
                        </div>
                    </div>

                    {availableGroupTypes.length > 0 && (
                        <div>
                            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-2">
                                PCO Group Types to Include{' '}
                                <span className="normal-case font-medium text-slate-400">
                                    (leave all unselected to include every active group)
                                </span>
                            </label>
                            <div className="flex flex-wrap gap-2">
                                {availableGroupTypes.map(typeName => {
                                    const active = (local.includedGroupTypes || []).includes(typeName);
                                    return (
                                        <button
                                            key={typeName}
                                            type="button"
                                            onClick={() => toggleGroupType(typeName)}
                                            className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors ${
                                                active
                                                    ? 'bg-indigo-600 text-white border-indigo-600'
                                                    : 'bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-indigo-400'
                                            }`}
                                        >
                                            {typeName}
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                    )}
                </div>

                {/* 2. Group Freshness / Multiplication */}
                <div className="bg-white dark:bg-slate-850 p-6 rounded-3xl border border-slate-100 dark:border-slate-800 shadow-sm space-y-5">
                    <div>
                        <h4 className="font-black text-indigo-900 dark:text-indigo-300">
                            2. Group Freshness & Multiplication
                        </h4>
                        <p className="text-xs text-slate-400 mt-0.5">
                            Default benchmark: 1 of every 5 groups (20%) should be less than 2 years old.
                        </p>
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                        <div>
                            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                                Target New Group Share (%)
                            </label>
                            <input
                                type="number"
                                min="1"
                                max="100"
                                value={local.newGroupRatioTargetPct}
                                onChange={e => updateField('newGroupRatioTargetPct', Number(e.target.value))}
                                className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2.5 text-sm font-black text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-indigo-500"
                            />
                            <p className="text-[11px] font-semibold text-indigo-500 mt-1">
                                ≈ {formatRatioHelper(local.newGroupRatioTargetPct)}
                            </p>
                        </div>
                        <div>
                            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                                Max Age for “New” (Months)
                            </label>
                            <input
                                type="number"
                                min="3"
                                max="120"
                                value={local.newGroupMaxAgeMonths}
                                onChange={e => updateField('newGroupMaxAgeMonths', Number(e.target.value))}
                                className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2.5 text-sm font-black text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-indigo-500"
                            />
                            <p className="text-[11px] font-semibold text-slate-400 mt-1">
                                = {formatMonthsHelper(local.newGroupMaxAgeMonths)}
                            </p>
                        </div>
                    </div>
                </div>

                {/* 3. Annual Growth Rate */}
                <div className="bg-white dark:bg-slate-850 p-6 rounded-3xl border border-slate-100 dark:border-slate-800 shadow-sm space-y-5">
                    <div>
                        <h4 className="font-black text-indigo-900 dark:text-indigo-300">
                            3. Annual Church Growth Rate (YoY)
                        </h4>
                        <p className="text-xs text-slate-400 mt-0.5">
                            Defaults: Healthy ≥ 7% · Poor &lt; 2% · Good 6–8% · Excellent 9–11%+.
                        </p>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                        <div>
                            <label className="block text-[10px] font-bold uppercase tracking-wider text-rose-500 mb-1">
                                Poor (&lt; %)
                            </label>
                            <input
                                type="number"
                                step="0.5"
                                value={local.growthPoorMaxPct}
                                onChange={e => updateField('growthPoorMaxPct', Number(e.target.value))}
                                className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-sm font-black text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-indigo-500"
                            />
                        </div>
                        <div>
                            <label className="block text-[10px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400 mb-1">
                                Healthy Target (≥ %)
                            </label>
                            <input
                                type="number"
                                step="0.5"
                                value={local.growthHealthyTargetPct}
                                onChange={e => updateField('growthHealthyTargetPct', Number(e.target.value))}
                                className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-sm font-black text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-indigo-500"
                            />
                        </div>
                        <div className="col-span-2 sm:col-span-1">
                            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                                Prior-Yr Baseline (Opt.)
                            </label>
                            <input
                                type="number"
                                min="0"
                                placeholder="Auto from PCO"
                                value={local.priorYearAvgAttendanceOverride ?? ''}
                                onChange={e =>
                                    updateField(
                                        'priorYearAvgAttendanceOverride',
                                        e.target.value === '' ? null : Number(e.target.value)
                                    )
                                }
                                className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-sm font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-indigo-500"
                            />
                        </div>
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                        <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-100 dark:border-slate-800">
                            <p className="text-[10px] font-black uppercase tracking-wider text-sky-600 dark:text-sky-400 mb-2">
                                Good Growth Range (%)
                            </p>
                            <div className="flex items-center gap-2">
                                <input
                                    type="number"
                                    step="0.5"
                                    value={local.growthGoodMinPct}
                                    onChange={e => updateField('growthGoodMinPct', Number(e.target.value))}
                                    className="w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-black text-slate-900 dark:text-white"
                                />
                                <span className="text-xs font-bold text-slate-400">to</span>
                                <input
                                    type="number"
                                    step="0.5"
                                    value={local.growthGoodMaxPct}
                                    onChange={e => updateField('growthGoodMaxPct', Number(e.target.value))}
                                    className="w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-black text-slate-900 dark:text-white"
                                />
                            </div>
                        </div>

                        <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-100 dark:border-slate-800">
                            <p className="text-[10px] font-black uppercase tracking-wider text-emerald-600 dark:text-emerald-400 mb-2">
                                Excellent Growth Range (%)
                            </p>
                            <div className="flex items-center gap-2">
                                <input
                                    type="number"
                                    step="0.5"
                                    value={local.growthExcellentMinPct}
                                    onChange={e => updateField('growthExcellentMinPct', Number(e.target.value))}
                                    className="w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-black text-slate-900 dark:text-white"
                                />
                                <span className="text-xs font-bold text-slate-400">to</span>
                                <input
                                    type="number"
                                    step="0.5"
                                    value={local.growthExcellentMaxPct}
                                    onChange={e => updateField('growthExcellentMaxPct', Number(e.target.value))}
                                    className="w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-black text-slate-900 dark:text-white"
                                />
                            </div>
                        </div>
                    </div>

                    {church?.pcoConnected && (
                        <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                            <p className="text-[11px] text-slate-400">
                                Pull 15 months of PCO Check-Ins history to enable automatic YoY growth tracking.
                            </p>
                            <button
                                type="button"
                                onClick={handleBackfillAttendance}
                                disabled={isBackfilling}
                                className="shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-800 text-xs font-bold hover:bg-indigo-100 dark:hover:bg-indigo-900/50 transition-colors disabled:opacity-50"
                            >
                                <RefreshCw className={`w-3.5 h-3.5 ${isBackfilling ? 'animate-spin' : ''}`} />
                                {isBackfilling ? 'Syncing...' : 'Sync 15-Mo History'}
                            </button>
                        </div>
                    )}
                    {backfillMsg && (
                        <p className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400">
                            {backfillMsg}
                        </p>
                    )}
                </div>

                {/* 4. First-Year Visitor Involvement */}
                <div className="bg-white dark:bg-slate-850 p-6 rounded-3xl border border-slate-100 dark:border-slate-800 shadow-sm space-y-5">
                    <div>
                        <h4 className="font-black text-indigo-900 dark:text-indigo-300">
                            4. First-Year Visitor Involvement
                        </h4>
                        <p className="text-xs text-slate-400 mt-0.5">
                            Default benchmark: 20% of visitors become involved within their first 12 months.
                        </p>
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                        <div>
                            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                                Target Involvement (%)
                            </label>
                            <input
                                type="number"
                                min="1"
                                max="100"
                                value={local.visitorInvolvementTargetPct}
                                onChange={e => updateField('visitorInvolvementTargetPct', Number(e.target.value))}
                                className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2.5 text-sm font-black text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-indigo-500"
                            />
                        </div>
                        <div>
                            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                                Timeframe (Months)
                            </label>
                            <input
                                type="number"
                                min="3"
                                max="36"
                                value={local.visitorInvolvementWindowMonths}
                                onChange={e =>
                                    updateField('visitorInvolvementWindowMonths', Number(e.target.value))
                                }
                                className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2.5 text-sm font-black text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-indigo-500"
                            />
                        </div>
                    </div>

                    <div>
                        <div className="flex items-center justify-between gap-2 mb-2">
                            <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                                What Counts as “Involved”
                            </label>
                            <div className="flex bg-slate-100 dark:bg-slate-900 p-0.5 rounded-lg border border-slate-200 dark:border-slate-700">
                                {(['any', 'all'] as const).map(mode => (
                                    <button
                                        key={mode}
                                        type="button"
                                        onClick={() => updateField('visitorInvolvementMatchMode', mode)}
                                        className={`px-2.5 py-1 rounded-md text-[10px] font-black uppercase transition-colors ${
                                            local.visitorInvolvementMatchMode === mode
                                                ? 'bg-indigo-600 text-white'
                                                : 'text-slate-500 dark:text-slate-400'
                                        }`}
                                    >
                                        {mode === 'any' ? 'Any of these' : 'All of these'}
                                    </button>
                                ))}
                            </div>
                        </div>

                        <div className="grid grid-cols-2 gap-2.5">
                            {(
                                [
                                    { key: 'inSmallGroup', label: 'Joined a Small Group' },
                                    { key: 'servingOnTeam', label: 'Serving on a Team' },
                                    { key: 'becameMember', label: 'Became a Member' },
                                    { key: 'startedGiving', label: 'Started Giving' },
                                ] as const
                            ).map(item => (
                                <label
                                    key={item.key}
                                    className="flex items-center gap-2.5 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-100 dark:border-slate-800 cursor-pointer hover:border-indigo-300 dark:hover:border-indigo-700 transition-colors"
                                >
                                    <input
                                        type="checkbox"
                                        checked={local.involvementCriteria[item.key]}
                                        onChange={() => toggleCriterion(item.key)}
                                        className="rounded text-indigo-600 focus:ring-indigo-500"
                                    />
                                    <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                                        {item.label}
                                    </span>
                                </label>
                            ))}
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default ChurchHealthBenchmarksSettingsView;
