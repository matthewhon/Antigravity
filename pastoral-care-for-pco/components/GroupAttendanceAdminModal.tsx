import React, { useState, useEffect } from 'react';
import {
  X, Copy, Check, ExternalLink, Settings, RefreshCw, Loader2,
  ClipboardCheck, Users, GitBranch, AlertTriangle, CheckCircle2
} from 'lucide-react';
import { PcoGroup } from '../types';

interface GroupAttendanceAdminModalProps {
  isOpen: boolean;
  onClose: () => void;
  churchId: string;
  groups: PcoGroup[];
  isDark?: boolean;
}

interface SubmissionItem {
  id: string;
  groupId: string;
  groupName: string;
  eventId: string;
  eventDate: string;
  canceled: boolean;
  submittedByName: string;
  presentMembersCount: number;
  visitorsCount: number;
  presentCount: number;
  submittedAt: number;
  syncSummary?: {
    overallStatus: string;
    attendanceWriteMode: string;
    attendanceMessage: string;
    pcoEventUrl?: string;
  };
}

export const GroupAttendanceAdminModal: React.FC<GroupAttendanceAdminModalProps> = ({
  isOpen,
  onClose,
  churchId,
  groups,
  isDark = false
}) => {
  const [tab, setTab] = useState<'links' | 'settings' | 'history'>('links');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [selectedDirectGroupId, setSelectedDirectGroupId] = useState<string>('');

  // Settings state
  const [workflows, setWorkflows] = useState<{ id: string; name: string }[]>([]);
  const [defaultWorkflowId, setDefaultWorkflowId] = useState<string>('');
  const [defaultAddToGroup, setDefaultAddToGroup] = useState<boolean>(false);
  const [isLoadingSettings, setIsLoadingSettings] = useState(false);
  const [isSavingSettings, setIsSavingSettings] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);

  // History state
  const [submissions, setSubmissions] = useState<SubmissionItem[]>([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const [retryingId, setRetryingId] = useState<string | null>(null);

  const activeGroups = groups.filter(g => !g.archivedAt);
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const churchLink = `${origin}/group-attendance/${churchId}`;
  const directGroupLink = selectedDirectGroupId
    ? `${origin}/group-attendance/${churchId}/${selectedDirectGroupId}`
    : '';

  useEffect(() => {
    if (!isOpen || !churchId) return;
    if (!selectedDirectGroupId && activeGroups.length > 0) {
      setSelectedDirectGroupId(activeGroups[0].id);
    }

    setIsLoadingSettings(true);
    Promise.all([
      fetch(`/api/group-attendance/${encodeURIComponent(churchId)}/settings`).then(r => (r.ok ? r.json() : {})),
      fetch(`/api/group-attendance/${encodeURIComponent(churchId)}/workflows`).then(r => (r.ok ? r.json() : []))
    ])
      .then(([settingsData, wfData]: [any, any]) => {
        setDefaultWorkflowId(settingsData?.defaultVisitorWorkflowId || '');
        setDefaultAddToGroup(Boolean(settingsData?.defaultAddVisitorToGroup));
        setWorkflows(Array.isArray(wfData) ? wfData : []);
      })
      .catch(() => {})
      .finally(() => setIsLoadingSettings(false));
  }, [isOpen, churchId]);

  useEffect(() => {
    if (!isOpen || tab !== 'history' || !churchId) return;
    setIsLoadingHistory(true);
    fetch(`/api/group-attendance/${encodeURIComponent(churchId)}/submissions`)
      .then(r => (r.ok ? r.json() : []))
      .then(data => setSubmissions(Array.isArray(data) ? data : []))
      .catch(() => setSubmissions([]))
      .finally(() => setIsLoadingHistory(false));
  }, [isOpen, tab, churchId]);

  if (!isOpen) return null;

  const copyText = (text: string, key: string) => {
    navigator.clipboard.writeText(text).then(() => {
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2000);
    });
  };

  const handleSaveSettings = async () => {
    setIsSavingSettings(true);
    setSaveSuccess(false);
    const wfName = workflows.find(w => w.id === defaultWorkflowId)?.name || null;
    try {
      const res = await fetch(`/api/group-attendance/${encodeURIComponent(churchId)}/settings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          defaultVisitorWorkflowId: defaultWorkflowId || null,
          defaultVisitorWorkflowName: wfName,
          defaultAddVisitorToGroup: defaultAddToGroup
        })
      });
      if (res.ok) {
        setSaveSuccess(true);
        setTimeout(() => setSaveSuccess(false), 2500);
      }
    } finally {
      setIsSavingSettings(false);
    }
  };

  const handleRetrySync = async (submissionId: string) => {
    setRetryingId(submissionId);
    try {
      const res = await fetch(
        `/api/group-attendance/${encodeURIComponent(churchId)}/submissions/${encodeURIComponent(submissionId)}/retry-sync`,
        { method: 'POST' }
      );
      if (res.ok) {
        const data = await res.json();
        setSubmissions(prev =>
          prev.map(s => (s.id === submissionId ? { ...s, syncSummary: data.syncSummary } : s))
        );
      }
    } finally {
      setRetryingId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
    >
      <div
        className={`w-full max-w-2xl rounded-3xl shadow-2xl border max-h-[88vh] flex flex-col overflow-hidden ${
          isDark ? 'bg-slate-900 border-slate-800 text-slate-100' : 'bg-white border-slate-200 text-slate-900'
        }`}
      >
        {/* Header */}
        <div
          className={`px-6 py-4 border-b flex items-center justify-between shrink-0 ${
            isDark ? 'border-slate-800' : 'border-slate-100'
          }`}
        >
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-indigo-600 text-white flex items-center justify-center shadow-md shadow-indigo-500/20">
              <ClipboardCheck size={20} />
            </div>
            <div>
              <h2 className="text-lg font-black leading-tight">Group Leader Attendance Portal</h2>
              <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                Shareable mobile attendance link &amp; Planning Center visitor sync settings
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className={`w-9 h-9 rounded-xl flex items-center justify-center transition-colors ${
              isDark ? 'bg-slate-800 hover:bg-slate-700 text-slate-400' : 'bg-slate-100 hover:bg-slate-200 text-slate-500'
            }`}
          >
            <X size={18} />
          </button>
        </div>

        {/* Tabs */}
        <div className={`px-6 pt-4 pb-2 flex gap-2 border-b shrink-0 ${isDark ? 'border-slate-800' : 'border-slate-100'}`}>
          {[
            { id: 'links', label: 'Leader Links' },
            { id: 'settings', label: 'Visitor PCO Settings' },
            { id: 'history', label: 'Recent Submissions' }
          ].map(t => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as any)}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition-colors ${
                tab === t.id
                  ? 'bg-indigo-600 text-white'
                  : isDark
                    ? 'text-slate-400 hover:bg-slate-800'
                    : 'text-slate-500 hover:bg-slate-100'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto flex-1 space-y-5">
          {tab === 'links' && (
            <>
              <div
                className={`p-4 rounded-2xl border space-y-3 ${
                  isDark ? 'bg-slate-800/60 border-slate-700' : 'bg-indigo-50/60 border-indigo-100'
                }`}
              >
                <div>
                  <p className="text-xs font-black uppercase tracking-wider text-indigo-600">
                    Church-Wide Group Leader Link
                  </p>
                  <p className={`text-xs mt-1 ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
                    Give this single link to all group leaders. They enter their cell phone number and immediately see only the Planning Center groups they lead.
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={churchLink}
                    className={`flex-1 px-3 py-2.5 rounded-xl text-xs font-mono border ${
                      isDark
                        ? 'bg-slate-900 border-slate-700 text-slate-200'
                        : 'bg-white border-indigo-200 text-slate-800'
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => copyText(churchLink, 'church')}
                    className="px-3.5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-1.5 shrink-0 transition-colors"
                  >
                    {copiedKey === 'church' ? <Check size={14} /> : <Copy size={14} />}
                    {copiedKey === 'church' ? 'Copied' : 'Copy'}
                  </button>
                  <a
                    href={churchLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`p-2.5 rounded-xl border transition-colors shrink-0 ${
                      isDark
                        ? 'bg-slate-900 border-slate-700 hover:bg-slate-800 text-slate-300'
                        : 'bg-white border-indigo-200 hover:bg-indigo-50 text-indigo-700'
                    }`}
                    title="Open Leader Link"
                  >
                    <ExternalLink size={15} />
                  </a>
                </div>
              </div>

              {activeGroups.length > 0 && (
                <div
                  className={`p-4 rounded-2xl border space-y-3 ${
                    isDark ? 'bg-slate-800/40 border-slate-700' : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  <div>
                    <p className="text-xs font-black uppercase tracking-wider text-slate-500">
                      Direct Link for a Specific Group
                    </p>
                    <p className={`text-xs mt-1 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                      Optionally send a leader a link that opens directly to one specific group after phone lookup.
                    </p>
                  </div>

                  <select
                    value={selectedDirectGroupId}
                    onChange={(e) => setSelectedDirectGroupId(e.target.value)}
                    className={`w-full px-3 py-2.5 rounded-xl text-xs font-bold border ${
                      isDark
                        ? 'bg-slate-900 border-slate-700 text-slate-100'
                        : 'bg-white border-slate-200 text-slate-900'
                    }`}
                  >
                    {activeGroups.map(g => (
                      <option key={g.id} value={g.id}>{g.name}</option>
                    ))}
                  </select>

                  {directGroupLink && (
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        readOnly
                        value={directGroupLink}
                        className={`flex-1 px-3 py-2 rounded-xl text-xs font-mono border ${
                          isDark
                            ? 'bg-slate-900 border-slate-700 text-slate-200'
                            : 'bg-white border-slate-200 text-slate-800'
                        }`}
                      />
                      <button
                        type="button"
                        onClick={() => copyText(directGroupLink, 'direct')}
                        className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold flex items-center gap-1.5 shrink-0"
                      >
                        {copiedKey === 'direct' ? <Check size={14} /> : <Copy size={14} />}
                        {copiedKey === 'direct' ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </>
          )}

          {tab === 'settings' && (
            <div className="space-y-4">
              {isLoadingSettings ? (
                <div className="py-10 flex justify-center">
                  <Loader2 size={24} className="animate-spin text-indigo-600" />
                </div>
              ) : (
                <>
                  <div
                    className={`p-4 rounded-2xl border space-y-4 ${
                      isDark ? 'bg-slate-800/50 border-slate-700' : 'bg-slate-50 border-slate-200'
                    }`}
                  >
                    <label className="flex items-start gap-3 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={defaultAddToGroup}
                        onChange={(e) => setDefaultAddToGroup(e.target.checked)}
                        className="mt-0.5 w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                      />
                      <div>
                        <p className="text-sm font-bold flex items-center gap-1.5">
                          <Users size={15} className="text-indigo-500" /> Default: Add Visitors to Group Roster
                        </p>
                        <p className={`text-xs mt-0.5 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                          Pre-check the &ldquo;Add to group in Planning Center&rdquo; option on the visitor form (leaders can still toggle it per visitor).
                        </p>
                      </div>
                    </label>

                    <div>
                      <label className="text-xs font-bold flex items-center gap-1.5 mb-1.5">
                        <GitBranch size={14} className="text-indigo-500" /> Default Visitor Follow-Up Workflow (PCO People)
                      </label>
                      <select
                        value={defaultWorkflowId}
                        onChange={(e) => setDefaultWorkflowId(e.target.value)}
                        className={`w-full px-3.5 py-2.5 rounded-xl text-xs font-bold border ${
                          isDark
                            ? 'bg-slate-900 border-slate-700 text-slate-100'
                            : 'bg-white border-slate-200 text-slate-900'
                        }`}
                      >
                        <option value="">None (leaders can still pick a workflow manually)</option>
                        {workflows.map(w => (
                          <option key={w.id} value={w.id}>{w.name}</option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-3">
                    {saveSuccess && (
                      <span className="text-xs font-bold text-emerald-600 flex items-center gap-1">
                        <CheckCircle2 size={14} /> Settings saved
                      </span>
                    )}
                    <button
                      type="button"
                      disabled={isSavingSettings}
                      onClick={handleSaveSettings}
                      className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-2 transition-colors"
                    >
                      {isSavingSettings ? <Loader2 size={14} className="animate-spin" /> : <Settings size={14} />}
                      Save Default Settings
                    </button>
                  </div>
                </>
              )}
            </div>
          )}

          {tab === 'history' && (
            <div className="space-y-3">
              {isLoadingHistory ? (
                <div className="py-10 flex justify-center">
                  <Loader2 size={24} className="animate-spin text-indigo-600" />
                </div>
              ) : submissions.length === 0 ? (
                <div className={`p-8 rounded-2xl border border-dashed text-center text-xs ${isDark ? 'border-slate-700 text-slate-400' : 'border-slate-200 text-slate-500'}`}>
                  No leader attendance submissions yet. Share the link from the &ldquo;Leader Links&rdquo; tab to get started!
                </div>
              ) : (
                submissions.map(sub => {
                  const status = sub.syncSummary?.overallStatus || 'synced';
                  return (
                    <div
                      key={sub.id}
                      className={`p-4 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                        isDark ? 'bg-slate-800/50 border-slate-700' : 'bg-slate-50 border-slate-200'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="text-sm font-bold truncate">{sub.groupName}</p>
                          <span className="text-[11px] font-semibold text-slate-400">
                            {sub.eventDate ? new Date(sub.eventDate).toLocaleDateString() : ''}
                          </span>
                          {status === 'synced' ? (
                            <span className="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-700 text-[10px] font-bold">
                              Synced
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-800 text-[10px] font-bold inline-flex items-center gap-1">
                              <AlertTriangle size={10} /> {status === 'fallback_only' ? 'Saved Locally' : 'Partial Sync'}
                            </span>
                          )}
                        </div>
                        <p className={`text-xs mt-1 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                          {sub.canceled
                            ? 'Marked canceled'
                            : `${sub.presentMembersCount} members · ${sub.visitorsCount} visitors (${sub.presentCount} total)`}
                          {' · '}by {sub.submittedByName}
                        </p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {sub.syncSummary?.pcoEventUrl && (
                          <a
                            href={sub.syncSummary.pcoEventUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={`px-3 py-1.5 rounded-xl border text-[11px] font-bold inline-flex items-center gap-1 ${
                              isDark
                                ? 'bg-slate-900 border-slate-700 text-slate-300 hover:bg-slate-800'
                                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                            }`}
                          >
                            PCO <ExternalLink size={11} />
                          </a>
                        )}
                        <button
                          type="button"
                          disabled={retryingId === sub.id}
                          onClick={() => handleRetrySync(sub.id)}
                          className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-[11px] font-bold inline-flex items-center gap-1"
                        >
                          <RefreshCw size={11} className={retryingId === sub.id ? 'animate-spin' : ''} />
                          Re-Sync
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
