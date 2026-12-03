import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateChurchHealthEvaluation } from './churchHealthService';
import { AttendanceRecord, PcoGroup, PcoPerson, ServicesTeam } from '../types';

const NOW = new Date('2026-12-03T12:00:00Z');

const makeGroup = (overrides: Partial<PcoGroup> & { id: string }): PcoGroup => ({
    churchId: 'c1',
    name: `Group ${overrides.id}`,
    groupTypeName: 'Small Group',
    membersCount: 10,
    isPublic: true,
    createdAt: '2023-01-15T00:00:00Z',
    archivedAt: null,
    lastUpdated: NOW.getTime(),
    ...overrides,
});

const makeAttendance = (date: string, count: number, campusId?: string): AttendanceRecord => ({
    id: `att_${date}_${campusId || 'all'}`,
    churchId: 'c1',
    date,
    count,
    campusId: campusId || null,
});

const makePerson = (overrides: Partial<PcoPerson> & { id: string }): PcoPerson => ({
    churchId: 'c1',
    name: `Person ${overrides.id}`,
    createdAt: '2026-06-15T00:00:00Z',
    ...overrides,
});

const buildWeeklySeries = (weeksBackStart: number, countWeeks: number, weeklyCount: number): AttendanceRecord[] => {
    const records: AttendanceRecord[] = [];
    for (let i = 0; i < countWeeks; i++) {
        const d = new Date(NOW.getTime() - (weeksBackStart + i) * 7 * 24 * 60 * 60 * 1000);
        records.push(makeAttendance(d.toISOString().slice(0, 10), weeklyCount));
    }
    return records;
};

test('evaluates all 4 default benchmarks accurately on a healthy church', () => {
    // 200 avg weekly attenders -> need 14 groups for 7.0/100; give 15 active groups (3 new < 2 yrs = 20%)
    const groups: PcoGroup[] = [
        ...Array.from({ length: 12 }, (_, i) =>
            makeGroup({ id: `old_${i}`, createdAt: `2021-0${(i % 9) + 1}-10T00:00:00Z` })
        ),
        makeGroup({ id: 'new_1', createdAt: '2025-05-01T00:00:00Z', memberIds: ['p1'] }),
        makeGroup({ id: 'new_2', createdAt: '2026-01-10T00:00:00Z' }),
        makeGroup({ id: 'new_3', createdAt: '2026-09-01T00:00:00Z' }),
        // Archived group should be excluded
        makeGroup({ id: 'arch_1', createdAt: '2026-10-01T00:00:00Z', archivedAt: '2026-11-01T00:00:00Z' }),
    ];

    // Current 12 weeks: 214/wk; Prior year 12 weeks: 200/wk -> +7.0% YoY (Good · Healthy)
    const attendance: AttendanceRecord[] = [
        ...buildWeeklySeries(1, 10, 214),
        ...buildWeeklySeries(53, 10, 200),
    ];

    // 10 recent non-child visitors: p1 in group, p2 serving, p3 member, p4 donor -> 4/10 = 40%
    // Plus 1 child visitor (excluded) and 1 established person from 2022 (excluded)
    const people: PcoPerson[] = [
        makePerson({ id: 'p1', createdAt: '2026-02-01' }),
        makePerson({ id: 'p2', createdAt: '2026-03-01' }),
        makePerson({ id: 'p3', createdAt: '2026-04-01', membershipStatus: 'Member' }),
        makePerson({ id: 'p4', createdAt: '2026-05-01', isDonor: true }),
        ...Array.from({ length: 6 }, (_, i) => makePerson({ id: `v_${i}`, createdAt: '2026-07-01' })),
        makePerson({ id: 'child_1', createdAt: '2026-08-01', child: true }),
        makePerson({ id: 'old_member', createdAt: '2022-01-01', membershipStatus: 'Member' }),
    ];

    const teams: ServicesTeam[] = [
        { id: 't1', churchId: 'c1', name: 'Hospitality', memberIds: ['p2'] } as ServicesTeam,
    ];

    const result = calculateChurchHealthEvaluation({
        groups,
        attendance,
        people,
        teams,
        now: NOW,
    });

    // 15 / 214 * 100 = 7.01 -> Healthy
    assert.equal(result.groupsPer100.numerator, 15);
    assert.equal(result.groupsPer100.denominator, 214);
    assert.equal(result.groupsPer100.meetsHealthyTarget, true);
    assert.equal(result.groupsPer100.status, 'healthy');

    // 3 / 15 = 20.0% -> Healthy
    assert.equal(result.groupFreshness.actualValue, 20);
    assert.equal(result.groupFreshness.meetsHealthyTarget, true);
    assert.equal(result.groupFreshness.status, 'healthy');

    // +7.0% YoY -> Good · Healthy
    assert.equal(result.annualGrowth.actualValue, 7);
    assert.equal(result.annualGrowth.meetsHealthyTarget, true);
    assert.equal(result.annualGrowth.status, 'healthy');

    // 4 / 10 = 40.0% -> Excellent (>= 25%)
    assert.equal(result.visitorInvolvement.numerator, 4);
    assert.equal(result.visitorInvolvement.denominator, 10);
    assert.equal(result.visitorInvolvement.actualValue, 40);
    assert.equal(result.visitorInvolvement.status, 'excellent');

    assert.equal(result.healthyCount, 4);
    assert.equal(result.evaluableCount, 4);
});

test('classifies every Annual Growth Rate tier boundary cleanly', () => {
    const evalGrowth = (current: number, prior: number) =>
        calculateChurchHealthEvaluation({
            groups: [],
            people: [],
            attendance: [...buildWeeklySeries(1, 8, current), ...buildWeeklySeries(53, 8, prior)],
            now: NOW,
        }).annualGrowth;

    // 1.5% -> Poor (< 2%)
    assert.equal(evalGrowth(203, 200).status, 'poor');
    assert.equal(evalGrowth(203, 200).meetsHealthyTarget, false);

    // 4.0% -> Below Target (2% - 5.9%)
    assert.equal(evalGrowth(208, 200).status, 'below_target');
    assert.equal(evalGrowth(208, 200).meetsHealthyTarget, false);

    // 6.0% -> Good (6-8%), below 7% healthy line
    assert.equal(evalGrowth(212, 200).status, 'good');
    assert.equal(evalGrowth(212, 200).meetsHealthyTarget, false);

    // 7.5% -> Good · Healthy (>= 7%)
    assert.equal(evalGrowth(215, 200).status, 'healthy');
    assert.equal(evalGrowth(215, 200).meetsHealthyTarget, true);

    // 10.0% -> Excellent (9-11%)
    assert.equal(evalGrowth(220, 200).status, 'excellent');
    assert.equal(evalGrowth(220, 200).isRapidGrowth, false);

    // 14.0% -> Rapid / Excellent (> 11%)
    assert.equal(evalGrowth(228, 200).status, 'excellent');
    assert.equal(evalGrowth(228, 200).isRapidGrowth, true);
});

test('supports manual prior-year baseline override when < 12 months of attendance exist', () => {
    const attendance = buildWeeklySeries(1, 8, 220);

    const withoutBaseline = calculateChurchHealthEvaluation({
        groups: [],
        people: [],
        attendance,
        now: NOW,
    });
    assert.equal(withoutBaseline.annualGrowth.status, 'insufficient_data');

    const withBaseline = calculateChurchHealthEvaluation({
        groups: [],
        people: [],
        attendance,
        benchmarks: { priorYearAvgAttendanceOverride: 200 },
        now: NOW,
    });
    assert.equal(withBaseline.annualGrowth.actualValue, 10);
    assert.equal(withBaseline.annualGrowth.status, 'excellent');
    assert.equal(withBaseline.annualGrowth.usedManualBaseline, true);
});

test('supports "all" vs "any" visitor involvement match mode and custom group type filter', () => {
    const groups: PcoGroup[] = [
        makeGroup({ id: 'g1', groupTypeName: 'Small Group', createdAt: '2026-01-01', memberIds: ['p1', 'p2'] }),
        makeGroup({ id: 'g2', groupTypeName: 'Serving Team', createdAt: '2026-01-01' }),
    ];
    const people: PcoPerson[] = [
        makePerson({ id: 'p1', createdAt: '2026-04-01', membershipStatus: 'Member', isDonor: true }),
        makePerson({ id: 'p2', createdAt: '2026-04-01' }), // only in group
    ];
    const teams: ServicesTeam[] = [
        { id: 't1', churchId: 'c1', name: 'Worship', memberIds: ['p1'] } as ServicesTeam,
    ];

    const resAll = calculateChurchHealthEvaluation({
        groups,
        people,
        teams,
        attendance: buildWeeklySeries(1, 8, 100),
        benchmarks: {
            includedGroupTypes: ['Small Group'],
            visitorInvolvementMatchMode: 'all',
        },
        now: NOW,
    });

    // Only Small Group counted (1 group / 100 attenders = 1.0)
    assert.equal(resAll.groupsPer100.numerator, 1);
    // In 'all' mode, only p1 satisfies all 4 signals -> 1/2 = 50%
    assert.equal(resAll.visitorInvolvement.numerator, 1);
    assert.equal(resAll.visitorInvolvement.actualValue, 50);
});
