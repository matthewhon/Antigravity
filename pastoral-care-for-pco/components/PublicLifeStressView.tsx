import React, { useState, useMemo, useEffect } from 'react';
import {
  HeartHandshake,
  CheckCircle2,
  Search,
  ShieldCheck,
  PhoneCall,
  MessageSquare,
  Coffee,
  Heart,
  Loader2,
  AlertCircle,
} from 'lucide-react';
import {
  LIFE_STRESS_CATEGORIES,
  getAvailableHolmesRaheEvents,
  HOLMES_RAHE_EVENT_MAP,
  DEFAULT_LIFE_STRESS_SETTINGS,
} from '../constants/holmesRaheScale';
import { lifeStressService } from '../services/lifeStressService';
import { LifeStressAssessment, LifeStressTier } from '../types';

interface PublicLifeStressViewProps {
  churchId: string;
  isEmbedded?: boolean;
}

export const PublicLifeStressView: React.FC<PublicLifeStressViewProps> = ({
  churchId,
  isEmbedded = false,
}) => {
  const params = useMemo(
    () => (typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams()),
    []
  );

  const [name, setName] = useState(params.get('name') || '');
  const [email, setEmail] = useState(params.get('email') || '');
  const [phone, setPhone] = useState(params.get('phone') || '');
  const personId = params.get('personId') || null;

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [wantsPastoralCare, setWantsPastoralCare] = useState(false);
  const [preferredContactMethod, setPreferredContactMethod] = useState<'sms' | 'call' | 'visit' | 'prayer_only'>('sms');
  const [memberNote, setMemberNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [submittedAssessment, setSubmittedAssessment] = useState<LifeStressAssessment | null>(null);

  const catalog = useMemo(() => getAvailableHolmesRaheEvents(true), []);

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

  // Gently suggest pastoral care opt-in when high stress or acute event is checked
  useEffect(() => {
    if ((totalLcu >= 150 || hasAcuteEvent) && !wantsPastoralCare) {
      // Leave the choice strictly in the member's hands; do not force-check
    }
  }, [totalLcu, hasAcuteEvent, wantsPastoralCare]);

  const toggleEvent = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!name.trim()) {
      setError('Please enter your name so our pastors know who we are praying for.');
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
        preferredContactMethod: wantsPastoralCare ? preferredContactMethod : undefined,
        memberNote: memberNote.trim() || null,
        submittedAt: now,
        reviewedBy: null,
        reviewedAt: null,
        convertedToEvents: false,
      };
      await lifeStressService.submitPublicAssessment(assessment);
      setSubmittedAssessment(assessment);
    } catch (err) {
      console.error('Error submitting life season check-in:', err);
      setError('We had trouble saving your check-in. Please try again in a moment.');
    } finally {
      setSubmitting(false);
    }
  };

  if (submittedAssessment) {
    const isHeavySeason =
      submittedAssessment.tier === 'urgent' ||
      submittedAssessment.tier === 'priority' ||
      submittedAssessment.tier === 'moderate';

    return (
      <div className={`min-h-screen bg-gradient-to-b from-slate-50 to-indigo-50/40 dark:from-slate-950 dark:to-slate-900 flex items-center justify-center p-4 ${isEmbedded ? 'py-6' : 'py-12'}`}>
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
                {submittedAssessment.selectedEventIds.length} life {submittedAssessment.selectedEventIds.length === 1 ? 'event' : 'events'} noted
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
              <strong>Need immediate support?</strong> This check-in is a pastoral care tool, not a medical diagnosis. If you or someone you love is in acute crisis, please call or text <strong>988</strong> (Suicide &amp; Crisis Lifeline, available 24/7) or reach out to a licensed healthcare professional.
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className={`min-h-screen bg-gradient-to-b from-slate-50 to-indigo-50/40 dark:from-slate-950 dark:to-slate-900 px-4 ${isEmbedded ? 'py-4' : 'py-10'}`}>
      <form
        onSubmit={handleSubmit}
        className="max-w-3xl mx-auto bg-white dark:bg-slate-900 rounded-3xl shadow-xl border border-slate-200 dark:border-slate-800 overflow-hidden"
      >
        {/* Header */}
        <div className="bg-gradient-to-r from-indigo-600 via-violet-600 to-rose-600 p-6 sm:p-8 text-white space-y-2">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/15 backdrop-blur-sm text-xs font-bold">
            <HeartHandshake className="w-4 h-4" />
            Confidential Life Season Check-In
          </div>
          <h1 className="text-2xl sm:text-3xl font-black tracking-tight">
            How Has Your Season Been?
          </h1>
          <p className="text-sm text-indigo-100 max-w-2xl leading-relaxed">
            Big life changes—both joyful and difficult—add up over time. Check any life events you have walked through in the <strong>past 12 months</strong> so our pastoral team can better pray for and support you.
          </p>
        </div>

        <div className="p-6 sm:p-8 space-y-6">
          {/* Contact Info */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                Your Name *
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Full name"
                className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:ring-2 focus:ring-indigo-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                Email (optional)
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:ring-2 focus:ring-indigo-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                Phone (optional)
              </label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="(555) 123-4567"
                className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:ring-2 focus:ring-indigo-500 focus:outline-none"
              />
            </div>
          </div>

          {/* Search filter */}
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter life events (e.g., marriage, illness, job, moving)..."
              className="w-full pl-10 pr-4 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:ring-2 focus:ring-indigo-500 focus:outline-none"
            />
          </div>

          {/* Categorized Checklist */}
          <div className="space-y-5">
            {LIFE_STRESS_CATEGORIES.map((cat) => {
              const q = searchQuery.trim().toLowerCase();
              const items = catalog.filter(
                (ev) =>
                  ev.category === cat.id &&
                  (!q || ev.label.toLowerCase().includes(q))
              );
              if (items.length === 0) return null;

              return (
                <div key={cat.id} className="space-y-2">
                  <h2 className="text-xs font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                    <span>{cat.emoji}</span>
                    {cat.label}
                  </h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {items.map((ev) => {
                      const checked = selectedIds.includes(ev.id);
                      return (
                        <label
                          key={ev.id}
                          className={`flex items-start gap-2.5 p-3 rounded-xl border text-xs cursor-pointer transition ${
                            checked
                              ? 'bg-indigo-50 dark:bg-indigo-950/50 border-indigo-400 dark:border-indigo-600 text-indigo-950 dark:text-indigo-100'
                              : 'bg-white dark:bg-slate-800/40 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-indigo-300'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleEvent(ev.id)}
                            className="mt-0.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                          />
                          <span className="font-semibold leading-snug">{ev.label}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              );
            })}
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
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                Anything you’d like our pastors to know or pray for? (optional)
              </label>
              <textarea
                value={memberNote}
                onChange={(e) => setMemberNote(e.target.value)}
                maxLength={1500}
                rows={3}
                placeholder="Share as much or as little as you feel comfortable..."
                className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:ring-2 focus:ring-indigo-500 focus:outline-none"
              />
            </div>
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-xs font-bold text-rose-700 dark:text-rose-300 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              {error}
            </div>
          )}

          {/* Footer / Submit */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-2 border-t border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
              <span>Private &amp; confidential • Based on the Holmes-Rahe Life Stress Scale</span>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="px-6 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-black text-sm shadow-lg shadow-indigo-500/20 disabled:opacity-50 transition flex items-center justify-center gap-2 cursor-pointer shrink-0"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Submitting...
                </>
              ) : (
                <>
                  Submit Check-In ({selectedIds.length} selected)
                </>
              )}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
