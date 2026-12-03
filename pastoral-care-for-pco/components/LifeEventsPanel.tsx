import React, { useState, useMemo } from 'react';
import {
  Activity,
  Plus,
  Search,
  Trash2,
  CheckCircle2,
  ShieldAlert,
  Users,
  Sparkles,
  Calendar,
  Lock,
  Send,
  ChevronDown,
  ChevronUp,
  HeartHandshake,
  X,
} from 'lucide-react';
import {
  PcoPerson,
  LifeStressEvent,
  LifeStressSettings,
  LifeStressCategory,
  PastoralNote,
  PrayerRequest,
  User,
} from '../types';
import {
  LIFE_STRESS_CATEGORIES,
  getAvailableHolmesRaheEvents,
  HOLMES_RAHE_EVENT_MAP,
} from '../constants/holmesRaheScale';
import {
  computePersonStressSummary,
  computeEffectiveLcu,
  findHouseholdPeers,
  getStressTierMeta,
  heuristicDetectLifeEvents,
  lifeStressService,
  resolveLifeStressSettings,
} from '../services/lifeStressService';

interface LifeEventsPanelProps {
  churchId: string;
  person: PcoPerson;
  allPeople: PcoPerson[];
  events: LifeStressEvent[];
  onEventsChange: (nextEvents: LifeStressEvent[]) => void;
  settings?: Partial<LifeStressSettings> | null;
  currentUser?: User | null;
  recentNotes?: PastoralNote[];
  recentPrayers?: PrayerRequest[];
  onSendCheckIn?: () => void;
}

export const LifeEventsPanel: React.FC<LifeEventsPanelProps> = ({
  churchId,
  person,
  allPeople,
  events,
  onEventsChange,
  settings: rawSettings,
  currentUser,
  recentNotes = [],
  recentPrayers = [],
  onSendCheckIn,
}) => {
  const settings = useMemo(() => resolveLifeStressSettings(rawSettings), [rawSettings]);
  const availableEvents = useMemo(
    () => getAvailableHolmesRaheEvents(settings.enableModernExtensions),
    [settings.enableModernExtensions]
  );

  const summary = useMemo(
    () => computePersonStressSummary(person.id, person.name, events, settings),
    [person.id, person.name, events, settings]
  );

  const tierMeta = getStressTierMeta(summary.tier);
  const householdPeers = useMemo(
    () => findHouseholdPeers(person, allPeople),
    [person, allPeople]
  );

  // Add-event composer state
  const [isAdding, setIsAdding] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<LifeStressCategory | 'all'>('all');
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [occurredAt, setOccurredAt] = useState(() => new Date().toISOString().split('T')[0]);
  const [notes, setNotes] = useState('');
  const [isConfidential, setIsConfidential] = useState(false);
  const [propagateIds, setPropagateIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [showHistorical, setShowHistorical] = useState(false);
  const [dismissedSuggestions, setDismissedSuggestions] = useState<string[]>([]);

  // Historical (>12 mo or archived) events
  const historicalEvents = useMemo(() => {
    const activeIds = new Set(summary.activeEvents.map((e) => e.id));
    return events.filter((e) => e.personId === person.id && !activeIds.has(e.id));
  }, [events, person.id, summary.activeEvents]);

  // Passive AI/heuristic suggestions from recent notes & prayers
  const suggestedEvents = useMemo(() => {
    const activeEventTypeIds = new Set(summary.activeEvents.map((e) => e.eventId));
    const combinedText = [
      ...recentNotes.slice(0, 10).map((n) => n.content),
      ...recentPrayers.slice(0, 10).map((p) => p.request),
    ].join('\n');

    return heuristicDetectLifeEvents(combinedText).filter(
      (s) => !activeEventTypeIds.has(s.eventId) && !dismissedSuggestions.includes(s.eventId)
    );
  }, [recentNotes, recentPrayers, summary.activeEvents, dismissedSuggestions]);

  const filteredCatalog = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return availableEvents.filter((ev) => {
      if (selectedCategory !== 'all' && ev.category !== selectedCategory) return false;
      if (q && !ev.label.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [availableEvents, selectedCategory, searchQuery]);

  const selectedDef = selectedEventId ? HOLMES_RAHE_EVENT_MAP[selectedEventId] : null;

  const handleSelectEvent = (eventId: string) => {
    setSelectedEventId(eventId);
    const def = HOLMES_RAHE_EVENT_MAP[eventId];
    if (def) {
      setIsConfidential(def.isSensitive);
      // Pre-select household peers only if propagatable and not sensitive
      setPropagateIds(
        def.householdPropagatable && !def.isSensitive
          ? householdPeers.map((p) => p.id)
          : []
      );
    }
  };

  const handleSaveEvent = async () => {
    if (!selectedDef || saving) return;
    setSaving(true);
    try {
      const now = Date.now();
      const baseEvent: LifeStressEvent = {
        id: `lse_${churchId}_${person.id}_${selectedDef.id}_${now}`,
        churchId,
        personId: person.id,
        personName: person.name,
        eventId: selectedDef.id,
        eventLabel: selectedDef.label,
        lcu: selectedDef.lcu,
        category: selectedDef.category,
        occurredAt,
        loggedAt: now,
        loggedByUserId: currentUser?.id || 'staff',
        loggedByName: currentUser?.name || 'Pastoral Staff',
        source: 'staff',
        ...(notes.trim() ? { notes: notes.trim() } : {}),
        isConfidential,
        status: 'active',
      };

      const batchToSave: LifeStressEvent[] = [baseEvent];

      if (selectedDef.householdPropagatable && propagateIds.length > 0) {
        for (const peerId of propagateIds) {
          const peer = householdPeers.find((p) => p.id === peerId);
          if (!peer) continue;
          batchToSave.push({
            ...baseEvent,
            id: `lse_${churchId}_${peer.id}_${selectedDef.id}_${now}`,
            personId: peer.id,
            personName: peer.name,
            propagatedFromPersonId: person.id,
          });
        }
      }

      await lifeStressService.saveEventsBatch(batchToSave);
      onEventsChange([baseEvent, ...events]);

      // Reset composer
      setSelectedEventId(null);
      setNotes('');
      setPropagateIds([]);
      setIsAdding(false);
    } catch (err) {
      console.error('Failed to save life stress event:', err);
    } finally {
      setSaving(false);
    }
  };

  const handleQuickAcceptSuggestion = async (eventId: string, reason: string) => {
    const def = HOLMES_RAHE_EVENT_MAP[eventId];
    if (!def) return;
    const now = Date.now();
    const ev: LifeStressEvent = {
      id: `lse_${churchId}_${person.id}_${def.id}_${now}`,
      churchId,
      personId: person.id,
      personName: person.name,
      eventId: def.id,
      eventLabel: def.label,
      lcu: def.lcu,
      category: def.category,
      occurredAt: new Date().toISOString().split('T')[0],
      loggedAt: now,
      loggedByUserId: currentUser?.id || 'staff',
      loggedByName: currentUser?.name || 'Pastoral Staff',
      source: 'ai_suggested',
      notes: `Detected from profile notes/prayer requests: ${reason}`,
      isConfidential: def.isSensitive,
      status: 'active',
    };
    await lifeStressService.saveEvent(ev);
    onEventsChange([ev, ...events]);
  };

  const handleToggleStatus = async (ev: LifeStressEvent) => {
    const nextStatus = ev.status === 'active' ? 'resolved' : 'active';
    await lifeStressService.updateEventStatus(ev.id, nextStatus);
    onEventsChange(events.map((item) => (item.id === ev.id ? { ...item, status: nextStatus } : item)));
  };

  const handleDelete = async (eventId: string) => {
    await lifeStressService.deleteEvent(eventId);
    onEventsChange(events.filter((item) => item.id !== eventId));
  };

  const progressPct = Math.min(100, Math.round((summary.rollingLcu / settings.highThreshold) * 100));

  return (
    <div className={`rounded-2xl border p-4 space-y-4 bg-white dark:bg-slate-900 ${tierMeta.borderClass}`}>
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
            <Activity className="w-4 h-4" />
          </div>
          <div>
            <h4 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
              Holmes-Rahe Life Stress
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${tierMeta.badgeClass}`}>
                {tierMeta.shortLabel}
              </span>
            </h4>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {settings.windowMonths}-month rolling Life Change Units (LCU)
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {onSendCheckIn && (
            <button
              type="button"
              onClick={onSendCheckIn}
              className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 transition flex items-center gap-1 cursor-pointer"
              title="Send member a compassionate Life Season Check-In link"
            >
              <Send className="w-3 h-3" />
              Check-In
            </button>
          )}
          <button
            type="button"
            onClick={() => setIsAdding((v) => !v)}
            className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-slate-900 dark:bg-indigo-600 text-white hover:opacity-90 transition flex items-center gap-1 cursor-pointer"
          >
            {isAdding ? <X className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
            {isAdding ? 'Close' : 'Log Event'}
          </button>
        </div>
      </div>

      {/* Score Bar & Threshold Markers */}
      <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 space-y-2">
        <div className="flex items-baseline justify-between">
          <div>
            <span className="text-2xl font-black text-slate-900 dark:text-white">
              {summary.rollingLcu}
            </span>
            <span className="text-xs font-bold text-slate-400 ml-1.5">LCU</span>
          </div>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            {summary.activeEventCount} {summary.activeEventCount === 1 ? 'event' : 'events'} in last {settings.windowMonths} mo
          </span>
        </div>

        <div className="relative h-2 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
          <div
            className="h-full rounded-full transition-all duration-500"
            style={{ width: `${progressPct}%`, backgroundColor: tierMeta.barColor }}
          />
          {/* Moderate threshold marker (150 / 300 = 50%) */}
          <div
            className="absolute top-0 bottom-0 w-0.5 bg-slate-400/70"
            style={{ left: `${Math.min(95, Math.round((settings.moderateThreshold / settings.highThreshold) * 100))}%` }}
            title={`Moderate Care Threshold (${settings.moderateThreshold} LCU)`}
          />
        </div>
        <div className="flex justify-between text-[10px] font-semibold text-slate-400">
          <span>0 (Steady)</span>
          <span>{settings.moderateThreshold} (Elevated)</span>
          <span>{settings.highThreshold}+ (Urgent Care)</span>
        </div>

        {summary.hasImmediateCareEvent && (
          <div className="flex items-start gap-1.5 pt-1 text-[11px] font-semibold text-rose-700 dark:text-rose-300">
            <ShieldAlert className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>
              Immediate Care Triggered: {summary.immediateEventLabels.join(', ')}
            </span>
          </div>
        )}
      </div>

      {/* Passive AI/Keyword Suggestions from Notes & Prayer Requests */}
      {suggestedEvents.length > 0 && !isAdding && (
        <div className="p-3 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200/70 dark:border-indigo-800/60 space-y-2">
          <div className="flex items-center gap-1.5 text-[11px] font-bold text-indigo-800 dark:text-indigo-300">
            <Sparkles className="w-3.5 h-3.5" />
            <span>Detected from recent notes & prayer requests</span>
          </div>
          <div className="space-y-1.5">
            {suggestedEvents.slice(0, 3).map((s) => (
              <div
                key={s.eventId}
                className="flex items-center justify-between gap-2 text-xs bg-white dark:bg-slate-900 px-2.5 py-1.5 rounded-lg border border-indigo-100 dark:border-indigo-900"
              >
                <div className="min-w-0">
                  <span className="font-bold text-slate-800 dark:text-slate-200">{s.label}</span>
                  <span className="ml-1.5 text-[10px] font-bold text-rose-600 dark:text-rose-400">
                    +{s.lcu} LCU
                  </span>
                  <p className="text-[10px] text-slate-500 truncate">{s.reason}</p>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleQuickAcceptSuggestion(s.eventId, s.reason)}
                    className="px-2 py-1 rounded-md text-[10px] font-bold bg-indigo-600 text-white hover:bg-indigo-700 cursor-pointer"
                  >
                    Log
                  </button>
                  <button
                    type="button"
                    onClick={() => setDismissedSuggestions((prev) => [...prev, s.eventId])}
                    className="p-1 rounded-md text-slate-400 hover:text-slate-600 cursor-pointer"
                    title="Dismiss suggestion"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Event Logger Composer */}
      {isAdding && (
        <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-3">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search 43+ Holmes-Rahe life events..."
              className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          {/* Category pills */}
          <div className="flex flex-wrap gap-1">
            <button
              type="button"
              onClick={() => setSelectedCategory('all')}
              className={`px-2 py-0.5 rounded-full text-[10px] font-bold cursor-pointer transition ${
                selectedCategory === 'all'
                  ? 'bg-slate-900 text-white dark:bg-indigo-600'
                  : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
              }`}
            >
              All ({availableEvents.length})
            </button>
            {LIFE_STRESS_CATEGORIES.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCategory(cat.id)}
                className={`px-2 py-0.5 rounded-full text-[10px] font-bold cursor-pointer transition ${
                  selectedCategory === cat.id
                    ? 'bg-slate-900 text-white dark:bg-indigo-600'
                    : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
                }`}
              >
                {cat.emoji} {cat.label}
              </button>
            ))}
          </div>

          {/* Event list */}
          <div className="max-h-44 overflow-y-auto space-y-1 pr-1">
            {filteredCatalog.map((ev) => {
              const isSelected = selectedEventId === ev.id;
              return (
                <button
                  key={ev.id}
                  type="button"
                  onClick={() => handleSelectEvent(ev.id)}
                  className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs flex items-center justify-between gap-2 transition cursor-pointer ${
                    isSelected
                      ? 'bg-indigo-600 text-white'
                      : 'bg-white dark:bg-slate-900 hover:bg-indigo-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200 border border-slate-100 dark:border-slate-800'
                  }`}
                >
                  <span className="truncate font-medium">
                    {ev.label}
                    {ev.isModernExtension && (
                      <span className={`ml-1.5 text-[9px] px-1 py-0.5 rounded ${isSelected ? 'bg-white/20 text-white' : 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300'}`}>
                        Ministry Ext
                      </span>
                    )}
                  </span>
                  <span className={`text-[10px] font-black shrink-0 ${isSelected ? 'text-white' : 'text-rose-600 dark:text-rose-400'}`}>
                    +{ev.lcu} LCU
                  </span>
                </button>
              );
            })}
          </div>

          {selectedDef && (
            <div className="pt-2 border-t border-slate-200 dark:border-slate-700 space-y-2.5">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 mb-1">
                    Event Date
                  </label>
                  <input
                    type="date"
                    value={occurredAt}
                    onChange={(e) => setOccurredAt(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                  />
                </div>
                <div className="flex items-end">
                  <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer pb-1.5">
                    <input
                      type="checkbox"
                      checked={isConfidential}
                      onChange={(e) => setIsConfidential(e.target.checked)}
                      className="rounded border-slate-300"
                    />
                    <Lock className="w-3 h-3 text-amber-600" />
                    <span className="font-semibold text-[11px]">Confidential</span>
                  </label>
                </div>
              </div>

              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={2}
                placeholder="Optional pastoral context or care notes..."
                className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
              />

              {/* Household Ripple Propagation */}
              {selectedDef.householdPropagatable && householdPeers.length > 0 && (
                <div className="p-2.5 rounded-lg bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 space-y-1.5">
                  <div className="flex items-center gap-1.5 text-[11px] font-bold text-amber-800 dark:text-amber-300">
                    <Users className="w-3.5 h-3.5" />
                    <span>Household Ripple: Also apply to family members?</span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {householdPeers.map((peer) => {
                      const checked = propagateIds.includes(peer.id);
                      return (
                        <label
                          key={peer.id}
                          className="flex items-center gap-1.5 text-[11px] font-medium text-slate-700 dark:text-slate-300 cursor-pointer bg-white dark:bg-slate-900 px-2 py-1 rounded-md border border-amber-200/60 dark:border-slate-700"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) =>
                              setPropagateIds((prev) =>
                                e.target.checked
                                  ? [...prev, peer.id]
                                  : prev.filter((id) => id !== peer.id)
                              )
                            }
                          />
                          {peer.name}
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedEventId(null);
                    setIsAdding(false);
                  }}
                  className="px-3 py-1.5 rounded-lg text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleSaveEvent}
                  className="px-3.5 py-1.5 rounded-lg text-xs font-bold bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
                >
                  {saving ? 'Saving...' : `Save (+${selectedDef.lcu} LCU)`}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Recommended Care Playbook */}
      {summary.recommendedPlaybook.length > 0 && (
        <div className="p-3 rounded-xl bg-emerald-50/60 dark:bg-emerald-950/20 border border-emerald-200/70 dark:border-emerald-900/50 space-y-1.5">
          <div className="flex items-center gap-1.5 text-[11px] font-bold text-emerald-800 dark:text-emerald-300">
            <HeartHandshake className="w-3.5 h-3.5" />
            <span>Suggested Pastoral Care Playbook</span>
          </div>
          <ul className="space-y-1 text-[11px] text-slate-700 dark:text-slate-300 list-disc list-inside">
            {summary.recommendedPlaybook.map((step, i) => (
              <li key={i}>{step}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Active Events Timeline */}
      {summary.activeEvents.length === 0 ? (
        <p className="text-xs text-slate-400 text-center py-2">
          No Holmes-Rahe life events logged in the past {settings.windowMonths} months.
        </p>
      ) : (
        <div className="space-y-2">
          {summary.activeEvents.map((ev) => {
            const { effectiveLcu } = computeEffectiveLcu(ev, settings);
            return (
              <div
                key={ev.id}
                className={`p-2.5 rounded-xl border flex items-start justify-between gap-2 ${
                  ev.status === 'resolved'
                    ? 'bg-slate-50/50 dark:bg-slate-800/20 border-slate-100 dark:border-slate-800 opacity-75'
                    : 'bg-white dark:bg-slate-800/40 border-slate-200/80 dark:border-slate-700/70'
                }`}
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-xs font-bold text-slate-900 dark:text-white">
                      {ev.eventLabel}
                    </span>
                    <span className="px-1.5 py-0.5 rounded text-[10px] font-black bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
                      +{effectiveLcu} LCU
                    </span>
                    {ev.isConfidential && (
                      <span title="Confidential">
                        <Lock className="w-3 h-3 text-amber-500" />
                      </span>
                    )}
                    {ev.careRequested && (
                      <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                        Care Requested
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 text-[10px] text-slate-500">
                    <span className="flex items-center gap-1">
                      <Calendar className="w-3 h-3" /> {ev.occurredAt}
                    </span>
                    <span>•</span>
                    <span className="capitalize">{ev.source.replace('_', ' ')}</span>
                  </div>
                  {ev.notes && (
                    <p className="text-[11px] text-slate-600 dark:text-slate-300 pt-0.5">
                      {ev.notes}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleToggleStatus(ev)}
                    className={`p-1 rounded-md transition cursor-pointer ${
                      ev.status === 'resolved'
                        ? 'text-emerald-600 bg-emerald-50 dark:bg-emerald-950/40'
                        : 'text-slate-400 hover:text-emerald-600'
                    }`}
                    title={ev.status === 'resolved' ? 'Mark Active' : 'Mark Cared For / Resolved'}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(ev.id)}
                    className="p-1 rounded-md text-slate-400 hover:text-rose-600 transition cursor-pointer"
                    title="Remove event"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Historical Events (>12 mo) */}
      {historicalEvents.length > 0 && (
        <div>
          <button
            type="button"
            onClick={() => setShowHistorical((v) => !v)}
            className="text-[11px] font-bold text-slate-500 hover:text-slate-700 dark:hover:text-slate-300 flex items-center gap-1 cursor-pointer"
          >
            {showHistorical ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            Older than {settings.windowMonths} months ({historicalEvents.length})
          </button>
          {showHistorical && (
            <div className="mt-2 space-y-1.5 opacity-70">
              {historicalEvents.map((ev) => (
                <div
                  key={ev.id}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800/30 text-[11px] flex items-center justify-between"
                >
                  <span className="text-slate-700 dark:text-slate-300">{ev.eventLabel}</span>
                  <span className="text-slate-400">{ev.occurredAt}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
