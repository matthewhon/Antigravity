import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Phone, MessageSquare, CheckCircle2, Users, UserPlus, Calendar,
  Search, Loader2, LogOut, Check, X, AlertTriangle, ExternalLink,
  Sparkles, RefreshCw, Ban, ChevronDown, ArrowRight, GitBranch
} from 'lucide-react';
import { GroupVisitorModal, type VisitorDraft } from './GroupVisitorModal';

interface LeaderInfo {
  id: string;
  name: string;
  phone: string;
  avatar?: string | null;
}

interface LedGroupSummary {
  id: string;
  name: string;
  groupTypeName: string;
  membersCount: number;
  campusName?: string | null;
}

interface RosterMember {
  personId: string;
  name: string;
  firstName: string;
  lastName: string;
  phone: string;
  email: string;
  avatar?: string | null;
  role: 'leader' | 'member';
}

interface GroupEventItem {
  id: string;
  name: string;
  startsAt: string;
  endsAt?: string | null;
  canceled: boolean;
  attendanceSubmitted: boolean;
  attendanceCount: number;
  visitorsCount: number;
}

interface AttendanceSettings {
  defaultVisitorWorkflowId?: string | null;
  defaultVisitorWorkflowName?: string | null;
  defaultAddVisitorToGroup?: boolean;
}

interface SyncSummary {
  overallStatus: 'synced' | 'partial' | 'fallback_only' | 'failed';
  attendanceWriteMode: 'pco_direct' | 'read_only_fallback' | 'skipped_canceled';
  attendanceSyncedCount: number;
  attendanceFailedCount: number;
  attendanceMessage: string;
  pcoEventUrl: string;
  visitors: {
    name: string;
    personId?: string;
    personAction: 'matched' | 'created' | 'failed';
    addedToGroup: boolean;
    enrolledInWorkflow: boolean;
    noteAdded: boolean;
    warnings: string[];
    error?: string;
  }[];
  syncedAt: number;
}

interface PublicGroupAttendanceViewProps {
  churchId: string;
  initialGroupId?: string;
}

const normalizeDigits = (raw: string) => raw.replace(/\D/g, '');

const formatPhone = (raw?: string | null): string => {
  if (!raw) return '';
  const d = raw.replace(/\D/g, '');
  if (d.length === 10) return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
  if (d.length === 11 && d[0] === '1') return `(${d.slice(1, 4)}) ${d.slice(4, 7)}-${d.slice(7)}`;
  return raw;
};

const formatEventDate = (iso?: string): string => {
  if (!iso) return 'Scheduled Event';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: dt.getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined
  });
};

const formatEventTime = (iso?: string): string => {
  if (!iso) return '';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
};

const getInitials = (name: string): string => {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
};

const AVATAR_PALETTES = [
  'bg-indigo-100 text-indigo-700',
  'bg-emerald-100 text-emerald-700',
  'bg-amber-100 text-amber-700',
  'bg-sky-100 text-sky-700',
  'bg-violet-100 text-violet-700',
  'bg-rose-100 text-rose-700'
];

const avatarColorFor = (id: string) => {
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) | 0;
  return AVATAR_PALETTES[Math.abs(hash) % AVATAR_PALETTES.length];
};

const pickDefaultEventId = (events: GroupEventItem[]): string => {
  if (events.length === 0) return '';
  const now = Date.now();
  // Prefer the closest event within the last 7 days or today (up to 12 hours ahead)
  const recentOrToday = events
    .filter(e => {
      const t = new Date(e.startsAt).getTime();
      return !Number.isNaN(t) && t <= now + 12 * 60 * 60 * 1000;
    })
    .sort((a, b) => new Date(b.startsAt).getTime() - new Date(a.startsAt).getTime());

  if (recentOrToday.length > 0) return recentOrToday[0].id;
  // Otherwise closest upcoming
  const upcoming = [...events].sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime());
  return upcoming[0].id;
};

export const PublicGroupAttendanceView: React.FC<PublicGroupAttendanceViewProps> = ({
  churchId,
  initialGroupId
}) => {
  const storageKey = `pco_group_attendance_token_${churchId}`;

  // Public branding
  const [churchName, setChurchName] = useState<string>('');
  const [initialGroupName, setInitialGroupName] = useState<string | null>(null);

  // Auth / Session state
  const [sessionToken, setSessionToken] = useState<string | null>(() => {
    try { return localStorage.getItem(storageKey); } catch { return null; }
  });
  const [isRestoringSession, setIsRestoringSession] = useState<boolean>(Boolean(sessionToken));
  const [phoneInput, setPhoneInput] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const phoneInputRef = useRef<HTMLInputElement>(null);

  // Leader & Groups state
  const [leader, setLeader] = useState<LeaderInfo | null>(null);
  const [groups, setGroups] = useState<LedGroupSummary[]>([]);
  const [selectedGroupId, setSelectedGroupId] = useState<string>(initialGroupId || '');
  const [settings, setSettings] = useState<AttendanceSettings>({});
  const [workflows, setWorkflows] = useState<{ id: string; name: string }[]>([]);

  // Roster & Events state
  const [isLoadingRoster, setIsLoadingRoster] = useState(false);
  const [rosterError, setRosterError] = useState<string | null>(null);
  const [members, setMembers] = useState<RosterMember[]>([]);
  const [events, setEvents] = useState<GroupEventItem[]>([]);
  const [selectedEventId, setSelectedEventId] = useState<string>('');
  const [isLoadingEventAtt, setIsLoadingEventAtt] = useState(false);

  // Active Event Attendance state
  const [presentIds, setPresentIds] = useState<Set<string>>(new Set());
  const [visitors, setVisitors] = useState<VisitorDraft[]>([]);
  const [eventCanceled, setEventCanceled] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'present' | 'absent'>('all');
  const [isVisitorModalOpen, setIsVisitorModalOpen] = useState(false);

  // Submission & Confirmation state
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submittedResult, setSubmittedResult] = useState<{
    presentMembersCount: number;
    visitorsCount: number;
    presentCount: number;
    syncSummary: SyncSummary;
  } | null>(null);

  // Load minimal public info for the phone lookup header
  useEffect(() => {
    const qs = initialGroupId ? `?groupId=${encodeURIComponent(initialGroupId)}` : '';
    fetch(`/api/public/group-attendance/${encodeURIComponent(churchId)}/info${qs}`)
      .then(r => (r.ok ? r.json() : null))
      .then(data => {
        if (data?.churchName) setChurchName(data.churchName);
        if (data?.groupName) setInitialGroupName(data.groupName);
      })
      .catch(() => {});
  }, [churchId, initialGroupId]);

  // Restore saved session if present
  useEffect(() => {
    if (!sessionToken) {
      setIsRestoringSession(false);
      setTimeout(() => phoneInputRef.current?.focus(), 80);
      return;
    }

    let cancelled = false;
    setIsRestoringSession(true);
    fetch(`/api/public/group-attendance/${encodeURIComponent(churchId)}/session`, {
      headers: { Authorization: `Bearer ${sessionToken}` }
    })
      .then(async res => {
        if (!res.ok) throw new Error('expired');
        return res.json();
      })
      .then(data => {
        if (cancelled) return;
        setChurchName(data.churchName || churchName);
        setLeader(data.leader);
        setGroups(data.groups || []);
        setSettings(data.settings || {});
        setWorkflows(data.workflows || []);
        const validInitial = initialGroupId && (data.groups || []).some((g: LedGroupSummary) => g.id === initialGroupId);
        setSelectedGroupId(validInitial ? initialGroupId : (data.groups?.[0]?.id || ''));
      })
      .catch(() => {
        if (cancelled) return;
        try { localStorage.removeItem(storageKey); } catch {}
        setSessionToken(null);
        setLeader(null);
      })
      .finally(() => {
        if (!cancelled) setIsRestoringSession(false);
      });

    return () => { cancelled = true; };
  }, [churchId, sessionToken]);

  // Load roster & events when selectedGroupId changes
  useEffect(() => {
    if (!sessionToken || !selectedGroupId) return;

    let cancelled = false;
    setIsLoadingRoster(true);
    setRosterError(null);
    setSubmittedResult(null);

    fetch(
      `/api/public/group-attendance/${encodeURIComponent(churchId)}/groups/${encodeURIComponent(selectedGroupId)}/roster`,
      { headers: { Authorization: `Bearer ${sessionToken}` } }
    )
      .then(async res => {
        const body = await res.json();
        if (!res.ok) throw new Error(body.error || 'Failed to load group roster');
        return body;
      })
      .then(data => {
        if (cancelled) return;
        setMembers(data.members || []);
        const evs: GroupEventItem[] = data.events || [];
        setEvents(evs);
        setSelectedEventId(pickDefaultEventId(evs));
      })
      .catch(err => {
        if (!cancelled) setRosterError(err.message || 'Could not load group');
      })
      .finally(() => {
        if (!cancelled) setIsLoadingRoster(false);
      });

    return () => { cancelled = true; };
  }, [churchId, sessionToken, selectedGroupId]);

  // Load existing attendance when selectedEventId changes
  useEffect(() => {
    if (!sessionToken || !selectedGroupId || !selectedEventId) return;

    let cancelled = false;
    setIsLoadingEventAtt(true);
    setSubmitError(null);
    setSubmittedResult(null);

    fetch(
      `/api/public/group-attendance/${encodeURIComponent(churchId)}/groups/${encodeURIComponent(selectedGroupId)}/events/${encodeURIComponent(selectedEventId)}/attendance`,
      { headers: { Authorization: `Bearer ${sessionToken}` } }
    )
      .then(r => (r.ok ? r.json() : null))
      .then(data => {
        if (cancelled || !data) return;
        setPresentIds(new Set((data.presentPersonIds || []).map(String)));
        setEventCanceled(Boolean(data.canceled));
        const loadedVisitors: VisitorDraft[] = (data.visitors || []).map((v: any, idx: number) => ({
          tempId: v.tempId || `loaded_vis_${idx}_${Date.now()}`,
          existingPersonId: v.existingPersonId || null,
          firstName: v.firstName || '',
          lastName: v.lastName || '',
          phone: v.phone || '',
          email: v.email || '',
          street: v.street || '',
          city: v.city || '',
          state: v.state || '',
          zip: v.zip || '',
          notes: v.notes || '',
          avatar: v.avatar || null,
          addToGroup: Boolean(v.addToGroup),
          enrollInWorkflowId: v.enrollInWorkflowId || null,
          enrollInWorkflowName: workflows.find(w => w.id === v.enrollInWorkflowId)?.name || null
        }));
        setVisitors(loadedVisitors);
      })
      .catch(() => {
        if (!cancelled) {
          setPresentIds(new Set());
          setVisitors([]);
          setEventCanceled(false);
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoadingEventAtt(false);
      });

    return () => { cancelled = true; };
  }, [churchId, sessionToken, selectedGroupId, selectedEventId]);

  const selectedGroup = useMemo(
    () => groups.find(g => g.id === selectedGroupId) || null,
    [groups, selectedGroupId]
  );

  const selectedEvent = useMemo(
    () => events.find(e => e.id === selectedEventId) || null,
    [events, selectedEventId]
  );

  const memberIdSet = useMemo(() => new Set(members.map(m => m.personId)), [members]);
  const visitorPersonIdSet = useMemo(
    () => new Set(visitors.map(v => v.existingPersonId).filter(Boolean) as string[]),
    [visitors]
  );

  const filteredMembers = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const qDigits = normalizeDigits(searchTerm);
    return members.filter(m => {
      const isPresent = presentIds.has(m.personId);
      if (filterMode === 'present' && !isPresent) return false;
      if (filterMode === 'absent' && isPresent) return false;
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        (qDigits.length >= 3 && normalizeDigits(m.phone).includes(qDigits))
      );
    });
  }, [members, presentIds, filterMode, searchTerm]);

  const presentMemberCount = useMemo(
    () => members.filter(m => presentIds.has(m.personId)).length,
    [members, presentIds]
  );
  const absentMemberCount = members.length - presentMemberCount;
  const totalPresentCount = eventCanceled ? 0 : presentMemberCount + visitors.length;

  const handlePhoneLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    const digits = normalizeDigits(phoneInput);
    if (digits.length < 10) {
      setAuthError('Please enter a valid 10-digit cell phone number.');
      return;
    }

    setAuthLoading(true);
    setAuthError(null);
    try {
      const res = await fetch(`/api/public/group-attendance/${encodeURIComponent(churchId)}/auth/lookup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: digits, groupId: initialGroupId || undefined })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not verify leader phone number');

      try { localStorage.setItem(storageKey, data.token); } catch {}
      setSessionToken(data.token);
      setChurchName(data.churchName || churchName);
      setLeader(data.leader);
      setGroups(data.groups || []);
      setSettings(data.settings || {});
      setWorkflows(data.workflows || []);
      const validInitial = initialGroupId && (data.groups || []).some((g: LedGroupSummary) => g.id === initialGroupId);
      setSelectedGroupId(validInitial ? initialGroupId : (data.groups?.[0]?.id || ''));
    } catch (err: any) {
      setAuthError(err.message || 'Lookup failed');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignOut = () => {
    try { localStorage.removeItem(storageKey); } catch {}
    setSessionToken(null);
    setLeader(null);
    setGroups([]);
    setMembers([]);
    setEvents([]);
    setSubmittedResult(null);
    setPhoneInput('');
  };

  const toggleMember = (personId: string) => {
    if (eventCanceled) setEventCanceled(false);
    setPresentIds(prev => {
      const next = new Set(prev);
      if (next.has(personId)) next.delete(personId);
      else next.add(personId);
      return next;
    });
  };

  const handleMarkAllToggle = () => {
    if (eventCanceled) setEventCanceled(false);
    if (presentMemberCount === members.length) {
      setPresentIds(new Set());
    } else {
      setPresentIds(new Set(members.map(m => m.personId)));
    }
  };

  const handleAddVisitor = (visitor: VisitorDraft) => {
    if (eventCanceled) setEventCanceled(false);
    setVisitors(prev => [...prev, visitor]);
  };

  const handleRemoveVisitor = (tempId: string) => {
    setVisitors(prev => prev.filter(v => v.tempId !== tempId));
  };

  const handleSubmitAttendance = async () => {
    if (!sessionToken || !selectedGroupId || !selectedEventId) return;
    setIsSubmitting(true);
    setSubmitError(null);

    try {
      const res = await fetch(
        `/api/public/group-attendance/${encodeURIComponent(churchId)}/groups/${encodeURIComponent(selectedGroupId)}/events/${encodeURIComponent(selectedEventId)}/submit`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${sessionToken}`
          },
          body: JSON.stringify({
            groupName: selectedGroup?.name || 'Group',
            eventDate: selectedEvent?.startsAt || new Date().toISOString(),
            canceled: eventCanceled,
            attendees: members.map(m => ({
              personId: m.personId,
              attended: eventCanceled ? false : presentIds.has(m.personId),
              role: m.role
            })),
            visitors: eventCanceled ? [] : visitors.map(v => ({
              tempId: v.tempId,
              existingPersonId: v.existingPersonId || null,
              firstName: v.firstName,
              lastName: v.lastName,
              phone: v.phone,
              email: v.email,
              street: v.street,
              city: v.city,
              state: v.state,
              zip: v.zip,
              notes: v.notes,
              addToGroup: v.addToGroup,
              enrollInWorkflowId: v.enrollInWorkflowId || null
            }))
          })
        }
      );

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Submission failed');

      setSubmittedResult({
        presentMembersCount: data.presentMembersCount,
        visitorsCount: data.visitorsCount,
        presentCount: data.presentCount,
        syncSummary: data.syncSummary
      });

      // Update event pill in dropdown to show submitted
      setEvents(prev =>
        prev.map(ev =>
          ev.id === selectedEventId
            ? {
                ...ev,
                canceled: eventCanceled,
                attendanceSubmitted: true,
                attendanceCount: data.presentCount,
                visitorsCount: data.visitorsCount
              }
            : ev
        )
      );
    } catch (err: any) {
      setSubmitError(err.message || 'Could not submit attendance. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // ─── Shell Layout ────────────────────────────────────────────────────────────
  return (
    <div className="min-h-dvh bg-gradient-to-br from-slate-50 via-white to-indigo-50/40 font-sans text-slate-900 flex flex-col touch-manipulation">
      {/* Top Bar */}
      <header className="bg-white/95 backdrop-blur-md border-b border-slate-100 sticky top-0 z-30 pt-[env(safe-area-inset-top)]">
        <div className="max-w-xl mx-auto px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-indigo-600 flex items-center justify-center shadow-md shadow-indigo-200 shrink-0">
              <Users size={19} className="text-white" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-black text-slate-900 leading-tight truncate">
                Group Attendance
              </p>
              <p className="text-[11px] font-bold text-indigo-600 truncate">
                {churchName || 'Planning Center Groups'}
              </p>
            </div>
          </div>

          {leader && (
            <div className="flex items-center gap-2 shrink-0">
              <span className="hidden sm:inline text-xs font-semibold text-slate-500">
                {leader.name}
              </span>
              <button
                type="button"
                onClick={handleSignOut}
                className="flex items-center gap-1 text-xs font-bold uppercase tracking-wide text-slate-500 hover:text-rose-600 min-h-[44px] px-3 rounded-xl hover:bg-rose-50 active:bg-rose-100 transition-colors"
              >
                <LogOut size={14} /> Exit
              </button>
            </div>
          )}
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-xl mx-auto px-3.5 sm:px-4 py-5 pb-36">
        {isRestoringSession ? (
          <div className="py-24 flex flex-col items-center justify-center text-slate-400 gap-3">
            <Loader2 size={28} className="animate-spin text-indigo-600" />
            <p className="text-xs font-bold uppercase tracking-wider">Loading your groups...</p>
          </div>
        ) : !leader || !sessionToken ? (
          /* ─── Step 1: Leader Phone Lookup ─────────────────────────────────── */
          <div className="mt-4 bg-white rounded-3xl shadow-xl shadow-slate-200/60 border border-slate-100 p-7 sm:p-8 text-center">
            <div className="w-16 h-16 rounded-2xl bg-indigo-600 flex items-center justify-center mx-auto mb-5 shadow-lg shadow-indigo-200">
              <Phone size={28} className="text-white" />
            </div>
            <h1 className="text-2xl font-black text-slate-900 mb-2">
              Group Leader Check-In
            </h1>
            <p className="text-sm text-slate-500 mb-6 leading-relaxed">
              {initialGroupName ? (
                <>
                  Take attendance for <span className="font-bold text-slate-800">{initialGroupName}</span>.
                  Enter your cell phone number to open your group roster.
                </>
              ) : (
                <>
                  Enter your cell phone number to view your group roster, mark attendance, and add visitors.
                </>
              )}
            </p>

            {authError && (
              <div className="mb-5 p-3.5 bg-rose-50 border border-rose-200 text-rose-700 text-xs rounded-2xl font-semibold text-left flex items-start gap-2">
                <AlertTriangle size={16} className="shrink-0 mt-0.5" />
                <span>{authError}</span>
              </div>
            )}

            <form onSubmit={handlePhoneLookup} className="space-y-4">
              <div className="text-left">
                <label
                  htmlFor="leader-phone-input"
                  className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block mb-1.5"
                >
                  Your Cell Phone Number
                </label>
                <input
                  id="leader-phone-input"
                  ref={phoneInputRef}
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  value={phoneInput}
                  onChange={(e) => setPhoneInput(e.target.value)}
                  placeholder="(555) 123-4567"
                  className="w-full px-4 py-3.5 bg-slate-50 border border-slate-200 rounded-2xl text-center text-lg font-bold tracking-wide text-slate-900 placeholder:text-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:bg-white transition-all"
                />
              </div>

              <button
                type="submit"
                disabled={authLoading || normalizeDigits(phoneInput).length < 10}
                className="w-full py-3.5 px-6 rounded-2xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold text-sm shadow-lg shadow-indigo-200 flex items-center justify-center gap-2 transition-all active:scale-[0.99]"
              >
                {authLoading ? (
                  <>
                    <Loader2 size={18} className="animate-spin" /> Looking up your groups...
                  </>
                ) : (
                  <>
                    Open My Group Roster <ArrowRight size={17} />
                  </>
                )}
              </button>
            </form>
          </div>
        ) : submittedResult ? (
          /* ─── Step 3: Confirmation & Planning Center Sync Summary ─────────── */
          <div className="bg-white rounded-3xl shadow-xl border border-slate-100 p-6 sm:p-8 space-y-6">
            <div className="text-center">
              <div className="w-16 h-16 rounded-2xl bg-emerald-500 flex items-center justify-center mx-auto mb-4 shadow-lg shadow-emerald-200">
                <CheckCircle2 size={32} className="text-white" />
              </div>
              <h2 className="text-2xl font-black text-slate-900">
                {eventCanceled ? 'Meeting Marked Canceled' : 'Attendance Submitted!'}
              </h2>
              <p className="text-sm text-slate-500 mt-1">
                <span className="font-bold text-slate-700">{selectedGroup?.name}</span> · {formatEventDate(selectedEvent?.startsAt)}
              </p>
            </div>

            {!eventCanceled && (
              <div className="grid grid-cols-3 gap-2.5">
                <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-100 text-center">
                  <p className="text-2xl font-black text-emerald-700">{submittedResult.presentMembersCount}</p>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-600">Members</p>
                </div>
                <div className="p-3.5 rounded-2xl bg-indigo-50 border border-indigo-100 text-center">
                  <p className="text-2xl font-black text-indigo-700">{submittedResult.visitorsCount}</p>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-indigo-600">Visitors</p>
                </div>
                <div className="p-3.5 rounded-2xl bg-slate-900 text-center">
                  <p className="text-2xl font-black text-white">{submittedResult.presentCount}</p>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-300">Total</p>
                </div>
              </div>
            )}

            {/* Planning Center Sync Details */}
            <div className="space-y-3">
              <p className="text-[11px] font-black uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                <Sparkles size={13} className="text-indigo-500" /> Planning Center Sync Status
              </p>

              {/* Event Attendance Status */}
              <div
                className={`p-4 rounded-2xl border text-xs leading-relaxed ${
                  submittedResult.syncSummary.attendanceWriteMode === 'pco_direct'
                    ? 'bg-emerald-50/70 border-emerald-200 text-emerald-800'
                    : submittedResult.syncSummary.attendanceWriteMode === 'skipped_canceled'
                      ? 'bg-slate-50 border-slate-200 text-slate-700'
                      : 'bg-amber-50/80 border-amber-200 text-amber-900'
                }`}
              >
                <p className="font-bold mb-1">Event Attendance</p>
                <p>{submittedResult.syncSummary.attendanceMessage}</p>
                {submittedResult.syncSummary.pcoEventUrl && (
                  <a
                    href={submittedResult.syncSummary.pcoEventUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 mt-2 font-bold underline hover:opacity-80"
                  >
                    Open Event in Planning Center <ExternalLink size={12} />
                  </a>
                )}
              </div>

              {/* Visitor Sync Results */}
              {submittedResult.syncSummary.visitors.length > 0 && (
                <div className="space-y-2">
                  <p className="text-[11px] font-bold text-slate-500">Visitors Synced</p>
                  {submittedResult.syncSummary.visitors.map((vr, i) => (
                    <div
                      key={`${vr.name}_${i}`}
                      className={`p-3.5 rounded-2xl border text-xs flex items-start justify-between gap-3 ${
                        vr.personAction === 'failed'
                          ? 'bg-rose-50 border-rose-200 text-rose-800'
                          : 'bg-slate-50 border-slate-200 text-slate-800'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="font-bold text-sm text-slate-900">{vr.name}</p>
                        <div className="flex flex-wrap gap-1.5 mt-1.5">
                          {vr.personAction === 'created' && (
                            <span className="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-700 font-bold text-[10px]">
                              Created in PCO People
                            </span>
                          )}
                          {vr.personAction === 'matched' && (
                            <span className="px-2 py-0.5 rounded-md bg-sky-100 text-sky-700 font-bold text-[10px]">
                              Matched in PCO People
                            </span>
                          )}
                          {vr.addedToGroup && (
                            <span className="px-2 py-0.5 rounded-md bg-indigo-100 text-indigo-700 font-bold text-[10px]">
                              Added to Group
                            </span>
                          )}
                          {vr.enrolledInWorkflow && (
                            <span className="px-2 py-0.5 rounded-md bg-violet-100 text-violet-700 font-bold text-[10px]">
                              Enrolled in Workflow
                            </span>
                          )}
                          {vr.error && (
                            <span className="text-rose-700 font-semibold">{vr.error}</span>
                          )}
                        </div>
                      </div>
                      {vr.personAction !== 'failed' ? (
                        <CheckCircle2 size={18} className="text-emerald-500 shrink-0 mt-0.5" />
                      ) : (
                        <AlertTriangle size={18} className="text-rose-500 shrink-0 mt-0.5" />
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setSubmittedResult(null)}
                className="flex-1 py-3 px-4 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs transition-colors"
              >
                Edit Attendance
              </button>
              <button
                type="button"
                onClick={() => {
                  setSubmittedResult(null);
                  const nextEv = events.find(e => e.id !== selectedEventId);
                  if (nextEv) setSelectedEventId(nextEv.id);
                }}
                className="flex-1 py-3 px-4 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs shadow-md shadow-indigo-200 transition-colors"
              >
                Done / Switch Event
              </button>
            </div>
          </div>
        ) : (
          /* ─── Step 2: Group Event Attendance Sheet ────────────────────────── */
          <div className="space-y-4">
            {/* Group & Event Picker Card */}
            <div className="bg-white rounded-3xl shadow-sm border border-slate-100 p-4 sm:p-5 space-y-3">
              {groups.length > 1 ? (
                <div>
                  <label className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block mb-1.5">
                    Your Group
                  </label>
                  <div className="relative">
                    <select
                      value={selectedGroupId}
                      onChange={(e) => setSelectedGroupId(e.target.value)}
                      className="w-full appearance-none min-h-[48px] pl-3.5 pr-10 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-base sm:text-sm font-black text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    >
                      {groups.map(g => (
                        <option key={g.id} value={g.id}>
                          {g.name} ({g.membersCount})
                        </option>
                      ))}
                    </select>
                    <ChevronDown size={18} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                  </div>
                </div>
              ) : (
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-wider text-indigo-600">
                      {selectedGroup?.groupTypeName || 'Small Group'}
                    </p>
                    <h1 className="text-xl font-black text-slate-900 leading-tight">
                      {selectedGroup?.name || 'Group'}
                    </h1>
                  </div>
                  <span className="px-3 py-1.5 rounded-xl bg-slate-100 text-slate-600 text-xs font-bold shrink-0">
                    {members.length} Members
                  </span>
                </div>
              )}

              {/* Event Dropdown */}
              <div>
                <label className="text-[11px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1 mb-1.5">
                  <Calendar size={12} /> Planning Center Event
                </label>
                {isLoadingRoster ? (
                  <div className="h-12 rounded-xl bg-slate-100 animate-pulse" />
                ) : events.length === 0 ? (
                  <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold">
                    No scheduled events found for this group in Planning Center.
                  </div>
                ) : (
                  <div className="relative">
                    <select
                      value={selectedEventId}
                      onChange={(e) => setSelectedEventId(e.target.value)}
                      className="w-full appearance-none min-h-[48px] pl-3.5 pr-10 py-2.5 rounded-xl bg-indigo-50/70 border border-indigo-200 text-base sm:text-sm font-bold text-indigo-950 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    >
                      {events.map(ev => (
                        <option key={ev.id} value={ev.id}>
                          {formatEventDate(ev.startsAt)}
                          {formatEventTime(ev.startsAt) ? ` · ${formatEventTime(ev.startsAt)}` : ''}
                          {ev.canceled ? ' (Canceled)' : ev.attendanceSubmitted ? ` ✓ (${ev.attendanceCount})` : ''}
                        </option>
                      ))}
                    </select>
                    <ChevronDown size={18} className="absolute right-3 top-1/2 -translate-y-1/2 text-indigo-500 pointer-events-none" />
                  </div>
                )}
              </div>

              {/* Live Count Pills + Canceled Toggle */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex items-center gap-1.5">
                  <span className="px-2.5 py-1.5 rounded-xl bg-emerald-100 text-emerald-700 text-xs font-black">
                    {eventCanceled ? 0 : presentMemberCount} Present
                  </span>
                  <span className="px-2.5 py-1.5 rounded-xl bg-slate-100 text-slate-600 text-xs font-bold">
                    {eventCanceled ? members.length : absentMemberCount} Absent
                  </span>
                  {visitors.length > 0 && !eventCanceled && (
                    <span className="px-2.5 py-1.5 rounded-xl bg-indigo-100 text-indigo-700 text-xs font-black">
                      +{visitors.length} Visitor{visitors.length === 1 ? '' : 's'}
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setEventCanceled(!eventCanceled)}
                  className={`inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-xl text-xs font-bold transition-colors ${
                    eventCanceled
                      ? 'bg-rose-600 text-white'
                      : 'bg-slate-100 hover:bg-slate-200 active:bg-slate-300 text-slate-600'
                  }`}
                >
                  <Ban size={13} /> {eventCanceled ? 'Canceled' : "Didn't Meet"}
                </button>
              </div>
            </div>

            {rosterError && (
              <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center gap-2">
                <AlertTriangle size={16} className="shrink-0" />
                <span>{rosterError}</span>
              </div>
            )}

            {submitError && (
              <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center gap-2">
                <AlertTriangle size={16} className="shrink-0" />
                <span>{submitError}</span>
              </div>
            )}

            {/* Event Canceled Banner */}
            {eventCanceled ? (
              <div className="bg-white rounded-3xl border border-rose-200 p-6 text-center space-y-3">
                <div className="w-12 h-12 rounded-2xl bg-rose-100 text-rose-600 flex items-center justify-center mx-auto">
                  <Ban size={24} />
                </div>
                <h3 className="text-base font-black text-slate-900">Meeting Marked as Canceled</h3>
                <p className="text-xs text-slate-500 max-w-xs mx-auto">
                  Tap Submit below to record that your group did not meet for this event, or click Resume to take attendance.
                </p>
                <button
                  type="button"
                  onClick={() => setEventCanceled(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition-colors"
                >
                  Resume Taking Attendance
                </button>
              </div>
            ) : (
              <>
                {/* Search, Filter & Quick Actions */}
                <div className="space-y-2.5">
                  <div className="relative">
                    <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      placeholder="Search member name or phone..."
                      className="w-full min-h-[46px] pl-10 pr-9 py-2.5 rounded-2xl bg-white border border-slate-200 text-base sm:text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                    {searchTerm && (
                      <button
                        type="button"
                        onClick={() => setSearchTerm('')}
                        aria-label="Clear search"
                        className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:bg-slate-100"
                      >
                        <X size={15} />
                      </button>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 -mx-0.5 px-0.5">
                    {(['all', 'present', 'absent'] as const).map(mode => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setFilterMode(mode)}
                        className={`min-h-[40px] px-3.5 rounded-xl text-xs font-bold capitalize shrink-0 transition-colors ${
                          filterMode === mode
                            ? 'bg-slate-900 text-white shadow-xs'
                            : 'bg-white border border-slate-200 text-slate-600 active:bg-slate-100'
                        }`}
                      >
                        {mode}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={handleMarkAllToggle}
                      className="ml-auto min-h-[40px] px-3.5 rounded-xl text-xs font-bold bg-indigo-50 hover:bg-indigo-100 active:bg-indigo-200 text-indigo-700 transition-colors whitespace-nowrap shrink-0"
                    >
                      {presentMemberCount === members.length && members.length > 0 ? 'Clear All' : 'Mark All'}
                    </button>
                  </div>
                </div>

                {/* Member Attendance Cards */}
                {isLoadingRoster || isLoadingEventAtt ? (
                  <div className="space-y-2.5">
                    {[1, 2, 3, 4].map(i => (
                      <div key={i} className="h-[74px] rounded-2xl bg-white border border-slate-100 animate-pulse" />
                    ))}
                  </div>
                ) : filteredMembers.length === 0 ? (
                  <div className="p-8 rounded-3xl bg-white border border-slate-100 text-center text-xs font-semibold text-slate-400">
                    No group members match this filter.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {filteredMembers.map(member => {
                      const isPresent = presentIds.has(member.personId);
                      const cleanTel = normalizeDigits(member.phone);

                      return (
                        <div
                          key={member.personId}
                          role="button"
                          tabIndex={0}
                          aria-pressed={isPresent}
                          onClick={() => toggleMember(member.personId)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              toggleMember(member.personId);
                            }
                          }}
                          className={`group flex items-center gap-3.5 p-3.5 rounded-2xl border-2 cursor-pointer select-none transition-all active:scale-[0.99] ${
                            isPresent
                              ? 'bg-emerald-50/70 border-emerald-400 shadow-sm shadow-emerald-100'
                              : 'bg-white border-slate-100 hover:border-slate-200 shadow-xs'
                          }`}
                        >
                          {/* Profile Picture */}
                          <div className="relative shrink-0">
                            {member.avatar ? (
                              <img
                                src={member.avatar}
                                alt={member.name}
                                className={`w-12 h-12 rounded-full object-cover border-2 transition-colors ${
                                  isPresent ? 'border-emerald-500' : 'border-slate-200'
                                }`}
                              />
                            ) : (
                              <div
                                className={`w-12 h-12 rounded-full font-black text-sm flex items-center justify-center border-2 ${
                                  isPresent
                                    ? 'bg-emerald-600 text-white border-emerald-500'
                                    : `${avatarColorFor(member.personId)} border-transparent`
                                }`}
                              >
                                {getInitials(member.name)}
                              </div>
                            )}
                            {isPresent && (
                              <div className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-emerald-500 border-2 border-white flex items-center justify-center text-white shadow-xs">
                                <Check size={11} strokeWidth={3.5} />
                              </div>
                            )}
                          </div>

                          {/* Name & Phone */}
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <p className="text-[15px] font-bold text-slate-900 truncate">
                                {member.name}
                              </p>
                              {member.role === 'leader' && (
                                <span className="px-1.5 py-0.5 rounded-md bg-indigo-100 text-indigo-700 text-[9px] font-black uppercase tracking-wider shrink-0">
                                  Leader
                                </span>
                              )}
                            </div>
                            <p className="text-xs font-medium text-slate-500 truncate mt-0.5">
                              {member.phone ? formatPhone(member.phone) : 'No phone on file'}
                            </p>
                          </div>

                          {/* Call / Text Quick Icons (44px touch targets; don't toggle attendance) */}
                          {cleanTel.length >= 10 && (
                            <div
                              className="flex items-center gap-1.5 shrink-0"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <a
                                href={`tel:${cleanTel}`}
                                aria-label={`Call ${member.name}`}
                                className="w-11 h-11 rounded-xl bg-slate-100 hover:bg-indigo-100 active:bg-indigo-200 text-slate-600 hover:text-indigo-700 flex items-center justify-center transition-colors"
                              >
                                <Phone size={17} />
                              </a>
                              <a
                                href={`sms:${cleanTel}`}
                                aria-label={`Text ${member.name}`}
                                className="w-11 h-11 rounded-xl bg-slate-100 hover:bg-indigo-100 active:bg-indigo-200 text-slate-600 hover:text-indigo-700 flex items-center justify-center transition-colors"
                              >
                                <MessageSquare size={17} />
                              </a>
                            </div>
                          )}

                          {/* Present Checkbox Pill */}
                          <div
                            className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 transition-all ${
                              isPresent
                                ? 'bg-emerald-500 text-white shadow-sm shadow-emerald-200'
                                : 'bg-slate-100 text-slate-300 group-hover:bg-slate-200'
                            }`}
                          >
                            <Check size={18} strokeWidth={3} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Visitors Section */}
                <div className="pt-2 space-y-2.5">
                  <div className="flex items-center justify-between px-1">
                    <h2 className="text-xs font-black uppercase tracking-wider text-slate-500">
                      Visitors ({visitors.length})
                    </h2>
                    <button
                      type="button"
                      onClick={() => setIsVisitorModalOpen(true)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-sm shadow-indigo-200 transition-all active:scale-[0.98]"
                    >
                      <UserPlus size={14} /> Add Visitor
                    </button>
                  </div>

                  {visitors.length === 0 ? (
                    <button
                      type="button"
                      onClick={() => setIsVisitorModalOpen(true)}
                      className="w-full p-5 rounded-2xl border-2 border-dashed border-slate-200 hover:border-indigo-300 hover:bg-indigo-50/30 text-center transition-all"
                    >
                      <UserPlus size={20} className="mx-auto text-indigo-400 mb-1.5" />
                      <p className="text-xs font-bold text-slate-700">Had a visitor tonight?</p>
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        Tap to search existing people or enter new visitor information
                      </p>
                    </button>
                  ) : (
                    <div className="space-y-2">
                      {visitors.map(v => {
                        const fullName = `${v.firstName} ${v.lastName}`.trim();
                        return (
                          <div
                            key={v.tempId}
                            className="flex items-center gap-3 p-3.5 rounded-2xl bg-indigo-50/60 border-2 border-indigo-200"
                          >
                            {v.avatar ? (
                              <img
                                src={v.avatar}
                                alt={fullName}
                                className="w-11 h-11 rounded-full object-cover shrink-0 border-2 border-indigo-300"
                              />
                            ) : (
                              <div className="w-11 h-11 rounded-full bg-indigo-600 text-white font-black text-xs flex items-center justify-center shrink-0">
                                {getInitials(fullName)}
                              </div>
                            )}

                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                <p className="text-sm font-bold text-slate-900 truncate">{fullName}</p>
                                <span className="px-1.5 py-0.5 rounded-md bg-indigo-200/80 text-indigo-800 text-[9px] font-black uppercase">
                                  Visitor
                                </span>
                              </div>
                              <p className="text-xs text-slate-500 truncate">
                                {[v.phone ? formatPhone(v.phone) : '', v.email].filter(Boolean).join(' · ') || 'No contact info'}
                              </p>
                              <div className="flex flex-wrap gap-1 mt-1">
                                {v.addToGroup && (
                                  <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-white text-indigo-700 border border-indigo-200 text-[10px] font-bold">
                                    <Users size={10} /> + Group
                                  </span>
                                )}
                                {v.enrollInWorkflowId && (
                                  <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-white text-violet-700 border border-violet-200 text-[10px] font-bold">
                                    <GitBranch size={10} /> {v.enrollInWorkflowName || 'Workflow'}
                                  </span>
                                )}
                              </div>
                            </div>

                            <button
                              type="button"
                              onClick={() => handleRemoveVisitor(v.tempId)}
                              aria-label={`Remove ${fullName}`}
                              className="w-8 h-8 rounded-xl bg-white hover:bg-rose-50 text-slate-400 hover:text-rose-600 flex items-center justify-center shrink-0 transition-colors"
                            >
                              <X size={16} />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        )}
      </main>

      {/* Sticky Mobile Bottom Action Bar (with iOS safe-area padding) */}
      {leader && sessionToken && !submittedResult && selectedEventId && (
        <div className="fixed bottom-0 inset-x-0 z-20 bg-white/95 backdrop-blur-md border-t border-slate-200 px-3.5 pt-3 pb-[calc(0.875rem+env(safe-area-inset-bottom))] shadow-[0_-8px_24px_rgba(15,23,42,0.08)]">
          <div className="max-w-xl mx-auto flex items-center gap-2.5">
            {!eventCanceled && (
              <button
                type="button"
                onClick={() => setIsVisitorModalOpen(true)}
                className="min-h-[50px] px-4 rounded-2xl bg-indigo-50 hover:bg-indigo-100 active:bg-indigo-200 border border-indigo-200 text-indigo-700 font-bold text-sm flex items-center justify-center gap-1.5 shrink-0 transition-colors"
              >
                <UserPlus size={17} />
                <span>Visitor</span>
              </button>
            )}
            <button
              type="button"
              disabled={isSubmitting || isLoadingRoster}
              onClick={handleSubmitAttendance}
              className="flex-1 min-h-[50px] px-5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 disabled:opacity-50 text-white font-bold text-sm shadow-lg shadow-emerald-200 flex items-center justify-center gap-2 transition-all active:scale-[0.99]"
            >
              {isSubmitting ? (
                <>
                  <Loader2 size={18} className="animate-spin" /> Syncing to PCO...
                </>
              ) : (
                <>
                  <RefreshCw size={16} />
                  <span>
                    {eventCanceled
                      ? 'Submit Canceled'
                      : `Submit Attendance (${totalPresentCount})`}
                  </span>
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {/* Visitor Modal */}
      {leader && sessionToken && (
        <GroupVisitorModal
          isOpen={isVisitorModalOpen}
          onClose={() => setIsVisitorModalOpen(false)}
          churchId={churchId}
          sessionToken={sessionToken}
          groupName={selectedGroup?.name || 'Group'}
          existingMemberIds={memberIdSet}
          existingVisitorPersonIds={visitorPersonIdSet}
          workflows={workflows}
          defaultAddToGroup={Boolean(settings.defaultAddVisitorToGroup)}
          defaultWorkflowId={settings.defaultVisitorWorkflowId || null}
          onAddVisitor={handleAddVisitor}
        />
      )}
    </div>
  );
};
