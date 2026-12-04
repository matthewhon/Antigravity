import React, { useState, useMemo } from 'react';
import {
  HeartHandshake,
  CheckCircle2,
  ShieldCheck,
  PhoneCall,
  MessageSquare,
  Coffee,
  Heart,
  Loader2,
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  X,
} from 'lucide-react';
import {
  LIFE_STRESS_CATEGORIES,
  getAvailableHolmesRaheEvents,
  HOLMES_RAHE_EVENT_MAP,
  HOLMES_RAHE_RANK_MAP,
  HOLMES_RAHE_QUICK_SUBSET_IDS,
  DEFAULT_LIFE_STRESS_SETTINGS,
} from '../constants/holmesRaheScale';
import { lifeStressService } from '../services/lifeStressService';
import { LifeStressAssessment, LifeStressCategory, LifeStressTier } from '../types';

interface PublicLifeStressViewProps {
  churchId: string;
  isEmbedded?: boolean;
}

interface WizardStep {
  id: string;
  title: string;
  subtitle: string;
  categories?: LifeStressCategory[];
}

const WIZARD_STEPS: WizardStep[] = [
  {
    id: 'about',
    title: 'How Has Your Season Been?',
    subtitle:
      'Big life changes—both joyful and difficult—add up over time. This confidential 2-minute check-in helps our pastors pray for and care for you.',
  },
  {
    id: 'family_loss',
    title: 'Family, Relationships & Loss',
    subtitle:
      'Have you walked through any of these in the past 12 months? If none apply, simply tap Next.',
    categories: ['loss_grief', 'family_marriage'],
  },
  {
    id: 'health',
    title: 'Health & Wellbeing',
    subtitle:
      'Any personal, family health, caregiving, or emotional wellbeing changes in the past 12 months?',
    categories: ['health'],
  },
  {
    id: 'work_finance',
    title: 'Work, Finances & Crisis',
    subtitle:
      'Any career shifts, financial pressures, or unexpected crises in the past 12 months?',
    categories: ['work_finance', 'legal_crisis'],
  },
  {
    id: 'transitions_lifestyle',
    title: 'Transitions & Everyday Rhythms',
    subtitle:
      'Any moves, school/retirement transitions, or changes in daily or church rhythms?',
    categories: ['transitions', 'lifestyle_church'],
  },
  {
    id: 'care_submit',
    title: 'How Can We Pray & Care for You?',
    subtitle:
      'Review your check-in and let us know if you would like a pastor to reach out confidentially.',
  },
];

export const PublicLifeStressView: React.FC<PublicLifeStressViewProps> = ({
  churchId,
  isEmbedded = false,
}) => {
  const params = useMemo(
    () =>
      typeof window !== 'undefined'
        ? new URLSearchParams(window.location.search)
        : new URLSearchParams(),
    []
  );

  const [stepIndex, setStepIndex] = useState(0);
  const [name, setName] = useState(params.get('name') || '');
  const [email, setEmail] = useState(params.get('email') || '');
  const [phone, setPhone] = useState(params.get('phone') || '');
  const personId = params.get('personId') || null;

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [wantsPastoralCare, setWantsPastoralCare] = useState(false);
  const [preferredContactMethod, setPreferredContactMethod] = useState<
    'sms' | 'call' | 'visit' | 'prayer_only'
  >('sms');
  const [memberNote, setMemberNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [submittedAssessment, setSubmittedAssessment] =
    useState<LifeStressAssessment | null>(null);
  const [expandedToFull, setExpandedToFull] = useState(false);

  const fullCatalog = useMemo(() => getAvailableHolmesRaheEvents(true), []);

  const urlMode = (params.get('mode') || 'full').toLowerCase();
  const urlRanksRaw = params.get('ranks') || '';

  const isSubsetMode = !expandedToFull && (urlMode === 'quick' || urlMode === 'custom');

  const catalog = useMemo(() => {
    if (expandedToFull || urlMode === 'full') return fullCatalog;

    if (urlMode === 'custom' && urlRanksRaw.trim()) {
      const ids = new Set<string>();
      urlRanksRaw.split(',').forEach((tok) => {
        const rank = parseInt(tok.trim(), 10);
        const def = HOLMES_RAHE_RANK_MAP[rank];
        if (def) ids.add(def.id);
      });
      if (ids.size > 0) {
        return fullCatalog.filter((ev) => ids.has(ev.id));
      }
    }

    if (urlMode === 'quick') {
      const quickSet = new Set(HOLMES_RAHE_QUICK_SUBSET_IDS);
      return fullCatalog.filter((ev) => quickSet.has(ev.id));
    }

    return fullCatalog;
  }, [fullCatalog, expandedToFull, urlMode, urlRanksRaw]);

  // Only show checklist steps that actually have events in the active catalog
  const activeSteps = useMemo(() => {
    const catalogCategories = new Set(catalog.map((ev) => ev.category));
    return WIZARD_STEPS.filter((step) => {
      if (!step.categories) return true;
      return step.categories.some((c) => catalogCategories.has(c));
    });
  }, [catalog]);

  const safeStepIndex = Math.min(stepIndex, activeSteps.length - 1);
  const currentStep = activeSteps[safeStepIndex];
  const totalSteps = activeSteps.length;
  const progressPct = Math.round(((safeStepIndex + 1) / totalSteps) * 100);

  const totalLcu = useMemo(
    () =>
      selectedIds.reduce((sum, id) => {
        const def = HOLMES_RAHE_EVENT_MAP[id];
        return sum + (def ? def.lcu : 0);
      }, 0),
    [selectedIds]
  );

  const hasAcuteEvent = useMemo(
    () =>
      selectedIds.some((id) =>
        DEFAULT_LIFE_STRESS_SETTINGS.immediateCareEventIds.includes(id)
      ),
    [selectedIds]
  );

  const computedTier: LifeStressTier = useMemo(() => {
    if (totalLcu >= DEFAULT_LIFE_STRESS_SETTINGS.highThreshold) return 'urgent';
    if (hasAcuteEvent || wantsPastoralCare) return 'priority';
    if (totalLcu >= DEFAULT_LIFE_STRESS_SETTINGS.moderateThreshold) return 'moderate';
    return 'low';
  }, [totalLcu, hasAcuteEvent, wantsPastoralCare]);

  const toggleEvent = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const scrollToTop = () => {
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleNext = () => {
    setError('');
    if (safeStepIndex === 0 && !name.trim()) {
      setError('Please enter your name so our pastors know who we are praying for.');
      return;
    }
    if (safeStepIndex < totalSteps - 1) {
      setStepIndex(safeStepIndex + 1);
      scrollToTop();
    }
  };

  const handleBack = () => {
    setError('');
    if (safeStepIndex > 0) {
      setStepIndex(safeStepIndex - 1);
      scrollToTop();
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!name.trim()) {
      setError('Please enter your name so our pastors know who we are praying for.');
      setStepIndex(0);
      return;
    }

    setSubmitting(true);
    try {
      const now = Date.now();
      const assessment: LifeStressAssessment = {
        id: `lsa_${churchId}_${now}_${Math.random().toString(36).slice(2, 8)}`,
        churchId,
        personId,
        name: name.trim(),
        email: email.trim() || null,
        phone: phone.trim() || null,
        selectedEventIds: selectedIds,
        totalLcu,
        tier: computedTier,
        wantsPastoralCare,
        ...(wantsPastoralCare ? { preferredContactMethod } : {}),
        memberNote: memberNote.trim() || null,
        submittedAt: now,
        reviewedBy: null,
        reviewedAt: null,
        convertedToEvents: false,
      };
      await lifeStressService.submitPublicAssessment(assessment);
      setSubmittedAssessment(assessment);
      scrollToTop();
    } catch (err) {
      console.error('Error submitting life season check-in:', err);
      setError('We had trouble saving your check-in. Please try again in a moment.');
    } finally {
      setSubmitting(false);
    }
  };

  // ─── Submitted Confirmation View ──────────────────────────────────────────
  if (submittedAssessment) {
    const isHeavySeason =
      submittedAssessment.tier === 'urgent' ||
      submittedAssessment.tier === 'priority' ||
      submittedAssessment.tier === 'moderate';

    return (
      <div
        className={`min-h-screen bg-gradient-to-b from-slate-50 to-indigo-50/40 dark:from-slate-950 dark:to-slate-900 flex items-center justify-center p-4 ${
          isEmbedded ? 'py-6' : 'py-12'
        }`}
      >
        <div className="max-w-xl w-full bg-white dark:bg-slate-900 rounded-3xl shadow-xl border border-slate-200 dark:border-slate-800 p-7 space-y-6">
          <div className="text-center space-y-3">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
              <CheckCircle2 className="w-8 h-8" />
            </div>
            <h1 className="text-2xl font-black text-slate-900 dark:text-white">
              Thank You for Sharing, {submittedAssessment.name.split(' ')[0]}
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              {isHeavySeason
                ? 'You have been carrying a meaningful amount of life change this past year. You were never meant to walk through seasons like this alone.'
                : 'Thank you for checking in with your church family. Staying aware of our life seasons helps us stay rooted and supported.'}
            </p>
          </div>

          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700 space-y-2">
            <div className="flex items-center justify-between text-xs font-bold text-slate-500">
              <span>12-Month Life Change Reflection</span>
              <span className="text-indigo-600 dark:text-indigo-400 font-black">
                {submittedAssessment.selectedEventIds.length} life{' '}
                {submittedAssessment.selectedEventIds.length === 1 ? 'event' : 'events'} noted
              </span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              {submittedAssessment.wantsPastoralCare
                ? 'A member of our pastoral care team has been notified and will reach out to you confidentially soon.'
                : 'Your reflection is kept strictly confidential with our pastoral care team. If you ever want someone to pray with you or talk through what you’re carrying, our pastors are always here.'}
            </p>
          </div>

          <div className="p-4 rounded-2xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200/70 dark:border-indigo-900 text-xs text-indigo-900 dark:text-indigo-200 italic leading-relaxed text-center">
            “Cast all your anxiety on him because he cares for you.” — 1 Peter 5:7
          </div>

          {isHeavySeason && (
            <div className="p-3.5 rounded-xl bg-rose-50/80 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900 text-[11px] text-rose-800 dark:text-rose-200 leading-relaxed">
              <strong>Need immediate support?</strong> This check-in is a pastoral care tool, not a
              medical diagnosis. If you or someone you love is in acute crisis, please call or text{' '}
              <strong>988</strong> (Suicide &amp; Crisis Lifeline, available 24/7) or reach out to a
              licensed healthcare professional.
            </div>
          )}
        </div>
      </div>
    );
  }

  // ─── Multi-Step Wizard ────────────────────────────────────────────────────
  return (
    <div
      className={`min-h-screen bg-gradient-to-b from-slate-50 to-indigo-50/40 dark:from-slate-950 dark:to-slate-900 px-4 ${
        isEmbedded ? 'py-4' : 'py-8 sm:py-12'
      }`}
    >
      <form
        onSubmit={handleSubmit}
        className="max-w-2xl mx-auto bg-white dark:bg-slate-900 rounded-3xl shadow-xl border border-slate-200 dark:border-slate-800 overflow-hidden"
      >
        {/* Top Gradient Header + Step Progress */}
        <div className="bg-gradient-to-r from-indigo-600 via-violet-600 to-rose-600 p-6 sm:p-7 text-white space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/15 backdrop-blur-sm text-xs font-bold">
              <HeartHandshake className="w-4 h-4" />
              Confidential Life Season Check-In
            </div>
            <span className="text-xs font-bold text-white/90">
              Step {safeStepIndex + 1} of {totalSteps}
            </span>
          </div>

          <div className="space-y-1.5">
            <h1 className="text-xl sm:text-2xl font-black tracking-tight">
              {currentStep.title}
            </h1>
            <p className="text-xs sm:text-sm text-indigo-100 leading-relaxed">
              {currentStep.subtitle}
            </p>
          </div>

          {/* Progress Bar */}
          <div className="space-y-1.5 pt-1">
            <div className="h-2 rounded-full bg-white/20 overflow-hidden">
              <div
                className="h-full rounded-full bg-white transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-[11px] text-indigo-100/90 font-semibold">
              <span>{progressPct}% complete</span>
              <span>
                {selectedIds.length} life {selectedIds.length === 1 ? 'event' : 'events'} noted so far
              </span>
            </div>
          </div>
        </div>

        {/* Step Body */}
        <div className="p-6 sm:p-8 space-y-6">
          {/* STEP 0: Welcome & Contact Info */}
          {currentStep.id === 'about' && (
            <div className="space-y-4">
              <div>
                <label htmlFor="life-check-name" className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                  Your Name *
                </label>
                <input
                  id="life-check-name"
                  type="text"
                  autoComplete="name"
                  required
                  autoFocus
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Full name"
                  className="w-full px-3.5 py-2.5 text-base sm:text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label htmlFor="life-check-email" className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                    Email (optional)
                  </label>
                  <input
                    id="life-check-email"
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full px-3.5 py-2.5 text-base sm:text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="life-check-phone" className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                    Phone (optional)
                  </label>
                  <input
                    id="life-check-phone"
                    type="tel"
                    autoComplete="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="(555) 123-4567"
                    className="w-full px-3.5 py-2.5 text-base sm:text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-indigo-50/60 dark:bg-indigo-950/30 border border-indigo-100 dark:border-indigo-900/60 flex items-start gap-3">
                <ShieldCheck className="w-5 h-5 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  <strong>Private &amp; confidential:</strong> Your responses are shared only with our
                  pastoral care team. Over the next {totalSteps - 2} quick {totalSteps - 2 === 1 ? 'screen' : 'screens'}, just tap any life events you’ve
                  experienced in the <strong>past 12 months</strong>.
                </p>
              </div>
            </div>
          )}

          {/* STEPS 1–4: Category Event Checklists */}
          {currentStep.categories && (
            <div className="space-y-5">
              {currentStep.categories.map((catId) => {
                const catMeta = LIFE_STRESS_CATEGORIES.find((c) => c.id === catId);
                const items = catalog.filter((ev) => ev.category === catId);
                if (!catMeta || items.length === 0) return null;

                return (
                  <div key={catId} className="space-y-2.5">
                    <h2 className="text-xs font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                      <span>{catMeta.emoji}</span>
                      {catMeta.label}
                    </h2>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {items.map((ev) => {
                        const checked = selectedIds.includes(ev.id);
                        return (
                          <button
                            key={ev.id}
                            type="button"
                            aria-pressed={checked}
                            onClick={() => toggleEvent(ev.id)}
                            className={`text-left flex items-start gap-3 p-3.5 rounded-xl border text-xs cursor-pointer transition ${
                              checked
                                ? 'bg-indigo-50 dark:bg-indigo-950/50 border-indigo-500 text-indigo-950 dark:text-indigo-100 shadow-sm'
                                : 'bg-white dark:bg-slate-800/40 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-indigo-300'
                            }`}
                          >
                            <span
                              className={`mt-0.5 w-4 h-4 rounded flex items-center justify-center shrink-0 border transition ${
                                checked
                                  ? 'bg-indigo-600 border-indigo-600 text-white'
                                  : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900'
                              }`}
                            >
                              {checked && <Check className="w-3 h-3 stroke-[3]" />}
                            </span>
                            <span className="font-semibold leading-snug">{ev.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* STEP 5: Review, Care Opt-In & Submit */}
          {currentStep.id === 'care_submit' && (
            <div className="space-y-5">
              {/* Selected Events Summary */}
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-black text-slate-800 dark:text-white">
                    Events Noted ({selectedIds.length})
                  </span>
                  {selectedIds.length === 0 && (
                    <span className="text-[11px] text-slate-400">
                      Steady season — nothing checked
                    </span>
                  )}
                </div>
                {selectedIds.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {selectedIds.map((id) => {
                      const def = HOLMES_RAHE_EVENT_MAP[id];
                      if (!def) return null;
                      return (
                        <span
                          key={id}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
                        >
                          {def.label}
                          <button
                            type="button"
                            onClick={() => toggleEvent(id)}
                            className="text-slate-400 hover:text-rose-500 cursor-pointer"
                            aria-label={`Remove ${def.label}`}
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Pastoral Care Opt-In */}
              <div className="p-5 rounded-2xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800/60 space-y-4">
                <label className="flex items-start gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={wantsPastoralCare}
                    onChange={(e) => setWantsPastoralCare(e.target.checked)}
                    className="mt-1 w-4 h-4 rounded border-indigo-300 text-indigo-600 focus:ring-indigo-500"
                  />
                  <div>
                    <span className="text-sm font-black text-slate-900 dark:text-white block">
                      Yes, I would love a pastor to check in or pray with me
                    </span>
                    <span className="text-xs text-slate-600 dark:text-slate-300">
                      Strictly confidential — only shared with our pastoral care team.
                    </span>
                  </div>
                </label>

                {wantsPastoralCare && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                    {(
                      [
                        { id: 'sms', label: 'Text Message', icon: MessageSquare },
                        { id: 'call', label: 'Phone Call', icon: PhoneCall },
                        { id: 'visit', label: 'Coffee / Visit', icon: Coffee },
                        { id: 'prayer_only', label: 'Prayer Only', icon: Heart },
                      ] as const
                    ).map((opt) => {
                      const Icon = opt.icon;
                      const active = preferredContactMethod === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setPreferredContactMethod(opt.id)}
                          className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 border transition cursor-pointer ${
                            active
                              ? 'bg-indigo-600 text-white border-indigo-600'
                              : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5" />
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                )}

                <div>
                  <label htmlFor="life-check-note" className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Anything you’d like our pastors to know or pray for? (optional)
                  </label>
                  <textarea
                    id="life-check-note"
                    value={memberNote}
                    onChange={(e) => setMemberNote(e.target.value)}
                    maxLength={1500}
                    rows={3}
                    placeholder="Share as much or as little as you feel comfortable..."
                    className="w-full px-3 py-2 text-base sm:text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                  />
                </div>
              </div>
            </div>
          )}

          {error && (
            <div role="alert" className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-xs font-bold text-rose-700 dark:text-rose-300 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
              {error}
            </div>
          )}

          {/* Step Navigation Footer */}
          <div className="flex items-center justify-between gap-3 pt-4 border-t border-slate-100 dark:border-slate-800">
            {safeStepIndex > 0 ? (
              <button
                type="button"
                onClick={handleBack}
                className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 font-bold text-xs sm:text-sm flex items-center gap-1.5 transition cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                Back
              </button>
            ) : (
              <div className="text-[11px] text-slate-400 font-medium hidden sm:block">
                Based on the Holmes-Rahe Life Stress Scale
              </div>
            )}

            {isSubsetMode && safeStepIndex > 0 && (
              <button
                type="button"
                onClick={() => setExpandedToFull(true)}
                className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
              >
                Show full list ({fullCatalog.length})
              </button>
            )}

            {safeStepIndex < totalSteps - 1 ? (
              <button
                type="button"
                onClick={handleNext}
                className="ml-auto px-6 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-black text-xs sm:text-sm shadow-lg shadow-indigo-500/20 transition flex items-center gap-2 cursor-pointer"
              >
                {safeStepIndex === 0 ? 'Begin Check-In' : 'Next'}
                <ArrowRight className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="submit"
                disabled={submitting}
                className="ml-auto px-6 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-black text-xs sm:text-sm shadow-lg shadow-indigo-500/20 disabled:opacity-50 transition flex items-center gap-2 cursor-pointer"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Submitting...
                  </>
                ) : (
                  <>
                    Submit Check-In
                    <CheckCircle2 className="w-4 h-4" />
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      </form>
    </div>
  );
};
