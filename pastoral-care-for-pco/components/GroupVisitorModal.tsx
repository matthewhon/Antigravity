import React, { useState, useEffect, useRef } from 'react';
import {
  X, Search, UserPlus, Check, Loader2, ChevronDown, ChevronUp,
  Phone, Mail, Users, GitBranch, Sparkles
} from 'lucide-react';

export interface VisitorDraft {
  tempId: string;
  existingPersonId?: string | null;
  firstName: string;
  lastName: string;
  phone: string;
  email: string;
  street: string;
  city: string;
  state: string;
  zip: string;
  notes: string;
  avatar?: string | null;
  addToGroup: boolean;
  enrollInWorkflowId: string | null;
  enrollInWorkflowName?: string | null;
}

interface SearchPersonResult {
  id: string;
  name: string;
  firstName: string;
  lastName: string;
  phone: string;
  email: string;
  avatar?: string | null;
}

interface GroupVisitorModalProps {
  isOpen: boolean;
  onClose: () => void;
  churchId: string;
  sessionToken: string;
  groupName: string;
  existingMemberIds: Set<string>;
  existingVisitorPersonIds: Set<string>;
  workflows: { id: string; name: string }[];
  defaultAddToGroup?: boolean;
  defaultWorkflowId?: string | null;
  onAddVisitor: (visitor: VisitorDraft) => void;
}

const getInitials = (name: string) => {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
};

const formatPhoneDisplay = (raw: string) => {
  const d = raw.replace(/\D/g, '');
  if (d.length === 10) return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
  if (d.length === 11 && d[0] === '1') return `(${d.slice(1, 4)}) ${d.slice(4, 7)}-${d.slice(7)}`;
  return raw;
};

export const GroupVisitorModal: React.FC<GroupVisitorModalProps> = ({
  isOpen,
  onClose,
  churchId,
  sessionToken,
  groupName,
  existingMemberIds,
  existingVisitorPersonIds,
  workflows,
  defaultAddToGroup = false,
  defaultWorkflowId = null,
  onAddVisitor
}) => {
  const [tab, setTab] = useState<'search' | 'new'>('search');

  // Search tab state
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SearchPersonResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);

  // New visitor form state
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [showAddress, setShowAddress] = useState(false);
  const [street, setStreet] = useState('');
  const [city, setCity] = useState('');
  const [stateCode, setStateCode] = useState('');
  const [zip, setZip] = useState('');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  // Shared PCO action toggles
  const [addToGroup, setAddToGroup] = useState(defaultAddToGroup);
  const [enrollInWorkflowId, setEnrollInWorkflowId] = useState<string>(defaultWorkflowId || '');

  const searchInputRef = useRef<HTMLInputElement>(null);
  const firstNameInputRef = useRef<HTMLInputElement>(null);

  // Reset modal state on open
  useEffect(() => {
    if (!isOpen) return;
    setTab('search');
    setSearchQuery('');
    setSearchResults([]);
    setFirstName('');
    setLastName('');
    setPhone('');
    setEmail('');
    setShowAddress(false);
    setStreet('');
    setCity('');
    setStateCode('');
    setZip('');
    setNotes('');
    setFormError(null);
    setAddToGroup(defaultAddToGroup);
    setEnrollInWorkflowId(defaultWorkflowId || '');
    setTimeout(() => searchInputRef.current?.focus(), 60);
  }, [isOpen, defaultAddToGroup, defaultWorkflowId]);

  // Close on Escape + lock background scroll on mobile
  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, onClose]);

  // Debounced church directory search
  useEffect(() => {
    if (!isOpen || tab !== 'search') return;
    const trimmed = searchQuery.trim();
    if (trimmed.length < 2) {
      setSearchResults([]);
      setIsSearching(false);
      return;
    }

    let cancelled = false;
    setIsSearching(true);
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/public/group-attendance/${encodeURIComponent(churchId)}/people-search?q=${encodeURIComponent(trimmed)}`,
          { headers: { Authorization: `Bearer ${sessionToken}` } }
        );
        if (!res.ok) throw new Error('Search failed');
        const data = await res.json();
        if (!cancelled) setSearchResults(Array.isArray(data) ? data : []);
      } catch {
        if (!cancelled) setSearchResults([]);
      } finally {
        if (!cancelled) setIsSearching(false);
      }
    }, 220);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [searchQuery, isOpen, tab, churchId, sessionToken]);

  if (!isOpen) return null;

  const selectedWorkflowName = workflows.find(w => w.id === enrollInWorkflowId)?.name || null;

  const switchToNewFormWithPrefill = () => {
    const q = searchQuery.trim();
    if (q) {
      if (q.includes('@')) {
        setEmail(q);
      } else if (/\d{4,}/.test(q)) {
        setPhone(q);
      } else {
        const parts = q.split(/\s+/);
        setFirstName(parts[0] || '');
        setLastName(parts.slice(1).join(' ') || '');
      }
    }
    setTab('new');
    setTimeout(() => firstNameInputRef.current?.focus(), 60);
  };

  const handleSelectExisting = (person: SearchPersonResult) => {
    onAddVisitor({
      tempId: `vis_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      existingPersonId: person.id,
      firstName: person.firstName || person.name.split(' ')[0] || '',
      lastName: person.lastName || person.name.split(' ').slice(1).join(' ') || '',
      phone: person.phone || '',
      email: person.email || '',
      street: '',
      city: '',
      state: '',
      zip: '',
      notes: '',
      avatar: person.avatar || null,
      addToGroup,
      enrollInWorkflowId: enrollInWorkflowId || null,
      enrollInWorkflowName: selectedWorkflowName
    });
    onClose();
  };

  const handleCreateNew = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const fn = firstName.trim();
    const ln = lastName.trim();
    const ph = phone.trim();
    const em = email.trim();

    if (!fn || !ln) {
      setFormError('Please enter both first and last name.');
      return;
    }
    if (!ph && !em) {
      setFormError('Please enter a mobile phone number or email address.');
      return;
    }

    onAddVisitor({
      tempId: `vis_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      existingPersonId: null,
      firstName: fn,
      lastName: ln,
      phone: ph,
      email: em,
      street: street.trim(),
      city: city.trim(),
      state: stateCode.trim(),
      zip: zip.trim(),
      notes: notes.trim(),
      avatar: null,
      addToGroup,
      enrollInWorkflowId: enrollInWorkflowId || null,
      enrollInWorkflowName: selectedWorkflowName
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-xs p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="visitor-modal-title"
    >
      <div className="bg-white w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl shadow-2xl border border-slate-100 max-h-[92dvh] flex flex-col overflow-hidden touch-manipulation">
        {/* Mobile sheet grab handle */}
        <div className="sm:hidden flex justify-center pt-2.5 pb-0.5 shrink-0">
          <div className="w-10 h-1 rounded-full bg-slate-200" />
        </div>
        {/* Header */}
        <div className="px-5 sm:px-6 pt-3 sm:pt-5 pb-3.5 border-b border-slate-100 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-indigo-600 flex items-center justify-center text-white shadow-md shadow-indigo-200">
              <UserPlus size={20} />
            </div>
            <div>
              <h2 id="visitor-modal-title" className="text-lg font-black text-slate-900 leading-tight">
                Add Visitor
              </h2>
              <p className="text-xs text-slate-500">
                {groupName} · Syncs to Planning Center
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close visitor modal"
            className="w-11 h-11 rounded-xl bg-slate-100 hover:bg-slate-200 active:bg-slate-300 text-slate-500 flex items-center justify-center transition-colors"
          >
            <X size={20} />
          </button>
        </div>

        {/* Mode Switcher Tabs */}
        <div className="px-5 sm:px-6 pt-3.5 pb-2 shrink-0">
          <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 rounded-2xl">
            <button
              type="button"
              onClick={() => setTab('search')}
              className={`min-h-[42px] px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
                tab === 'search'
                  ? 'bg-white text-indigo-700 shadow-sm'
                  : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              <Search size={14} /> Find Existing
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('new');
                setTimeout(() => firstNameInputRef.current?.focus(), 50);
              }}
              className={`min-h-[42px] px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
                tab === 'new'
                  ? 'bg-white text-indigo-700 shadow-sm'
                  : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              <UserPlus size={14} /> New Visitor Form
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="px-5 sm:px-6 py-3 pb-6 overflow-y-auto overscroll-contain flex-1 space-y-4">
          {tab === 'search' ? (
            <>
              <div>
                <label className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block mb-1.5">
                  Search Church Directory
                </label>
                <div className="relative">
                  <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Type name, phone, or email..."
                    className="w-full min-h-[48px] pl-10 pr-10 py-3 bg-slate-50 border border-slate-200 rounded-2xl text-base sm:text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:bg-white transition-all"
                  />
                  {isSearching && (
                    <Loader2 size={16} className="absolute right-3.5 top-1/2 -translate-y-1/2 text-indigo-500 animate-spin" />
                  )}
                </div>
                <p className="text-[11px] text-slate-400 mt-1.5">
                  Search first to avoid creating duplicate profiles in Planning Center.
                </p>
              </div>

              {/* Search Results */}
              {searchQuery.trim().length >= 2 && (
                <div className="space-y-2">
                  {!isSearching && searchResults.length === 0 ? (
                    <div className="p-4 rounded-2xl bg-slate-50 border border-dashed border-slate-200 text-center">
                      <p className="text-xs font-semibold text-slate-600 mb-2">
                        No existing person matched &ldquo;{searchQuery.trim()}&rdquo;
                      </p>
                      <button
                        type="button"
                        onClick={switchToNewFormWithPrefill}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition-colors"
                      >
                        <UserPlus size={14} /> Enter as New Visitor
                      </button>
                    </div>
                  ) : (
                    searchResults.map((person) => {
                      const alreadyMember = existingMemberIds.has(person.id);
                      const alreadyVisitor = existingVisitorPersonIds.has(person.id);
                      const disabled = alreadyMember || alreadyVisitor;

                      return (
                        <button
                          key={person.id}
                          type="button"
                          disabled={disabled}
                          onClick={() => handleSelectExisting(person)}
                          className={`w-full flex items-center gap-3 p-3 rounded-2xl border text-left transition-all ${
                            disabled
                              ? 'bg-slate-50 border-slate-100 opacity-60 cursor-not-allowed'
                              : 'bg-white border-slate-200 hover:border-indigo-300 hover:bg-indigo-50/40 active:scale-[0.99]'
                          }`}
                        >
                          {person.avatar ? (
                            <img
                              src={person.avatar}
                              alt={person.name}
                              className="w-11 h-11 rounded-full object-cover shrink-0 border border-slate-200"
                            />
                          ) : (
                            <div className="w-11 h-11 rounded-full bg-indigo-100 text-indigo-700 font-black text-xs flex items-center justify-center shrink-0">
                              {getInitials(person.name)}
                            </div>
                          )}
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-bold text-slate-900 truncate">{person.name}</p>
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-500">
                              {person.phone && (
                                <span className="inline-flex items-center gap-1">
                                  <Phone size={11} /> {formatPhoneDisplay(person.phone)}
                                </span>
                              )}
                              {person.email && (
                                <span className="inline-flex items-center gap-1 truncate">
                                  <Mail size={11} /> {person.email}
                                </span>
                              )}
                            </div>
                          </div>
                          {alreadyMember ? (
                            <span className="text-[10px] font-bold uppercase px-2 py-1 rounded-lg bg-slate-200 text-slate-600 shrink-0">
                              In Group
                            </span>
                          ) : alreadyVisitor ? (
                            <span className="text-[10px] font-bold uppercase px-2 py-1 rounded-lg bg-emerald-100 text-emerald-700 shrink-0">
                              Added
                            </span>
                          ) : (
                            <span className="px-3 py-1.5 rounded-xl bg-indigo-600 text-white text-xs font-bold shrink-0">
                              Add
                            </span>
                          )}
                        </button>
                      );
                    })
                  )}
                </div>
              )}

              {/* Shared PCO Actions */}
              <div className="p-4 rounded-2xl bg-indigo-50/60 border border-indigo-100 space-y-3">
                <p className="text-[11px] font-black uppercase tracking-wider text-indigo-700 flex items-center gap-1.5">
                  <Sparkles size={13} /> Planning Center Actions
                </p>
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={addToGroup}
                    onChange={(e) => setAddToGroup(e.target.checked)}
                    className="mt-0.5 w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                  />
                  <span className="text-xs font-semibold text-slate-700">
                    Also add visitor to <span className="font-bold text-slate-900">{groupName}</span> roster in Planning Center
                  </span>
                </label>

                {workflows.length > 0 && (
                  <div>
                    <label className="text-[11px] font-bold text-slate-600 flex items-center gap-1.5 mb-1">
                      <GitBranch size={12} className="text-indigo-500" /> Enroll in PCO Workflow (optional)
                    </label>
                    <select
                      value={enrollInWorkflowId}
                      onChange={(e) => setEnrollInWorkflowId(e.target.value)}
                      className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-white border border-indigo-200 text-base sm:text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    >
                      <option value="">None — do not enroll in a workflow</option>
                      {workflows.map((w) => (
                        <option key={w.id} value={w.id}>{w.name}</option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={switchToNewFormWithPrefill}
                className="w-full py-3 rounded-2xl border-2 border-dashed border-slate-200 hover:border-indigo-300 hover:bg-indigo-50/30 text-xs font-bold text-indigo-600 transition-colors flex items-center justify-center gap-1.5"
              >
                <UserPlus size={15} /> First-time guest? Open Visitor Information Form
              </button>
            </>
          ) : (
            <form id="new-visitor-form" onSubmit={handleCreateNew} className="space-y-4">
              {formError && (
                <div className="p-3 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block mb-1">
                    First Name *
                  </label>
                  <input
                    ref={firstNameInputRef}
                    type="text"
                    required
                    autoComplete="given-name"
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    placeholder="Jane"
                    className="w-full min-h-[46px] px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-base sm:text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:bg-white"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block mb-1">
                    Last Name *
                  </label>
                  <input
                    type="text"
                    required
                    autoComplete="family-name"
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    placeholder="Doe"
                    className="w-full min-h-[46px] px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-base sm:text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:bg-white"
                  />
                </div>
              </div>

              <div>
                <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block mb-1">
                  Mobile Phone *
                </label>
                <input
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="(555) 123-4567"
                  className="w-full min-h-[46px] px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-base sm:text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:bg-white"
                />
              </div>

              <div>
                <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block mb-1">
                  Email Address
                </label>
                <input
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="jane@example.com"
                  className="w-full min-h-[46px] px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-base sm:text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:bg-white"
                />
              </div>

              {/* Optional Mailing Address Accordion */}
              <div className="border border-slate-200 rounded-2xl overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowAddress(!showAddress)}
                  className="w-full px-4 py-2.5 bg-slate-50 hover:bg-slate-100 flex items-center justify-between text-xs font-bold text-slate-600 transition-colors"
                >
                  <span>Mailing Address (Optional)</span>
                  {showAddress ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                </button>
                {showAddress && (
                  <div className="p-3.5 space-y-2.5 bg-white">
                    <input
                      type="text"
                      autoComplete="street-address"
                      value={street}
                      onChange={(e) => setStreet(e.target.value)}
                      placeholder="Street address"
                      className="w-full min-h-[44px] px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-base sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:bg-white"
                    />
                    <div className="grid grid-cols-6 gap-2">
                      <input
                        type="text"
                        autoComplete="address-level2"
                        value={city}
                        onChange={(e) => setCity(e.target.value)}
                        placeholder="City"
                        className="col-span-3 min-h-[44px] px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-base sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:bg-white"
                      />
                      <input
                        type="text"
                        autoComplete="address-level1"
                        value={stateCode}
                        onChange={(e) => setStateCode(e.target.value)}
                        placeholder="State"
                        className="col-span-1 min-h-[44px] px-2 py-2 bg-slate-50 border border-slate-200 rounded-xl text-base sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:bg-white"
                      />
                      <input
                        type="text"
                        autoComplete="postal-code"
                        inputMode="numeric"
                        value={zip}
                        onChange={(e) => setZip(e.target.value)}
                        placeholder="ZIP"
                        className="col-span-2 min-h-[44px] px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-base sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:bg-white"
                      />
                    </div>
                  </div>
                )}
              </div>

              <div>
                <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block mb-1">
                  Visitor Notes (Optional)
                </label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="How they heard about the group, prayer requests, or follow-up notes..."
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-base sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:bg-white resize-none"
                />
              </div>

              {/* Planning Center Actions */}
              <div className="p-4 rounded-2xl bg-indigo-50/60 border border-indigo-100 space-y-3">
                <p className="text-[11px] font-black uppercase tracking-wider text-indigo-700 flex items-center gap-1.5">
                  <Sparkles size={13} /> Planning Center Sync Options
                </p>
                <p className="text-[11px] text-slate-600 leading-relaxed">
                  Automatically matches existing profiles or creates a new person in <strong>Planning Center People</strong>.
                </p>
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={addToGroup}
                    onChange={(e) => setAddToGroup(e.target.checked)}
                    className="mt-0.5 w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                  />
                  <span className="text-xs font-semibold text-slate-700 flex items-center gap-1">
                    <Users size={13} className="text-indigo-500 shrink-0" />
                    Add to <strong>{groupName}</strong> group roster
                  </span>
                </label>

                {workflows.length > 0 && (
                  <div>
                    <label className="text-[11px] font-bold text-slate-600 flex items-center gap-1.5 mb-1">
                      <GitBranch size={12} className="text-indigo-500" /> Enroll in PCO Workflow
                    </label>
                    <select
                      value={enrollInWorkflowId}
                      onChange={(e) => setEnrollInWorkflowId(e.target.value)}
                      className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-white border border-indigo-200 text-base sm:text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    >
                      <option value="">None — do not enroll in a workflow</option>
                      {workflows.map((w) => (
                        <option key={w.id} value={w.id}>{w.name}</option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            </form>
          )}
        </div>

        {/* Footer for New Visitor Form (with iOS safe-area padding) */}
        {tab === 'new' && (
          <div className="px-5 sm:px-6 pt-3.5 pb-[calc(1rem+env(safe-area-inset-bottom))] border-t border-slate-100 bg-slate-50/70 flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[48px] px-4 rounded-2xl text-xs font-bold text-slate-500 hover:bg-slate-200/70 active:bg-slate-200 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="new-visitor-form"
              className="flex-1 min-h-[48px] px-5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 text-white text-sm font-bold shadow-lg shadow-indigo-200 flex items-center justify-center gap-2 transition-all active:scale-[0.99]"
            >
              <Check size={17} /> Add Visitor to Event
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
