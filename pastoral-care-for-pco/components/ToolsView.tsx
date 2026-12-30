import React, { useState, useEffect, useCallback, useRef, lazy } from 'react';
import type { EmailBlock } from './EmailBuilder';
import { Drawer } from './Drawer';
import { pcoService } from '../services/pcoService';
import { firestore } from '../services/firestoreService';
import { storage } from '../services/firebase';
import { ref as storageRef, uploadBytesResumable, getDownloadURL } from 'firebase/storage';
import { hasModuleAccess } from '../services/permissionService';

const EmailBuilder = lazy(() => import('./EmailBuilder').then(m => ({ default: m.EmailBuilder })));
const TemplateSettingsEditor = lazy(() => import('./TemplateSettingsEditor').then(m => ({ default: m.TemplateSettingsEditor })));
const EmailPreview = lazy(() => import('./EmailPreview').then(m => ({ default: m.EmailPreview })));
const DataChartSelector = lazy(() => import('./DataChartSelector').then(m => ({ default: m.DataChartSelector })));
const PollsManager = lazy(() => import('./PollsManager').then(m => ({ default: m.PollsManager })));
const WebsiteWidgetsManager = lazy(() => import('./WebsiteWidgetsManager').then(m => ({ default: m.WebsiteWidgetsManager })));
const SiteBuilderView = lazy(() => import('./site-builder/SiteBuilderView').then(m => ({ default: m.SiteBuilderView })));
const NotesManager = lazy(() => import('./NotesManager').then(m => ({ default: m.NotesManager })));
const PcoImportModal = lazy(() => import('./PcoImportModal').then(m => ({ default: m.PcoImportModal })));
const MessagingModule = lazy(() => import('./MessagingModule'));
const QrCodeGenerator = lazy(() => import('./QrCodeGenerator'));
const FileManager = lazy(() => import('./FileManager').then(m => ({ default: m.FileManager })));
const FormsManager = lazy(() => import('./FormsManager').then(m => ({ default: m.FormsManager })));
const BulletinManager = lazy(() => import('./BulletinManager').then(m => ({ default: m.BulletinManager })));
const ChurchHelperView = lazy(() => import('./ChurchHelperView').then(m => ({ default: m.ChurchHelperView })));
const NewsletterWidgetManager = lazy(() => import('./NewsletterWidgetManager').then(m => ({ default: m.NewsletterWidgetManager })));
const VoiceToolView = lazy(() => import('./VoiceToolView').then(m => ({ default: m.VoiceToolView })));
const EmailTemplateGalleryModal = lazy(() => import('./EmailTemplateGalleryModal').then(m => ({ default: m.EmailTemplateGalleryModal })));
import type { SelectedEmailTemplatePayload } from './EmailTemplateGalleryModal';
import { SEQUENCE_EMAIL_TEMPLATES } from '../constants/emailTemplates';
import { EmailCampaign, TemplateSettings, SavedEmailTemplate, PcoList, Church, User, EmailUnsubscribe, SmsOptOut, hasBroadcastAccess, TenantFile } from '../types';
import { 
  Trash2, Eye, Pencil, Loader2, X, UserMinus, Search, Copy, BarChart2, MessageSquare, Phone,
  Mail, CheckCircle, Circle, ChevronUp, ChevronDown, Clock, Calendar, Plus, Send, ArrowLeft, AlignLeft, Users, AtSign, FileText, Smartphone, ExternalLink, Sparkles,
  Inbox, Megaphone, KeyRound, ChartColumn, ArrowRight, MessageSquareText, Bookmark, History, LayoutTemplate, AlertTriangle, Archive, ShieldAlert
} from 'lucide-react';
import { ToolPage, ToolHeader, ToolTabs, ToolButton, ToolEmptyState, TOOL_META } from './tool-shell';


// ─── Mobile SMS Banner ─────────────────────────────────────────────────────

const MobileSmsBanner: React.FC<{ url: string }> = ({ url }) => {
    const [copied, setCopied] = React.useState(false);
    const handleCopy = async () => {
        try { await navigator.clipboard.writeText(url); }
        catch { /* fallback */ const el = document.createElement('textarea'); el.value = url; document.body.appendChild(el); el.select(); document.execCommand('copy'); document.body.removeChild(el); }
        setCopied(true);
        setTimeout(() => setCopied(false), 2500);
    };
    return (
        <div className="shrink-0 flex items-center gap-3 px-4 py-2 bg-indigo-50 dark:bg-indigo-900/20 border-b border-indigo-200 dark:border-indigo-800">
            <Smartphone size={15} className="text-indigo-500 dark:text-indigo-400 shrink-0" aria-hidden="true" />
            <p className="text-xs text-indigo-700 dark:text-indigo-300 font-semibold flex-1">
                <strong>Mobile Staff App</strong> — Share this link for an optimized phone experience:
                <span className="ml-1.5 font-mono text-indigo-600 dark:text-indigo-400">{url}</span>
            </p>
            <button
                onClick={handleCopy}
                className={`shrink-0 flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-bold transition ${
                    copied ? 'bg-emerald-500 text-white' : 'bg-indigo-200 dark:bg-indigo-800 text-indigo-700 dark:text-indigo-200 hover:bg-indigo-300 dark:hover:bg-indigo-700'
                }`}
            >
                {copied ? <CheckCircle size={12} /> : <Copy size={12} />}
                {copied ? 'Copied!' : 'Copy'}
            </button>
            <a
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                className="shrink-0 flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white transition"
            >
                <ExternalLink size={12} /> Open
            </a>
        </div>
    );
};

// ─── Helpers ───────────────────────────────────────────────────────────────

const DEFAULT_TEMPLATE: TemplateSettings = {
  primaryColor: '#4f46e5',
  textColor: '#1f2937',
  backgroundColor: '#ffffff',
  canvasColor: '#f4f4f5',
  cardStyle: 'cards',
  headerStyle: 'minimal',
  linkColor: '#2563eb',
  fontFamily: 'sans-serif',
  header: '',
  footer: '© 2026 Church Name · Unsubscribe',
  showLogo: true,
};

const ALL_MERGE_TAGS = [
  { tag: '{firstName}', label: 'First Name' },
  { tag: '{lastName}', label: 'Last Name' },
  { tag: '{fullName}', label: 'Full Name' },
  { tag: '{email}', label: 'Email' },
  { tag: '{phone}', label: 'Phone' },
  { tag: '{city}', label: 'City' },
  { tag: '{state}', label: 'State' },
  { tag: '{birthday}', label: 'Birthday' },
  { tag: '{anniversary}', label: 'Anniversary' },
];

export const newCampaign = (churchId: string, name: string, churchName?: string, brandKit?: TemplateSettings): EmailCampaign => ({
  id: `email_${Date.now()}`,
  churchId,
  name,
  status: 'draft',
  subject: name,
  previewText: '',
  blocks: [],
  templateSettings: {
    ...DEFAULT_TEMPLATE,
    churchName: churchName || '',
    footer: `© ${new Date().getFullYear()} ${churchName || 'Church Name'}`,
    ...(brandKit || {}),
  },
  createdAt: Date.now(),
  updatedAt: Date.now()
});

const STATUS_LABELS: Record<string, { label: string; color: string }> = {
  draft:     { label: 'Draft',     color: 'bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300' },
  scheduled: { label: 'Scheduled', color: 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400' },
  sent:      { label: 'Sent',      color: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400' },
  failed:    { label: 'Failed',    color: 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400' },
};

// ─── Sub-components ─────────────────────────────────────────────────────────

interface AccordionSectionProps {
  id: string;
  title: string;
  subtitle: string;
  icon: React.ReactNode;
  isComplete: boolean;
  isOpen: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}

const AccordionSection: React.FC<AccordionSectionProps> = ({
  title, subtitle, icon: _icon, isComplete, isOpen, onToggle, children
}) => (
  <div className="border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden mb-3">
    <button
      className="w-full flex items-center gap-3 p-4 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 transition text-left"
      onClick={onToggle}
    >
      {isComplete
        ? <CheckCircle size={20} className="text-emerald-500 shrink-0" />
        : <Circle size={20} className="text-slate-300 dark:text-slate-600 shrink-0" />
      }
      <div className="flex-grow">
        <div className="font-semibold text-sm text-slate-900 dark:text-slate-100">{title}</div>
        <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{subtitle}</div>
      </div>
      {isOpen
        ? <ChevronUp size={16} className="text-slate-400 shrink-0" />
        : <ChevronDown size={16} className="text-slate-400 shrink-0" />
      }
    </button>
    {isOpen && (
      <div className="border-t border-slate-200 dark:border-slate-700 p-4 bg-white dark:bg-slate-800">
        {children}
      </div>
    )}
  </div>
);

// ─── Campaign Preview Modal ──────────────────────────────────────────────────

const CampaignPreviewModal: React.FC<{ campaign: EmailCampaign; onClose: () => void; churchLogoUrl?: string }> = ({ campaign, onClose, churchLogoUrl }) => {
  const blocks = (campaign.blocks || []) as EmailBlock[];
  const settings: TemplateSettings = campaign.templateSettings || DEFAULT_TEMPLATE;
  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black/60 backdrop-blur-sm" onClick={onClose}>
      <div
        className="relative flex flex-col w-full max-w-2xl mx-auto my-8 flex-1 max-h-[calc(100vh-4rem)] rounded-2xl shadow-2xl overflow-hidden bg-white dark:bg-slate-900"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shrink-0">
          <div className="min-w-0">
            <p className="font-bold text-slate-900 dark:text-white text-sm truncate">{campaign.subject || campaign.name}</p>
            {campaign.fromName && (
              <p className="text-xs text-slate-400 dark:text-slate-500 truncate">
                From: {campaign.fromName} &lt;{campaign.fromEmail}&gt;
              </p>
            )}
          </div>
          <button
            onClick={onClose}
            title="Close preview"
            className="ml-4 p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition shrink-0"
          >
            <X size={18} />
          </button>
        </div>
        {/* Scrollable preview body */}
        <div className="flex-1 overflow-y-auto bg-slate-100 dark:bg-slate-950 p-4">
          {blocks.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-40 text-slate-400">
              <Mail size={32} className="mb-2 opacity-40" />
              <p className="text-sm">No content blocks yet</p>
            </div>
          ) : (
            <div className="rounded-xl overflow-hidden">
              <EmailPreview
                blocks={blocks}
                settings={settings}
                churchLogoUrl={churchLogoUrl}
                contentType={campaign.contentType}
                content={campaign.content}
                showViewportToggle
                subject={campaign.subject}
                previewText={campaign.previewText}
                fromName={campaign.fromName}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

// ─── Schedule Modal ───────────────────────────────────────────────────────────

const ScheduleModal: React.FC<{
  onConfirm: (scheduledAt: number, recurringFrequency?: 'daily' | 'weekly' | 'monthly') => void;
  onCancel: () => void;
  isScheduling: boolean;
}> = ({ onConfirm, onCancel, isScheduling }) => {
  // Default to tomorrow at 9am local time
  const defaultDt = () => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    d.setHours(9, 0, 0, 0);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };
  const [dateTime, setDateTime] = useState(defaultDt);
  const [frequency, setFrequency] = useState<'none' | 'daily' | 'weekly' | 'monthly'>('none');

  const handleConfirm = () => {
    const ts = new Date(dateTime).getTime();
    if (isNaN(ts) || ts <= Date.now()) {
      alert('Please choose a time in the future.');
      return;
    }
    onConfirm(ts, frequency === 'none' ? undefined : frequency);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm" onClick={onCancel}>
      <div
        className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl p-6 w-full max-w-sm mx-4"
        onClick={e => e.stopPropagation()}
      >
        <h3 className="text-base font-bold text-slate-900 dark:text-white mb-1 flex items-center gap-2">
          <Clock size={16} className="text-amber-500" /> Schedule Email
        </h3>
        <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
          Analytics widgets will automatically refresh with live data before sending.
        </p>
        <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Send Date &amp; Time</label>
        <input
          type="datetime-local"
          value={dateTime}
          onChange={e => setDateTime(e.target.value)}
          min={new Date().toISOString().slice(0, 16)}
          title="Send date and time"
          placeholder="Select date and time"
          className="w-full text-sm border border-slate-200 dark:border-slate-600 rounded-lg px-3 py-2 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-amber-500 mb-4"
        />
        
        <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Repeat Options</label>
        <select
          value={frequency}
          onChange={e => setFrequency(e.target.value as any)}
          title="Repeat options"
          className="w-full text-sm border border-slate-200 dark:border-slate-600 rounded-lg px-3 py-2 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-amber-500 mb-6"
        >
          <option value="none">Does not repeat</option>
          <option value="daily">Daily</option>
          <option value="weekly">Weekly</option>
          <option value="monthly">Monthly</option>
        </select>

        <div className="flex gap-2">
          <button
            onClick={onCancel}
            className="flex-1 py-2 text-sm text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 rounded-xl hover:bg-slate-200 dark:hover:bg-slate-700 transition font-medium"
          >
            Cancel
          </button>
          <button
            onClick={handleConfirm}
            disabled={isScheduling}
            className="flex-1 flex items-center justify-center gap-2 py-2 text-sm font-semibold bg-amber-500 hover:bg-amber-600 disabled:bg-amber-300 text-white rounded-xl transition"
          >
            {isScheduling ? <><Loader2 size={13} className="animate-spin" /> Scheduling…</> : <><Calendar size={13} /> Schedule</>}
          </button>
        </div>
      </div>
    </div>
  );
};


interface CampaignListViewProps {
  churchId: string;
  church?: Church;
  campaigns: EmailCampaign[];
  isLoading: boolean;
  onOpen: (c: EmailCampaign) => void;
  onPreview: (c: EmailCampaign) => void;
  onDelete: (id: string) => void;
  onDuplicate: (c: EmailCampaign) => void;
  onSaveAsTemplate: (c: EmailCampaign) => void;
  onStartFromLastSent: () => void;
  onOpenGallery: () => void;
  onCreate: () => void;
}

const CampaignListView: React.FC<CampaignListViewProps & { setIsQuickSendOpen: (v: boolean) => void }> = ({
  churchId, church, campaigns, isLoading, onOpen, onPreview, onDelete, onDuplicate, onSaveAsTemplate, onStartFromLastSent, onOpenGallery, onCreate, setIsQuickSendOpen
}) => {
  const [tab, setTab] = React.useState<'all' | 'draft' | 'scheduled' | 'sent'>('draft');
  const lastSentCampaign = React.useMemo(() => {
    const sent = campaigns.filter(c => c.status === 'sent');
    if (sent.length === 0) return null;
    return sent.sort((a, b) => (b.sentAt || b.updatedAt || 0) - (a.sentAt || a.updatedAt || 0))[0];
  }, [campaigns]);
  const filtered = tab === 'all' ? campaigns : campaigns.filter(c => c.status === tab);
  const counts = {
    all: campaigns.length,
    draft: campaigns.filter(c => c.status === 'draft').length,
    scheduled: campaigns.filter(c => c.status === 'scheduled').length,
    sent: campaigns.filter(c => c.status === 'sent').length,
  };

  const now = new Date();
  const currentMonth = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
  const localMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const usage = church?.emailUsage || {};
  const currentUsage = usage[currentMonth] ?? usage[localMonth] ?? 0;
  const emailBlocks = currentUsage > 0 ? Math.ceil(currentUsage / 1000) : 0;
  const emailCostUsd = emailBlocks * 3;

  return (
    <ToolPage>
      <ToolHeader
        tool="emails"
        actions={
          <>
            <ToolButton variant="secondary" icon={LayoutTemplate} onClick={onOpenGallery}>
              Templates
            </ToolButton>
            <ToolButton variant="secondary" icon={Send} onClick={() => setIsQuickSendOpen(true)}>
              Quick Send Email
            </ToolButton>
            <ToolButton variant="primary" icon={Plus} onClick={onOpenGallery}>
              Create Campaign
            </ToolButton>
          </>
        }
      />

      {/* Start from Last Sent shortcut */}
      {lastSentCampaign && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200/70 dark:border-indigo-800/60">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-white dark:bg-slate-900 border border-indigo-200/70 dark:border-indigo-800 flex items-center justify-center text-indigo-600 dark:text-indigo-400 shrink-0">
              <History size={16} />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-bold text-indigo-950 dark:text-indigo-100">
                Start from last week’s email
              </div>
              <div className="text-[11px] text-indigo-700/80 dark:text-indigo-300/80 truncate">
                Reuse layout &amp; settings from “{lastSentCampaign.subject || lastSentCampaign.name}”
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onStartFromLastSent}
            className="shrink-0 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition shadow-xs"
          >
            <Copy size={12} /> Start from Last Sent
          </button>
        </div>
      )}

      <div className="flex flex-col lg:flex-row gap-8 items-start">
        {/* Main Content Column */}
        <div className="flex-1 w-full min-w-0">
          {/* Tabs */}
          <ToolTabs
            ariaLabel="Filter campaigns by status"
            className="mb-5"
            value={tab}
            onChange={setTab}
            tabs={[
              { value: 'all', label: 'All', count: counts.all },
              { value: 'draft', label: 'Drafts', count: counts.draft },
              { value: 'scheduled', label: 'Scheduled', count: counts.scheduled },
              { value: 'sent', label: 'Sent', count: counts.sent },
            ]}
          />

      {/* Campaign list */}
      {isLoading ? (
        <div className="flex items-center justify-center h-40 text-slate-400 dark:text-slate-500">
          <Loader2 size={24} className="animate-spin mr-2" /> Loading campaigns…
        </div>
      ) : filtered.length === 0 ? (
        <ToolEmptyState
          icon={Mail}
          title={tab === 'sent' ? 'No sent emails yet' : tab === 'scheduled' ? 'No scheduled emails' : tab === 'draft' ? 'No drafts' : 'No email campaigns yet'}
          description={tab !== 'sent' ? 'Create your first email to get started' : undefined}
          action={tab !== 'sent' ? (
            <ToolButton variant="primary" icon={Plus} onClick={onCreate}>Create New</ToolButton>
          ) : undefined}
        />
      ) : (
        <div className="space-y-3">
          {filtered.map(c => {
            const statusInfo = STATUS_LABELS[c.status] || STATUS_LABELS.draft;
            return (
              <div
                key={c.id}
                className="flex items-center gap-4 p-4 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl hover:border-indigo-300 dark:hover:border-indigo-600 transition cursor-pointer group"
                onClick={() => onOpen(c)}
              >
                <div className="w-10 h-10 rounded-xl bg-indigo-50 dark:bg-indigo-900/30 flex items-center justify-center shrink-0">
                  <Mail size={18} className="text-indigo-500" />
                </div>
                <div className="flex-grow min-w-0">
                  <div className="font-semibold text-slate-900 dark:text-white truncate">{c.subject || c.name || 'Untitled'}</div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap gap-x-2">
                    {c.toListName && <span>To: {c.toListName}</span>}
                    <span>· {(c.blocks?.length || 0)} block{(c.blocks?.length || 0) !== 1 ? 's' : ''}</span>
                    {c.status === 'sent' && c.sentAt && (
                      <span className="text-emerald-600 dark:text-emerald-400">
                        · Sent {new Date(c.sentAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                      </span>
                    )}
                    {c.status === 'scheduled' && c.scheduledAt && (
                      <span className="text-amber-600 dark:text-amber-400">
                        {c.recurringFrequency ? `· Repeats ${c.recurringFrequency}. Next: ` : '· Scheduled for '}
                        {new Date(c.scheduledAt).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
                      </span>
                    )}
                    {c.status === 'failed' && c.lastError && (
                      <span className="text-red-500" title={c.lastError}>· Failed</span>
                    )}
                  </div>
                </div>
                <span className={`text-xs font-semibold px-2.5 py-1 rounded-full shrink-0 ${statusInfo.color}`}>
                  {statusInfo.label}
                </span>
                <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition shrink-0">
                  <button
                    onClick={e => { e.stopPropagation(); onPreview(c); }}
                    className="p-1.5 text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700 transition"
                    title="Preview"
                  >
                    <Eye size={14} />
                  </button>
                  <button
                    onClick={e => { e.stopPropagation(); onOpen(c); }}
                    className="p-1.5 text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700 transition"
                    title="Edit"
                  >
                    <Pencil size={14} />
                  </button>
                  <button
                    onClick={e => { e.stopPropagation(); onSaveAsTemplate(c); }}
                    className="p-1.5 text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700 transition"
                    title="Save as Template"
                  >
                    <Bookmark size={14} />
                  </button>
                  <button
                    onClick={e => { e.stopPropagation(); onDuplicate(c); }}
                    className="p-1.5 text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700 transition"
                    title="Duplicate"
                  >
                    <Copy size={14} />
                  </button>
                  <button
                    onClick={e => { e.stopPropagation(); onDelete(c.id); }}
                    className="p-1.5 text-slate-400 hover:text-red-500 rounded-lg hover:bg-red-50 dark:hover:bg-red-900/20 transition"
                    title="Delete"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
      </div>

      {/* Sidebar */}
      <div className="w-full lg:w-72 shrink-0 space-y-4">
        <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl p-5 shadow-sm">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2 mb-4">
            <BarChart2 size={16} className="text-indigo-500" /> Monthly Email Usage
          </h3>
          
          <div className="flex items-end justify-between mb-2">
            <div className="text-3xl font-black text-slate-900 dark:text-white tracking-tight">
              {currentUsage.toLocaleString()}
            </div>
            <div className="text-xs font-bold text-indigo-600 dark:text-indigo-400 mb-1">
              ${emailCostUsd.toFixed(2)} est.
            </div>
          </div>

          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-900/50 px-2.5 py-2 rounded-lg mt-3">
            Billed at <strong className="text-slate-700 dark:text-slate-300">$3.00 per 1,000 emails</strong> ({emailBlocks} {emailBlocks === 1 ? 'block' : 'blocks'} this month). No monthly send limit.
          </p>
        </div>

        <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl p-5 shadow-sm">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-4">Overview</h3>
          <div className="space-y-3">
            <div className="flex items-center justify-between text-sm">
              <span className="text-slate-500 dark:text-slate-400 font-medium">Sent Campaigns</span>
              <span className="font-bold text-slate-900 dark:text-white">{counts.sent}</span>
            </div>
            <div className="flex items-center justify-between text-sm">
              <span className="text-slate-500 dark:text-slate-400 font-medium">Draft & Scheduled</span>
              <span className="font-bold text-slate-900 dark:text-white">{counts.draft}</span>
            </div>
            <div className="flex items-center justify-between text-sm pt-3 border-t border-slate-100 dark:border-slate-700/50">
              <span className="text-slate-500 dark:text-slate-400 font-medium">Total Campaigns</span>
              <span className="font-bold text-slate-900 dark:text-white">{counts.all}</span>
            </div>
          </div>
        </div>
      </div>
      </div>
    </ToolPage>
  );
};

// ─── Email Editor View ───────────────────────────────────────────────────────

type EditorPanel = 'config' | 'builder' | 'preview' | 'stats';

interface EmailEditorProps {
  campaign: EmailCampaign;
  churchId: string;
  church?: Church;
  onBack: () => void;
  onSave: (updates: Partial<EmailCampaign>) => void;
  onSend: () => void;
  onSendTest: () => void;
  onSchedule: () => void;
  isSending: boolean;
  isScheduled: boolean;
  onLogoUploaded?: (logoUrl: string) => void;
  onLogoRemoved?: () => void;
  onBrandKitSaved?: (brandKit: TemplateSettings) => void;
  onSaveAsTemplate?: (campaign: EmailCampaign) => void;
}

const EmailEditor: React.FC<EmailEditorProps> = ({
  campaign, churchId, church, onBack, onSave, onSend, onSendTest, onSchedule, isSending, isScheduled,
  onLogoUploaded, onLogoRemoved, onBrandKitSaved, onSaveAsTemplate,
}) => {
  const [logoUploading, setLogoUploading] = useState(false);

  const handleSaveBrandDefault = useCallback(async (brandKit: TemplateSettings) => {
    await firestore.updateChurch(churchId, { emailBrandKit: brandKit });
    onBrandKitSaved?.(brandKit);
  }, [churchId, onBrandKitSaved]);

  // Upload a new church logo to Firebase Storage, then persist the URL to Firestore
  const handleLogoUpload = useCallback(async (file: File) => {
    setLogoUploading(true);
    try {
      const ext = file.name.split('.').pop() || 'png';
      const path = `church_logos/${churchId}/logo_${Date.now()}.${ext}`;
      const sRef = storageRef(storage, path);
      await new Promise<void>((resolve, reject) => {
        const task = uploadBytesResumable(sRef, file);
        task.on('state_changed', () => {}, reject, () => resolve());
      });
      const logoUrl = await getDownloadURL(sRef);
      await firestore.updateChurch(churchId, { logoUrl });
      onLogoUploaded?.(logoUrl);
    } catch (e) {
      console.error('[ToolsView] Logo upload failed:', e);
      alert('Logo upload failed. Please try again.');
    } finally {
      setLogoUploading(false);
    }
  }, [churchId, onLogoUploaded]);

  // Remove church logo from Firestore (does not delete from Storage to preserve old emails)
  const handleLogoRemove = useCallback(async () => {
    try {
      await firestore.updateChurch(churchId, { logoUrl: undefined });
      onLogoRemoved?.();
    } catch (e) {
      console.error('[ToolsView] Logo remove failed:', e);
    }
  }, [churchId, onLogoRemoved]);

  // Determine if the church has a configured From address (shared OR custom domain)
  // In both cases the From email is locked to what's set in Mail Settings.
  const isLockedMode = !!church?.emailSettings?.fromEmail;
  const isCustomMode = church?.emailSettings?.mode === 'custom';
  // Keep isSharedMode for the badge label
  const isSharedMode = church?.emailSettings?.mode === 'shared' && isLockedMode;
  const lockedFromEmail = church?.emailSettings?.fromEmail || '';

  const senders = React.useMemo(() => {
    const list = [];
    if (church?.emailSettings?.fromEmail) {
      list.push({
        name: church.emailSettings.fromName || church.name || '',
        email: church.emailSettings.fromEmail
      });
    }
    (church?.emailSettings?.additionalSenders || []).forEach(s => {
      if (s.name && s.email) list.push(s);
    });
    return list;
  }, [church]);

  // If a configured From email exists and the campaign doesn't have it set yet, pre-apply it
  const initialCampaign: EmailCampaign = React.useMemo(() => {
    if (isLockedMode) {
      return {
        ...campaign,
        fromEmail: lockedFromEmail,
        fromName: campaign.fromName || church?.emailSettings?.fromName || church?.name || '',
      };
    }
    return campaign;
  }, [campaign.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const [localCampaign, setLocalCampaign] = useState<EmailCampaign>(initialCampaign);
  const [panel, setPanel] = useState<EditorPanel>('config');
  const [openSection, setOpenSection] = useState<string | null>('to');
  const [pcoLists, setPcoLists] = useState<PcoList[]>([]);
  const [pcoGroups, setPcoGroups] = useState<{ id: string; name: string; memberCount: number }[]>([]);
  const [toTab, setToTab] = useState<'lists' | 'groups' | 'subscribers'>(
    initialCampaign.toListId === 'newsletter_subscribers'
      ? 'subscribers'
      : initialCampaign.toGroupId
        ? 'groups'
        : 'lists'
  );
  const [loadingLists, setLoadingLists] = useState(false);
  const [loadingGroups, setLoadingGroups] = useState(false);
  const [subscriberCount, setSubscriberCount] = useState<number | null>(null);
  const [loadingSubscribers, setLoadingSubscribers] = useState(false);
  const [lastSaved, setLastSaved] = useState<number | null>(null);

  const [emailStats, setEmailStats] = useState<any>(null);
  const [statsMetadata, setStatsMetadata] = useState<any>(null);
  const [loadingStats, setLoadingStats] = useState(false);
  const [statsError, setStatsError] = useState<string | null>(null);

  useEffect(() => {
    if (panel === 'stats' && localCampaign.status === 'sent') {
      if (!emailStats && !loadingStats && statsError === null) {
        setLoadingStats(true);
        setStatsError(null);
        const apiBaseUrl = process.env.NODE_ENV === 'production' 
          ? 'https://pastoralcare.barnabassoftware.com' 
          : 'http://localhost:8080';
        fetch(`${apiBaseUrl}/email/stats`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ campaignId: localCampaign.id, churchId })
        })
          .then(res => res.json().then(data => {
              if (!res.ok) throw new Error(data.error);
              setEmailStats(data.stats);
              setStatsMetadata({ source: data.source, campaign: data.campaign });
          }))
          .catch(err => setStatsError(err.message))
          .finally(() => setLoadingStats(false));
      }
    }
  }, [panel, localCampaign.id, localCampaign.status, churchId, emailStats, loadingStats, statsError]);

  // Drawers (for block builder internals)
  const [isSettingsDrawerOpen, setIsSettingsDrawerOpen] = useState(false);
  const [isPcoDrawerOpen, setIsPcoDrawerOpen] = useState(false);
  const [isDataChartDrawerOpen, setIsDataChartDrawerOpen] = useState(false);
  const [isPastoralCareDrawerOpen, setIsPastoralCareDrawerOpen] = useState(false);

  const contentTextareaRef = useRef<HTMLTextAreaElement>(null);

  const insertAtCursor = (text: string) => {
    const el = contentTextareaRef.current;
    if (!el) {
      update({ content: (localCampaign.content || '') + text });
      return;
    }
    const start = el.selectionStart ?? (localCampaign.content || '').length;
    const end = el.selectionEnd ?? start;
    const before = (localCampaign.content || '').slice(0, start);
    const after = (localCampaign.content || '').slice(end);
    const newContent = before + text + after;
    update({ content: newContent });
    requestAnimationFrame(() => {
      el.focus();
      const pos = start + text.length;
      el.setSelectionRange(pos, pos);
    });
  };

  // Keep onSave ref up to date to avoid stale closure in update callback
  const onSaveRef = React.useRef(onSave);
  React.useEffect(() => { onSaveRef.current = onSave; }, [onSave]);

  // Auto-save on change — uses ref so setBlocks never captures stale onSave
  const update = useCallback((patch: Partial<EmailCampaign>) => {
    setLocalCampaign(prev => ({ ...prev, ...patch, updatedAt: Date.now() }));
    onSaveRef.current(patch);
    setLastSaved(Date.now());
  }, []); // stable — never re-created

  // Load PCO Lists when "To" section is opened on the Lists tab
  useEffect(() => {
    if (openSection === 'to' && toTab === 'lists') {
      setLoadingLists(true);
      pcoService.getPeopleLists(churchId).then(raw => {
        const mapped: PcoList[] = (raw || []).map((item: any) => ({
          id: item.id,
          name: item.attributes?.name || 'Unnamed List',
          totalPeople: item.attributes?.total_people || 0,
          status: item.attributes?.status || 'active'
        }));
        setPcoLists(mapped);
        setLoadingLists(false);
      }).catch(() => setLoadingLists(false));
    }
  }, [openSection, toTab, churchId]);

  // Load PCO Groups when the Groups tab is selected
  useEffect(() => {
    if (openSection === 'to' && toTab === 'groups') {
      setLoadingGroups(true);
      pcoService.getGroups(churchId).then(raw => {
        const mapped = (raw || []).map((item: any) => ({
          id: item.id,
          name: item.attributes?.name || 'Unnamed Group',
          memberCount: item.attributes?.memberships_count ?? item.attributes?.member_count ?? 0,
        }));
        setPcoGroups(mapped);
        setLoadingGroups(false);
      }).catch(() => setLoadingGroups(false));
    } else if (openSection === 'to' && toTab === 'subscribers') {
      setLoadingSubscribers(true);
      firestore.getNewsletterSubscribers(churchId).then(subs => {
        const active = subs.filter(s => s.status === 'active');
        setSubscriberCount(active.length);
        setLoadingSubscribers(false);
      }).catch(() => setLoadingSubscribers(false));
    }
  }, [openSection, toTab, churchId]);

  const toggleSection = (id: string) => setOpenSection(prev => prev === id ? null : id);

  const isNewsletterSubscribers = localCampaign.toListId === 'newsletter_subscribers';
  const isToComplete = !!(localCampaign.toListId || localCampaign.toGroupId);
  const toRecipientLabel = isNewsletterSubscribers
    ? (subscriberCount !== null ? `Newsletter Subscribers (${subscriberCount} active)` : 'Newsletter Subscribers (All Active)')
    : localCampaign.toGroupId && localCampaign.toGroupName
      ? `Group: ${localCampaign.toGroupName}`
      : localCampaign.toListId && localCampaign.toListName
        ? `List: ${localCampaign.toListName}`
        : localCampaign.toListId || localCampaign.toGroupId || '';
  const isFromComplete = !!(localCampaign.fromName && localCampaign.fromEmail);
  const isSubjectComplete = !!(localCampaign.subject?.trim());
  const isSendTimeComplete = !!(localCampaign.sendAt !== undefined);
  const isContentComplete = (localCampaign.contentType === 'html' || localCampaign.contentType === 'text') ? !!localCampaign.content?.trim() : (localCampaign.blocks?.length || 0) > 0;
  const canSend = isFromComplete && isSubjectComplete;

  const scheduleMode = localCampaign.sendAt === null ? 'now' : 'schedule';

  const handlePcoInsert = (newBlocks: EmailBlock[]) => {
    const mergedBlocks = [...(localCampaign.blocks || []) as EmailBlock[], ...newBlocks];
    update({ blocks: mergedBlocks });
    setIsPcoDrawerOpen(false);
  };

  const blocks = (localCampaign.blocks || []) as EmailBlock[];
  const blocksRef = useRef<EmailBlock[]>(blocks);
  blocksRef.current = blocks;
  const setBlocks = useCallback((fn: React.SetStateAction<EmailBlock[]>) => {
    const newBlocks = typeof fn === 'function' ? fn(blocksRef.current) : fn;
    blocksRef.current = newBlocks;
    update({ blocks: newBlocks });
  }, [update]);

  const settings: TemplateSettings = localCampaign.templateSettings || DEFAULT_TEMPLATE;

  return (
    <div className="flex flex-col h-full">
      {/* ─── Header Bar ─── */}
      <div className="flex items-center justify-between px-6 py-3 border-b border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shrink-0">
        <div className="flex items-center gap-3">
          <button
            onClick={onBack}
            title="Back to email list"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
          >
            <ArrowLeft size={18} />
          </button>
          <div className="flex items-center gap-2 text-sm text-slate-500 dark:text-slate-400">
            <span className="font-medium cursor-pointer hover:text-indigo-600" onClick={onBack}>Emails</span>
            <ChevronDown size={14} className="-rotate-90" />
            <span className="font-semibold text-slate-900 dark:text-white">{localCampaign.name}</span>
          </div>
          {lastSaved && (
            <span className="text-[10px] font-medium text-emerald-500 flex items-center gap-1">
              <CheckCircle size={11} /> Saved
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {/* Panel tabs */}
          <div className="flex items-center bg-slate-100 dark:bg-slate-800 rounded-xl p-1 mr-2">
            {(['config', 'builder', 'preview', 'stats'] as EditorPanel[]).map(p => (
              <button
                key={p}
                onClick={() => setPanel(p)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize transition flex items-center gap-1.5 ${
                  panel === p
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-300'
                }`}
              >
                {p === 'config' && <AlignLeft size={12} />}
                {p === 'builder' && <Pencil size={12} />}
                {p === 'preview' && <Eye size={12} />}
                {p === 'stats' && <BarChart2 size={12} />}
                {p}
              </button>
            ))}
          </div>
          {onSaveAsTemplate && (
            <button
              className="px-3 py-2 text-xs text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-700 transition font-semibold flex items-center gap-1.5"
              onClick={() => onSaveAsTemplate(localCampaign)}
              title="Save this email as a reusable template"
            >
              <Bookmark size={13} /> Save Template
            </button>
          )}
          <button
            className="px-3 py-2 text-sm text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-700 transition font-medium"
            onClick={onSendTest}
          >
            Send Test
          </button>
          {/* Schedule button */}
          {!isScheduled && (
            <button
              onClick={onSchedule}
              disabled={!canSend || isSending}
              className={`flex items-center gap-2 px-3 py-2 text-sm font-semibold rounded-xl transition border ${
                canSend && !isSending
                  ? 'border-amber-400 text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-900/20 hover:bg-amber-100 dark:hover:bg-amber-900/40'
                  : 'border-slate-200 dark:border-slate-700 text-slate-400 cursor-not-allowed'
              }`}
            >
              <Clock size={14} /> Schedule
            </button>
          )}
          {/* Send Now button */}
          <button
            onClick={onSend}
            disabled={!canSend || isSending}
            className={`flex items-center gap-2 px-4 py-2 text-sm font-semibold rounded-xl transition ${
              canSend && !isSending
                ? 'bg-indigo-600 hover:bg-indigo-700 text-white shadow-sm'
                : 'bg-slate-200 dark:bg-slate-700 text-slate-400 dark:text-slate-500 cursor-not-allowed'
            }`}
          >
            {isSending ? (
              <><Loader2 size={14} className="animate-spin" /> Sending…</>
            ) : isScheduled ? (
              <><Send size={14} /> Send Now Instead</>
            ) : (
              <><Send size={14} /> Send Now</>
            )}
          </button>
        </div>
      </div>

      {/* ─── Body ─── */}
      <div className="flex flex-1 overflow-hidden">

        {/* Config Panel */}
        {panel === 'config' && (
          <div className="flex flex-1 overflow-hidden">
            {/* Config accordion */}
            <div className="w-[460px] shrink-0 overflow-y-auto p-6 border-r border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900">

              {/* To */}
              <AccordionSection
                id="to" title="To" icon={<Users size={16} />}
                subtitle={isToComplete ? toRecipientLabel : 'No recipients selected'}
                isComplete={isToComplete} isOpen={openSection === 'to'} onToggle={() => toggleSection('to')}
              >
                {/* Lists / Groups / Subscribers tabs */}
                <div className="flex rounded-lg overflow-hidden border border-slate-200 dark:border-slate-600 mb-3">
                  {(['lists', 'groups', 'subscribers'] as const).map(tab => (
                    <button
                      key={tab}
                      onClick={() => {
                        setToTab(tab);
                        if (tab === 'subscribers') {
                          update({
                            toListId: 'newsletter_subscribers',
                            toListName: 'Newsletter Subscribers',
                            toGroupId: null,
                            toGroupName: null,
                          });
                        }
                      }}
                      className={`flex-1 py-1.5 text-xs font-semibold capitalize transition ${
                        toTab === tab
                          ? 'bg-indigo-600 text-white'
                          : 'bg-white dark:bg-slate-700 text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-600'
                      }`}
                    >
                      {tab === 'lists' ? 'PCO Lists' : tab === 'groups' ? 'PCO Groups' : 'Subscribers'}
                    </button>
                  ))}
                </div>

                {toTab === 'lists' && (
                  <>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
                      Select a Planning Center <strong>List</strong> as your audience. Unsubscribed individuals are automatically excluded.
                    </p>
                    {loadingLists ? (
                      <div className="flex items-center gap-2 text-sm text-slate-400">
                        <Loader2 size={14} className="animate-spin" /> Loading PCO Lists…
                      </div>
                    ) : (
                      <select
                        title="Select a PCO List"
                        className="w-full text-sm border border-slate-200 dark:border-slate-600 rounded-lg px-3 py-2 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500 mb-3"
                        value={localCampaign.toListId || ''}
                        onChange={e => {
                          const selected = pcoLists.find(l => l.id === e.target.value);
                          update({
                            toListId: selected?.id,
                            toListName: selected?.name,
                            toGroupId: null,
                            toGroupName: null,
                          });
                        }}
                      >
                        <option value="">— Select a PCO List —</option>
                        {pcoLists.length === 0 && <option disabled>No lists found (connect PCO first)</option>}
                        {pcoLists.map(l => (
                          <option key={l.id} value={l.id}>{l.name} ({l.totalPeople} people)</option>
                        ))}
                      </select>
                    )}
                  </>
                )}

                {toTab === 'groups' && (
                  <>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
                      Send to all members of a Planning Center <strong>Group</strong>. Member emails are fetched at send time.
                    </p>
                    {loadingGroups ? (
                      <div className="flex items-center gap-2 text-sm text-slate-400">
                        <Loader2 size={14} className="animate-spin" /> Loading PCO Groups…
                      </div>
                    ) : (
                      <select
                        title="Select a PCO Group"
                        className="w-full text-sm border border-slate-200 dark:border-slate-600 rounded-lg px-3 py-2 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500 mb-3"
                        value={localCampaign.toGroupId || ''}
                        onChange={e => {
                          const selected = pcoGroups.find(g => g.id === e.target.value);
                          update({
                            toGroupId: selected?.id,
                            toGroupName: selected?.name,
                            toListId: null,
                            toListName: null,
                          });
                        }}
                      >
                        <option value="">— Select a PCO Group —</option>
                        {pcoGroups.length === 0 && <option disabled>No groups found (connect PCO first)</option>}
                        {pcoGroups.map(g => (
                          <option key={g.id} value={g.id}>{g.name}{g.memberCount > 0 ? ` (${g.memberCount} members)` : ''}</option>
                        ))}
                      </select>
                    )}
                  </>
                )}

                {toTab === 'subscribers' && (
                  <div className="bg-indigo-50/50 dark:bg-indigo-950/20 border border-indigo-100 dark:border-indigo-900/50 rounded-xl p-4 mb-3">
                    <div className="flex items-center gap-2 mb-2">
                      <Sparkles size={16} className="text-indigo-600 dark:text-indigo-400" />
                      <h4 className="text-sm font-semibold text-slate-900 dark:text-white">Website Newsletter Subscribers</h4>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
                      This campaign will be delivered to all active subscribers captured from your embedded website widgets. Unsubscribed contacts are automatically excluded.
                    </p>
                    {loadingSubscribers ? (
                      <div className="flex items-center gap-2 text-xs text-slate-400">
                        <Loader2 size={13} className="animate-spin" /> Loading subscriber count…
                      </div>
                    ) : (
                      <div className="flex items-center justify-between text-xs font-medium text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-800 p-2.5 rounded-lg border border-slate-200 dark:border-slate-700">
                        <span>Active Audience:</span>
                        <span className="font-semibold text-indigo-600 dark:text-indigo-400">
                          {subscriberCount !== null ? `${subscriberCount} active subscribers` : 'All active subscribers'}
                        </span>
                      </div>
                    )}
                  </div>
                )}

                {isToComplete && (
                  <div className="flex items-center gap-2 text-xs text-emerald-600 dark:text-emerald-400">
                    <CheckCircle size={13} /> {toRecipientLabel}
                  </div>
                )}
              </AccordionSection>

              {/* From */}
              <AccordionSection
                id="from" title="From" icon={<AtSign size={16} />}
                subtitle={isFromComplete
                  ? `${localCampaign.fromName} <${localCampaign.fromEmail}>`
                  : 'No sender information'}
                isComplete={isFromComplete} isOpen={openSection === 'from'} onToggle={() => toggleSection('from')}
              >
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">From Name</label>
                    <input
                      type="text"
                      className="w-full text-sm border border-slate-200 dark:border-slate-600 rounded-lg px-3 py-2 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      placeholder="Pastor John Smith"
                      value={localCampaign.fromName || ''}
                      onChange={e => update({ fromName: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1 flex items-center gap-1.5">
                      From Email
                      {isLockedMode && (
                        <span className={`text-[11px] font-black px-1.5 py-0.5 rounded-full tracking-wide ${
                          isCustomMode
                            ? 'bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400'
                            : 'bg-indigo-100 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-400'
                        }`}>
                          {isCustomMode ? 'Custom Domain' : 'Shared Domain'}
                        </span>
                      )}
                    </label>
                    {isLockedMode ? (
                      <>
                        {senders.length > 1 ? (
                          <select
                            className="w-full text-sm border border-slate-200 dark:border-slate-600 rounded-lg px-3 py-2 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500 font-mono"
                            value={localCampaign.fromEmail || lockedFromEmail}
                            title="From Email"
                            onChange={e => {
                              const val = e.target.value;
                              const found = senders.find(s => s.email === val);
                              if (found) {
                                update({ fromEmail: found.email, fromName: found.name });
                              } else {
                                update({ fromEmail: val });
                              }
                            }}
                          >
                            {senders.map((s, idx) => (
                              <option key={idx} value={s.email}>{s.name} &lt;{s.email}&gt;</option>
                            ))}
                          </select>
                        ) : (
                          <div className={`w-full text-sm border rounded-lg px-3 py-2 font-mono select-all ${
                            isCustomMode
                              ? 'border-emerald-200 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-900/20 text-slate-700 dark:text-emerald-300'
                              : 'border-indigo-200 dark:border-indigo-700 bg-indigo-50 dark:bg-indigo-900/20 text-slate-700 dark:text-indigo-300'
                          }`}>
                            {lockedFromEmail}
                          </div>
                        )}
                        <p className="text-[10px] text-slate-400 dark:text-slate-500 mt-1.5">
                          Set in <strong>Settings &amp; Administration &rarr; Mail Settings</strong>. Change it there to update this address.
                        </p>
                      </>
                    ) : (
                      <input
                        type="email"
                        className="w-full text-sm border border-slate-200 dark:border-slate-600 rounded-lg px-3 py-2 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        placeholder="pastor@mychurch.org"
                        value={localCampaign.fromEmail || ''}
                        onChange={e => update({ fromEmail: e.target.value })}
                      />
                    )}
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Reply-To (optional)</label>
                    <input
                      type="email"
                      className="w-full text-sm border border-slate-200 dark:border-slate-600 rounded-lg px-3 py-2 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      placeholder="replies@mychurch.org"
                      value={localCampaign.replyTo || ''}
                      onChange={e => update({ replyTo: e.target.value })}
                    />
                  </div>
                </div>
              </AccordionSection>

              {/* Subject & Preview Text */}
              <AccordionSection
                id="subject" title="Subject & Preview Text" icon={<FileText size={16} />}
                subtitle={isSubjectComplete ? localCampaign.subject! : 'No subject line'}
                isComplete={isSubjectComplete} isOpen={openSection === 'subject'} onToggle={() => toggleSection('subject')}
              >
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Subject Line</label>
                    <input
                      type="text"
                      className="w-full text-sm border border-slate-200 dark:border-slate-600 rounded-lg px-3 py-2 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      placeholder="Enter email subject…"
                      value={localCampaign.subject || ''}
                      onChange={e => update({ subject: e.target.value })}
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Preview Text (Preheader)</label>
                      <span className={`text-[10px] font-semibold ${
                        (localCampaign.previewText?.length || 0) > 100
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-slate-400'
                      }`}>
                        {localCampaign.previewText?.length || 0} / 90 chars
                      </span>
                    </div>
                    <input
                      type="text"
                      className="w-full text-sm border border-slate-200 dark:border-slate-600 rounded-lg px-3 py-2 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      placeholder="Short summary shown next to the subject in inboxes…"
                      value={localCampaign.previewText || ''}
                      onChange={e => update({ previewText: e.target.value })}
                    />
                  </div>
                </div>
              </AccordionSection>

              {/* Send Time */}
              <AccordionSection
                id="sendTime" title="Send Time" icon={<Clock size={16} />}
                subtitle={
                  scheduleMode === 'now'
                    ? 'Send immediately'
                    : localCampaign.sendAt
                      ? new Date(localCampaign.sendAt).toLocaleString()
                      : 'Choose when to send'
                }
                isComplete={isSendTimeComplete} isOpen={openSection === 'sendTime'} onToggle={() => toggleSection('sendTime')}
              >
                <div className="flex rounded-xl overflow-hidden border border-slate-200 dark:border-slate-600 mb-4">
                  {(['now', 'schedule'] as const).map(mode => (
                    <button
                      key={mode}
                      onClick={() => update({ sendAt: mode === 'now' ? null : new Date(Date.now() + 3600000).toISOString() })}
                      className={`flex-1 py-2 text-sm font-semibold capitalize transition ${
                        scheduleMode === mode
                          ? 'bg-indigo-600 text-white'
                          : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-700'
                      }`}
                    >
                      {mode === 'now' ? 'Send Now' : 'Schedule'}
                    </button>
                  ))}
                </div>
                {scheduleMode === 'schedule' && (
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Date & Time</label>
                    <input
                      type="datetime-local"
                      title="Scheduled send date and time"
                      placeholder="Select date and time"
                      className="w-full text-sm border border-slate-200 dark:border-slate-600 rounded-lg px-3 py-2 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      value={localCampaign.sendAt ? localCampaign.sendAt.slice(0, 16) : ''}
                      onChange={e => update({ sendAt: e.target.value ? new Date(e.target.value).toISOString() : null })}
                    />
                  </div>
                )}
                {scheduleMode === 'now' && (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Clicking "Send Now" will mark this campaign as sent immediately.
                  </p>
                )}
              </AccordionSection>

              {/* Content */}
              <AccordionSection
                id="content" title="Content" icon={<Pencil size={16} />}
                subtitle={(localCampaign.contentType === 'html' || localCampaign.contentType === 'text') ? 'Simple content' : `${blocks.length} block${blocks.length !== 1 ? 's' : ''}`}
                isComplete={isContentComplete} isOpen={openSection === 'content'} onToggle={() => toggleSection('content')}
              >
                <div className="flex rounded-lg overflow-hidden border border-slate-200 dark:border-slate-600 mb-3">
                  {(['blocks', 'html', 'text'] as const).map(type => (
                    <button
                      key={type}
                      onClick={() => update({ contentType: type })}
                      className={`flex-1 py-1.5 text-xs font-semibold capitalize transition ${
                        (localCampaign.contentType || 'blocks') === type
                          ? 'bg-indigo-600 text-white'
                          : 'bg-white dark:bg-slate-700 text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-600'
                      }`}
                    >
                      {type === 'blocks' ? 'Builder' : type === 'html' ? 'HTML' : 'Text'}
                    </button>
                  ))}
                </div>

                {(localCampaign.contentType || 'blocks') === 'blocks' ? (
                  <div className="flex items-center justify-between">
                    <span className="text-sm text-slate-600 dark:text-slate-400">{blocks.length} content block{blocks.length !== 1 ? 's' : ''}</span>
                    <button
                      onClick={() => setPanel('builder')}
                      className="flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-lg transition"
                    >
                      <Pencil size={12} /> Edit Content
                    </button>
                  </div>
                ) : (
                  <div className="mt-2 space-y-3">
                    <textarea
                      ref={contentTextareaRef}
                      className="w-full text-sm border border-slate-200 dark:border-slate-600 rounded-lg px-3 py-2 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500 min-h-[200px]"
                      placeholder={localCampaign.contentType === 'html' ? '<p>Write your HTML email here...</p>' : 'Write your plain text email here...'}
                      value={localCampaign.content || ''}
                      onChange={e => update({ content: e.target.value })}
                    />
                    <div>
                      <label className="block text-[10px] font-bold uppercase tracking-wide text-slate-400 mb-2">Merge Tags</label>
                      <div className="flex flex-wrap gap-1.5">
                        {ALL_MERGE_TAGS.map(({ tag, label }) => (
                          <button
                            key={tag}
                            type="button"
                            title={`Insert ${label} merge tag`}
                            onClick={() => insertAtCursor(tag)}
                            className="px-2.5 py-1.5 text-xs font-mono font-semibold bg-indigo-50 dark:bg-indigo-900/20 text-indigo-700 dark:text-indigo-300 rounded-xl hover:bg-indigo-100 dark:hover:bg-indigo-900/40 border border-indigo-250 dark:border-indigo-800 transition"
                          >
                            {tag}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </AccordionSection>

              {/* Public Newsletter Archive Toggle */}
              <div className="border border-slate-200 dark:border-slate-700 rounded-xl p-3.5 bg-white dark:bg-slate-800 mb-3 flex items-center justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0">
                  <Archive size={16} className="text-indigo-500 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900 dark:text-white">Publish to Newsletter Archive</div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">Show this issue on your public newsletter page after sending.</div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => update({ publishToArchive: !localCampaign.publishToArchive })}
                  className={`shrink-0 w-10 h-5 rounded-full relative transition-colors ${localCampaign.publishToArchive ? 'bg-indigo-600' : 'bg-slate-300 dark:bg-slate-600'}`}
                  title="Toggle public archive"
                >
                  <span className={`absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform ${localCampaign.publishToArchive ? 'translate-x-5' : 'translate-x-0.5'}`} />
                </button>
              </div>

              {/* Before You Send Preflight Checklist */}
              {(() => {
                const subj = (localCampaign.subject || '').trim();
                const pre = (localCampaign.previewText || '').trim();
                const from = (localCampaign.fromName || '').trim();
                const fromEmail = (localCampaign.fromEmail || '').toLowerCase();
                const serializedBlocks = JSON.stringify(blocks || []);
                const hasPlaceholderLinks = /"(?:url|buttonUrl)":"#"/.test(serializedBlocks);
                const hasEmptyImages = blocks.some(b => b.type === 'image' && !b.content?.src);

                const checks = [
                  {
                    ok: subj.length > 0 && subj.length <= 65,
                    label: subj.length === 0 ? 'Add a subject line' : subj.length > 65 ? `Subject is ${subj.length} chars (keep under 65 for phones)` : 'Subject line is clear & mobile-friendly',
                  },
                  {
                    ok: pre.length > 0,
                    label: pre.length > 0 ? 'Preview text (preheader) is set' : 'Add preview text to boost inbox opens',
                  },
                  {
                    ok: from.length > 0 && !/^(no-?reply|info|admin)@/.test(fromEmail),
                    label: from.length === 0 ? 'Set a friendly From Name (e.g. Pastor David)' : /^(no-?reply|info|admin)@/.test(fromEmail) ? 'Consider sending from a real person/ministry name' : `Sending from "${from}"`,
                  },
                  {
                    ok: !hasPlaceholderLinks && !hasEmptyImages,
                    label: hasPlaceholderLinks ? 'Replace placeholder "#" links before sending' : hasEmptyImages ? 'One or more image blocks have no image set' : 'All links & images look ready',
                  },
                ];
                const passed = checks.filter(c => c.ok).length;
                return (
                  <div className="border border-slate-200 dark:border-slate-700 rounded-xl p-3.5 bg-slate-50/70 dark:bg-slate-900/50 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">Before You Send</span>
                      <span className={`text-[11px] font-bold ${passed === checks.length ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
                        {passed}/{checks.length} ready
                      </span>
                    </div>
                    <div className="space-y-1.5">
                      {checks.map((chk, idx) => (
                        <div key={idx} className="flex items-start gap-2 text-xs">
                          {chk.ok
                            ? <CheckCircle size={13} className="text-emerald-500 shrink-0 mt-0.5" />
                            : <AlertTriangle size={13} className="text-amber-500 shrink-0 mt-0.5" />
                          }
                          <span className={chk.ok ? 'text-slate-600 dark:text-slate-300' : 'text-amber-700 dark:text-amber-300 font-medium'}>
                            {chk.label}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()}
            </div>

            {/* Live preview on the right */}
            <div className="flex-1 overflow-y-auto p-6 bg-slate-100 dark:bg-slate-950">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-sm font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wider">Preview</h2>
                <button onClick={() => setPanel('preview')} className="text-xs text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1">
                  <Eye size={12} /> Expand
                </button>
              </div>
              <div className="max-w-xl mx-auto">
                <EmailPreview
                  blocks={blocks}
                  settings={settings}
                  churchLogoUrl={church?.logoUrl}
                  churchName={church?.name}
                  contentType={localCampaign.contentType}
                  content={localCampaign.content}
                  showViewportToggle
                  subject={localCampaign.subject}
                  previewText={localCampaign.previewText}
                  fromName={localCampaign.fromName}
                />
              </div>
            </div>
          </div>
        )}

        {/* Block Builder Panel */}
        {panel === 'builder' && (
          <div className="flex-1 overflow-hidden flex flex-col">
            <div className="p-4 border-b border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 flex items-center gap-3 shrink-0">
              <button
                onClick={() => setPanel('config')}
                className="flex items-center gap-1.5 text-sm text-slate-600 dark:text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 transition"
              >
                <ArrowLeft size={14} /> Back to Config
              </button>
              <span className="text-slate-300 dark:text-slate-600">|</span>
              <span className="text-sm font-semibold text-slate-800 dark:text-slate-200">Content Editor</span>
            </div>
            <div className="flex-1 overflow-hidden">
              <EmailBuilder
                blocks={blocks}
                setBlocks={setBlocks}
                churchId={churchId}
                campaignSubject={localCampaign.subject || localCampaign.name}
                churchName={church?.name}
                senderName={localCampaign.fromName}
                onImportPco={() => setIsPcoDrawerOpen(true)}
                onOpenPastoralCare={() => setIsPastoralCareDrawerOpen(true)}
                onOpenDataChart={() => setIsDataChartDrawerOpen(true)}
                onOpenSettings={() => setIsSettingsDrawerOpen(true)}
                onSubjectSelect={subject => update({ subject })}
                onPreviewTextSelect={previewText => update({ previewText })}
              />
            </div>
          </div>
        )}

        {/* Full Preview Panel */}
        {panel === 'preview' && (
          <div className="flex-1 overflow-y-auto p-8 bg-slate-100 dark:bg-slate-950">
            <div className="flex items-center justify-between mb-6">
              <div>
                <h2 className="text-lg font-bold text-slate-900 dark:text-white">{localCampaign.subject || 'No Subject'}</h2>
                {localCampaign.fromName && (
                  <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                    From: {localCampaign.fromName} &lt;{localCampaign.fromEmail}&gt;
                  </p>
                )}
              </div>
              <button
                onClick={() => setPanel('config')}
                className="text-xs text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1"
              >
                <AlignLeft size={12} /> Back to Config
              </button>
            </div>
            <div className="max-w-2xl mx-auto">
              <EmailPreview
                blocks={blocks}
                settings={settings}
                churchLogoUrl={church?.logoUrl}
                churchName={church?.name}
                contentType={localCampaign.contentType}
                content={localCampaign.content}
                showViewportToggle
                subject={localCampaign.subject}
                previewText={localCampaign.previewText}
                fromName={localCampaign.fromName}
              />
            </div>
          </div>
        )}

        {/* Stats Panel */}
        {panel === 'stats' && (
          <div className="flex-1 overflow-y-auto p-8 bg-slate-100 dark:bg-slate-950">
            <div className="max-w-4xl mx-auto space-y-6">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-xl font-bold text-slate-900 dark:text-white">Email Statistics</h2>
                  <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                    {statsMetadata?.source === 'postmark' ? 'Postmark' : 'SendGrid'} engagement data for Campaign: {localCampaign.subject || localCampaign.name}
                  </p>
                </div>
                <button
                  onClick={() => setPanel('config')}
                  className="text-sm text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1"
                >
                  <ArrowLeft size={14} /> Back to Config
                </button>
              </div>

              {localCampaign.status !== 'sent' ? (
                <div className="bg-white dark:bg-slate-800 rounded-xl p-8 text-center text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-700 shadow-sm">
                  <BarChart2 size={32} className="mx-auto mb-3 opacity-50" />
                  <p className="font-medium text-slate-700 dark:text-slate-300">Campaign Not Sent</p>
                  <p className="text-sm mt-1">This email has not been sent yet. Stats will be available after it is dispatched.</p>
                </div>
              ) : loadingStats ? (
                <div className="bg-white dark:bg-slate-800 rounded-xl p-12 flex flex-col items-center border border-slate-200 dark:border-slate-700 shadow-sm">
                  <Loader2 size={32} className="animate-spin text-indigo-600 mb-4" />
                  <p className="text-slate-600 dark:text-slate-400 font-medium">Fetching email statistics...</p>
                </div>
              ) : statsError ? (
                <div className="bg-red-50 dark:bg-red-900/20 rounded-xl p-6 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-400 flex flex-col items-center text-center">
                  <p className="font-semibold mb-2">Could not retrieve stats</p>
                  <p className="text-sm opacity-90">{statsError}</p>
                </div>
              ) : emailStats && (emailStats.requests > 0 || emailStats.delivered > 0 || emailStats.opens > 0) ? (
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                  <div className="bg-white dark:bg-slate-800 rounded-xl p-5 border border-slate-200 dark:border-slate-700 shadow-sm">
                    <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Delivered</p>
                    <p className="text-3xl font-bold text-slate-900 dark:text-white mt-1">{emailStats.delivered.toLocaleString()}</p>
                  </div>
                  <div className="bg-white dark:bg-slate-800 rounded-xl p-5 border border-slate-200 dark:border-slate-700 shadow-sm">
                    <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Unique Opens</p>
                    <p className="text-3xl font-bold text-emerald-600 dark:text-emerald-500 mt-1">{emailStats.unique_opens.toLocaleString()}</p>
                    {emailStats.delivered > 0 && <p className="text-xs text-slate-500 mt-1">{Math.round((emailStats.unique_opens / emailStats.delivered) * 100)}% Open Rate</p>}
                  </div>
                  <div className="bg-white dark:bg-slate-800 rounded-xl p-5 border border-slate-200 dark:border-slate-700 shadow-sm">
                    <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Clicks</p>
                    <p className="text-3xl font-bold text-indigo-600 dark:text-indigo-500 mt-1">{emailStats.clicks.toLocaleString()}</p>
                    {emailStats.unique_opens > 0 && <p className="text-xs text-slate-500 mt-1">{Math.round((emailStats.clicks / emailStats.unique_opens) * 100)}% Click-to-Open Rate</p>}
                  </div>
                  <div className="bg-white dark:bg-slate-800 rounded-xl p-5 border border-slate-200 dark:border-slate-700 shadow-sm">
                    <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Bounces</p>
                    <p className="text-3xl font-bold text-rose-600 dark:text-rose-500 mt-1">{emailStats.bounces.toLocaleString()}</p>
                  </div>
                  <div className="bg-white dark:bg-slate-800 rounded-xl p-5 border border-slate-200 dark:border-slate-700 shadow-sm col-span-2">
                    <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-3">Other Metrics</p>
                    <div className="grid grid-cols-3 gap-4">
                      <div>
                        <p className="text-xs text-slate-500">Unsubscribes</p>
                        <p className="text-lg font-bold text-slate-700 dark:text-slate-300">{emailStats.unsubscribes.toLocaleString()}</p>
                      </div>
                      <div>
                        <p className="text-xs text-slate-500">Spam Reports</p>
                        <p className="text-lg font-bold text-slate-700 dark:text-slate-300">{emailStats.spam_reports.toLocaleString()}</p>
                      </div>
                      <div>
                        <p className="text-xs text-slate-500">Drops</p>
                        <p className="text-lg font-bold text-slate-700 dark:text-slate-300">{emailStats.drops.toLocaleString()}</p>
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="bg-white dark:bg-slate-800 rounded-xl p-8 text-center text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-700 shadow-sm">
                  <BarChart2 size={32} className="mx-auto mb-3 opacity-30" />
                  <p className="font-medium text-slate-700 dark:text-slate-300">Engagement data not yet available</p>
                  {statsMetadata?.campaign?.recipientCount > 0 ? (
                    <div className="mt-3 space-y-2">
                      <p className="text-sm">
                        This campaign was sent to <span className="font-semibold text-slate-700 dark:text-slate-300">{statsMetadata.campaign.recipientCount.toLocaleString()}</span> recipients
                        {statsMetadata.campaign.sentAgo ? ` (${statsMetadata.campaign.sentAgo})` : ''}.
                      </p>
                      <p className="text-xs text-slate-400 max-w-md mx-auto">
                        Statistics can take some time to process. Open & click tracking data will appear here once the provider has finished processing.
                      </p>
                    </div>
                  ) : (
                    <p className="text-sm mt-1 max-w-sm mx-auto">
                      Statistics can take some time to process after an email is sent. Check back later.
                    </p>
                  )}
                  <button
                    onClick={() => { setEmailStats(null); setStatsMetadata(null); setStatsError(null); }}
                    className="mt-4 px-4 py-2 text-xs font-medium bg-indigo-50 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-400 rounded-lg hover:bg-indigo-100 dark:hover:bg-indigo-900/50 transition"
                  >
                    ↻ Refresh Stats
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* ─── Drawers ─── */}
      <Drawer isOpen={isSettingsDrawerOpen} onClose={() => setIsSettingsDrawerOpen(false)} title="Template & Brand Settings">
        <TemplateSettingsEditor
          settings={settings}
          onChange={s => update({ templateSettings: s })}
          churchLogoUrl={church?.logoUrl}
          churchName={church?.name}
          onUploadLogo={handleLogoUpload}
          onRemoveLogo={handleLogoRemove}
          logoUploading={logoUploading}
          onSaveAsChurchDefault={handleSaveBrandDefault}
        />
      </Drawer>

      {isPcoDrawerOpen && (
        <PcoImportModal
          churchId={churchId}
          onInsert={handlePcoInsert}
          onClose={() => setIsPcoDrawerOpen(false)}
        />
      )}

      <Drawer isOpen={isPastoralCareDrawerOpen} onClose={() => setIsPastoralCareDrawerOpen(false)} title="Pastoral Care Charts">
        <div className="space-y-2">
          <button
            onClick={async () => {
              setIsPastoralCareDrawerOpen(false);
              let data: any = {};
              const thirtyDaysAgo = Date.now() - (30 * 24 * 60 * 60 * 1000);
              try {
                const notes = await firestore.getPastoralNotes(churchId);
                const recent = notes.filter(n => {
                  const t = n.date ? new Date(n.date).getTime() : 0;
                  return t >= thirtyDaysAgo;
                });
                data = {
                  recentCount: recent.length,
                  totalCount: notes.length,
                  period: 'Last 30 Days'
                };
              } catch (e) {
                console.warn('Failed to load initial visits snapshot:', e);
              }
              const b = [...blocks, {
                id: Date.now().toString(),
                type: 'pastoral_care_chart' as const,
                content: { area: 'Visits', data, refreshedAt: Date.now() }
              }];
              update({ blocks: b });
            }}
            className="w-full p-3 bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-900/20 dark:hover:bg-indigo-900/40 rounded-xl text-sm text-indigo-700 dark:text-indigo-300 transition text-left flex items-center justify-between"
          >
            <span>Visits & Care Touches Chart</span>
            <span className="text-xs text-indigo-500 font-medium">Last 30 Days</span>
          </button>
          <button
            onClick={async () => {
              setIsPastoralCareDrawerOpen(false);
              let data: any = {};
              const thirtyDaysAgo = Date.now() - (30 * 24 * 60 * 60 * 1000);
              try {
                const reqs = await firestore.getPrayerRequests(churchId);
                const recent = reqs.filter(r => {
                  const t = r.date ? new Date(r.date).getTime() : 0;
                  return t >= thirtyDaysAgo;
                });
                const answered = reqs.filter(r => r.status === 'Answered').length;
                data = {
                  recentCount: recent.length,
                  answeredCount: answered,
                  totalCount: reqs.length,
                  period: 'Last 30 Days'
                };
              } catch (e) {
                console.warn('Failed to load initial prayer requests snapshot:', e);
              }
              const b = [...blocks, {
                id: Date.now().toString(),
                type: 'pastoral_care_chart' as const,
                content: { area: 'Prayer Requests', data, refreshedAt: Date.now() }
              }];
              update({ blocks: b });
            }}
            className="w-full p-3 bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-900/20 dark:hover:bg-indigo-900/40 rounded-xl text-sm text-indigo-700 dark:text-indigo-300 transition text-left flex items-center justify-between"
          >
            <span>Prayer Requests Chart</span>
            <span className="text-xs text-indigo-500 font-medium">Last 30 Days</span>
          </button>
        </div>
      </Drawer>

      <Drawer isOpen={isDataChartDrawerOpen} onClose={() => setIsDataChartDrawerOpen(false)} title="Analytics Widgets">
        <DataChartSelector
          churchId={churchId}
          onInsert={(widgetId, label, data) => {
            const b = [...blocks, { id: Date.now().toString(), type: 'data_chart' as const, content: { widgetId, label, data } }];
            update({ blocks: b });
            setIsDataChartDrawerOpen(false);
          }}
        />
      </Drawer>


    </div>
  );
};

// ─── Main Module ─────────────────────────────────────────────────────────────

interface NewCampaignModalProps {
  onConfirm: (name: string) => void;
  onCancel: () => void;
  title?: string;
  description?: string;
  defaultName?: string;
}

const NewCampaignModal: React.FC<NewCampaignModalProps> = ({ 
  onConfirm, 
  onCancel, 
  title = "New Email Campaign", 
  description = "Give your email a name to get started.", 
  defaultName = "" 
}) => {
  const [name, setName] = useState(defaultName);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm">
      <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-2xl p-6 w-full max-w-sm mx-4">
        <h2 className="text-lg font-bold text-slate-900 dark:text-white mb-1">{title}</h2>
        <p className="text-sm text-slate-500 dark:text-slate-400 mb-4">{description}</p>
        <input
          type="text"
          className="w-full text-sm border border-slate-200 dark:border-slate-600 rounded-xl px-3 py-2.5 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500 mb-4"
          placeholder="e.g. Weekly Update, Easter Invite…"
          value={name}
          onChange={e => setName(e.target.value)}
          onKeyDown={e => { if (e.nativeEvent.isComposing || e.keyCode === 229) return; if (e.key === 'Enter' && name.trim()) onConfirm(name.trim()); }}
          autoFocus
        />
        <div className="flex gap-2">
          <button onClick={onCancel} className="flex-1 py-2 text-sm text-slate-600 dark:text-slate-400 bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 rounded-xl transition font-medium">
            Cancel
          </button>
          <button
            onClick={() => name.trim() && onConfirm(name.trim())}
            disabled={!name.trim()}
            className="flex-1 py-2 text-sm text-white bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-200 disabled:text-slate-400 rounded-xl transition font-semibold"
          >
            Create
          </button>
        </div>
      </div>
    </div>
  );
};

// ─── Send Test Modal ────────────────────────────────────────────────────────

interface SendTestModalProps {
  onConfirm: (email: string) => void;
  onCancel: () => void;
  isSending: boolean;
}

const SendTestModal: React.FC<SendTestModalProps> = ({ onConfirm, onCancel, isSending }) => {
  const [email, setEmail] = useState('');
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm">
      <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-2xl p-6 w-full max-w-sm mx-4">
        <h2 className="text-lg font-bold text-slate-900 dark:text-white mb-1">Send Test Email</h2>
        <p className="text-sm text-slate-500 dark:text-slate-400 mb-4">Enter an email address to receive a test copy of this email.</p>
        <input
          type="email"
          className="w-full text-sm border border-slate-200 dark:border-slate-600 rounded-xl px-3 py-2.5 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500 mb-4"
          placeholder="you@example.com"
          value={email}
          onChange={e => setEmail(e.target.value)}
          onKeyDown={e => { if (e.nativeEvent.isComposing || e.keyCode === 229) return; if (e.key === 'Enter' && email.trim()) onConfirm(email.trim()); }}
          autoFocus
        />
        <div className="flex gap-2">
          <button onClick={onCancel} className="flex-1 py-2 text-sm text-slate-600 dark:text-slate-400 bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 rounded-xl transition font-medium">
            Cancel
          </button>
          <button
            onClick={() => email.trim() && onConfirm(email.trim())}
            disabled={!email.trim() || isSending}
            className="flex-1 py-2 text-sm text-white bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-200 disabled:text-slate-400 rounded-xl transition font-semibold flex items-center justify-center gap-2"
          >
            {isSending ? <><Loader2 size={14} className="animate-spin" /> Sending…</> : 'Send Test'}
          </button>
        </div>
      </div>
    </div>
  );
};

export const QuickSendModal: React.FC<{
  churchId: string;
  church?: Church;
  currentUser: User;
  onClose: () => void;
  onSendQuickEmail: (campaign: EmailCampaign) => Promise<void>;
}> = ({ churchId, church, currentUser, onClose, onSendQuickEmail }) => {
  const [targetType, setTargetType] = useState<'group' | 'list' | 'subscribers'>('group');
  const [targetId, setTargetId] = useState('');
  const [subject, setSubject] = useState('');
  const [content, setContent] = useState('');
  
  const textareaRef = React.useRef<HTMLTextAreaElement>(null);
  
  const insertAtCursor = (text: string) => {
    const el = textareaRef.current;
    if (!el) {
      setContent(prev => prev + text);
      return;
    }
    const start = el.selectionStart ?? content.length;
    const end = el.selectionEnd ?? start;
    const before = content.slice(0, start);
    const after = content.slice(end);
    setContent(before + text + after);
    requestAnimationFrame(() => {
      el.focus();
      const pos = start + text.length;
      el.setSelectionRange(pos, pos);
    });
  };
  
  const [pcoGroups, setPcoGroups] = useState<{ id: string; name: string; memberCount: number }[]>([]);
  const [loadingGroups, setLoadingGroups] = useState(true);

  const [pcoLists, setPcoLists] = useState<{ id: string; name: string; memberCount: number }[]>([]);
  const [loadingLists, setLoadingLists] = useState(true);

  const [isSending, setIsSending] = useState(false);

  const senders = React.useMemo(() => {
    const list = [];
    if (church?.emailSettings?.fromEmail) {
      list.push({
        name: church.emailSettings.fromName || church.name || '',
        email: church.emailSettings.fromEmail
      });
    }
    (church?.emailSettings?.additionalSenders || []).forEach(s => {
      if (s.name && s.email) list.push(s);
    });
    return list;
  }, [church]);

  const [selectedSenderStr, setSelectedSenderStr] = useState(() => 
    senders.length > 0 ? JSON.stringify(senders[0]) : ''
  );

  useEffect(() => {
    pcoService.getGroups(churchId)
      .then((raw: any[]) => {
        setPcoGroups(raw.map(r => ({
          id: r.id,
          name: r.attributes?.name || 'Unnamed',
          memberCount: r.attributes?.memberships_count ?? r.attributes?.member_count ?? 0,
        })).filter(group => hasBroadcastAccess(currentUser, group.id, church)));
      })
      .catch(e => console.error('Failed to load PCO groups', e))
      .finally(() => setLoadingGroups(false));

    pcoService.getPeopleLists(churchId)
      .then((raw: any[]) => {
        setPcoLists(raw.map(r => ({
          id: r.id,
          name: r.attributes?.name || 'Unnamed',
          memberCount: r.attributes?.total_people ?? 0,
        })).filter(list => hasBroadcastAccess(currentUser, list.id, church)));
      })
      .catch(e => console.error('Failed to load PCO lists', e))
      .finally(() => setLoadingLists(false));
  }, [churchId, church, currentUser]);

  // Reset target ID when switching types
  useEffect(() => {
    if (targetType === 'subscribers') {
      setTargetId('newsletter_subscribers');
    } else {
      setTargetId('');
    }
  }, [targetType]);

  const handleSend = async () => {
    if (targetType !== 'subscribers' && !targetId) return alert('Please select a target group or list');
    if (!subject.trim() || !content.trim()) return alert('Please fill all fields');
    if (!church?.emailSettings?.fromEmail) {
      return alert('You must configure a From Address in Mail Settings first.');
    }
    
    setIsSending(true);
    try {
      let targetName = 'Website Newsletter Subscribers';
      if (targetType === 'group') {
        targetName = pcoGroups.find(g => g.id === targetId)?.name || 'PCO Group';
      } else if (targetType === 'list') {
        targetName = pcoLists.find(l => l.id === targetId)?.name || 'PCO List';
      }

      const c = newCampaign(churchId, `Quick Email: ${subject}`, church?.name);
      
      if (targetType === 'group') {
        c.toGroupId = targetId;
        c.toGroupName = targetName;
      } else if (targetType === 'list') {
        c.toListId = targetId;
        c.toListName = targetName;
      } else {
        c.toListId = 'newsletter_subscribers';
        c.toListName = 'Website Newsletter Subscribers';
      }
      
      c.subject = subject;
      c.contentType = 'html';
      // Convert basic newlines to <br> for HTML mode to ensure it displays nicely
      c.content = content.replace(/\n/g, '<br/>');
      
      const sender = selectedSenderStr ? JSON.parse(selectedSenderStr) : {
        email: church.emailSettings.fromEmail,
        name: church.emailSettings.fromName || church.name || ''
      };
      
      c.fromEmail = sender.email;
      c.fromName = sender.name;
      
      await onSendQuickEmail(c);
      onClose();
    } catch (e: any) {
      alert(e.message || 'Failed to send quick email.');
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm" onClick={onClose}>
      <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-2xl p-6 w-full max-w-lg mx-4 flex flex-col max-h-[90vh]" onClick={e => e.stopPropagation()}>
        <h2 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2 mb-1">
          <Send size={20} className="text-emerald-500" /> Quick Email
        </h2>
        <p className="text-sm text-slate-500 dark:text-slate-400 mb-6">Send an email message directly to a group, list, or newsletter subscribers.</p>
        
        <div className="space-y-4 overflow-y-auto flex-1 pr-2">

          {/* Ministry Copy Template Picker */}
          <div className="p-3 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200/70 dark:border-indigo-800/60">
            <label className="block text-[10px] font-bold uppercase tracking-wider text-indigo-700 dark:text-indigo-300 mb-1.5">
              Load a Ready-to-Send Ministry Template (Optional)
            </label>
            <select
              defaultValue=""
              onChange={e => {
                const tpl = SEQUENCE_EMAIL_TEMPLATES.find(t => t.id === e.target.value);
                if (!tpl) return;
                const chName = church?.name || 'Our Church';
                setSubject(tpl.subject.replace(/\{churchName\}/g, chName));
                setContent(tpl.quickSendBody.replace(/\{churchName\}/g, chName));
              }}
              className="w-full text-xs border border-indigo-200 dark:border-indigo-800 rounded-lg px-2.5 py-1.5 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value="">Choose a template (Welcome, Event, Volunteer, Giving…)</option>
              {SEQUENCE_EMAIL_TEMPLATES.map(t => (
                <option key={t.id} value={t.id}>
                  {t.sequenceName ? `${t.sequenceName} — ` : ''}{t.name}
                </option>
              ))}
            </select>
          </div>
          
          <div className="flex flex-wrap gap-4">
            <label className="flex items-center gap-2 cursor-pointer">
              <input 
                type="radio" 
                name="targetType" 
                value="group" 
                checked={targetType === 'group'} 
                onChange={() => setTargetType('group')} 
                className="text-emerald-500 focus:ring-emerald-500" 
              />
              <span className="text-sm font-medium text-slate-700 dark:text-slate-300">PCO Group</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input 
                type="radio" 
                name="targetType" 
                value="list" 
                checked={targetType === 'list'} 
                onChange={() => setTargetType('list')} 
                className="text-emerald-500 focus:ring-emerald-500" 
              />
              <span className="text-sm font-medium text-slate-700 dark:text-slate-300">PCO List</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input 
                type="radio" 
                name="targetType" 
                value="subscribers" 
                checked={targetType === 'subscribers'} 
                onChange={() => setTargetType('subscribers')} 
                className="text-emerald-500 focus:ring-emerald-500" 
              />
              <span className="text-sm font-medium text-slate-700 dark:text-slate-300">Newsletter Subscribers</span>
            </label>
          </div>

          {targetType === 'subscribers' ? (
            <div className="p-3 bg-indigo-50 dark:bg-indigo-900/30 rounded-xl border border-indigo-200 dark:border-indigo-800 text-xs text-indigo-800 dark:text-indigo-300 flex items-center gap-2">
              <Mail size={16} className="text-indigo-600 dark:text-indigo-400 shrink-0" />
              <span>Will be sent to all active website newsletter subscribers. Unsubscribers are automatically excluded.</span>
            </div>
          ) : (
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                Select {targetType === 'group' ? 'Group' : 'List'} <span className="text-red-500">*</span>
              </label>
              {targetType === 'group' && loadingGroups ? (
                <div className="flex items-center gap-2 text-sm text-slate-400 py-2"><Loader2 size={14} className="animate-spin" /> Loading groups...</div>
              ) : targetType === 'list' && loadingLists ? (
                <div className="flex items-center gap-2 text-sm text-slate-400 py-2"><Loader2 size={14} className="animate-spin" /> Loading lists...</div>
              ) : (
                <select
                  className="w-full text-sm border border-slate-200 dark:border-slate-600 rounded-xl px-3 py-2.5 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  value={targetId}
                  title="Select Group or List"
                  onChange={e => setTargetId(e.target.value)}
                >
                  <option value="">— Select a Planning Center {targetType === 'group' ? 'Group' : 'List'} —</option>
                  {targetType === 'group' 
                    ? pcoGroups.map(g => (
                        <option key={g.id} value={g.id}>{g.name} ({g.memberCount} members)</option>
                      ))
                    : pcoLists.map(l => (
                        <option key={l.id} value={l.id}>{l.name} ({l.memberCount} people)</option>
                      ))
                  }
                </select>
              )}
            </div>
          )}
          
          {senders.length > 0 && (
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">From Address <span className="text-red-500">*</span></label>
              <select
                className="w-full text-sm border border-slate-200 dark:border-slate-600 rounded-xl px-3 py-2.5 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                value={selectedSenderStr}
                title="From Address"
                onChange={e => setSelectedSenderStr(e.target.value)}
              >
                {senders.map((s, i) => (
                  <option key={i} value={JSON.stringify(s)}>{s.name} &lt;{s.email}&gt;</option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Subject <span className="text-red-500">*</span></label>
            <input
              type="text"
              className="w-full text-sm border border-slate-200 dark:border-slate-600 rounded-xl px-3 py-2.5 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
              placeholder="Email subject..."
              value={subject}
              onChange={e => setSubject(e.target.value)}
            />
          </div>
          
          <div className="space-y-3">
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Message Content <span className="text-red-500">*</span></label>
            <textarea
              ref={textareaRef}
              className="w-full text-sm border border-slate-200 dark:border-slate-600 rounded-xl px-3 py-3 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500 min-h-[200px]"
              placeholder="Write your message here..."
              value={content}
              onChange={e => setContent(e.target.value)}
            />
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wide text-slate-400 mb-2">Merge Tags</label>
              <div className="flex flex-wrap gap-1.5">
                {ALL_MERGE_TAGS.map(({ tag, label }) => (
                  <button
                    key={tag}
                    type="button"
                    title={`Insert ${label} merge tag`}
                    onClick={() => insertAtCursor(tag)}
                    className="px-2.5 py-1.5 text-xs font-mono font-semibold bg-emerald-50 dark:bg-emerald-900/20 text-emerald-700 dark:text-emerald-300 rounded-xl hover:bg-emerald-100 dark:hover:bg-emerald-900/40 border border-emerald-250 dark:border-emerald-800 transition"
                  >
                    {tag}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
        
        <div className="flex gap-3 pt-5 mt-2 border-t border-slate-100 dark:border-slate-700">
          <button onClick={onClose} className="px-4 py-2.5 text-sm text-slate-600 dark:text-slate-400 bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 rounded-xl transition font-medium">
            Cancel
          </button>
          <button
            onClick={handleSend}
            disabled={isSending || !targetId || !subject.trim() || !content.trim()}
            className="flex-1 px-4 py-2.5 text-sm text-white bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-200 disabled:text-slate-400 rounded-xl transition font-semibold flex items-center justify-center gap-2"
          >
            {isSending ? <><Loader2 size={16} className="animate-spin" /> Sending to {targetType === 'group' ? 'Group' : 'List'}…</> : <><Send size={16} /> Send Email Now</>}
          </button>
        </div>
      </div>
    </div>
  );
};

export const ToolsView: React.FC<{ churchId: string; church?: Church;
currentUserId?: string; currentUser?: User; onUpdateChurch?: (updates: Partial<Church>) => void;
/** When provided by a parent route, controls which tab is shown and hides the internal tab bar */
activePage?: 'website' | 'emails' | 'polls' | 'messaging' | 'voice' | 'unsubscribers' | 'qrcodes' | 'notes' | 'files' | 'forms' | 'bulletin' | 'church-helper';
/** When activePage='messaging', this controls the active SMS sub-tab */
smsTab?: 'campaigns' | 'inbox' | 'keywords' | 'analytics' | 'workflows' | 'agent' | 'permissions';
/** When provided, shows an "Open Mobile App" banner in the SMS tab */
mobileSmsUrl?: string;
activeNumberId?: string | null;
onActiveNumberIdChange?: (id: string | null) => void;
}> = ({ churchId, church, currentUserId,
currentUser, onUpdateChurch, activePage, smsTab, mobileSmsUrl, activeNumberId, onActiveNumberIdChange }) => {
  const [activeTab, setActiveTab] = useState<'website' | 'emails' | 'polls' | 'unsubscribers' | 'messaging' | 'voice' | 'qrcodes' | 'notes' | 'files' | 'forms' | 'bulletin' | 'church-helper'>('emails');
  const effectiveTab = activePage ?? activeTab;
  const [emailSection, setEmailSection] = useState<'campaigns' | 'newsletter'>('campaigns');
  const [websiteSection, setWebsiteSection] = useState<'studio' | 'widgets'>('studio');
  const [campaigns, setCampaigns] = useState<EmailCampaign[]>([]);
  const [savedTemplates, setSavedTemplates] = useState<SavedEmailTemplate[]>([]);
  const [showTemplateGallery, setShowTemplateGallery] = useState(false);
  const [activeCampaign, setActiveCampaign] = useState<EmailCampaign | null>(null);
  const [previewCampaign, setPreviewCampaign] = useState<EmailCampaign | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [showNewModal, setShowNewModal] = useState(false);
  const [showQuickSendModal, setShowQuickSendModal] = useState(false);
  const [duplicateCampaignState, setDuplicateCampaignState] = useState<EmailCampaign | null>(null);
  const [isSending, setIsSending] = useState(false);
  const [showTestModal, setShowTestModal] = useState(false);
  const [isSendingTest, setIsSendingTest] = useState(false);
  const [showScheduleModal, setShowScheduleModal] = useState(false);
  const [isScheduling, setIsScheduling] = useState(false);
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  // ── Unsubscribers state ──────────────────────────────────────────────────────
  const [unsubMode, setUnsubMode] = useState<'email' | 'sms'>('email');
  const [unsubscribers, setUnsubscribers] = useState<EmailUnsubscribe[]>([]);
  const [smsOptOuts, setSmsOptOuts] = useState<SmsOptOut[]>([]);
  const [unsubLoading, setUnsubLoading] = useState(false);
  const [unsubSearch, setUnsubSearch] = useState('');
  const [unsubSenderFilter, setUnsubSenderFilter] = useState('all');
  const [unsubLoaded, setUnsubLoaded] = useState(false);
  const [smsUnsubLoaded, setSmsUnsubLoaded] = useState(false);

  const configuredSenders = React.useMemo(() => {
    const list: { name: string; email: string }[] = [];
    if (church?.emailSettings?.fromEmail) {
      list.push({
        name: church.emailSettings.fromName || church.name || 'Default Sender',
        email: church.emailSettings.fromEmail.toLowerCase().trim()
      });
    }
    (church?.emailSettings?.additionalSenders || []).forEach(s => {
      if (s.email && !list.some(item => item.email === s.email.toLowerCase().trim())) {
        list.push({ name: s.name || s.email, email: s.email.toLowerCase().trim() });
      }
    });
    return list;
  }, [church]);

  // ── Files state ─────────────────────────────────────────────────────────────
  const [files, setFiles] = useState<TenantFile[]>([]);
  const [filesLoading, setFilesLoading] = useState(false);
  const [filesLoaded, setFilesLoaded] = useState(false);

  const loadToolsFiles = useCallback(async () => {
    setFilesLoading(true);
    try {
      const data = await firestore.getTenantFiles(churchId);
      setFiles(data);
      setFilesLoaded(true);
    } catch (e) {
      console.error('[ToolsView] Failed to load files:', e);
    } finally {
      setFilesLoading(false);
    }
  }, [churchId]);

  useEffect(() => {
    if (!filesLoaded || effectiveTab === 'files') {
      loadToolsFiles();
    }
  }, [effectiveTab, filesLoaded, loadToolsFiles]);

  useEffect(() => {
    setFiles([]);
    setFilesLoaded(false);
  }, [churchId]);

  const formatSize = (bytes?: number) => {
    if (!bytes || bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
  };

  const showToast = (msg: string, type: 'success' | 'error' = 'success') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 4000);
  };

  // Load campaigns & saved templates
  useEffect(() => {
    setIsLoading(true);
    Promise.all([
      firestore.getEmailCampaigns(churchId),
      firestore.getEmailTemplates(churchId),
    ]).then(([c, tpls]) => {
      setCampaigns(c);
      setSavedTemplates(tpls);
      setIsLoading(false);
    }).catch(() => setIsLoading(false));
  }, [churchId]);

  // Load unsubscribers lazily when the tab is first opened
  useEffect(() => {
    if (effectiveTab === 'unsubscribers') {
      if (unsubMode === 'email' && !unsubLoaded) {
        setUnsubLoading(true);
        firestore.getEmailUnsubscribes(churchId)
          .then(list => { setUnsubscribers(list); setUnsubLoaded(true); })
          .catch(() => {})
          .finally(() => setUnsubLoading(false));
      } else if (unsubMode === 'sms' && !smsUnsubLoaded) {
        setUnsubLoading(true);
        firestore.getSmsOptOuts(churchId)
          .then(list => { setSmsOptOuts(list); setSmsUnsubLoaded(true); })
          .catch(() => {})
          .finally(() => setUnsubLoading(false));
      }
    }
  }, [effectiveTab, unsubMode, churchId, unsubLoaded, smsUnsubLoaded]);

  const handleRemoveUnsubscribe = async (unsub: EmailUnsubscribe) => {
    if (!confirm(`Re-subscribe ${unsub.email}? They will be able to receive emails from this list again.`)) return;
    await firestore.removeEmailUnsubscribe(unsub.id);
    setUnsubscribers(prev => prev.filter(u => u.id !== unsub.id));
    showToast(`${unsub.email} has been re-subscribed.`);
  };

  const handleRemoveSmsOptOut = async (optOut: SmsOptOut) => {
    if (!confirm(`Re-subscribe ${optOut.phoneNumber}? Note: If they previously texted STOP, they may also need to text START to their assigned number to receive messages again.`)) return;
    await firestore.removeSmsOptOut(churchId, optOut.phoneNumber);
    setSmsOptOuts(prev => prev.filter(o => o.id !== optOut.id));
    showToast(`${optOut.phoneNumber} has been re-subscribed.`);
  };

  const filteredUnsubs = unsubscribers.filter(u => {
    const matchesSearch = !unsubSearch.trim() || u.email.toLowerCase().includes(unsubSearch.toLowerCase());
    const sender = (u.senderEmail || '*').toLowerCase().trim();
    const matchesSender =
      unsubSenderFilter === 'all'
        ? true
        : unsubSenderFilter === '*'
        ? sender === '*' || !u.senderEmail
        : sender === unsubSenderFilter.toLowerCase().trim();
    return matchesSearch && matchesSender;
  });

  const filteredSmsUnsubs = unsubSearch.trim()
    ? smsOptOuts.filter(o => o.phoneNumber.toLowerCase().includes(unsubSearch.toLowerCase()))
    : smsOptOuts;

  const handleCreate = async (name: string) => {
    setShowNewModal(false);
    const c = newCampaign(churchId, name, church?.name, church?.emailBrandKit);
    // Prefill From fields from tenant email settings if configured
    if (church?.emailSettings?.fromEmail) {
      c.fromEmail = church.emailSettings.fromEmail;
      c.fromName = church.emailSettings.fromName || church.name || '';
    }
    try {
      await firestore.saveEmailCampaign(c);
      setCampaigns(prev => [c, ...prev]);
      setActiveCampaign(c);
    } catch (e: any) {
      console.error('[ToolsView] Failed to create campaign:', e);
      showToast(`Failed to create campaign: ${e?.message || 'Unknown error'}`, 'error');
    }
  };

  const handleCreateFromTemplate = async (payload: SelectedEmailTemplatePayload) => {
    setShowTemplateGallery(false);
    const c = newCampaign(churchId, payload.name, church?.name, church?.emailBrandKit);
    c.subject = payload.subject;
    c.previewText = payload.previewText || '';
    c.blocks = payload.blocks;
    if (payload.templateSettings) {
      c.templateSettings = payload.templateSettings;
    }
    if (church?.emailSettings?.fromEmail) {
      c.fromEmail = church.emailSettings.fromEmail;
      c.fromName = church.emailSettings.fromName || church.name || '';
    }
    try {
      await firestore.saveEmailCampaign(c);
      setCampaigns(prev => [c, ...prev]);
      setActiveCampaign(c);
    } catch (e: any) {
      console.error('[ToolsView] Failed to create campaign from template:', e);
      showToast(`Failed to create campaign: ${e?.message || 'Unknown error'}`, 'error');
    }
  };

  const handleStartFromLastSent = async () => {
    const sent = campaigns.filter(c => c.status === 'sent');
    if (sent.length === 0) return;
    const latest = sent.sort((a, b) => (b.sentAt || b.updatedAt || 0) - (a.sentAt || a.updatedAt || 0))[0];
    const dateLabel = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    const clone: EmailCampaign = {
      ...latest,
      id: `email_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      name: `${latest.name.replace(/\s*—\s*[A-Z][a-z]{2}\s+\d{1,2}$/, '')} — ${dateLabel}`,
      status: 'draft',
      blocks: JSON.parse(JSON.stringify(latest.blocks || [])),
      createdAt: Date.now(),
      updatedAt: Date.now(),
      sentAt: undefined,
      scheduledAt: undefined,
      sendAt: null,
      retryCount: undefined,
      lastError: undefined,
    };
    try {
      await firestore.saveEmailCampaign(clone);
      setCampaigns(prev => [clone, ...prev]);
      setActiveCampaign(clone);
      showToast('Started new draft from your last sent email!', 'success');
    } catch (e: any) {
      console.error('[ToolsView] Failed to start from last sent:', e);
      showToast(`Failed to clone email: ${e?.message || 'Unknown error'}`, 'error');
    }
  };

  const handleSaveAsTemplate = async (campaign: EmailCampaign) => {
    const defaultName = campaign.name || campaign.subject || 'Church Email Template';
    const name = window.prompt('Save as reusable template — enter a template name:', defaultName);
    if (!name || !name.trim()) return;
    const now = Date.now();
    const tpl: SavedEmailTemplate = {
      id: `tpl_${now}_${Math.random().toString(36).slice(2, 7)}`,
      churchId,
      name: name.trim().slice(0, 200),
      category: 'saved',
      description: campaign.subject ? `Saved from "${campaign.subject}"` : 'Saved church template',
      subject: (campaign.subject || '').slice(0, 300),
      previewText: (campaign.previewText || '').slice(0, 500),
      blocks: Array.isArray(campaign.blocks) ? JSON.parse(JSON.stringify(campaign.blocks)) : [],
      templateSettings: campaign.templateSettings ? JSON.parse(JSON.stringify(campaign.templateSettings)) : undefined,
      createdBy: currentUser?.email || currentUserId || 'staff',
      createdAt: now,
      updatedAt: now,
    };
    try {
      await firestore.saveEmailTemplate(tpl);
      setSavedTemplates(prev => [tpl, ...prev]);
      showToast(`Saved "${tpl.name}" to your template library!`, 'success');
    } catch (e: any) {
      console.error('[ToolsView] Failed to save template:', e);
      showToast(`Failed to save template: ${e?.message || 'Unknown error'}`, 'error');
    }
  };

  const handleDeleteSavedTemplate = async (templateId: string) => {
    try {
      await firestore.deleteEmailTemplate(templateId);
      setSavedTemplates(prev => prev.filter(t => t.id !== templateId));
      showToast('Template deleted.');
    } catch (e: any) {
      console.error('[ToolsView] Failed to delete template:', e);
      showToast(`Failed to delete template: ${e?.message || 'Unknown error'}`, 'error');
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Delete this campaign?')) return;
    await firestore.deleteEmailCampaign(id);
    setCampaigns(prev => prev.filter(c => c.id !== id));
  };

  const handleDuplicate = (campaignToDuplicate: EmailCampaign) => {
    setDuplicateCampaignState(campaignToDuplicate);
  };

  const finishDuplicate = async (newName: string) => {
    if (!duplicateCampaignState) return;
    const newCampaign: EmailCampaign = {
      ...duplicateCampaignState,
      id: `email_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      name: newName,
      subject: duplicateCampaignState.subject ? `Copy of ${duplicateCampaignState.subject}` : '',
      status: 'draft',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      sentAt: undefined,
      scheduledAt: undefined,
      retryCount: undefined,
      lastError: undefined,
    };
    setDuplicateCampaignState(null);
    try {
      await firestore.saveEmailCampaign(newCampaign);
      setCampaigns(prev => [newCampaign, ...prev]);
      showToast('Email duplicated successfully!', 'success');
    } catch (e: any) {
      console.error('[ToolsView] Failed to duplicate campaign:', e);
      showToast(`Failed to duplicate campaign: ${e?.message || 'Unknown error'}`, 'error');
    }
  };

  // Use a ref so handleSave always reads the latest activeCampaign
  const activeCampaignRef = React.useRef<EmailCampaign | null>(null);
  React.useEffect(() => { activeCampaignRef.current = activeCampaign; }, [activeCampaign]);

  const handleSave = useCallback((updates: Partial<EmailCampaign>) => {
    const current = activeCampaignRef.current;
    if (!current) return;
    const merged = { ...current, ...updates, updatedAt: Date.now() };
    setActiveCampaign(merged);
    activeCampaignRef.current = merged;
    setCampaigns(prev => prev.map(c => c.id === merged.id ? merged : c));
    firestore.updateEmailCampaign(merged.id, updates).catch(async (e) => {
      // If the document doesn't exist yet (e.g. create race), fall back to a full save
      try {
        await firestore.saveEmailCampaign(merged);
      } catch (e2: any) {
        console.error('Failed to save campaign:', e2);
        showToast('Auto-save failed. Please check your connection.', 'error');
      }
    });
  }, []); // stable — reads latest via ref

  /** Call backend /email/send. testEmail = undefined → real send, string → test send */
  const callSendApi = async (campaignId: string, testEmail?: string) => {
    const sysSettings = await firestore.getSystemSettings();
    const apiBaseUrl = sysSettings.apiBaseUrl || 'https://pastoralcare.barnabassoftware.com';
    const endpoint = testEmail ? `${apiBaseUrl}/email/test` : `${apiBaseUrl}/email/send`;

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ campaignId, churchId, sentBy: currentUser.id, ...(testEmail ? { testEmail } : {}) })
    });

    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    return data;
  };

  const handleSendQuickEmail = async (campaign: EmailCampaign) => {
    // 1. Save campaign to firestore
    await firestore.saveEmailCampaign(campaign);
    setCampaigns(prev => [campaign, ...prev]);
    
    // 2. Trigger send
    const result = await callSendApi(campaign.id);
    
    // 3. Update local state
    const merged = { ...campaign, status: 'sent' as const, sentAt: Date.now() };
    setCampaigns(prev => prev.map(c => c.id === merged.id ? merged : c));
    showToast(result.message || 'Quick email sent successfully!');
  };

  const handleSend = async () => {
    if (!activeCampaign) return;
    setIsSending(true);
    try {
      const result = await callSendApi(activeCampaign.id);
      // Backend already updated Firestore; sync local state
      const updates: Partial<EmailCampaign> = { status: 'sent', sentAt: Date.now() };
      handleSave(updates);
      showToast(result.message || 'Campaign sent successfully!');
      setActiveCampaign(null);
    } catch (e: any) {
      showToast(e.message || 'Failed to send campaign.', 'error');
    } finally {
      setIsSending(false);
    }
  };

  const handleSendTest = async (testEmail: string) => {
    if (!activeCampaign) return;
    setIsSendingTest(true);
    try {
      await callSendApi(activeCampaign.id, testEmail);
      setShowTestModal(false);
      showToast(`Test email sent to ${testEmail}!`);
    } catch (e: any) {
      showToast(e.message || 'Failed to send test email.', 'error');
    } finally {
      setIsSendingTest(false);
    }
  };

  const handleSchedule = async (scheduledAt: number, recurringFrequency?: 'daily' | 'weekly' | 'monthly') => {
    if (!activeCampaign) return;
    setIsScheduling(true);
    try {
      const sysSettings = await firestore.getSystemSettings();
      const apiBaseUrl = sysSettings.apiBaseUrl || 'https://pastoralcare.barnabassoftware.com';
      const res = await fetch(`${apiBaseUrl}/email/schedule`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ campaignId: activeCampaign.id, churchId, scheduledAt, recurringFrequency, sentBy: currentUser.id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to schedule');
      const sendAt = new Date(scheduledAt).toISOString();
      handleSave({ status: 'scheduled', scheduledAt, sendAt, recurringFrequency, retryCount: 0, lastError: null });
      setShowScheduleModal(false);
      showToast(`Email scheduled for ${new Date(scheduledAt).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}`);
    } catch (e: any) {
      showToast(e.message || 'Failed to schedule email.', 'error');
    } finally {
      setIsScheduling(false);
    }
  };

  const handleCancelSchedule = async () => {
    if (!activeCampaign || activeCampaign.status !== 'scheduled') return;
    try {
      const sysSettings = await firestore.getSystemSettings();
      const apiBaseUrl = sysSettings.apiBaseUrl || 'https://pastoralcare.barnabassoftware.com';
      const res = await fetch(`${apiBaseUrl}/email/cancel-schedule`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ campaignId: activeCampaign.id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to cancel');
      handleSave({ status: 'draft', scheduledAt: null, sendAt: null, recurringFrequency: null });
      showToast('Schedule cancelled. Campaign reverted to draft.');
    } catch (e: any) {
      showToast(e.message || 'Failed to cancel schedule.', 'error');
    }
  };

  return (
    <div className="flex flex-col h-full relative">
      {/* ─── Tab Switcher - only shown in legacy embedded mode ──────────── */}
      {!activePage && (() => {
        const tabClass = (active: boolean) =>
          `flex items-center gap-2 px-4 py-2 -mb-px text-sm font-semibold border-b-2 transition shrink-0 ${
            active
              ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400 dark:border-indigo-400'
              : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-300'
          }`;
        const countChipClass = 'text-xs px-1.5 py-0.5 rounded-full font-semibold bg-indigo-100 dark:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300';
        const WebsiteIcon = TOOL_META.website.icon;
        const EmailsIcon = TOOL_META.emails.icon;
        const PollsIcon = TOOL_META.polls.icon;
        const SmsIcon = TOOL_META.sms.icon;
        const VoiceIcon = TOOL_META.voice.icon;
        const UnsubIcon = TOOL_META.unsubscribers.icon;
        const QrIcon = TOOL_META.qrcodes.icon;
        const FilesIcon = TOOL_META.files.icon;
        const FormsIcon = TOOL_META.forms.icon;
        const BulletinIcon = TOOL_META.bulletin.icon;
        const HelperIcon = TOOL_META['church-helper'].icon;
        return (
      <div className="shrink-0 flex items-center gap-1 px-5 pt-4 pb-0 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-700 overflow-x-auto no-scrollbar">
        {hasModuleAccess(currentUser || null, 'tools-website') && (
          <button onClick={() => setActiveTab('website')} className={tabClass(effectiveTab === 'website')}>
            <WebsiteIcon size={14} aria-hidden="true" /> Website
          </button>
        )}
        <button onClick={() => setActiveTab('emails')} className={tabClass(effectiveTab === 'emails')}>
          <EmailsIcon size={14} aria-hidden="true" /> Emails
        </button>
        <button onClick={() => setActiveTab('polls')} className={tabClass(effectiveTab === 'polls')}>
          <PollsIcon size={14} aria-hidden="true" /> Polls
        </button>
        <button onClick={() => setActiveTab('messaging')} className={tabClass(effectiveTab === 'messaging')}>
          <SmsIcon size={14} aria-hidden="true" /> SMS
        </button>
        {hasModuleAccess(currentUser || null, 'tools-voice') && (
          <button onClick={() => setActiveTab('voice')} className={tabClass(effectiveTab === 'voice')}>
            <VoiceIcon size={14} aria-hidden="true" /> Voice
          </button>
        )}
        <button onClick={() => setActiveTab('unsubscribers')} className={tabClass(effectiveTab === 'unsubscribers')}>
          <UnsubIcon size={14} aria-hidden="true" /> Unsubscribers
          {unsubscribers.length > 0 && (
            <span className={countChipClass}>
              {unsubscribers.length}
            </span>
          )}
        </button>
        <button onClick={() => setActiveTab('qrcodes')} className={tabClass(effectiveTab === 'qrcodes')}>
          <QrIcon size={14} aria-hidden="true" /> QR Codes
        </button>
        <button onClick={() => setActiveTab('files')} className={tabClass(effectiveTab === 'files')}>
          <FilesIcon size={14} aria-hidden="true" /> Files
          {files.length > 0 && (
            <span className={`${countChipClass} flex items-center gap-1`}>
              <span>{files.length}</span>
              <span className="text-[10px] opacity-65 font-medium">({formatSize(files.reduce((acc, f) => acc + (f.sizeBytes || 0), 0))})</span>
            </span>
          )}
        </button>
        <button onClick={() => setActiveTab('forms')} className={tabClass(effectiveTab === 'forms')}>
          <FormsIcon size={14} aria-hidden="true" /> Forms
        </button>
        <button onClick={() => setActiveTab('bulletin')} className={tabClass(effectiveTab === 'bulletin')}>
          <BulletinIcon size={14} aria-hidden="true" /> Digital Bulletin
        </button>
        <button onClick={() => setActiveTab('church-helper')} className={tabClass(effectiveTab === 'church-helper')}>
          <HelperIcon size={14} aria-hidden="true" /> Church Helper
        </button>
      </div>
        );
      })()}

      {/* ─── Website Tab ───────────────────────────────────────────────── */}
      {effectiveTab === 'website' && (
        !hasModuleAccess(currentUser || null, 'tools-website') ? (
          <div className="flex-1 flex items-center justify-center p-8">
            <div className="max-w-md w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-8 text-center shadow-sm">
              <ShieldAlert className="w-10 h-10 text-amber-500 mx-auto mb-3" />
              <h3 className="text-base font-black text-slate-900 dark:text-white">Permission Required</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5">
                Only Church Administrators or users with the <strong>Website</strong> role can access the Website area.
              </p>
            </div>
          </div>
        ) : (
        <div className="flex-1 flex flex-col overflow-hidden w-full h-full">
          <div className="shrink-0 px-6 py-2.5 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
            <div className="inline-flex items-center p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setWebsiteSection('studio')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold transition ${
                  websiteSection === 'studio'
                    ? 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-indigo-300 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                }`}
              >
                <Sparkles size={13} /> AI Website Studio
              </button>
              <button
                type="button"
                onClick={() => setWebsiteSection('widgets')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold transition ${
                  websiteSection === 'widgets'
                    ? 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-indigo-300 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                }`}
              >
                <LayoutTemplate size={13} /> Embeddable Widgets
              </button>
            </div>
            <span className="hidden sm:inline text-xs text-slate-500">
              {websiteSection === 'studio'
                ? 'AI Scanner, WYSIWYG Builder, Live Barnabas Tools & Custom Domains'
                : 'Generate standalone embed snippets for external websites'}
            </span>
          </div>

          {websiteSection === 'studio' ? (
            <div className="flex-1 overflow-hidden p-3 sm:p-4">
              <SiteBuilderView churchId={churchId} churchName={church?.name} />
            </div>
          ) : (
            <div className="flex-1 overflow-hidden px-6 lg:px-8 py-6 max-w-6xl mx-auto w-full h-full">
              <WebsiteWidgetsManager churchId={churchId} />
            </div>
          )}
        </div>
        )
      )}

      {/* ─── Unsubscribers Tab ─────────────────────────────────────────── */}
      {effectiveTab === 'unsubscribers' && (
        <div className="flex-1 overflow-y-auto">
        <ToolPage>
          <ToolHeader
            tool="unsubscribers"
            description={`People who have opted out of your ${unsubMode === 'email' ? 'emails' : 'SMS messages'}. They are automatically excluded from future sends.`}
            badge={(unsubMode === 'email' ? unsubscribers.length : smsOptOuts.length) > 0 ? (
              <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 tabular-nums">
                {unsubMode === 'email' ? unsubscribers.length : smsOptOuts.length} total
              </span>
            ) : undefined}
          />

          {/* Toggle Switch */}
          <ToolTabs
            ariaLabel="Unsubscriber channel"
            className="mb-6"
            value={unsubMode}
            onChange={mode => { setUnsubMode(mode); setUnsubSearch(''); }}
            tabs={[
              { value: 'email', label: 'Email', icon: Mail },
              { value: 'sms', label: 'SMS', icon: MessageSquare },
            ]}
          />

          {/* Search & Filter Bar */}
          {(unsubMode === 'email' ? unsubscribers.length : smsOptOuts.length) > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4">
              <div className={`${unsubMode === 'email' ? 'sm:col-span-2' : 'sm:col-span-3'} relative`}>
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  placeholder={unsubMode === 'email' ? "Search by email…" : "Search by phone number…"}
                  value={unsubSearch}
                  onChange={e => setUnsubSearch(e.target.value)}
                  className="w-full pl-8 pr-3 py-2 text-sm border border-slate-200 dark:border-slate-600 rounded-xl bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              {unsubMode === 'email' && (
                <div>
                  <select
                    value={unsubSenderFilter}
                    onChange={e => setUnsubSenderFilter(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 dark:border-slate-600 rounded-xl bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    <option value="all">All Senders</option>
                    <option value="*">Global Opt-outs (*)</option>
                    {configuredSenders.map(s => (
                      <option key={s.email} value={s.email}>
                        From: {s.name} ({s.email})
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          )}

          {/* Table */}
          {unsubLoading ? (
            <div className="flex items-center justify-center h-40 text-slate-400 dark:text-slate-500">
              <Loader2 size={22} className="animate-spin mr-2" /> Loading…
            </div>
          ) : (unsubMode === 'email' ? filteredUnsubs.length : filteredSmsUnsubs.length) === 0 ? (
            <ToolEmptyState
              icon={unsubMode === 'email' ? UserMinus : Phone}
              title={unsubSearch || (unsubMode === 'email' && unsubSenderFilter !== 'all') ? 'No results match your search' : `No ${unsubMode === 'email' ? 'email' : 'SMS'} unsubscribers yet`}
              description={!unsubSearch ? (
                unsubMode === 'email' 
                  ? 'When someone clicks "Unsubscribe" in an email, they\'ll appear here.'
                  : 'When someone replies STOP to an SMS, they\'ll appear here.'
              ) : undefined}
            />
          ) : (
            <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl overflow-hidden">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80">
                    <th className="px-4 py-3 text-left text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                      {unsubMode === 'email' ? 'Email' : 'Phone Number'}
                    </th>
                    {unsubMode === 'email' && (
                      <th className="px-4 py-3 text-left text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                        Opted Out From
                      </th>
                    )}
                    <th className="px-4 py-3 text-left text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">Unsubscribed</th>
                    <th className="px-4 py-3 text-left text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                      {unsubMode === 'email' ? 'Campaign' : 'Source'}
                    </th>
                    <th className="px-4 py-3 text-right text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-700/60">
                  {unsubMode === 'email' ? filteredUnsubs.map(u => {
                    const isGlobal = !u.senderEmail || u.senderEmail === '*';
                    const senderMatch = !isGlobal ? configuredSenders.find(cs => cs.email === u.senderEmail?.toLowerCase()) : null;
                    return (
                      <tr key={u.id} className="hover:bg-slate-50 dark:hover:bg-slate-700/30 transition">
                        <td className="px-4 py-3 font-medium text-slate-800 dark:text-slate-200 font-mono text-xs">{u.email}</td>
                        <td className="px-4 py-3">
                          {isGlobal ? (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-400 border border-red-200 dark:border-red-900/50">
                              All Church Emails (*)
                            </span>
                          ) : (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-900/50">
                              {senderMatch ? `${senderMatch.name} (${u.senderEmail})` : u.senderEmail}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-slate-500 dark:text-slate-400">
                          {u.unsubscribedAt
                            ? new Date(u.unsubscribedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
                            : '—'}
                        </td>
                        <td className="px-4 py-3 text-slate-500 dark:text-slate-400 text-xs">
                          {u.campaignName || <span className="text-slate-300 dark:text-slate-600">—</span>}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <button
                            onClick={() => handleRemoveUnsubscribe(u)}
                            title="Re-subscribe (remove from list)"
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-900/20 rounded-lg transition"
                          >
                            <CheckCircle size={12} /> Re-subscribe
                          </button>
                        </td>
                      </tr>
                    );
                  }) : filteredSmsUnsubs.map(o => (
                    <tr key={o.id} className="hover:bg-slate-50 dark:hover:bg-slate-700/30 transition">
                      <td className="px-4 py-3 font-medium text-slate-800 dark:text-slate-200">{o.phoneNumber}</td>
                      <td className="px-4 py-3 text-slate-500 dark:text-slate-400">
                        {o.optedOutAt
                          ? new Date(o.optedOutAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
                          : '—'}
                      </td>
                      <td className="px-4 py-3 text-slate-500 dark:text-slate-400 text-xs">
                        {o.source === 'STOP_reply' ? 'STOP keyword' : o.source === 'admin' ? 'Admin manual' : o.source}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          onClick={() => handleRemoveSmsOptOut(o)}
                          title="Re-subscribe (remove from list)"
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-900/20 rounded-lg transition"
                        >
                          <CheckCircle size={12} /> Re-subscribe
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </ToolPage>
        </div>
      )}

      {/* ─── Messaging (SMS) Tab ──────────────────────────────────────────── */}
      {effectiveTab === 'messaging' && (() => {
        const isStarterPlan = church?.subscription?.status === 'active' && church?.subscription?.planId === 'starter';
        if (isStarterPlan) {
          return (
            <div className="flex-1 flex items-center justify-center p-8">
              <div className="max-w-md w-full text-center">
                <div className="w-20 h-20 mx-auto mb-6 rounded-3xl bg-indigo-50 dark:bg-indigo-500/10 border border-indigo-200 dark:border-indigo-800 flex items-center justify-center">
                  <MessageSquareText size={36} className="text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
                </div>
                <h2 className="text-2xl font-black text-slate-900 dark:text-white mb-2">SMS Not Available</h2>
                <p className="text-slate-500 dark:text-slate-400 text-sm mb-6 leading-relaxed">
                  SMS messaging is not included in the <strong>Starter plan</strong>. Upgrade to <strong>Growth</strong> or <strong>Kingdom</strong> to unlock two-way texting, broadcast campaigns, keywords, and more.
                </p>
                <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-2xl p-5 mb-6 text-left space-y-2.5">
                  {[
                    { icon: Inbox, label: 'Two-way SMS inbox' },
                    { icon: Megaphone, label: 'Broadcast campaigns' },
                    { icon: KeyRound, label: 'Keyword auto-responses' },
                    { icon: ChartColumn, label: 'SMS analytics' },
                    { icon: Sparkles, label: 'AI SMS Agent' },
                  ].map(({ icon: FeatureIcon, label }) => (
                    <div key={label} className="flex items-center gap-2.5 text-sm text-slate-600 dark:text-slate-300">
                      <FeatureIcon size={16} className="text-indigo-500 dark:text-indigo-400 shrink-0" aria-hidden="true" />
                      <span>{label}</span>
                    </div>
                  ))}
                </div>
                <a
                  href="/settings"
                  onClick={e => { e.preventDefault(); window.location.href = '/settings?tab=Subscription'; }}
                  className="inline-flex items-center gap-2 px-6 py-3 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold rounded-2xl transition-all shadow-lg shadow-indigo-500/25"
                >
                  Upgrade to Growth <ArrowRight size={16} aria-hidden="true" />
                </a>
              </div>
            </div>
          );
        }
        if (!church || !currentUser) {
          return (
            <div className="flex-1 flex items-center justify-center text-slate-400 text-sm">
              Unable to load Messaging — church or user context missing.
            </div>
          );
        }
        return (
          <div className="flex-1 min-h-0 overflow-hidden flex flex-col">
            {mobileSmsUrl && (
              <MobileSmsBanner url={mobileSmsUrl} />
            )}
            <div className="flex-1 min-h-0 overflow-hidden">
              <MessagingModule
                churchId={churchId}
                church={church}
                currentUser={currentUser}
                onUpdateChurch={onUpdateChurch || (() => {})}
                controlledTab={smsTab}
                activeNumberId={activeNumberId}
                onActiveNumberIdChange={onActiveNumberIdChange}
              />
            </div>
          </div>
        );
      })()}


      {/* ─── Voice Tab ────────────────────────────────────────────────── */}
      {effectiveTab === 'voice' && (
        <VoiceToolView churchId={churchId} church={church} currentUser={currentUser} />
      )}

      {/* ─── Polls Tab ────────────────────────────────────────────────── */}
      {effectiveTab === 'polls' && (
        <div className="flex-1 overflow-y-auto">
          <PollsManager
            churchId={churchId}
            currentUserId={currentUserId || ''}
            churchSmsNumber={church?.smsSettings?.twilioPhoneNumber || undefined}
          />
        </div>
      )}


      {/* ─── QR Codes Tab ─────────────────────────────────────────────── */}
      {effectiveTab === 'qrcodes' && (
        <div className="flex-1 min-h-0 overflow-hidden">
          <QrCodeGenerator churchId={churchId} />
        </div>
      )}

      {/* ─── Files Tab ────────────────────────────────────────────────── */}
      {effectiveTab === 'files' && (
        <div className="flex-1 min-h-0 overflow-hidden">
          <FileManager 
            churchId={churchId} 
            currentUser={currentUser!} 
            church={church} 
            files={files}
            setFiles={setFiles}
            isLoading={filesLoading}
            loadFiles={loadToolsFiles}
          />
        </div>
      )}

      {/* ─── Forms Tab ────────────────────────────────────────────────── */}
      {effectiveTab === 'forms' && (
        <div className="flex-1 overflow-y-auto">
          <FormsManager churchId={churchId} currentUser={currentUser!} />
        </div>
      )}

      {/* ─── Notes Tab ────────────────────────────────────────────────── */}
      {effectiveTab === 'notes' && (
        <div className="flex-1 min-h-0 overflow-hidden">
          <NotesManager churchId={churchId} currentUser={currentUser} church={church} />
        </div>
      )}

      {/* ─── Digital Bulletin Tab ─────────────────────────────────────── */}
      {effectiveTab === 'bulletin' && (
        <div className="flex-1 min-h-0 overflow-hidden">
          <BulletinManager
            churchId={churchId}
            currentUser={currentUser}
            church={church}
            campaigns={campaigns}
          />
        </div>
      )}

      {/* ─── Church Helper Tab ──────────────────────────────────── */}
      {effectiveTab === 'church-helper' && (
        <div className="flex-1 min-h-0 overflow-auto">
          <ChurchHelperView churchId={churchId} church={church} currentUser={currentUser} />
        </div>
      )}

      {/* ─── Emails Tab ───────────────────────────────────────────────── */}
      {effectiveTab === 'emails' && (
        <>
          {/* Toast */}
          {toast && (
            <div className={`fixed top-4 left-1/2 -translate-x-1/2 z-[100] px-5 py-3 rounded-2xl shadow-xl text-sm font-semibold text-white transition-all ${
              toast.type === 'success' ? 'bg-emerald-600' : 'bg-red-600'
            }`}>
              {toast.msg}
            </div>
          )}

          {/* Campaign Preview Modal */}
          {previewCampaign && (
            <CampaignPreviewModal
              campaign={previewCampaign}
              onClose={() => setPreviewCampaign(null)}
              churchLogoUrl={church?.logoUrl}
            />
          )}

          {/* Send Test Modal */}
          {showTestModal && activeCampaign && (
            <SendTestModal
              onConfirm={handleSendTest}
              onCancel={() => setShowTestModal(false)}
              isSending={isSendingTest}
            />
          )}

          {/* Schedule Modal */}
          {showScheduleModal && activeCampaign && (
            <ScheduleModal
              onConfirm={handleSchedule}
              onCancel={() => setShowScheduleModal(false)}
              isScheduling={isScheduling}
            />
          )}

          {/* New campaign modal */}
          {showNewModal && (
            <NewCampaignModal onConfirm={handleCreate} onCancel={() => setShowNewModal(false)} />
          )}

          {/* Quick Send Modal */}
          {showQuickSendModal && currentUser && (
            <QuickSendModal
              churchId={churchId}
              church={church}
              currentUser={currentUser}
              onClose={() => setShowQuickSendModal(false)}
              onSendQuickEmail={handleSendQuickEmail}
            />
          )}

          {/* Duplicate campaign modal */}
          {duplicateCampaignState && (
            <NewCampaignModal
              title="Duplicate Email Campaign"
              description={`Enter a new name for the copy of "${duplicateCampaignState.name}".`}
              defaultName={`Copy of ${duplicateCampaignState.name}`}
              onConfirm={finishDuplicate}
              onCancel={() => setDuplicateCampaignState(null)}
            />
          )}

          {activeCampaign ? (
            <>
              {/* Scheduled Banner */}
              {activeCampaign.status === 'scheduled' && activeCampaign.scheduledAt && (
                <div className="shrink-0 flex items-center justify-between gap-3 px-5 py-2 bg-amber-50 dark:bg-amber-900/20 border-b border-amber-200 dark:border-amber-800">
                  <div className="flex items-center gap-2 text-xs text-amber-700 dark:text-amber-400">
                    <Clock size={13} />
                    <span className="font-semibold">Scheduled:</span>
                    {new Date(activeCampaign.scheduledAt).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })}
                    {activeCampaign.retryCount ? <span className="ml-2 text-red-500">· Retry {activeCampaign.retryCount}/5{activeCampaign.lastError ? ` (${activeCampaign.lastError})` : ''}</span> : null}
                  </div>
                  <button
                    onClick={handleCancelSchedule}
                    className="text-xs font-semibold text-amber-700 dark:text-amber-400 hover:text-red-600 dark:hover:text-red-400 transition"
                  >
                    Cancel Schedule
                  </button>
                </div>
              )}
              <EmailEditor
                key={activeCampaign.id}
                campaign={activeCampaign}
                churchId={churchId}
                church={church}
                onBack={() => setActiveCampaign(null)}
                onSave={handleSave}
                onSend={handleSend}
                onSendTest={() => setShowTestModal(true)}
                onSchedule={() => setShowScheduleModal(true)}
                isSending={isSending}
                isScheduled={activeCampaign.status === 'scheduled'}
                onLogoUploaded={logoUrl => onUpdateChurch?.({ logoUrl })}
                onLogoRemoved={() => onUpdateChurch?.({ logoUrl: undefined })}
                onBrandKitSaved={emailBrandKit => onUpdateChurch?.({ emailBrandKit })}
                onSaveAsTemplate={handleSaveAsTemplate}
              />
            </>
          ) : (
            <div className="flex-1 overflow-y-auto flex flex-col">
              {/* Emails Sub-Section Tab Switcher */}
              <div className="shrink-0 flex items-center justify-between px-6 pt-3 pb-0 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800">
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => setEmailSection('campaigns')}
                    className={`flex items-center gap-2 px-4 py-2.5 -mb-px text-xs font-bold border-b-2 transition ${
                      emailSection === 'campaigns'
                        ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400 dark:border-indigo-400'
                        : 'border-transparent text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'
                    }`}
                  >
                    <Send size={13} /> Campaigns &amp; Broadcasts
                  </button>
                  <button
                    onClick={() => setEmailSection('newsletter')}
                    className={`flex items-center gap-2 px-4 py-2.5 -mb-px text-xs font-bold border-b-2 transition ${
                      emailSection === 'newsletter'
                        ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400 dark:border-indigo-400'
                        : 'border-transparent text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'
                    }`}
                  >
                    <Mail size={13} /> Newsletter &amp; Website Widgets
                  </button>
                </div>
              </div>

              {emailSection === 'newsletter' ? (
                <NewsletterWidgetManager 
                  churchId={churchId} 
                  church={church} 
                  currentUser={currentUser} 
                />
              ) : (
                <>
                  {church?.emailSettings && (
                    <div className={`shrink-0 flex items-center gap-3 px-5 py-2 border-b text-xs font-medium ${
                      church.emailSettings.mode === 'custom' && church.emailSettings.domainVerified
                        ? 'bg-emerald-50 dark:bg-emerald-900/20 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-400'
                        : church.emailSettings.mode === 'custom'
                        ? 'bg-amber-50 dark:bg-amber-900/20 border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-400'
                        : 'bg-indigo-50 dark:bg-indigo-900/20 border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-400'
                    }`}>
                      <Mail size={13} className="shrink-0" />
                      <span>
                        {church.emailSettings.mode === 'custom' && church.emailSettings.domainVerified
                          ? `Sending from ${church.emailSettings.fromEmail} (custom domain ✓ verified)`
                          : church.emailSettings.mode === 'custom'
                          ? `Custom domain pending DNS verification — currently using ${church.emailSettings.fromEmail}`
                          : `Sending via ${church.emailSettings.fromEmail || 'shared subdomain'}`
                        }
                      </span>
                    </div>
                  )}
                  {!church?.emailSettings && (
                    <div className="shrink-0 flex items-center justify-between gap-3 px-5 py-2.5 bg-amber-50 dark:bg-amber-900/20 border-b border-amber-200 dark:border-amber-800">
                      <div className="flex items-center gap-2 text-xs text-amber-700 dark:text-amber-400">
                        <Mail size={13} className="shrink-0" />
                        <span className="font-semibold">Email not configured.</span>
                        <span>Go to Settings &amp; Administration → Mail Settings to set up your From address before sending.</span>
                      </div>
                    </div>
                  )}
                  <CampaignListView
                    churchId={churchId}
                    church={church}
                    campaigns={campaigns}
                    isLoading={isLoading}
                    onOpen={c => setActiveCampaign(c)}
                    onPreview={c => setPreviewCampaign(c)}
                    onDelete={handleDelete}
                    onDuplicate={handleDuplicate}
                    onSaveAsTemplate={handleSaveAsTemplate}
                    onStartFromLastSent={handleStartFromLastSent}
                    onOpenGallery={() => setShowTemplateGallery(true)}
                    onCreate={() => setShowNewModal(true)}
                    setIsQuickSendOpen={setShowQuickSendModal}
                  />
                  {showTemplateGallery && (
                    <EmailTemplateGalleryModal
                      church={church}
                      savedTemplates={savedTemplates}
                      defaultSettings={DEFAULT_TEMPLATE}
                      onUseTemplate={handleCreateFromTemplate}
                      onStartBlank={() => {
                        setShowTemplateGallery(false);
                        setShowNewModal(true);
                      }}
                      onDeleteSaved={handleDeleteSavedTemplate}
                      onClose={() => setShowTemplateGallery(false)}
                    />
                  )}
                </>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
};
