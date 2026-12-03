/**
 * churchHealthService.ts
 *
 * Pure, deterministic evaluation engine for tenant-configurable Church Health Benchmarks:
 *  1. Small Groups per 100 Attenders (default target: 7.0)
 *  2. Group Freshness / Multiplication (default: 20% / 1 in 5 groups < 2 years old)
 *  3. Annual Church Growth Rate (default: Poor < 2%, Below Target 2-5.9%, Good 6-8%, Healthy >= 7%, Excellent 9-11%+)
 *  4. First-Year Visitor Involvement (default: 20% involved within 12 months via any/all selected signals)
 */

import {
    AttendanceRecord,
    ChurchHealthBenchmarks,
    DEFAULT_CHURCH_HEALTH_BENCHMARKS,
    PcoCheckInRecord,
    PcoGroup,
    PcoPerson,
    ServicesTeam,
} from '../types';

export type HealthMetricStatus =
    | 'excellent'
    | 'healthy'
    | 'good'
    | 'below_target'
    | 'poor'
    | 'insufficient_data';

export type HealthMetricId =
    | 'groups_per_100'
    | 'group_freshness'
    | 'annual_growth'
    | 'visitor_involvement';

export interface HealthMetricResult {
    id: HealthMetricId;
    label: string;
    shortLabel: string;
    actualValue: number | null;
    targetValue: number;
    formattedActual: string;
    formattedTarget: string;
    status: HealthMetricStatus;
    statusLabel: string;
    meetsHealthyTarget: boolean;
    numerator: number;
    denominator: number;
    gapSummary: string;
    dataNote?: string;
    detailLines: string[];
}

export interface GrowthMetricResult extends HealthMetricResult {
    currentPeriodAvg: number;
    priorYearAvg: number | null;
    usedManualBaseline: boolean;
    availableHistoryMonths: number;
    isRapidGrowth: boolean;
}

export interface VisitorInvolvementResult extends HealthMetricResult {
    breakdown: {
        inSmallGroup: number;
        servingOnTeam: number;
        becameMember: number;
        startedGiving: number;
    };
}

export interface ChurchHealthEvaluation {
    evaluatedAt: number;
    benchmarks: ChurchHealthBenchmarks;
    groupsPer100: HealthMetricResult;
    groupFreshness: HealthMetricResult;
    annualGrowth: GrowthMetricResult;
    visitorInvolvement: VisitorInvolvementResult;
    metrics: [HealthMetricResult, HealthMetricResult, GrowthMetricResult, VisitorInvolvementResult];
    healthyCount: number;
    evaluableCount: number;
    overallStatus: HealthMetricStatus;
    availableGroupTypes: string[];
}

export interface ChurchHealthInput {
    benchmarks?: Partial<ChurchHealthBenchmarks> | null;
    groups: PcoGroup[];
    attendance: AttendanceRecord[];
    people: PcoPerson[];
    checkIns?: PcoCheckInRecord[];
    teams?: ServicesTeam[];
    activePeopleCount?: number | null;
    campusId?: string | null;
    /** Optional reference date for deterministic testing; defaults to `new Date()`. */
    now?: Date;
}

export const resolveChurchHealthBenchmarks = (
    custom?: Partial<ChurchHealthBenchmarks> | null
): ChurchHealthBenchmarks => {
    const base = DEFAULT_CHURCH_HEALTH_BENCHMARKS;
    if (!custom) return { ...base, involvementCriteria: { ...base.involvementCriteria } };
    return {
        ...base,
        ...custom,
        includedGroupTypes: Array.isArray(custom.includedGroupTypes)
            ? custom.includedGroupTypes
            : base.includedGroupTypes,
        involvementCriteria: {
            ...base.involvementCriteria,
            ...(custom.involvementCriteria || {}),
        },
    };
};

// ─── Date Helpers ─────────────────────────────────────────────────────────────

const pad2 = (n: number) => String(n).padStart(2, '0');
const toIsoDate = (d: Date): string =>
    `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;

const parseDateSafe = (raw?: string | null): Date | null => {
    if (!raw) return null;
    const trimmed = String(raw).trim();
    if (!trimmed) return null;
    const isoPart = trimmed.includes('T') ? trimmed.slice(0, 10) : trimmed.slice(0, 10);
    const parts = isoPart.split('-').map(Number);
    if (parts.length === 3 && parts.every(n => !Number.isNaN(n))) {
        return new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
    }
    const parsed = new Date(trimmed);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
};

/** Returns Sunday YYYY-MM-DD for the calendar week containing `d` (UTC). */
const weekStartKey = (d: Date): string => {
    const copy = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
    copy.setUTCDate(copy.getUTCDate() - copy.getUTCDay());
    return toIsoDate(copy);
};

const subtractMonths = (d: Date, months: number): Date => {
    const copy = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
    copy.setUTCMonth(copy.getUTCMonth() - months);
    return copy;
};

const subtractDays = (d: Date, days: number): Date => {
    const copy = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
    copy.setUTCDate(copy.getUTCDate() - days);
    return copy;
};

const formatRatioLabel = (pct: number): string => {
    if (pct <= 0) return '0%';
    const denom = Math.round(100 / pct);
    if (denom >= 2 && Math.abs(100 / denom - pct) < 0.6) {
        return `${pct}% (1 in ${denom})`;
    }
    return `${pct}%`;
};

const isMemberStatus = (person: PcoPerson): boolean => {
    const raw = (
        person.membershipStatus ||
        person.membership_status ||
        person.membership ||
        ''
    )
        .trim()
        .toLowerCase();
    if (!raw) return false;
    if (raw.includes('non-member') || raw.includes('non member') || raw.includes('not a member')) {
        return false;
    }
    return raw.includes('member');
};

// ─── Main Calculation ─────────────────────────────────────────────────────────

export const calculateChurchHealthEvaluation = (
    input: ChurchHealthInput
): ChurchHealthEvaluation => {
    const benchmarks = resolveChurchHealthBenchmarks(input.benchmarks);
    const now = input.now ? new Date(input.now.getTime()) : new Date();
    const campusFilter = input.campusId && input.campusId !== 'all' ? input.campusId : null;

    // Filter datasets by campus if active
    const groupsAll = campusFilter
        ? input.groups.filter(g => g.campusId === campusFilter)
        : input.groups;
    const attendanceAll = campusFilter
        ? input.attendance.filter(a => a.campusId === campusFilter)
        : input.attendance;
    const peopleAll = campusFilter
        ? input.people.filter(p => p.primaryCampusId === campusFilter)
        : input.people;
    const checkInsAll = campusFilter
        ? (input.checkIns || []).filter(c => c.campusId === campusFilter)
        : (input.checkIns || []);
    const teamsAll = input.teams || [];

    // Collect distinct active group types for settings UI
    const availableGroupTypes = Array.from(
        new Set(
            input.groups
                .filter(g => !g.archivedAt && g.groupTypeName)
                .map(g => g.groupTypeName.trim())
                .filter(Boolean)
        )
    ).sort((a, b) => a.localeCompare(b));

    // Active small groups (respecting optional includedGroupTypes filter)
    const typeFilter = (benchmarks.includedGroupTypes || []).filter(Boolean);
    const activeSmallGroups = groupsAll.filter(g => {
        if (g.archivedAt) return false;
        if (typeFilter.length > 0 && !typeFilter.includes(g.groupTypeName)) return false;
        return true;
    });

    // Aggregate weekly attendance totals (Sunday week key -> summed count)
    const weeklyTotals = new Map<string, number>();
    let earliestAttendanceDate: Date | null = null;
    for (const rec of attendanceAll) {
        if (!rec || typeof rec.count !== 'number' || rec.count <= 0) continue;
        const parsed = parseDateSafe(rec.date);
        if (!parsed) continue;
        if (!earliestAttendanceDate || parsed < earliestAttendanceDate) {
            earliestAttendanceDate = parsed;
        }
        const wk = weekStartKey(parsed);
        weeklyTotals.set(wk, (weeklyTotals.get(wk) || 0) + rec.count);
    }

    const windowWeeks = Math.max(4, benchmarks.attendanceWindowWeeks || 12);
    const currentStart = subtractDays(now, windowWeeks * 7);
    const priorEnd = subtractDays(now, 365);
    const priorStart = subtractDays(priorEnd, windowWeeks * 7);

    const currentStartKey = weekStartKey(currentStart);
    const nowKey = weekStartKey(now);
    const priorStartKey = weekStartKey(priorStart);
    const priorEndKey = weekStartKey(priorEnd);

    const currentWeekValues: number[] = [];
    const priorWeekValues: number[] = [];

    weeklyTotals.forEach((total, wk) => {
        if (wk >= currentStartKey && wk <= nowKey) {
            currentWeekValues.push(total);
        }
        if (wk >= priorStartKey && wk <= priorEndKey) {
            priorWeekValues.push(total);
        }
    });

    const avgWeeklyAttendance =
        currentWeekValues.length > 0
            ? currentWeekValues.reduce((sum, v) => sum + v, 0) / currentWeekValues.length
            : 0;

    const availableHistoryMonths = earliestAttendanceDate
        ? Math.max(
              0,
              Math.round((now.getTime() - earliestAttendanceDate.getTime()) / (1000 * 60 * 60 * 24 * 30.4375))
          )
        : 0;

    // ─── 1. Small Groups per 100 Attenders ────────────────────────────────────
    const groupsPer100 = evaluateGroupsPer100({
        activeSmallGroupsCount: activeSmallGroups.length,
        avgWeeklyAttendance,
        activePeopleCount: !campusFilter ? input.activePeopleCount || 0 : 0,
        windowWeeks,
        target: benchmarks.groupsPer100Target,
        hasTypeFilter: typeFilter.length > 0,
    });

    // ─── 2. Group Freshness (< 2 Years Old) ───────────────────────────────────
    const groupFreshness = evaluateGroupFreshness({
        activeSmallGroups,
        now,
        maxAgeMonths: benchmarks.newGroupMaxAgeMonths,
        targetPct: benchmarks.newGroupRatioTargetPct,
    });

    // ─── 3. Annual Church Growth Rate (YoY) ───────────────────────────────────
    const annualGrowth = evaluateAnnualGrowth({
        currentPeriodAvg: avgWeeklyAttendance,
        priorWeekValues,
        availableHistoryMonths,
        windowWeeks,
        benchmarks,
    });

    // ─── 4. First-Year Visitor Involvement ────────────────────────────────────
    const visitorInvolvement = evaluateVisitorInvolvement({
        people: peopleAll,
        checkIns: checkInsAll,
        groups: groupsAll,
        teams: teamsAll,
        now,
        benchmarks,
    });

    const metrics: [
        HealthMetricResult,
        HealthMetricResult,
        GrowthMetricResult,
        VisitorInvolvementResult
    ] = [groupsPer100, groupFreshness, annualGrowth, visitorInvolvement];

    const evaluable = metrics.filter(m => m.status !== 'insufficient_data');
    const healthyCount = evaluable.filter(m => m.meetsHealthyTarget).length;

    let overallStatus: HealthMetricStatus = 'insufficient_data';
    if (evaluable.length > 0) {
        const ratio = healthyCount / evaluable.length;
        if (ratio === 1) {
            overallStatus = evaluable.every(m => m.status === 'excellent') ? 'excellent' : 'healthy';
        } else if (ratio >= 0.5) {
            overallStatus = 'below_target';
        } else {
            overallStatus = 'poor';
        }
    }

    return {
        evaluatedAt: now.getTime(),
        benchmarks,
        groupsPer100,
        groupFreshness,
        annualGrowth,
        visitorInvolvement,
        metrics,
        healthyCount,
        evaluableCount: evaluable.length,
        overallStatus,
        availableGroupTypes,
    };
};

// ─── Metric 1: Small Groups per 100 Attenders ─────────────────────────────────

function evaluateGroupsPer100(params: {
    activeSmallGroupsCount: number;
    avgWeeklyAttendance: number;
    activePeopleCount: number;
    windowWeeks: number;
    target: number;
    hasTypeFilter: boolean;
}): HealthMetricResult {
    const {
        activeSmallGroupsCount,
        avgWeeklyAttendance,
        activePeopleCount,
        windowWeeks,
        target,
        hasTypeFilter,
    } = params;

    const usingFallback = avgWeeklyAttendance <= 0 && activePeopleCount > 0;
    const attenders = avgWeeklyAttendance > 0 ? avgWeeklyAttendance : activePeopleCount;
    const roundedAttenders = Math.round(attenders);

    if (attenders <= 0) {
        return {
            id: 'groups_per_100',
            label: 'Small Groups per 100 Attenders',
            shortLabel: 'Groups / 100',
            actualValue: null,
            targetValue: target,
            formattedActual: '—',
            formattedTarget: `${target.toFixed(1)} / 100`,
            status: 'insufficient_data',
            statusLabel: 'Needs Attendance Data',
            meetsHealthyTarget: false,
            numerator: activeSmallGroupsCount,
            denominator: 0,
            gapSummary: 'Sync Check-Ins attendance to calculate groups per 100 attenders.',
            detailLines: [`${activeSmallGroupsCount} active ${hasTypeFilter ? 'filtered ' : ''}groups found`],
        };
    }

    const actual = (activeSmallGroupsCount / attenders) * 100;
    const neededTotal = Math.ceil((target / 100) * attenders);
    const deficit = neededTotal - activeSmallGroupsCount;

    let status: HealthMetricStatus;
    let statusLabel: string;
    if (actual >= target * 1.15) {
        status = 'excellent';
        statusLabel = 'Excellent';
    } else if (actual >= target) {
        status = 'healthy';
        statusLabel = 'Healthy';
    } else if (actual >= target * 0.75) {
        status = 'below_target';
        statusLabel = 'Below Target';
    } else {
        status = 'poor';
        statusLabel = 'Needs Attention';
    }

    const gapSummary =
        deficit > 0
            ? `Launch ${deficit} more ${deficit === 1 ? 'group' : 'groups'} to reach ${target.toFixed(1)} per 100`
            : `Target met (${Math.abs(deficit)} ${Math.abs(deficit) === 1 ? 'group' : 'groups'} above minimum)`;

    return {
        id: 'groups_per_100',
        label: 'Small Groups per 100 Attenders',
        shortLabel: 'Groups / 100',
        actualValue: Number(actual.toFixed(2)),
        targetValue: target,
        formattedActual: actual.toFixed(1),
        formattedTarget: `${target.toFixed(1)} / 100`,
        status,
        statusLabel,
        meetsHealthyTarget: actual >= target,
        numerator: activeSmallGroupsCount,
        denominator: roundedAttenders,
        gapSummary,
        dataNote: usingFallback
            ? 'Using 60-day active people count because no weekly Check-Ins attendance records were found.'
            : undefined,
        detailLines: [
            `${activeSmallGroupsCount} active ${hasTypeFilter ? 'selected ' : ''}small groups`,
            usingFallback
                ? `${roundedAttenders.toLocaleString()} active people (fallback)`
                : `${roundedAttenders.toLocaleString()} avg weekly attenders (${windowWeeks}-wk avg)`,
            `Target requires ${neededTotal} groups at current attendance`,
        ],
    };
}

// ─── Metric 2: Group Freshness (< 2 Years Old) ────────────────────────────────

function evaluateGroupFreshness(params: {
    activeSmallGroups: PcoGroup[];
    now: Date;
    maxAgeMonths: number;
    targetPct: number;
}): HealthMetricResult {
    const { activeSmallGroups, now, maxAgeMonths, targetPct } = params;
    const yearsDisplay =
        maxAgeMonths % 12 === 0
            ? `${maxAgeMonths / 12} ${maxAgeMonths === 12 ? 'yr' : 'yrs'}`
            : `${maxAgeMonths} mo`;

    if (activeSmallGroups.length === 0) {
        return {
            id: 'group_freshness',
            label: `New Groups (< ${yearsDisplay} Old)`,
            shortLabel: 'New Groups',
            actualValue: null,
            targetValue: targetPct,
            formattedActual: '—',
            formattedTarget: formatRatioLabel(targetPct),
            status: 'insufficient_data',
            statusLabel: 'No Active Groups',
            meetsHealthyTarget: false,
            numerator: 0,
            denominator: 0,
            gapSummary: 'No active groups found for this selection.',
            detailLines: [],
        };
    }

    const cutoff = subtractMonths(now, maxAgeMonths);
    const dateFrequency = new Map<string, number>();
    let datedCount = 0;
    let newGroupCount = 0;

    for (const g of activeSmallGroups) {
        const created = parseDateSafe(g.createdAt);
        if (!created) continue;
        datedCount++;
        const key = toIsoDate(created);
        dateFrequency.set(key, (dateFrequency.get(key) || 0) + 1);
        if (created >= cutoff) {
            newGroupCount++;
        }
    }

    if (datedCount === 0) {
        return {
            id: 'group_freshness',
            label: `New Groups (< ${yearsDisplay} Old)`,
            shortLabel: 'New Groups',
            actualValue: null,
            targetValue: targetPct,
            formattedActual: '—',
            formattedTarget: formatRatioLabel(targetPct),
            status: 'insufficient_data',
            statusLabel: 'Missing Dates',
            meetsHealthyTarget: false,
            numerator: 0,
            denominator: activeSmallGroups.length,
            gapSummary: 'Group creation dates are missing — re-sync PCO Groups.',
            detailLines: [`${activeSmallGroups.length} active groups lack createdAt timestamps`],
        };
    }

    const actualPct = (newGroupCount / datedCount) * 100;
    const neededNewGroups = Math.ceil((targetPct / 100) * datedCount);
    const deficit = neededNewGroups - newGroupCount;

    let status: HealthMetricStatus;
    let statusLabel: string;
    if (actualPct >= targetPct * 1.25) {
        status = 'excellent';
        statusLabel = 'Excellent';
    } else if (actualPct >= targetPct) {
        status = 'healthy';
        statusLabel = 'Healthy';
    } else if (actualPct >= targetPct * 0.6) {
        status = 'below_target';
        statusLabel = 'Below Target';
    } else {
        status = 'poor';
        statusLabel = 'Needs Attention';
    }

    // Detect likely PCO bulk-import artifact (>80% of >=3 groups created on the exact same day)
    let maxSameDay = 0;
    dateFrequency.forEach(count => {
        if (count > maxSameDay) maxSameDay = count;
    });
    const dataNote =
        datedCount >= 3 && maxSameDay / datedCount > 0.8
            ? 'Most groups share the same PCO creation date, which may reflect an initial PCO migration rather than true launch dates.'
            : undefined;

    const gapSummary =
        deficit > 0
            ? `Launch ${deficit} new ${deficit === 1 ? 'group' : 'groups'} to reach ${formatRatioLabel(targetPct)}`
            : `Healthy multiplication pace (${newGroupCount} of ${datedCount} groups < ${yearsDisplay} old)`;

    return {
        id: 'group_freshness',
        label: `New Groups (< ${yearsDisplay} Old)`,
        shortLabel: 'New Groups',
        actualValue: Number(actualPct.toFixed(1)),
        targetValue: targetPct,
        formattedActual: `${actualPct.toFixed(1)}%`,
        formattedTarget: formatRatioLabel(targetPct),
        status,
        statusLabel,
        meetsHealthyTarget: actualPct >= targetPct,
        numerator: newGroupCount,
        denominator: datedCount,
        gapSummary,
        dataNote,
        detailLines: [
            `${newGroupCount} of ${datedCount} active groups created since ${toIsoDate(cutoff)}`,
            `${datedCount - newGroupCount} established groups (${yearsDisplay}+ old)`,
            `Target: at least ${neededNewGroups} of ${datedCount} groups under ${yearsDisplay} old`,
        ],
    };
}

// ─── Metric 3: Annual Church Growth Rate (YoY) ────────────────────────────────

function evaluateAnnualGrowth(params: {
    currentPeriodAvg: number;
    priorWeekValues: number[];
    availableHistoryMonths: number;
    windowWeeks: number;
    benchmarks: ChurchHealthBenchmarks;
}): GrowthMetricResult {
    const {
        currentPeriodAvg,
        priorWeekValues,
        availableHistoryMonths,
        windowWeeks,
        benchmarks,
    } = params;

    const hasPriorHistory = priorWeekValues.length >= 2;
    const manualBaseline =
        benchmarks.priorYearAvgAttendanceOverride && benchmarks.priorYearAvgAttendanceOverride > 0
            ? benchmarks.priorYearAvgAttendanceOverride
            : null;

    const priorYearAvg = hasPriorHistory
        ? priorWeekValues.reduce((sum, v) => sum + v, 0) / priorWeekValues.length
        : manualBaseline;
    const usedManualBaseline = !hasPriorHistory && manualBaseline !== null;

    if (currentPeriodAvg <= 0 || !priorYearAvg || priorYearAvg <= 0) {
        return {
            id: 'annual_growth',
            label: 'Annual Growth Rate (YoY)',
            shortLabel: 'Annual Growth',
            actualValue: null,
            targetValue: benchmarks.growthHealthyTargetPct,
            formattedActual: '—',
            formattedTarget: `≥ ${benchmarks.growthHealthyTargetPct}% / yr`,
            status: 'insufficient_data',
            statusLabel: 'Needs Prior-Year Data',
            meetsHealthyTarget: false,
            numerator: Math.round(currentPeriodAvg),
            denominator: 0,
            gapSummary:
                'Sync 15 months of PCO attendance history or enter last year’s weekly average in Settings.',
            dataNote:
                availableHistoryMonths > 0
                    ? `Currently holding ~${availableHistoryMonths} month${availableHistoryMonths === 1 ? '' : 's'} of attendance history (12+ months needed for YoY comparison).`
                    : 'No historical attendance records synced yet.',
            detailLines: [
                currentPeriodAvg > 0
                    ? `Current ${windowWeeks}-week avg: ${Math.round(currentPeriodAvg).toLocaleString()} / wk`
                    : 'No recent attendance records found',
                'Prior-year comparison window: unavailable',
            ],
            currentPeriodAvg: Math.round(currentPeriodAvg),
            priorYearAvg: null,
            usedManualBaseline: false,
            availableHistoryMonths,
            isRapidGrowth: false,
        };
    }

    const growthPct = ((currentPeriodAvg - priorYearAvg) / priorYearAvg) * 100;
    const meetsHealthyTarget = growthPct >= benchmarks.growthHealthyTargetPct;
    const isRapidGrowth = growthPct > benchmarks.growthExcellentMaxPct;

    let status: HealthMetricStatus;
    let statusLabel: string;
    if (growthPct < benchmarks.growthPoorMaxPct) {
        status = 'poor';
        statusLabel = 'Poor Growth';
    } else if (growthPct < benchmarks.growthGoodMinPct) {
        status = 'below_target';
        statusLabel = 'Below Target';
    } else if (growthPct < benchmarks.growthExcellentMinPct) {
        status = meetsHealthyTarget ? 'healthy' : 'good';
        statusLabel = meetsHealthyTarget ? 'Good · Healthy' : 'Good Growth';
    } else {
        status = 'excellent';
        statusLabel = isRapidGrowth ? 'Rapid Growth' : 'Excellent Growth';
    }

    const sign = growthPct >= 0 ? '+' : '';
    const diffAttenders = Math.round(currentPeriodAvg - priorYearAvg);
    const diffSign = diffAttenders >= 0 ? '+' : '';
    const neededAvg = Math.ceil(priorYearAvg * (1 + benchmarks.growthHealthyTargetPct / 100));
    const attendersToHealthy = Math.max(0, neededAvg - Math.round(currentPeriodAvg));

    const gapSummary = meetsHealthyTarget
        ? isRapidGrowth
            ? `${diffSign}${diffAttenders} weekly attenders YoY — exceeding ${benchmarks.growthExcellentMaxPct}% rapid growth`
            : `${diffSign}${diffAttenders} weekly attenders YoY — meeting the ${benchmarks.growthHealthyTargetPct}% healthy benchmark`
        : `Need +${attendersToHealthy} avg weekly attenders to reach ${benchmarks.growthHealthyTargetPct}% healthy growth`;

    return {
        id: 'annual_growth',
        label: 'Annual Growth Rate (YoY)',
        shortLabel: 'Annual Growth',
        actualValue: Number(growthPct.toFixed(1)),
        targetValue: benchmarks.growthHealthyTargetPct,
        formattedActual: `${sign}${growthPct.toFixed(1)}%`,
        formattedTarget: `≥ ${benchmarks.growthHealthyTargetPct}% / yr`,
        status,
        statusLabel,
        meetsHealthyTarget,
        numerator: Math.round(currentPeriodAvg),
        denominator: Math.round(priorYearAvg),
        gapSummary,
        dataNote: usedManualBaseline
            ? `Compared against manual prior-year baseline (${Math.round(priorYearAvg).toLocaleString()} avg/wk).`
            : undefined,
        detailLines: [
            `Current ${windowWeeks}-wk avg: ${Math.round(currentPeriodAvg).toLocaleString()} attenders`,
            `Prior-year avg: ${Math.round(priorYearAvg).toLocaleString()} attenders${usedManualBaseline ? ' (manual baseline)' : ''}`,
            `Tiers: Poor < ${benchmarks.growthPoorMaxPct}% · Good ${benchmarks.growthGoodMinPct}–${benchmarks.growthGoodMaxPct}% · Excellent ${benchmarks.growthExcellentMinPct}–${benchmarks.growthExcellentMaxPct}%`,
        ],
        currentPeriodAvg: Math.round(currentPeriodAvg),
        priorYearAvg: Math.round(priorYearAvg),
        usedManualBaseline,
        availableHistoryMonths,
        isRapidGrowth,
    };
}

// ─── Metric 4: First-Year Visitor Involvement ─────────────────────────────────

function evaluateVisitorInvolvement(params: {
    people: PcoPerson[];
    checkIns: PcoCheckInRecord[];
    groups: PcoGroup[];
    teams: ServicesTeam[];
    now: Date;
    benchmarks: ChurchHealthBenchmarks;
}): VisitorInvolvementResult {
    const { people, checkIns, groups, teams, now, benchmarks } = params;
    const windowMonths = Math.max(1, benchmarks.visitorInvolvementWindowMonths || 12);
    const targetPct = benchmarks.visitorInvolvementTargetPct;
    const cohortStart = subtractMonths(now, windowMonths);

    // Build earliest check-in map per person
    const earliestCheckIn = new Map<string, Date>();
    for (const c of checkIns) {
        const pid = String(c.personId || '');
        if (!pid) continue;
        const d = parseDateSafe(c.createdAt);
        if (!d) continue;
        const prev = earliestCheckIn.get(pid);
        if (!prev || d < prev) earliestCheckIn.set(pid, d);
    }

    // Build group membership set (with earliest join date when available)
    const groupMemberSet = new Set<string>();
    for (const g of groups) {
        if (g.archivedAt) continue;
        (g.memberIds || []).forEach(id => id && groupMemberSet.add(String(id)));
        (g.leaderIds || []).forEach(id => id && groupMemberSet.add(String(id)));
        (g.memberJoins || []).forEach(mj => mj?.id && groupMemberSet.add(String(mj.id)));
    }
    const activeGroupIds = new Set(groups.filter(g => !g.archivedAt).map(g => String(g.id)));
    for (const p of people) {
        if (p.groupIds && p.groupIds.some(gid => activeGroupIds.has(String(gid)))) {
            groupMemberSet.add(String(p.id));
        }
    }

    // Build serving volunteer set
    const volunteerSet = new Set<string>();
    for (const t of teams) {
        (t.memberIds || []).forEach(id => id && volunteerSet.add(String(id)));
        (t.leaderPersonIds || []).forEach(id => id && volunteerSet.add(String(id)));
        (t.scheduledMemberIds || []).forEach(id => id && volunteerSet.add(String(id)));
    }
    for (const p of people) {
        if (
            p.servingStats &&
            ((p.servingStats.last90DaysCount || 0) > 0 ||
                (p.servingStats.recentServices && p.servingStats.recentServices.length > 0))
        ) {
            volunteerSet.add(String(p.id));
        }
    }

    const criteria = benchmarks.involvementCriteria;
    const activeCriteriaKeys = (
        ['inSmallGroup', 'servingOnTeam', 'becameMember', 'startedGiving'] as const
    ).filter(k => criteria[k]);

    let visitorCount = 0;
    let involvedCount = 0;
    const breakdown = {
        inSmallGroup: 0,
        servingOnTeam: 0,
        becameMember: 0,
        startedGiving: 0,
    };

    for (const p of people) {
        // Exclude children from adult/student involvement denominator
        if (p.child) continue;

        const pid = String(p.id);
        const createdDate = parseDateSafe(p.createdAt);
        const firstCheckInDate = earliestCheckIn.get(pid) || null;

        let firstVisitDate: Date | null = null;
        if (createdDate && firstCheckInDate) {
            firstVisitDate = createdDate < firstCheckInDate ? createdDate : firstCheckInDate;
        } else {
            firstVisitDate = firstCheckInDate || createdDate;
        }

        if (!firstVisitDate || firstVisitDate < cohortStart || firstVisitDate > now) {
            continue;
        }

        visitorCount++;

        const signals = {
            inSmallGroup: groupMemberSet.has(pid),
            servingOnTeam: volunteerSet.has(pid),
            becameMember: isMemberStatus(p),
            startedGiving: Boolean(
                p.isDonor ||
                    (p.givingStats && ((p.givingStats.ytd || 0) > 0 || (p.givingStats.monthly || 0) > 0))
            ),
        };

        if (signals.inSmallGroup) breakdown.inSmallGroup++;
        if (signals.servingOnTeam) breakdown.servingOnTeam++;
        if (signals.becameMember) breakdown.becameMember++;
        if (signals.startedGiving) breakdown.startedGiving++;

        if (activeCriteriaKeys.length > 0) {
            const isInvolved =
                benchmarks.visitorInvolvementMatchMode === 'all'
                    ? activeCriteriaKeys.every(k => signals[k])
                    : activeCriteriaKeys.some(k => signals[k]);
            if (isInvolved) involvedCount++;
        }
    }

    const windowLabel = windowMonths === 12 ? '1st-Year' : `${windowMonths}-Mo`;

    if (visitorCount === 0) {
        return {
            id: 'visitor_involvement',
            label: `${windowLabel} Visitor Involvement`,
            shortLabel: 'Visitor Assimilation',
            actualValue: null,
            targetValue: targetPct,
            formattedActual: '—',
            formattedTarget: `${targetPct}%`,
            status: 'insufficient_data',
            statusLabel: 'No Recent Visitors',
            meetsHealthyTarget: false,
            numerator: 0,
            denominator: 0,
            gapSummary: `No new non-child visitors recorded in the last ${windowMonths} months.`,
            detailLines: [],
            breakdown,
        };
    }

    const actualPct = (involvedCount / visitorCount) * 100;
    const neededInvolved = Math.ceil((targetPct / 100) * visitorCount);
    const deficit = neededInvolved - involvedCount;

    let status: HealthMetricStatus;
    let statusLabel: string;
    if (actualPct >= targetPct * 1.25) {
        status = 'excellent';
        statusLabel = 'Excellent';
    } else if (actualPct >= targetPct) {
        status = 'healthy';
        statusLabel = 'Healthy';
    } else if (actualPct >= targetPct * 0.6) {
        status = 'below_target';
        statusLabel = 'Below Target';
    } else {
        status = 'poor';
        statusLabel = 'Needs Attention';
    }

    const modeLabel = benchmarks.visitorInvolvementMatchMode === 'all' ? 'all' : 'any';
    const gapSummary =
        deficit > 0
            ? `Connect ${deficit} more ${deficit === 1 ? 'visitor' : 'visitors'} to reach ${targetPct}%`
            : `Target met (${involvedCount} of ${visitorCount} visitors connected)`;

    return {
        id: 'visitor_involvement',
        label: `${windowLabel} Visitor Involvement`,
        shortLabel: 'Visitor Assimilation',
        actualValue: Number(actualPct.toFixed(1)),
        targetValue: targetPct,
        formattedActual: `${actualPct.toFixed(1)}%`,
        formattedTarget: `${targetPct}%`,
        status,
        statusLabel,
        meetsHealthyTarget: actualPct >= targetPct,
        numerator: involvedCount,
        denominator: visitorCount,
        gapSummary,
        detailLines: [
            `${involvedCount} of ${visitorCount} non-child visitors involved (matching ${modeLabel} selected criteria)`,
            `Breakdown: ${breakdown.inSmallGroup} in groups · ${breakdown.servingOnTeam} serving · ${breakdown.becameMember} members · ${breakdown.startedGiving} giving`,
        ],
        breakdown,
    };
}
