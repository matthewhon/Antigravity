import React, { useState, useEffect } from 'react';
import QRCode from 'qrcode';
import {
  X, Calendar, Tag, Users, QrCode, Share2, Copy, Download,
  RefreshCw, ExternalLink, CheckCircle, Sparkles, Monitor, ShieldCheck
} from 'lucide-react';
import { PhotoAlbum, PcoRegistrationEvent, User, UserRole } from '../types';
import {
  toDateKey,
  getCalendarWeekKey,
  formatCalendarWeekLabel,
  generateShareToken,
  generateQrSlideDataUrl,
} from '../services/photoUtils';

const TEAM_UPLOAD_ROLES: UserRole[] = [
  'Files', 'Email', 'Messaging', 'Website', 'Services', 'Groups', 'People', 'Pastor', 'Pastoral Care'
];

interface AlbumFormModalProps {
  churchId: string;
  currentUser: User;
  existingAlbum?: PhotoAlbum | null;
  events: PcoRegistrationEvent[];
  onClose: () => void;
  onSave: (album: PhotoAlbum) => Promise<void>;
}

export const AlbumFormModal: React.FC<AlbumFormModalProps> = ({
  churchId,
  currentUser,
  existingAlbum,
  events,
  onClose,
  onSave,
}) => {
  const [title, setTitle] = useState(existingAlbum?.title || '');
  const [description, setDescription] = useState(existingAlbum?.description || '');
  const [eventDate, setEventDate] = useState(existingAlbum?.eventDate || toDateKey());
  const [eventId, setEventId] = useState(existingAlbum?.eventId || '');
  const [eventName, setEventName] = useState(existingAlbum?.eventName || '');
  const [tagsInput, setTagsInput] = useState((existingAlbum?.tags || []).join(', '));
  const [allowAllTeamUpload, setAllowAllTeamUpload] = useState(
    existingAlbum ? existingAlbum.allowAllTeamUpload : true
  );
  const [allowedRoles, setAllowedRoles] = useState<string[]>(
    existingAlbum?.allowedUploaderRoles || ['Files', 'Email', 'Messaging']
  );
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const weekendKey = getCalendarWeekKey(eventDate);
  const weekInfo = formatCalendarWeekLabel(weekendKey);

  const handleEventSelect = (selectedId: string) => {
    setEventId(selectedId);
    if (!selectedId) return;
    const found = events.find(e => e.id === selectedId);
    if (found) {
      setEventName(found.name);
      if (found.startsAt) {
        setEventDate(toDateKey(found.startsAt));
      }
    }
  };

  const toggleRole = (role: string) => {
    setAllowedRoles(prev =>
      prev.includes(role) ? prev.filter(r => r !== role) : [...prev, role]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setSaving(true);
    setErrorMsg('');
    try {
      const now = Date.now();
      const tags = tagsInput
        .split(',')
        .map(t => t.trim())
        .filter(Boolean);

      const album: PhotoAlbum = {
        id: existingAlbum?.id || `album_${now}_${Math.random().toString(36).slice(2, 7)}`,
        churchId,
        title: title.trim(),
        description: description.trim() || undefined,
        coverFileId: existingAlbum?.coverFileId,
        coverUrl: existingAlbum?.coverUrl,
        eventDate,
        weekendKey,
        eventId: eventId || undefined,
        eventName: eventName.trim() || undefined,
        tags,
        allowAllTeamUpload,
        allowedUploaderRoles: allowAllTeamUpload ? undefined : allowedRoles,
        allowedUploaderUserIds: existingAlbum?.allowedUploaderUserIds,
        guestUploadEnabled: existingAlbum?.guestUploadEnabled ?? false,
        guestUploadToken: existingAlbum?.guestUploadToken,
        guestUploadExpiresAt: existingAlbum?.guestUploadExpiresAt,
        guestUploadPrompt: existingAlbum?.guestUploadPrompt,
        requireApproval: existingAlbum?.requireApproval ?? true,
        publicGalleryEnabled: existingAlbum?.publicGalleryEnabled ?? false,
        publicGalleryToken: existingAlbum?.publicGalleryToken,
        allowPublicDownloads: existingAlbum?.allowPublicDownloads ?? true,
        photoCount: existingAlbum?.photoCount ?? 0,
        pendingCount: existingAlbum?.pendingCount ?? 0,
        createdByUid: existingAlbum?.createdByUid || currentUser.id,
        createdAt: existingAlbum?.createdAt || now,
        updatedAt: now,
      };
      await onSave(album);
      onClose();
    } catch (err: any) {
      console.error('Failed to save album:', err);
      setErrorMsg(err?.message || 'Failed to save album. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
      <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
          <h3 className="font-bold text-lg text-slate-900 dark:text-white">
            {existingAlbum ? 'Edit Photo Album' : 'Create Photo Album'}
          </h3>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200">
            <X size={20} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4 overflow-y-auto">
          {errorMsg && (
            <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 text-xs font-semibold text-red-700 dark:text-red-300">
              {errorMsg}
            </div>
          )}
          <div>
            <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Album Name *
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={e => setTitle(e.target.value)}
              placeholder="e.g. Easter Sunday, Fall Baptism Night, Youth Retreat"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
            />
          </div>

          <div>
            <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Description (optional)
            </label>
            <textarea
              rows={2}
              value={description}
              onChange={e => setDescription(e.target.value)}
              placeholder="Short note shown to team members and on the public gallery..."
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white text-sm focus:ring-2 focus:ring-indigo-500 outline-none resize-none"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1 flex items-center gap-1.5">
                <Calendar size={14} className="text-indigo-500" /> Date
              </label>
              <input
                type="date"
                value={eventDate}
                onChange={e => setEventDate(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
              />
              <p className="text-xs text-indigo-600 dark:text-indigo-400 mt-1 font-medium">
                Calendar week: {weekInfo.range}
              </p>
            </div>

            <div>
              <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1 flex items-center gap-1.5">
                <Sparkles size={14} className="text-indigo-500" /> Tag to an Event
              </label>
              {events.length > 0 && (
                <select
                  value={eventId}
                  onChange={e => handleEventSelect(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white text-sm focus:ring-2 focus:ring-indigo-500 outline-none mb-2"
                >
                  <option value="">-- Select PCO Event (optional) --</option>
                  {events.map(ev => (
                    <option key={ev.id} value={ev.id}>
                      {ev.name} {ev.startsAt ? `(${toDateKey(ev.startsAt)})` : ''}
                    </option>
                  ))}
                </select>
              )}
              <input
                type="text"
                value={eventName}
                onChange={e => {
                  setEventName(e.target.value);
                  if (!e.target.value) setEventId('');
                }}
                placeholder="Or type custom event name..."
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1 flex items-center gap-1.5">
              <Tag size={14} className="text-indigo-500" /> Default Album Tags (comma separated)
            </label>
            <input
              type="text"
              value={tagsInput}
              onChange={e => setTagsInput(e.target.value)}
              placeholder="e.g. baptism, worship night, sunday, kids"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
            />
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Users size={16} className="text-indigo-500" />
                <span className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                  Team Upload Access
                </span>
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={allowAllTeamUpload}
                  onChange={e => setAllowAllTeamUpload(e.target.checked)}
                  className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                Allow all team members
              </label>
            </div>
            {!allowAllTeamUpload && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {TEAM_UPLOAD_ROLES.map(role => {
                  const active = allowedRoles.includes(role);
                  return (
                    <button
                      type="button"
                      key={role}
                      onClick={() => toggleRole(role)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors ${
                        active
                          ? 'bg-indigo-600 text-white'
                          : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {role}
                    </button>
                  );
                })}
              </div>
            )}
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Admins, Files, Email, and Messaging roles always have upload access.
            </p>
          </div>

          <div className="pt-2 flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || !title.trim()}
              className="px-5 py-2 text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 rounded-xl shadow-sm"
            >
              {saving ? 'Saving...' : existingAlbum ? 'Save Album' : 'Create Album'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

interface AlbumGuestUploadModalProps {
  album: PhotoAlbum;
  churchName?: string;
  onClose: () => void;
  onUpdateAlbum: (updated: PhotoAlbum) => Promise<void>;
  showToast: (msg: string, type?: 'success' | 'error') => void;
}

export const AlbumGuestUploadModal: React.FC<AlbumGuestUploadModalProps> = ({
  album,
  churchName,
  onClose,
  onUpdateAlbum,
  showToast,
}) => {
  const [enabled, setEnabled] = useState(album.guestUploadEnabled);
  const [token, setToken] = useState(album.guestUploadToken || generateShareToken());
  const [requireApproval, setRequireApproval] = useState(album.requireApproval !== false);
  const [prompt, setPrompt] = useState(album.guestUploadPrompt || '');
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const uploadUrl = `${window.location.origin}/album-upload/${token}`;

  useEffect(() => {
    QRCode.toDataURL(uploadUrl, { width: 320, margin: 2 }).then(setQrDataUrl).catch(() => {});
  }, [uploadUrl]);

  const handleSave = async (override?: Partial<PhotoAlbum>) => {
    setSaving(true);
    try {
      const updated: PhotoAlbum = {
        ...album,
        guestUploadEnabled: override?.guestUploadEnabled ?? enabled,
        guestUploadToken: override?.guestUploadToken ?? token,
        requireApproval: override?.requireApproval ?? requireApproval,
        guestUploadPrompt: (override?.guestUploadPrompt ?? prompt).trim() || undefined,
        updatedAt: Date.now(),
      };
      await onUpdateAlbum(updated);
      showToast('Guest upload settings saved.');
    } catch {
      showToast('Failed to save guest upload settings.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleEnabled = async (next: boolean) => {
    setEnabled(next);
    await handleSave({ guestUploadEnabled: next });
  };

  const handleRegenerate = async () => {
    if (!window.confirm('Generate a new link & QR code? The previous QR code will stop working.')) return;
    const nextToken = generateShareToken();
    setToken(nextToken);
    await handleSave({ guestUploadToken: nextToken, guestUploadEnabled: true });
    setEnabled(true);
  };

  const downloadDataUrl = (dataUrl: string, fileName: string) => {
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = fileName;
    a.click();
  };

  const handleDownloadSlide = async () => {
    try {
      const slideUrl = await generateQrSlideDataUrl({
        url: uploadUrl,
        title: album.title,
        subtitle: album.eventName || formatCalendarWeekLabel(album.weekendKey).title,
        churchName,
        prompt: prompt.trim() || undefined,
      });
      downloadDataUrl(slideUrl, `${album.title.replace(/[^a-z0-9]+/gi, '_')}_QR_Slide.png`);
      showToast('16:9 slide downloaded!');
    } catch {
      showToast('Failed to generate slide.', 'error');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
      <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <QrCode size={20} className="text-indigo-500" />
            <h3 className="font-bold text-lg text-slate-900 dark:text-white">Guest Photo Uploads</h3>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200">
            <X size={20} />
          </button>
        </div>

        <div className="p-6 space-y-5 overflow-y-auto">
          <div className="flex items-center justify-between p-4 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-100 dark:border-indigo-900/60">
            <div>
              <div className="font-semibold text-sm text-slate-900 dark:text-white">
                Turn on Guest Uploads
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                Anyone with the link or QR code can upload photos from their phone—no app or login needed.
              </p>
            </div>
            <button
              type="button"
              onClick={() => handleToggleEnabled(!enabled)}
              disabled={saving}
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                enabled ? 'bg-indigo-600' : 'bg-slate-300 dark:bg-slate-700'
              }`}
            >
              <span
                className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                  enabled ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          <label className="flex items-start gap-3 p-3 rounded-xl border border-slate-200 dark:border-slate-800 cursor-pointer">
            <input
              type="checkbox"
              checked={requireApproval}
              onChange={e => setRequireApproval(e.target.checked)}
              className="mt-0.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
            />
            <div>
              <div className="text-sm font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                <ShieldCheck size={15} className="text-emerald-500" />
                Review & approve before showing in album
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Recommended: guest photos land in your Pending Approvals queue until staff approves them.
              </p>
            </div>
          </label>

          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
              Welcome Message / Instructions (optional)
            </label>
            <input
              type="text"
              value={prompt}
              onChange={e => setPrompt(e.target.value)}
              placeholder="e.g. Share your favorite moments from Easter morning!"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          {enabled && (
            <div className="space-y-4 pt-2 border-t border-slate-100 dark:border-slate-800">
              <div className="flex flex-col sm:flex-row items-center gap-5 bg-slate-50 dark:bg-slate-800/60 p-4 rounded-2xl border border-slate-200 dark:border-slate-700">
                {qrDataUrl && (
                  <img
                    src={qrDataUrl}
                    alt="Guest upload QR code"
                    className="w-36 h-36 rounded-xl bg-white p-2 shadow-sm shrink-0"
                  />
                )}
                <div className="flex-1 space-y-2.5 w-full">
                  <div className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    Upload Link
                  </div>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      readOnly
                      value={uploadUrl}
                      className="flex-1 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-300 font-mono truncate"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(uploadUrl);
                        showToast('Upload link copied!');
                      }}
                      className="p-2 rounded-lg bg-indigo-600 text-white hover:bg-indigo-700"
                      title="Copy link"
                    >
                      <Copy size={14} />
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-2 pt-1">
                    {qrDataUrl && (
                      <button
                        type="button"
                        onClick={() => downloadDataUrl(qrDataUrl, `${album.title.replace(/[^a-z0-9]+/gi, '_')}_QR.png`)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <Download size={13} /> Download QR
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleDownloadSlide}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-700"
                    >
                      <Monitor size={13} /> Download 16:9 Slide
                    </button>
                    <button
                      type="button"
                      onClick={handleRegenerate}
                      className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-700 dark:hover:text-slate-300 px-2 py-1"
                    >
                      <RefreshCw size={12} /> Reset link
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl"
            >
              Close
            </button>
            <button
              type="button"
              onClick={() => handleSave()}
              disabled={saving}
              className="px-5 py-2 text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl"
            >
              {saving ? 'Saving...' : 'Save Settings'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

interface AlbumShareModalProps {
  album: PhotoAlbum;
  onClose: () => void;
  onUpdateAlbum: (updated: PhotoAlbum) => Promise<void>;
  showToast: (msg: string, type?: 'success' | 'error') => void;
}

export const AlbumShareModal: React.FC<AlbumShareModalProps> = ({
  album,
  onClose,
  onUpdateAlbum,
  showToast,
}) => {
  const [enabled, setEnabled] = useState(album.publicGalleryEnabled);
  const [token, setToken] = useState(album.publicGalleryToken || generateShareToken());
  const [allowDownloads, setAllowDownloads] = useState(album.allowPublicDownloads !== false);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const galleryUrl = `${window.location.origin}/gallery/${token}`;

  useEffect(() => {
    QRCode.toDataURL(galleryUrl, { width: 280, margin: 2 }).then(setQrDataUrl).catch(() => {});
  }, [galleryUrl]);

  const handleSave = async (override?: Partial<PhotoAlbum>) => {
    setSaving(true);
    try {
      const updated: PhotoAlbum = {
        ...album,
        publicGalleryEnabled: override?.publicGalleryEnabled ?? enabled,
        publicGalleryToken: override?.publicGalleryToken ?? token,
        allowPublicDownloads: override?.allowPublicDownloads ?? allowDownloads,
        updatedAt: Date.now(),
      };
      await onUpdateAlbum(updated);
      showToast('Public gallery settings saved.');
    } catch {
      showToast('Failed to update share settings.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
      <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Share2 size={20} className="text-emerald-500" />
            <h3 className="font-bold text-lg text-slate-900 dark:text-white">Shareable Public Gallery</h3>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200">
            <X size={20} />
          </button>
        </div>

        <div className="p-6 space-y-5">
          <div className="flex items-center justify-between p-4 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-100 dark:border-emerald-900/60">
            <div>
              <div className="font-semibold text-sm text-slate-900 dark:text-white">
                Enable Shareable Gallery Link
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                Turn this album into a clean gallery your church can browse with one link. Only approved photos appear.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                const next = !enabled;
                setEnabled(next);
                handleSave({ publicGalleryEnabled: next });
              }}
              disabled={saving}
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                enabled ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
              }`}
            >
              <span
                className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                  enabled ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          <label className="flex items-center gap-3 p-3 rounded-xl border border-slate-200 dark:border-slate-800 cursor-pointer">
            <input
              type="checkbox"
              checked={allowDownloads}
              onChange={e => {
                setAllowDownloads(e.target.checked);
                handleSave({ allowPublicDownloads: e.target.checked });
              }}
              className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
            />
            <div>
              <div className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                Allow photo & Download All (.zip) downloads
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Visitors can download individual photos or the entire album as a ZIP file.
              </p>
            </div>
          </label>

          {enabled && (
            <div className="flex flex-col sm:flex-row items-center gap-4 bg-slate-50 dark:bg-slate-800/60 p-4 rounded-2xl border border-slate-200 dark:border-slate-700">
              {qrDataUrl && (
                <img
                  src={qrDataUrl}
                  alt="Gallery QR code"
                  className="w-28 h-28 rounded-xl bg-white p-1.5 shadow-sm shrink-0"
                />
              )}
              <div className="flex-1 space-y-2.5 w-full">
                <div className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Public Gallery Link
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    readOnly
                    value={galleryUrl}
                    className="flex-1 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-300 font-mono truncate"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(galleryUrl);
                      showToast('Gallery link copied!');
                    }}
                    className="p-2 rounded-lg bg-emerald-600 text-white hover:bg-emerald-700"
                    title="Copy link"
                  >
                    <Copy size={14} />
                  </button>
                </div>
                <div className="flex flex-wrap gap-2">
                  <a
                    href={galleryUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100"
                  >
                    <ExternalLink size={13} /> Open Gallery
                  </a>
                  {qrDataUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        const a = document.createElement('a');
                        a.href = qrDataUrl;
                        a.download = `${album.title.replace(/[^a-z0-9]+/gi, '_')}_Gallery_QR.png`;
                        a.click();
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100"
                    >
                      <Download size={13} /> Save QR
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          <div className="flex justify-end pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2 text-sm font-semibold text-white bg-slate-900 dark:bg-indigo-600 hover:bg-slate-800 dark:hover:bg-indigo-700 rounded-xl"
            >
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
