import assert from 'node:assert/strict';
import {
  HOLMES_RAHE_CLASSIC_EVENTS,
  HOLMES_RAHE_MODERN_EXTENSIONS,
  ALL_HOLMES_RAHE_EVENTS,
  DEFAULT_LIFE_STRESS_SETTINGS,
} from '../constants/holmesRaheScale';
import {
  computePersonStressSummary,
  computeCongregationalStressSummary,
  generateGriefEchoReminders,
  heuristicDetectLifeEvents,
} from './lifeStressService';
import { LifeStressEvent } from '../types';

const nowMs = Date.parse('2026-12-03T12:00:00Z');

// 1. Verify full 43 classic events + 6 modern extensions
assert.equal(HOLMES_RAHE_CLASSIC_EVENTS.length, 43, 'Should have all 43 classic Holmes-Rahe events');
assert.equal(HOLMES_RAHE_MODERN_EXTENSIONS.length, 6, 'Should have 6 modern/ministry extensions');
assert.equal(ALL_HOLMES_RAHE_EVENTS.length, 49, 'Total catalog should be 49 events');
assert.equal(HOLMES_RAHE_CLASSIC_EVENTS[0].lcu, 100, 'Death of spouse should be 100 LCU');
assert.equal(HOLMES_RAHE_CLASSIC_EVENTS[42].lcu, 11, 'Minor law violation should be 11 LCU');

const makeEvent = (overrides: Partial<LifeStressEvent>): LifeStressEvent => ({
  id: 'ev_' + Math.random().toString(36).slice(2),
  churchId: 'church_1',
  personId: 'p1',
  personName: 'Jane Doe',
  eventId: 'hr_change_residence',
  eventLabel: 'Change in residence / moving homes',
  lcu: 20,
  category: 'transitions',
  occurredAt: '2026-10-01',
  loggedAt: nowMs,
  loggedByUserId: 'u1',
  loggedByName: 'Pastor Sam',
  source: 'staff',
  isConfidential: false,
  status: 'active',
  ...overrides,
});

// 2. Rolling 12-month window drops events older than 12 months
const oldEvent = makeEvent({ occurredAt: '2025-01-01', lcu: 100, eventId: 'hr_death_spouse', eventLabel: 'Death of a spouse' });
const recentEvent = makeEvent({ occurredAt: '2026-11-01', lcu: 45, eventId: 'hr_retirement', eventLabel: 'Retirement' });
const s1 = computePersonStressSummary('p1', 'Jane Doe', [oldEvent, recentEvent], DEFAULT_LIFE_STRESS_SETTINGS, nowMs);
assert.equal(s1.rollingLcu, 45, 'Event > 12 months ago should be excluded in 12-month rolling window');
assert.equal(s1.tier, 'low');
assert.equal(s1.needsPastoralCare, false);

// 3. Immediate Care Override (<150 LCU still flags Priority Care)
const acuteEvent = makeEvent({ occurredAt: '2026-11-20', lcu: 63, eventId: 'hr_death_close_family', eventLabel: 'Death of a close family member' });
const s2 = computePersonStressSummary('p1', 'Jane Doe', [acuteEvent], DEFAULT_LIFE_STRESS_SETTINGS, nowMs);
assert.equal(s2.rollingLcu, 63);
assert.equal(s2.tier, 'priority', 'Death of close family member should trigger priority care even < 150 LCU');
assert.equal(s2.needsPastoralCare, true);
assert.equal(s2.hasImmediateCareEvent, true);
assert.ok(s2.recommendedPlaybook.length > 0, 'Should include pastoral care playbook steps');

// 4. Moderate (150-299) and Urgent (300+) thresholds
const modEvents = [
  makeEvent({ lcu: 50, eventId: 'hr_marriage', eventLabel: 'Marriage' }),
  makeEvent({ lcu: 40, eventId: 'hr_pregnancy', eventLabel: 'Pregnancy' }),
  makeEvent({ lcu: 39, eventId: 'hr_new_family_member', eventLabel: 'Gain of a new family member' }),
  makeEvent({ lcu: 31, eventId: 'hr_major_mortgage', eventLabel: 'Major mortgage or large loan' }),
];
const s3 = computePersonStressSummary('p1', 'Jane Doe', modEvents, DEFAULT_LIFE_STRESS_SETTINGS, nowMs);
assert.equal(s3.rollingLcu, 160);
assert.equal(s3.tier, 'moderate');
assert.equal(s3.needsPastoralCare, true);

const urgentEvents = [
  ...modEvents,
  makeEvent({ lcu: 100, eventId: 'hr_death_spouse', eventLabel: 'Death of a spouse' }),
  makeEvent({ lcu: 53, eventId: 'hr_personal_injury_illness', eventLabel: 'Major personal injury or illness' }),
];
const s4 = computePersonStressSummary('p1', 'Jane Doe', urgentEvents, DEFAULT_LIFE_STRESS_SETTINGS, nowMs);
assert.equal(s4.rollingLcu, 313);
assert.equal(s4.tier, 'urgent');

// 5. Grief Echo Reminders (14, 30, 90, 365 days)
const echoes = generateGriefEchoReminders([acuteEvent], nowMs, 370);
assert.equal(echoes.length, 4, 'Death of close family member should generate 14, 30, 90, and 365-day echo reminders');

// 6. Heuristic detection from notes/prayers
const detected = heuristicDetectLifeEvents('Please pray for my dad who was hospitalized for cancer surgery after being laid off.');
const detectedIds = detected.map((d) => d.eventId);
assert.ok(detectedIds.includes('hr_family_member_health'), 'Should detect family member health');
assert.ok(detectedIds.includes('hr_fired_at_work'), 'Should detect job loss');

// 7. Congregational Weather Map aggregation
const cong = computeCongregationalStressSummary([...urgentEvents, makeEvent({ personId: 'p2', personName: 'John', lcu: 20 })], 200, DEFAULT_LIFE_STRESS_SETTINGS, nowMs);
assert.equal(cong.trackedPeopleCount, 2);
assert.equal(cong.flaggedPeopleCount, 1);
assert.equal(cong.tierCounts.urgent, 1);
assert.equal(cong.tierCounts.low, 1);

console.log('✅ All Holmes-Rahe Life Stress verification assertions passed!');
