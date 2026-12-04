import React, { useEffect, useState } from 'react';
import { LifeStressSettings } from '../types';
import {
  DEFAULT_LIFE_STRESS_SETTINGS,
  DEFAULT_LIFE_STRESS_SMS_TEMPLATE,
  DEFAULT_LIFE_STRESS_EMAIL_SUBJECT,
  DEFAULT_LIFE_STRESS_EMAIL_BODY,
  HOLMES_RAHE_QUICK_SUBSET_IDS,
  ALL_HOLMES_RAHE_EVENTS,
} from '../constants/holmesRaheScale';
import { resolveLifeStressSettings } from '../services/lifeStressService';

interface LifeStressSettingsViewProps {
  settings?: LifeStressSettings;
  onSave: (next: LifeStressSettings) => void;
}

export const LifeStressSettingsView: React.FC<LifeStressSettingsViewProps> = ({
  settings,
  onSave,
}) => {
  const [local, setLocal] = useState<LifeStressSettings>(() =>
    resolveLifeStressSettings(settings)
  );
  const [isDirty, setIsDirty] = useState(false);

  useEffect(() => {
    setLocal(resolveLifeStressSettings(settings));
  }, [settings]);

  const update = <K extends keyof LifeStressSettings>(
    key: K,
    value: LifeStressSettings[K]
  ) => {
    setLocal((prev) => ({ ...prev, [key]: value }));
    setIsDirty(true);
  };

  const toggleImmediateEvent = (eventId: string) => {
    setLocal((prev) => {
      const exists = prev.immediateCareEventIds.includes(eventId);
      const next = exists
        ? prev.immediateCareEventIds.filter((id) => id !== eventId)
        : [...prev.immediateCareEventIds, eventId];
      return { ...prev, immediateCareEventIds: next };
    });
    setIsDirty(true);
  };

  const customSubsetIds =
    local.customCheckInEventIds && local.customCheckInEventIds.length > 0
      ? local.customCheckInEventIds
      : HOLMES_RAHE_QUICK_SUBSET_IDS;

  const toggleCustomSubsetEvent = (eventId: string) => {
    const exists = customSubsetIds.includes(eventId);
    const next = exists
      ? customSubsetIds.filter((id) => id !== eventId)
      : [...customSubsetIds, eventId];
    update('customCheckInEventIds', next);
  };

  const handleSave = () => {
    onSave(local);
    setIsDirty(false);
  };

  const handleReset = () => {
    setLocal(DEFAULT_LIFE_STRESS_SETTINGS);
    setIsDirty(true);
  };

  // Show top acute events (LCU >= 30) for immediate-care override toggles
  const acuteCandidates = ALL_HOLMES_RAHE_EVENTS.filter((e) => e.lcu >= 30);

  return (
    <div className="bg-white dark:bg-slate-900 p-8 sm:p-10 rounded-[3rem] border border-slate-100 dark:border-slate-800 shadow-sm space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h3 className="text-xl font-black text-slate-900 dark:text-white flex items-center gap-2">
            ❤️‍🩹 Holmes-Rahe Life Stress &amp; Pastoral Care
          </h3>
          <p className="text-xs text-slate-400 dark:text-slate-500 font-bold uppercase tracking-wide mt-1">
            Configure Life Change Unit (LCU) thresholds, rolling window, and acute care triggers
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleReset}
            className="px-3.5 py-2 rounded-xl text-xs font-bold text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
          >
            Reset Defaults
          </button>
          <button
            type="button"
            disabled={!isDirty}
            onClick={handleSave}
            className="px-5 py-2 rounded-xl text-xs font-black bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-40 transition cursor-pointer"
          >
            Save Care Settings
          </button>
        </div>
      </div>

      {/* Core Controls */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700 space-y-2">
          <label className="text-xs font-black text-slate-800 dark:text-white block">
            Scoring Window Mode
          </label>
          <select
            value={local.decayMode}
            onChange={(e) =>
              update('decayMode', e.target.value as 'rolling' | 'gradual_decay')
            }
            className="w-full px-3 py-2 text-xs font-bold rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
          >
            <option value="rolling">12-Month Rolling Window (Standard Holmes-Rahe)</option>
            <option value="gradual_decay">Gradual Decay (100% mo 0–6, 50% mo 7–12)</option>
          </select>
          <p className="text-[11px] text-slate-500">
            Events older than {local.windowMonths} months automatically expire from active scoring.
          </p>
        </div>

        <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700 space-y-2">
          <label className="text-xs font-black text-slate-800 dark:text-white block">
            Rolling Window Length (Months)
          </label>
          <input
            type="number"
            min={3}
            max={24}
            value={local.windowMonths}
            onChange={(e) =>
              update('windowMonths', Math.max(3, Math.min(24, parseInt(e.target.value, 10) || 12)))
            }
            className="w-full px-3 py-2 text-xs font-bold rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
          />
          <p className="text-[11px] text-slate-500">
            Clinical Holmes-Rahe standard is 12 months.
          </p>
        </div>

        <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700 space-y-2">
          <label className="text-xs font-black text-slate-800 dark:text-white block">
            Elevated Care Watch Threshold (LCU)
          </label>
          <input
            type="number"
            min={50}
            max={500}
            value={local.moderateThreshold}
            onChange={(e) =>
              update('moderateThreshold', parseInt(e.target.value, 10) || 150)
            }
            className="w-full px-3 py-2 text-xs font-bold rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
          />
          <p className="text-[11px] text-slate-500">
            Default: 150 LCU (Moderate stress accumulation).
          </p>
        </div>

        <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700 space-y-2">
          <label className="text-xs font-black text-slate-800 dark:text-white block">
            Urgent Pastoral Care Threshold (LCU)
          </label>
          <input
            type="number"
            min={100}
            max={1000}
            value={local.highThreshold}
            onChange={(e) =>
              update('highThreshold', parseInt(e.target.value, 10) || 300)
            }
            className="w-full px-3 py-2 text-xs font-bold rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
          />
          <p className="text-[11px] text-slate-500">
            Default: 300 LCU (High stress accumulation).
          </p>
        </div>
      </div>

      {/* Modern & Ministry Extensions Toggle */}
      <div className="p-4 rounded-2xl bg-indigo-50/60 dark:bg-indigo-950/30 border border-indigo-200/70 dark:border-indigo-900 flex items-center justify-between gap-4">
        <div>
          <p className="text-xs font-black text-slate-900 dark:text-white">
            Include Modern &amp; Ministry Care Extensions
          </p>
          <p className="text-[11px] text-slate-600 dark:text-slate-300">
            Adds 6 pastoral events alongside the classic 43 Holmes-Rahe items: Miscarriage/infertility, Caregiving for aging parent, Child mental health crisis, Addiction/recovery crisis, Natural disaster, and Severe burnout/anxiety.
          </p>
        </div>
        <input
          type="checkbox"
          checked={local.enableModernExtensions}
          onChange={(e) => update('enableModernExtensions', e.target.checked)}
          className="w-5 h-5 rounded border-indigo-300 text-indigo-600 cursor-pointer shrink-0"
        />
      </div>

      {/* Default Check-In Invite Messages */}
      <div className="p-5 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <p className="text-xs font-black text-slate-900 dark:text-white">
              Default Check-In Invite Messages
            </p>
            <p className="text-[11px] text-slate-500">
              Customize the default SMS and Email templates used when sending the Life Season Check-In. Placeholders:{' '}
              <code className="text-indigo-600 dark:text-indigo-400 font-bold">{'{firstName}'}</code>,{' '}
              <code className="text-indigo-600 dark:text-indigo-400 font-bold">{'{churchName}'}</code>,{' '}
              <code className="text-indigo-600 dark:text-indigo-400 font-bold">{'{link}'}</code>
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              update('defaultSmsMessage', DEFAULT_LIFE_STRESS_SMS_TEMPLATE);
              update('defaultEmailSubject', DEFAULT_LIFE_STRESS_EMAIL_SUBJECT);
              update('defaultEmailBody', DEFAULT_LIFE_STRESS_EMAIL_BODY);
            }}
            className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline self-start sm:self-auto cursor-pointer"
          >
            Reset Messages
          </button>
        </div>

        <div className="space-y-3">
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                Default SMS Message
              </label>
              <div className="flex items-center gap-1">
                {['{firstName}', '{churchName}', '{link}'].map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() =>
                      update(
                        'defaultSmsMessage',
                        `${local.defaultSmsMessage ?? DEFAULT_LIFE_STRESS_SMS_TEMPLATE} ${tag}`
                      )
                    }
                    className="px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/70 text-indigo-600 dark:text-indigo-300 text-[10px] font-mono font-bold hover:bg-indigo-100 cursor-pointer"
                  >
                    +{tag}
                  </button>
                ))}
              </div>
            </div>
            <textarea
              rows={3}
              value={local.defaultSmsMessage ?? DEFAULT_LIFE_STRESS_SMS_TEMPLATE}
              onChange={(e) => update('defaultSmsMessage', e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white leading-relaxed"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
              Default Email Subject
            </label>
            <input
              type="text"
              value={local.defaultEmailSubject ?? DEFAULT_LIFE_STRESS_EMAIL_SUBJECT}
              onChange={(e) => update('defaultEmailSubject', e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
              Default Email Body
            </label>
            <textarea
              rows={4}
              value={local.defaultEmailBody ?? DEFAULT_LIFE_STRESS_EMAIL_BODY}
              onChange={(e) => update('defaultEmailBody', e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white leading-relaxed"
            />
          </div>
        </div>
      </div>

      {/* Check-In Length & Custom Event Subset */}
      <div className="p-5 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <p className="text-xs font-black text-slate-900 dark:text-white">
              Default Check-In Length &amp; Custom Subset ({customSubsetIds.length} selected)
            </p>
            <p className="text-[11px] text-slate-500">
              Choose whether check-in links default to the short 15-event Quick Care list, your church’s custom subset below, or all {ALL_HOLMES_RAHE_EVENTS.length} events.
            </p>
          </div>
          <select
            value={local.defaultCheckInMode || 'quick'}
            onChange={(e) =>
              update('defaultCheckInMode', e.target.value as 'quick' | 'custom' | 'full')
            }
            className="px-3 py-2 text-xs font-bold rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white shrink-0"
          >
            <option value="quick">Quick Care ({HOLMES_RAHE_QUICK_SUBSET_IDS.length} key events)</option>
            <option value="custom">Church Custom Subset ({customSubsetIds.length} events)</option>
            <option value="full">Full Holmes-Rahe Scale (All {ALL_HOLMES_RAHE_EVENTS.length})</option>
          </select>
        </div>

        <div className="flex items-center justify-between gap-2 text-[11px]">
          <span className="font-bold text-slate-600 dark:text-slate-300">
            Customize events included in “Church Custom Subset”:
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => update('customCheckInEventIds', HOLMES_RAHE_QUICK_SUBSET_IDS)}
              className="text-indigo-600 dark:text-indigo-400 font-bold hover:underline cursor-pointer"
            >
              Reset to Quick 15
            </button>
            <span className="text-slate-300">•</span>
            <button
              type="button"
              onClick={() =>
                update(
                  'customCheckInEventIds',
                  ALL_HOLMES_RAHE_EVENTS.filter((e) => e.lcu >= 35).map((e) => e.id)
                )
              }
              className="text-indigo-600 dark:text-indigo-400 font-bold hover:underline cursor-pointer"
            >
              High-Impact (35+ LCU)
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-56 overflow-y-auto pr-1">
          {ALL_HOLMES_RAHE_EVENTS.map((ev) => {
            const checked = customSubsetIds.includes(ev.id);
            return (
              <label
                key={ev.id}
                className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-xs cursor-pointer transition ${
                  checked
                    ? 'bg-indigo-50 dark:bg-indigo-950/40 border-indigo-300 dark:border-indigo-700 text-indigo-950 dark:text-indigo-100'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                }`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleCustomSubsetEvent(ev.id)}
                    className="rounded border-slate-300 text-indigo-600"
                  />
                  <span className="truncate font-semibold">{ev.label}</span>
                </span>
                <span className="text-[10px] font-black text-slate-400 shrink-0">
                  {ev.lcu}
                </span>
              </label>
            );
          })}
        </div>
      </div>

      {/* Immediate Care Override Events */}
      <div className="space-y-2.5">
        <div>
          <p className="text-xs font-black text-slate-900 dark:text-white">
            Immediate Pastoral Care Single-Event Triggers
          </p>
          <p className="text-[11px] text-slate-500">
            Checked events immediately flag a member for Priority Pastoral Care even if their 12-month total is below {local.moderateThreshold} LCU.
          </p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-56 overflow-y-auto pr-1">
          {acuteCandidates.map((ev) => {
            const checked = local.immediateCareEventIds.includes(ev.id);
            return (
              <label
                key={ev.id}
                className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-xs cursor-pointer transition ${
                  checked
                    ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-300 dark:border-rose-800 text-rose-900 dark:text-rose-200'
                    : 'bg-slate-50 dark:bg-slate-800/40 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                }`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleImmediateEvent(ev.id)}
                    className="rounded border-slate-300 text-rose-600"
                  />
                  <span className="truncate font-semibold">{ev.label}</span>
                </span>
                <span className="text-[10px] font-black text-rose-600 dark:text-rose-400 shrink-0">
                  {ev.lcu}
                </span>
              </label>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export default LifeStressSettingsView;
