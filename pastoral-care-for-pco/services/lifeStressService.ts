import {
  collection,
  query,
  where,
  getDocs,
  doc,
  setDoc,
  deleteDoc,
  updateDoc,
  writeBatch,
  orderBy,
} from 'firebase/firestore';
import { db } from './firebase';
import {
  LifeStressEvent,
  LifeStressAssessment,
  LifeStressSettings,
  LifeStressTier,
  LifeStressCategory,
  PersonStressSummary,
  CongregationalStressSummary,
  GriefEchoReminder,
  PcoPerson,
} from '../types';
import {
  DEFAULT_LIFE_STRESS_SETTINGS,
  HOLMES_RAHE_EVENT_MAP,
  ALL_HOLMES_RAHE_EVENTS,
} from '../constants/holmesRaheScale';

const MS_PER_DAY = 86_400_000;

export function resolveLifeStressSettings(
  settings?: Partial<LifeStressSettings> | null
): LifeStressSettings {
  return {
    ...DEFAULT_LIFE_STRESS_SETTINGS,
    ...(settings || {}),
    immediateCareEventIds:
      settings?.immediateCareEventIds && settings.immediateCareEventIds.length > 0
        ? settings.immediateCareEventIds
        : DEFAULT_LIFE_STRESS_SETTINGS.immediateCareEventIds,
  };
}

/**
 * Computes effective LCU for an event given the window (default 12-month rolling)
 * and decay mode ('rolling' = 100% within window, 0 outside; 'gradual_decay' = 100% 0-6mo, 50% 6-12mo).
 */
export function computeEffectiveLcu(
  event: Pick<LifeStressEvent, 'lcu' | 'occurredAt' | 'status'>,
  settings: LifeStressSettings,
  nowMs: number = Date.now()
): { inWindow: boolean; effectiveLcu: number; daysAgo: number } {
  if (event.status === 'archived') {
    return { inWindow: false, effectiveLcu: 0, daysAgo: Infinity };
  }
  const parsed = Date.parse(event.occurredAt);
  if (Number.isNaN(parsed)) {
    return { inWindow: true, effectiveLcu: event.lcu, daysAgo: 0 };
  }
  const daysAgo = Math.max(0, Math.floor((nowMs - parsed) / MS_PER_DAY));
  const windowDays = Math.round((settings.windowMonths || 12) * 30.4375);

  if (daysAgo > windowDays) {
    return { inWindow: false, effectiveLcu: 0, daysAgo };
  }

  if (settings.decayMode === 'gradual_decay') {
    const halfWindow = windowDays / 2;
    const multiplier = daysAgo <= halfWindow ? 1 : 0.5;
    return { inWindow: true, effectiveLcu: Math.round(event.lcu * multiplier), daysAgo };
  }

  // Standard 12-month rolling window
  return { inWindow: true, effectiveLcu: event.lcu, daysAgo };
}

/**
 * Pure scoring engine for a single person's Holmes-Rahe pastoral care profile.
 */
export function computePersonStressSummary(
  personId: string,
  personName: string,
  events: LifeStressEvent[],
  rawSettings?: Partial<LifeStressSettings> | null,
  nowMs: number = Date.now()
): PersonStressSummary {
  const settings = resolveLifeStressSettings(rawSettings);
  const immediateSet = new Set(settings.immediateCareEventIds);

  const activeEvents: LifeStressEvent[] = [];
  let rollingLcu = 0;
  let hasImmediateCareEvent = false;
  let hasCareRequest = false;
  let latestEventDate: string | null = null;
  const immediateEventLabels: string[] = [];

  for (const ev of events) {
    if (ev.personId !== personId) continue;
    const { inWindow, effectiveLcu } = computeEffectiveLcu(ev, settings, nowMs);
    if (!inWindow) continue;

    activeEvents.push(ev);
    rollingLcu += effectiveLcu;

    if (!latestEventDate || ev.occurredAt > latestEventDate) {
      latestEventDate = ev.occurredAt;
    }

    if (ev.careRequested) {
      hasCareRequest = true;
    }

    if (immediateSet.has(ev.eventId) && ev.status === 'active') {
      hasImmediateCareEvent = true;
      immediateEventLabels.push(ev.eventLabel);
    }
  }

  // Sort active events newest first, then highest LCU
  activeEvents.sort((a, b) => {
    if (b.occurredAt !== a.occurredAt) return b.occurredAt.localeCompare(a.occurredAt);
    return b.lcu - a.lcu;
  });

  let tier: LifeStressTier = 'low';
  if (rollingLcu >= settings.highThreshold) {
    tier = 'urgent';
  } else if (hasImmediateCareEvent || hasCareRequest) {
    tier = 'priority';
  } else if (rollingLcu >= settings.moderateThreshold) {
    tier = 'moderate';
  }

  const needsPastoralCare = tier !== 'low';

  // Aggregate unique playbook actions from active events (prioritized by LCU)
  const playbookSet = new Set<string>();
  const byLcu = [...activeEvents].sort((a, b) => b.lcu - a.lcu);
  for (const ev of byLcu) {
    const def = HOLMES_RAHE_EVENT_MAP[ev.eventId];
    if (def?.carePlaybook) {
      for (const action of def.carePlaybook) {
        playbookSet.add(action);
        if (playbookSet.size >= 5) break;
      }
    }
    if (playbookSet.size >= 5) break;
  }

  return {
    personId,
    personName,
    rollingLcu,
    tier,
    needsPastoralCare,
    hasImmediateCareEvent,
    hasCareRequest,
    immediateEventLabels,
    activeEventCount: activeEvents.length,
    activeEvents,
    latestEventDate,
    recommendedPlaybook: Array.from(playbookSet),
  };
}

/**
 * Computes summaries for all people who have at least one active life stress event.
 */
export function computeAllPersonStressSummaries(
  events: LifeStressEvent[],
  rawSettings?: Partial<LifeStressSettings> | null,
  nowMs: number = Date.now()
): Record<string, PersonStressSummary> {
  const byPerson = new Map<string, { name: string; events: LifeStressEvent[] }>();
  for (const ev of events) {
    if (!ev.personId) continue;
    const existing = byPerson.get(ev.personId);
    if (existing) {
      existing.events.push(ev);
    } else {
      byPerson.set(ev.personId, { name: ev.personName, events: [ev] });
    }
  }

  const result: Record<string, PersonStressSummary> = {};
  for (const [personId, entry] of byPerson.entries()) {
    result[personId] = computePersonStressSummary(
      personId,
      entry.name,
      entry.events,
      rawSettings,
      nowMs
    );
  }
  return result;
}

/**
 * Generates anonymized congregational analytics for the Stress Weather Map widget.
 */
export function computeCongregationalStressSummary(
  events: LifeStressEvent[],
  totalCongregationCount: number,
  rawSettings?: Partial<LifeStressSettings> | null,
  nowMs: number = Date.now()
): CongregationalStressSummary {
  const summaries = Object.values(computeAllPersonStressSummaries(events, rawSettings, nowMs));
  const settings = resolveLifeStressSettings(rawSettings);

  const tierCounts: Record<LifeStressTier, number> = {
    urgent: 0,
    priority: 0,
    moderate: 0,
    low: 0,
  };

  const categoryCounts: Record<LifeStressCategory, number> = {
    loss_grief: 0,
    family_marriage: 0,
    health: 0,
    work_finance: 0,
    legal_crisis: 0,
    transitions: 0,
    lifestyle_church: 0,
  };

  const eventFrequency = new Map<string, { eventId: string; label: string; count: number; lcu: number }>();

  let totalActiveEvents = 0;
  let totalLcuAcrossTracked = 0;
  let trackedPeopleCount = 0;

  for (const s of summaries) {
    if (s.activeEventCount === 0) continue;
    trackedPeopleCount++;
    totalLcuAcrossTracked += s.rollingLcu;
    tierCounts[s.tier]++;

    for (const ev of s.activeEvents) {
      totalActiveEvents++;
      const def = HOLMES_RAHE_EVENT_MAP[ev.eventId];
      if (def) {
        categoryCounts[def.category] = (categoryCounts[def.category] || 0) + 1;
      }
      const prev = eventFrequency.get(ev.eventId);
      if (prev) {
        prev.count++;
      } else {
        eventFrequency.set(ev.eventId, {
          eventId: ev.eventId,
          label: ev.eventLabel,
          count: 1,
          lcu: ev.lcu,
        });
      }
    }
  }

  const topEvents = Array.from(eventFrequency.values())
    .sort((a, b) => b.count - a.count || b.lcu - a.lcu)
    .slice(0, 6);

  const flaggedPeopleCount = tierCounts.urgent + tierCounts.priority + tierCounts.moderate;

  return {
    totalCongregationCount,
    trackedPeopleCount,
    flaggedPeopleCount,
    totalActiveEvents,
    averageLcuOfTracked: trackedPeopleCount > 0 ? Math.round(totalLcuAcrossTracked / trackedPeopleCount) : 0,
    tierCounts,
    categoryCounts,
    topEvents,
    windowMonths: settings.windowMonths,
  };
}

/**
 * Generates Grief & Milestone "Echo" reminders (14d, 30d, 90d, 365d) for PastoralCalendar.
 */
export function generateGriefEchoReminders(
  events: LifeStressEvent[],
  nowMs: number = Date.now(),
  lookaheadDays: number = 90
): GriefEchoReminder[] {
  const reminders: GriefEchoReminder[] = [];
  const startCutoff = nowMs - 7 * MS_PER_DAY; // show up to 7 days overdue
  const endCutoff = nowMs + lookaheadDays * MS_PER_DAY;

  for (const ev of events) {
    if (ev.status === 'archived') continue;
    const def = HOLMES_RAHE_EVENT_MAP[ev.eventId];
    if (!def?.echoFollowUpDays?.length) continue;

    const baseMs = Date.parse(ev.occurredAt);
    if (Number.isNaN(baseMs)) continue;

    for (const offsetDays of def.echoFollowUpDays) {
      const targetMs = baseMs + offsetDays * MS_PER_DAY;
      if (targetMs < startCutoff || targetMs > endCutoff) continue;

      const d = new Date(targetMs);
      const dateStr = d.toISOString().split('T')[0];
      const milestoneLabel =
        offsetDays === 365
          ? '1-Year Anniversary Check-In'
          : `${offsetDays}-Day Care Echo`;

      reminders.push({
        id: `echo_${ev.id}_${offsetDays}`,
        sourceEventId: ev.id,
        personId: ev.personId,
        personName: ev.personName,
        eventLabel: ev.eventLabel,
        milestoneLabel,
        offsetDays,
        date: dateStr,
        lcu: ev.lcu,
        isOverdue: targetMs < nowMs - MS_PER_DAY,
      });
    }
  }

  return reminders.sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Finds other people in the same PCO Household for 1-click "Shared Burden" propagation.
 */
export function findHouseholdPeers(
  person: PcoPerson,
  allPeople: PcoPerson[]
): PcoPerson[] {
  if (!person.householdId) return [];
  return allPeople.filter(
    (p) => p.id !== person.id && p.householdId && p.householdId === person.householdId
  );
}

/**
 * Tier badge metadata helper for consistent UI styling.
 */
export function getStressTierMeta(tier: LifeStressTier): {
  label: string;
  shortLabel: string;
  badgeClass: string;
  borderClass: string;
  barColor: string;
  description: string;
} {
  switch (tier) {
    case 'urgent':
      return {
        label: 'Urgent Pastoral Care (300+ LCU)',
        shortLabel: 'Urgent Care',
        badgeClass: 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300',
        borderClass: 'border-rose-300 dark:border-rose-800',
        barColor: '#e11d48',
        description: 'High cumulative life change load — proactive pastoral care strongly recommended.',
      };
    case 'priority':
      return {
        label: 'Priority Pastoral Care',
        shortLabel: 'Priority Care',
        badgeClass: 'bg-orange-100 text-orange-800 dark:bg-orange-950/70 dark:text-orange-300',
        borderClass: 'border-orange-300 dark:border-orange-800',
        barColor: '#ea580c',
        description: 'Acute major life event or direct request for pastoral care.',
      };
    case 'moderate':
      return {
        label: 'Elevated Care Watch (150–299 LCU)',
        shortLabel: 'Elevated Watch',
        badgeClass: 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300',
        borderClass: 'border-amber-300 dark:border-amber-800',
        barColor: '#d97706',
        description: 'Moderate-to-high cumulative life transitions — warm check-in recommended.',
      };
    default:
      return {
        label: 'Steady Season (<150 LCU)',
        shortLabel: 'Steady',
        badgeClass: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300',
        borderClass: 'border-emerald-200 dark:border-emerald-800',
        barColor: '#10b981',
        description: 'Routine life-change load over the past 12 months.',
      };
  }
}

/**
 * Lightweight keyword heuristic fallback (used when offline or alongside Gemini AI)
 * to spot potential Holmes-Rahe events in a pastoral note or prayer request.
 */
export function heuristicDetectLifeEvents(text: string): Array<{ eventId: string; label: string; lcu: number; reason: string }> {
  if (!text || text.trim().length < 6) return [];
  const lower = text.toLowerCase();
  const patterns: Array<{ eventId: string; regex: RegExp; reason: string }> = [
    { eventId: 'hr_death_spouse', regex: /\b(husband|wife|spouse)\s+(passed|died|passing|funeral)\b|\blost\s+(my|his|her)\s+(husband|wife|spouse)\b/, reason: 'Mentions loss of a spouse' },
    { eventId: 'hr_death_close_family', regex: /\b(mom|mother|dad|father|brother|sister|son|daughter|parent|grandma|grandpa|grandmother|grandfather)\s+(passed|died|funeral)\b|\bfuneral\b|\bpassed away\b/, reason: 'Mentions loss of a family member' },
    { eventId: 'hr_divorce', regex: /\bdivorc(e|ed|ing)\b/, reason: 'Mentions divorce' },
    { eventId: 'hr_marital_separation', regex: /\b(separated|separation|moved out|splitting up)\b/, reason: 'Mentions marital separation' },
    { eventId: 'hr_personal_injury_illness', regex: /\b(surgery|hospital|hospitalized|cancer|chemo|diagnosis|car accident|broken|er visit|icu|stroke|heart attack)\b/, reason: 'Mentions major illness or injury' },
    { eventId: 'hr_family_member_health', regex: /\b(mom|mother|dad|father|husband|wife|child|son|daughter|parent).{0,30}\b(hospital(ized)?|surgery|cancer|sick|illness|icu|hospice)/, reason: 'Mentions family member health crisis' },
    { eventId: 'hr_fired_at_work', regex: /\b(laid off|layoff|fired|lost (my|his|her) job|terminated|let go from work)\b/, reason: 'Mentions job loss' },
    { eventId: 'hr_pregnancy', regex: /\b(pregnant|expecting a baby|due date)\b/, reason: 'Mentions pregnancy' },
    { eventId: 'hr_new_family_member', regex: /\b(new baby|newborn|gave birth|adopted|adoption)\b/, reason: 'Mentions new family member' },
    { eventId: 'hr_marriage', regex: /\b(getting married|wedding|got married)\b/, reason: 'Mentions marriage' },
    { eventId: 'hr_retirement', regex: /\b(retiring|retired|retirement)\b/, reason: 'Mentions retirement' },
    { eventId: 'hr_change_residence', regex: /\b(moving to|moved into|new house|new home|relocat(ing|ed))\b/, reason: 'Mentions moving homes' },
    { eventId: 'hr_financial_state', regex: /\b(financial (struggle|hardship|crisis)|can't pay|behind on bills|bankruptcy)\b/, reason: 'Mentions financial hardship' },
    { eventId: 'hr_foreclosure', regex: /\b(foreclos(ure|ed)|evict(ion|ed))\b/, reason: 'Mentions foreclosure or eviction' },
    { eventId: 'hr_jail_term', regex: /\b(jail|prison|arrested|incarcerat(ed|ion))\b/, reason: 'Mentions incarceration' },
    { eventId: 'ext_miscarriage_infertility', regex: /\b(miscarri(age|ed)|stillbirth|infertility)\b/, reason: 'Mentions miscarriage or infertility' },
    { eventId: 'ext_addiction_recovery_crisis', regex: /\b(rehab|addiction|relapse|sobriety|overdose)\b/, reason: 'Mentions addiction or recovery crisis' },
    { eventId: 'ext_caregiving_aging_parent', regex: /\b(caregiv(er|ing)|dementia|alzheimer|nursing home|memory care)\b/, reason: 'Mentions caregiving for aging parent' },
    { eventId: 'ext_mental_health_burnout', regex: /\b(severe anxiety|depress(ed|ion)|burnout|panic attack|suicidal|mental health)\b/, reason: 'Mentions mental health or burnout' },
  ];

  const found: Array<{ eventId: string; label: string; lcu: number; reason: string }> = [];
  const seen = new Set<string>();
  for (const p of patterns) {
    if (p.regex.test(lower) && !seen.has(p.eventId)) {
      const def = HOLMES_RAHE_EVENT_MAP[p.eventId];
      if (def) {
        seen.add(p.eventId);
        found.push({ eventId: def.id, label: def.label, lcu: def.lcu, reason: p.reason });
      }
    }
  }
  return found;
}

// ---------------------------------------------------------------------------
// Firestore Persistence
// ---------------------------------------------------------------------------

/** Firestore rejects any field with value `undefined`; strip them before writing. */
function stripUndefined<T extends Record<string, any>>(obj: T): T {
  const clean: Record<string, any> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) {
      clean[k] = v;
    }
  }
  return clean as T;
}

export const lifeStressService = {
  async getEventsForChurch(churchId: string): Promise<LifeStressEvent[]> {
    try {
      const q = query(
        collection(db, 'life_stress_events'),
        where('churchId', '==', churchId),
        orderBy('occurredAt', 'desc')
      );
      const snap = await getDocs(q);
      return snap.docs.map((d) => d.data() as LifeStressEvent);
    } catch {
      // Fallback without orderBy in case composite index is still building
      try {
        const qFallback = query(
          collection(db, 'life_stress_events'),
          where('churchId', '==', churchId)
        );
        const snap = await getDocs(qFallback);
        return snap.docs
          .map((d) => d.data() as LifeStressEvent)
          .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
      } catch (err) {
        console.error('Error fetching life_stress_events:', err);
        return [];
      }
    }
  },

  async getEventsForPerson(churchId: string, personId: string): Promise<LifeStressEvent[]> {
    try {
      const q = query(
        collection(db, 'life_stress_events'),
        where('churchId', '==', churchId),
        where('personId', '==', personId)
      );
      const snap = await getDocs(q);
      return snap.docs
        .map((d) => d.data() as LifeStressEvent)
        .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
    } catch (err) {
      console.error('Error fetching person life_stress_events:', err);
      return [];
    }
  },

  async saveEvent(event: LifeStressEvent): Promise<void> {
    await setDoc(doc(db, 'life_stress_events', event.id), stripUndefined(event), { merge: true });
  },

  async saveEventsBatch(events: LifeStressEvent[]): Promise<void> {
    if (events.length === 0) return;
    const batch = writeBatch(db);
    for (const ev of events) {
      batch.set(doc(db, 'life_stress_events', ev.id), stripUndefined(ev), { merge: true });
    }
    await batch.commit();
  },

  async updateEventStatus(
    eventId: string,
    status: 'active' | 'resolved' | 'archived'
  ): Promise<void> {
    await updateDoc(doc(db, 'life_stress_events', eventId), {
      status,
      updatedAt: Date.now(),
    });
  },

  async deleteEvent(eventId: string): Promise<void> {
    await deleteDoc(doc(db, 'life_stress_events', eventId));
  },

  async getAssessmentsForChurch(churchId: string): Promise<LifeStressAssessment[]> {
    try {
      const q = query(
        collection(db, 'life_stress_assessments'),
        where('churchId', '==', churchId)
      );
      const snap = await getDocs(q);
      return snap.docs
        .map((d) => d.data() as LifeStressAssessment)
        .sort((a, b) => b.submittedAt - a.submittedAt);
    } catch (err) {
      console.error('Error fetching life_stress_assessments:', err);
      return [];
    }
  },

  async submitPublicAssessment(assessment: LifeStressAssessment): Promise<void> {
    await setDoc(doc(db, 'life_stress_assessments', assessment.id), stripUndefined(assessment));
  },

  async markAssessmentReviewed(
    assessmentId: string,
    reviewerName: string,
    convertedToEvents = false
  ): Promise<void> {
    await updateDoc(doc(db, 'life_stress_assessments', assessmentId), {
      reviewedBy: reviewerName,
      reviewedAt: Date.now(),
      convertedToEvents,
    });
  },

  /**
   * Converts a member's self-assessment submission into individual LifeStressEvent records
   * linked to a matched PCO person profile so they flow into all pastoral care queues.
   */
  async importAssessmentToPerson(
    assessment: LifeStressAssessment,
    personId: string,
    personName: string,
    reviewerId: string,
    reviewerName: string
  ): Promise<LifeStressEvent[]> {
    const today = new Date(assessment.submittedAt).toISOString().split('T')[0];
    const now = Date.now();
    const events: LifeStressEvent[] = assessment.selectedEventIds
      .map((eventId) => {
        const def = HOLMES_RAHE_EVENT_MAP[eventId];
        if (!def) return null;
        return {
          id: `lse_${assessment.churchId}_${personId}_${eventId}_${now}`,
          churchId: assessment.churchId,
          personId,
          personName,
          eventId: def.id,
          eventLabel: def.label,
          lcu: def.lcu,
          category: def.category,
          occurredAt: today,
          loggedAt: now,
          loggedByUserId: reviewerId,
          loggedByName: reviewerName,
          source: 'self_assessment' as const,
          notes: assessment.memberNote || undefined,
          isConfidential: def.isSensitive,
          careRequested: assessment.wantsPastoralCare,
          preferredContactMethod: assessment.preferredContactMethod,
          assessmentId: assessment.id,
          status: 'active' as const,
        };
      })
      .filter(Boolean) as LifeStressEvent[];

    await this.saveEventsBatch(events);
    await this.markAssessmentReviewed(assessment.id, reviewerName, true);
    return events;
  },
};

export { ALL_HOLMES_RAHE_EVENTS, HOLMES_RAHE_EVENT_MAP };
