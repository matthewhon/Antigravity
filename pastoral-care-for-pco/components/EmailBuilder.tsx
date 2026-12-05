import React, { useState, useEffect, useRef, useCallback } from 'react';
import { DndContext, closestCenter, DragOverlay, PointerSensor, useSensor, useSensors } from '@dnd-kit/core';
import { arrayMove, SortableContext, verticalListSortingStrategy, useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useEditor, EditorContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { storage, db, auth } from '../services/firebase';
import { ref as storageRef, uploadBytesResumable, getDownloadURL, listAll } from 'firebase/storage';
import { collection, query, where, getDocs, doc, getDoc } from 'firebase/firestore';
import { ChurchVoiceEditor } from './ChurchVoiceEditor';
import { firestore } from '../services/firestoreService';
import { pcoService } from '../services/pcoService';
import { generateCampaignContent, CampaignWriterResult, fetchContentRecommendations, RecommendedContentItem, CampaignWriterItem } from '../services/geminiService';
import { AnalyticsWidgetBlock, AnalyticsWidgetId } from './DataChartSelector';
import { CanvaPickerModal } from './CanvaPickerModal';
import { GLOBAL_VARIABLES } from '../constants/globalVariables';
import { VariablePicker } from './VariablePicker';
import { Poll, ChurchNote } from '../types';
import { sanitizeHtml } from '../services/sanitizeHtml';
import {
  PCO_EVENT_CARD_LAYOUTS,
  PcoEventCardLayout,
  PcoEventButtonStyle,
  parseEventDateBadge,
  formatPcoEventTime,
  buildDirectionsUrl,
  getEffectiveEventLocation,
  stripHtmlTags,
} from '../services/pcoEventCard';
import {
  ChurchSectionBlockType,
  CHURCH_SECTION_BLOCK_TYPES,
  ChurchSectionTemplateDef,
} from '../constants/churchSectionTemplates';
import {
  ChurchSectionPalette,
  ChurchSectionPreview,
  ChurchSectionEditor,
} from './ChurchSectionBlocks';
import {
  Type, Heading as HeadingIcon, Image as ImageIcon, MousePointerClick, File,
  Minus, Video, Code, Users, Calendar, ClipboardList, GripVertical, Trash2,
  Copy, ChevronRight, ChevronDown, Palette, AlignLeft, AlignCenter, AlignRight, LayoutGrid, Plus,
  AtSign, Search, Loader2, X, ChevronUp, Bold, Italic, List, ListOrdered, Link, Upload, Images,
  Sparkles, Send, RotateCcw, Check, ChevronLeft, MessageSquare, FileText, Heart, Megaphone, DollarSign,
  ArrowUpToLine, Folder, FolderClosed, FolderOpen, CheckSquare, Square, ExternalLink, Filter, MapPin, Clock
} from 'lucide-react';

// ─── Types ───────────────────────────────────────────────────────────────────

export type BlockType =
  | 'text' | 'header' | 'image' | 'button' | 'file' | 'divider' | 'video' | 'html'
  | 'pco_group' | 'pco_registration' | 'pco_event' | 'pco_service_plan' | 'pco_form'
  | 'pco_groups_widget' | 'pco_registrations_widget' | 'pco_announcement'
  | 'pco_pledge_campaign'
  | 'pastoral_care_chart' | 'data_chart'
  | 'columns'
  | 'collapsible_section'
  | ChurchSectionBlockType
  // Bulletin-only embedded blocks
  | 'embedded_note' | 'embedded_poll' | 'embedded_form' | 'pco_giving_form';

export interface ColumnCell {
  id: string;
  blocks: { id: string; type: 'text' | 'image' | 'button'; content: any }[];
}

export type ColumnLayout = '1' | '2' | '3' | '2:1' | '1:2';

export interface EmailBlock {
  id: string;
  type: BlockType;
  content: any;
}

interface EmailBuilderProps {
  blocks: EmailBlock[];
  setBlocks: React.Dispatch<React.SetStateAction<EmailBlock[]>>;
  onImportPco: () => void;
  onOpenPastoralCare: () => void;
  onOpenDataChart: () => void;
  onOpenSettings: () => void;
  onEditBlock?: (id: string) => void;
  churchId?: string;
  campaignSubject?: string;
  churchName?: string;
  senderName?: string;
  /** 'email' (default) hides the embedded_note/poll/form palette; 'bulletin' shows them */
  context?: 'email' | 'bulletin';
  /** Called when the user picks an AI-suggested subject line */
  onSubjectSelect?: (subject: string) => void;
  /** Called when the user picks an AI-suggested preview/preheader text */
  onPreviewTextSelect?: (previewText: string) => void;
  /** Called when the user selects AI-suggested subjects for A/B testing */
  onAbVariantsSelect?: (variants: { text: string; style: string }[]) => void;
}

// ─── Block definitions for palette ───────────────────────────────────────────

const BLOCK_DEFS: { type: BlockType; label: string; icon: React.ReactNode; default: any }[] = [
  { type: 'text',                label: 'Text',        icon: <Type size={20} />,            default: { text: '<p>Start typing…</p>' } },
  { type: 'image',               label: 'Image',       icon: <ImageIcon size={20} />,       default: { src: '' } },
  { type: 'image',               label: 'Canva',       icon: <ImageIcon size={20} className="text-[#00c4cc]" />, default: { src: '', autoOpenCanva: true } },
  { type: 'button',              label: 'Button',      icon: <MousePointerClick size={20} />, default: { text: 'Click Here', url: '#', align: 'center', size: 'medium', borderRadius: 'rounded', color: '', textColor: '#ffffff' } },
  { type: 'collapsible_section', label: 'Collapsible', icon: <FolderClosed size={20} />,   default: { title: 'Groups', subtitle: '', defaultExpanded: false, blocks: [] } },
  { type: 'file',                label: 'File',        icon: <File size={20} />,            default: { name: 'document.pdf', url: '#' } },
  { type: 'divider',             label: 'Divider',     icon: <Minus size={20} />,           default: {} },
  { type: 'video',               label: 'Video',       icon: <Video size={20} />,           default: { src: '' } },
  { type: 'header',              label: 'Header',      icon: <HeadingIcon size={20} />,     default: { text: '<h2>New Heading</h2>' } },
  { type: 'html',                label: 'HTML',        icon: <Code size={20} />,            default: { html: '<p>Custom HTML</p>' } },
];

// ─── Block thumbnail (shown on canvas) ───────────────────────────────────────

const BlockThumbnail: React.FC<{ block: EmailBlock }> = ({ block }) => {
  const c = block.content || {};
  if (CHURCH_SECTION_BLOCK_TYPES.has(block.type)) {
    return <ChurchSectionPreview type={block.type} content={c} />;
  }
  switch (block.type) {
    case 'text':
    case 'header':
      return (
        <div
          className="text-sm text-slate-700 dark:text-slate-300 line-clamp-3 prose prose-sm max-w-none pointer-events-none"
          dangerouslySetInnerHTML={{ __html: sanitizeHtml(c.text || c.html || '') }}
        />
      );
    case 'image':
      return c.src
        ? <img src={c.src} alt="block" className="w-full max-h-48 object-cover rounded-lg" />
        : <div className="w-full h-24 bg-slate-100 dark:bg-slate-700 rounded-lg flex items-center justify-center text-slate-400"><ImageIcon size={28} /></div>;
    case 'button': {
      const btnBg = c.color || '#6366f1';
      const btnTc = c.textColor || '#ffffff';
      const btnRad = c.borderRadius === 'pill' ? 999 : c.borderRadius === 'square' ? 4 : 8;
      const btnPad = c.size === 'small' ? '4px 12px' : c.size === 'large' ? '12px 32px' : '8px 20px';
      const btnFs = c.size === 'small' ? 11 : c.size === 'large' ? 16 : 13;
      const alignClass = c.align === 'left' ? 'justify-start' : c.align === 'right' ? 'justify-end' : 'justify-center';
      return (
        <div className={`flex py-1 ${alignClass}`}>
          <span style={{ background: btnBg, color: btnTc, borderRadius: btnRad, padding: btnPad, fontSize: btnFs, fontWeight: 600, display: 'inline-block' }}>{c.text || 'Button'}</span>
        </div>
      );
    }
    case 'divider':
      return <hr className="border-t-2 border-slate-200 dark:border-slate-600 my-2" />;
    case 'video':
      return (
        <div className="flex items-center gap-2 text-slate-500 dark:text-slate-400 text-sm">
          <Video size={16} className="text-indigo-400" /> <span className="truncate">{c.src || 'No video URL set'}</span>
        </div>
      );
    case 'file':
      return (
        <div className="flex items-center gap-2 text-slate-500 dark:text-slate-400 text-sm">
          <File size={16} className="text-indigo-400" /> <span className="truncate">{c.name || 'Unnamed file'}</span>
        </div>
      );
    case 'html':
      return (
        <div
          className="pointer-events-none"
          dangerouslySetInnerHTML={{ __html: sanitizeHtml(c.html || '') }}
        />
      );
    case 'pco_registration':
    case 'pco_event': {
      const layout: PcoEventCardLayout = c.cardLayout || 'featured';
      const showImage = c.showImage !== false;
      const buttonStyle: PcoEventButtonStyle = c.buttonStyle || 'solid';
      const buttonText = c.buttonText || (block.type === 'pco_registration' ? 'Register Now' : 'Learn More');
      const location = getEffectiveEventLocation(c, block.type);
      const showDirections = c.showDirections !== undefined ? Boolean(c.showDirections && location) : Boolean(location && block.type === 'pco_event');
      const badge = parseEventDateBadge(c.date, c.startsAt);
      const dateLine = [c.date, c.time].filter(Boolean).join(' · ');
      const ctaClass = buttonStyle === 'tinted'
        ? 'bg-indigo-50 dark:bg-indigo-900/30 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100'
        : 'bg-indigo-600 hover:bg-indigo-700 text-white shadow-sm';

      if (layout === 'date_badge') {
        return (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 overflow-hidden shadow-xs">
            <div className="p-3.5 flex items-start gap-3.5">
              <div className="w-12 shrink-0 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-100 dark:border-indigo-900/60 py-1.5 text-center">
                <div className="text-[10px] font-extrabold tracking-wider text-indigo-600 dark:text-indigo-400 uppercase leading-tight">
                  {badge ? badge.month : 'EVENT'}
                </div>
                <div className="text-lg font-black text-slate-900 dark:text-white leading-tight">
                  {badge ? badge.day : '•'}
                </div>
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-sm font-bold text-slate-900 dark:text-white tracking-tight">{c.name || 'Untitled Event'}</div>
                {(c.time || location) && (
                  <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    {c.time && <span className="inline-flex items-center gap-1"><Clock size={11} /> {c.time}</span>}
                    {location && <span className="inline-flex items-center gap-1"><MapPin size={11} /> {location}</span>}
                  </div>
                )}
                {c.description && (
                  <div
                    className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed line-clamp-2 mt-1.5"
                    dangerouslySetInnerHTML={{ __html: sanitizeHtml(c.description) }}
                  />
                )}
                {c.url && (
                  <a
                    href={c.url} target="_blank" rel="noopener noreferrer"
                    onClick={e => e.stopPropagation()}
                    className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors mt-2.5 ${ctaClass}`}
                  >
                    {buttonText} ›
                  </a>
                )}
              </div>
            </div>
            {showDirections && location && (
              <div className="px-3.5 py-2 bg-slate-50 dark:bg-slate-900/50 border-t border-slate-100 dark:border-slate-700/70 flex items-center justify-between gap-2 text-[11px]">
                <span className="text-slate-500 dark:text-slate-400 truncate inline-flex items-center gap-1"><MapPin size={11} className="shrink-0" /> {location}</span>
                <a href={buildDirectionsUrl(location)} target="_blank" rel="noopener noreferrer" onClick={e => e.stopPropagation()} className="font-semibold text-indigo-600 dark:text-indigo-400 shrink-0 hover:underline">Get directions ›</a>
              </div>
            )}
          </div>
        );
      }

      if (layout === 'side_photo') {
        return (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 overflow-hidden shadow-xs">
            <div className="p-3.5 flex items-start gap-3.5">
              {showImage && (
                c.imageUrl ? (
                  <img
                    src={c.imageUrl}
                    alt={c.name}
                    className="w-24 h-24 rounded-xl object-cover shrink-0 bg-slate-100 dark:bg-slate-700"
                    onError={e => { (e.target as HTMLImageElement).style.display = 'none'; }}
                  />
                ) : (
                  <div className="w-24 h-24 rounded-xl shrink-0 bg-gradient-to-br from-indigo-50 to-indigo-100 dark:from-indigo-900/30 dark:to-indigo-800/30 flex items-center justify-center">
                    <Calendar size={22} className="text-indigo-400" />
                  </div>
                )
              )}
              <div className="flex-1 min-w-0">
                {dateLine && (
                  <div className="text-[11px] font-bold uppercase tracking-wide text-indigo-600 dark:text-indigo-400">{dateLine}</div>
                )}
                <div className="text-sm font-bold text-slate-900 dark:text-white tracking-tight mt-0.5">{c.name || 'Untitled Event'}</div>
                {location && (
                  <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 inline-flex items-center gap-1"><MapPin size={11} /> {location}</div>
                )}
                {c.description && (
                  <div
                    className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed line-clamp-2 mt-1"
                    dangerouslySetInnerHTML={{ __html: sanitizeHtml(c.description) }}
                  />
                )}
                {c.url && (
                  <a
                    href={c.url} target="_blank" rel="noopener noreferrer"
                    onClick={e => e.stopPropagation()}
                    className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors mt-2 ${ctaClass}`}
                  >
                    {buttonText} ›
                  </a>
                )}
              </div>
            </div>
            {showDirections && location && (
              <div className="px-3.5 py-2 bg-slate-50 dark:bg-slate-900/50 border-t border-slate-100 dark:border-slate-700/70 flex items-center justify-between gap-2 text-[11px]">
                <span className="text-slate-500 dark:text-slate-400 truncate inline-flex items-center gap-1"><MapPin size={11} className="shrink-0" /> {location}</span>
                <a href={buildDirectionsUrl(location)} target="_blank" rel="noopener noreferrer" onClick={e => e.stopPropagation()} className="font-semibold text-indigo-600 dark:text-indigo-400 shrink-0 hover:underline">Get directions ›</a>
              </div>
            )}
          </div>
        );
      }

      if (layout === 'compact') {
        return (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-3 flex items-center justify-between gap-3">
            <div className="min-w-0">
              {dateLine && <div className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400 uppercase tracking-wide">{dateLine}</div>}
              <div className="text-sm font-bold text-slate-900 dark:text-white truncate">{c.name || 'Untitled Event'}</div>
              {location && <div className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">{location}</div>}
            </div>
            {c.url && (
              <a
                href={c.url} target="_blank" rel="noopener noreferrer"
                onClick={e => e.stopPropagation()}
                className={`shrink-0 inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${ctaClass}`}
              >
                {buttonText} ›
              </a>
            )}
          </div>
        );
      }

      // Default: 'featured' (Butter-inspired modern card)
      return (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-700 overflow-hidden bg-white dark:bg-slate-800 shadow-xs">
          {showImage && (
            c.imageUrl ? (
              <img
                src={c.imageUrl}
                alt={c.name}
                className="w-full block h-auto"
                onError={e => { (e.target as HTMLImageElement).style.display = 'none'; }}
              />
            ) : (
              <div className="w-full h-16 bg-gradient-to-r from-indigo-50 to-indigo-100 dark:from-indigo-900/30 dark:to-indigo-800/30 flex items-center justify-center">
                <Calendar size={20} className="text-indigo-400" />
              </div>
            )
          )}
          <div className="p-4">
            {dateLine && (
              <div className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wide text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/50 px-2 py-0.5 rounded-full mb-2">
                {dateLine}
              </div>
            )}
            <div className="text-base font-bold text-slate-900 dark:text-white tracking-tight">{c.name || 'Untitled Event'}</div>
            {location && (
              <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 inline-flex items-center gap-1">
                <MapPin size={12} className="shrink-0" /> {location}
              </div>
            )}
            {c.description && (
              <div
                className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed prose prose-xs max-w-none line-clamp-3 mt-1.5"
                dangerouslySetInnerHTML={{ __html: sanitizeHtml(c.description) }}
              />
            )}
            {c.url && (
              <a
                href={c.url} target="_blank" rel="noopener noreferrer"
                onClick={e => e.stopPropagation()}
                className={`w-full justify-center inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold transition-colors mt-3 ${ctaClass}`}
              >
                {buttonText}
              </a>
            )}
          </div>
          {showDirections && location && (
            <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-900/50 border-t border-slate-100 dark:border-slate-700/70 flex items-center justify-between gap-2 text-[11px]">
              <span className="text-slate-500 dark:text-slate-400 truncate inline-flex items-center gap-1"><MapPin size={11} className="shrink-0" /> {location}</span>
              <a href={buildDirectionsUrl(location)} target="_blank" rel="noopener noreferrer" onClick={e => e.stopPropagation()} className="font-semibold text-indigo-600 dark:text-indigo-400 shrink-0 hover:underline">Get directions ›</a>
            </div>
          )}
        </div>
      );
    }
    case 'pco_group':
    case 'pco_announcement': {
      const stripTags = stripHtmlTags;
      const buttonText = c.buttonText || (block.type === 'pco_group' ? 'Join Group' : 'Learn More');
      return (
        <div className="rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden bg-white dark:bg-slate-800">
          {/* Hero image — full width, natural aspect ratio */}
          {c.imageUrl ? (
            <img
              src={c.imageUrl}
              alt={c.name}
              className="w-full block h-auto"
              onError={e => { (e.target as HTMLImageElement).style.display = 'none'; }}
            />
          ) : (
            <div className="w-full h-16 bg-gradient-to-r from-indigo-100 to-indigo-200 dark:from-indigo-900/30 dark:to-indigo-800/30 flex items-center justify-center">
              {block.type === 'pco_group' ? (
                <Users size={20} className="text-indigo-400" />
              ) : (
                <Megaphone size={20} className="text-indigo-400" />
              )}
            </div>
          )}
          {/* Content */}
          <div className="p-3">
            <div className="text-sm font-semibold text-slate-900 dark:text-white">{c.name}</div>
            {c.date && <div className="text-xs text-indigo-600 dark:text-indigo-400 mt-0.5">{c.date}</div>}
            {c.meta && <div className="text-xs text-slate-400 mt-0.5">{stripTags(c.meta)}</div>}
            {c.description && (
              <div
                className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed prose prose-xs max-w-none line-clamp-3 mt-1"
                dangerouslySetInnerHTML={{ __html: sanitizeHtml(c.description) }}
              />
            )}
            {c.url && (
              <a
                href={c.url} target="_blank" rel="noopener noreferrer"
                onClick={e => e.stopPropagation()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-semibold shadow-sm transition-colors mt-2"
              >
                {buttonText} →
              </a>
            )}
          </div>
        </div>
      );
    }
    case 'pco_service_plan': {
      const plan = c.rawPlan;
      if (!plan) return <div className="text-xs text-slate-400 p-3">Service Plan details unavailable</div>;
      return (
        <div className="rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden bg-white dark:bg-slate-800 p-4 space-y-3 text-left">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[11px] font-bold uppercase bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 px-1.5 py-0.5 rounded border border-indigo-100 dark:border-indigo-900/30">
              {plan.serviceTypeName || 'Service Plan'}
            </span>
            {plan.seriesTitle && (
              <span className="text-[11px] font-bold uppercase bg-rose-50 dark:bg-rose-900/10 text-rose-500 px-1.5 py-0.5 rounded border border-rose-100/50 dark:border-rose-900/20">
                Series: {plan.seriesTitle}
              </span>
            )}
          </div>
          <div className="text-sm font-semibold text-slate-900 dark:text-white">{plan.title || 'Service Plan'}</div>
          {c.date && <div className="text-xs text-indigo-600 dark:text-indigo-400 font-medium">{c.date}</div>}
          
          <div className="text-[10px] text-slate-500 dark:text-slate-400 border-t border-slate-100 dark:border-slate-700/60 pt-2 space-y-1">
            <div className="font-bold uppercase tracking-wider text-[10px] text-slate-400">Order of Service ({plan.items?.length || 0} items)</div>
            <div className="truncate text-[11px] font-mono text-slate-600 dark:text-slate-400">
              {plan.items?.slice(0, 3).map((item: any) => item.title).join(' → ') || 'No items'}
              {(plan.items?.length || 0) > 3 && '...'}
            </div>
            
            <div className="font-bold uppercase tracking-wider text-[10px] text-slate-400 mt-2">Open Positions ({plan.positionsNeeded || 0} needed)</div>
            <div className="truncate text-[11px] font-mono text-rose-500">
              {plan.neededPositions?.slice(0, 2).map((np: any) => `${np.quantity} ${np.teamName}`).join(', ') || (plan.positionsNeeded > 0 ? `${plan.positionsNeeded} positions` : 'Fully Staffed')}
            </div>
          </div>
        </div>
      );
    }
    case 'pco_groups_widget':
      return <div className="text-xs text-slate-500 bg-indigo-50 dark:bg-indigo-900/20 rounded-lg p-2 flex items-center gap-2"><Users size={14} className="text-indigo-500" /> PCO Groups Widget</div>;
    case 'pco_registrations_widget':
      return <div className="text-xs text-slate-500 bg-indigo-50 dark:bg-indigo-900/20 rounded-lg p-2 flex items-center gap-2"><ClipboardList size={14} className="text-indigo-500" /> PCO Registrations Widget</div>;
    case 'pastoral_care_chart': {
      const area = c.area || 'Visits';
      const data = c.data || {};
      const period = data.period || 'Last 30 Days';
      const count1Text = area.toLowerCase().includes('prayer') ? 'Recent Requests' : 'Recent Visits / Care';
      const count2Text = area.toLowerCase().includes('prayer') ? 'Answered' : 'Active / Total';
      const val1 = data.recentCount !== undefined ? data.recentCount : '—';
      const val2 = area.toLowerCase().includes('prayer') ? (data.answeredCount !== undefined ? data.answeredCount : '—') : (data.totalCount !== undefined ? data.totalCount : '—');
      return (
        <div className="rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden bg-white dark:bg-slate-800 shadow-sm text-left">
          <div className="bg-gradient-to-r from-indigo-600 to-indigo-500 px-4 py-2.5 flex justify-between items-center text-white">
            <span className="text-[11px] font-bold tracking-wider uppercase">Pastoral Care: {area}</span>
            <span className="text-[10px] text-indigo-100">{period}</span>
          </div>
          <div className="grid grid-cols-2 divide-x divide-slate-100 dark:divide-slate-700 p-4">
            <div className="pr-4">
              <div className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">{count1Text}</div>
              <div className="text-2xl font-black text-slate-800 dark:text-slate-100 mt-1">{val1}</div>
            </div>
            <div className="pl-4">
              <div className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">{count2Text}</div>
              <div className="text-2xl font-black text-slate-800 dark:text-slate-100 mt-1">{val2}</div>
            </div>
          </div>
        </div>
      );
    }
    case 'data_chart':
      return (
        <AnalyticsWidgetBlock
          widgetId={c.widgetId as AnalyticsWidgetId}
          label={c.label || c.chartType || 'Analytics'}
          data={c.data || {}}
        />
      );
    case 'columns':
      // BlockThumbnail is read-only; ColumnBlockRenderer (interactive) is rendered directly in SortableCanvasBlock
      return (
        <div className="flex items-center gap-1.5 text-xs text-slate-400">
          <LayoutGrid size={12} />
          <span>Column layout · {block.content?.layout || '2'} columns</span>
        </div>
      );
    case 'collapsible_section': {
      const title = c.title || 'Collapsible Section';
      const itemsCount = (c.blocks || []).length;
      return (
        <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-700/50 rounded-lg p-2.5 border border-slate-200 dark:border-slate-600">
          <div className="flex items-center gap-2 font-semibold truncate pr-2">
            <FolderClosed size={14} className="text-indigo-500 shrink-0" />
            <span className="truncate">{title}</span>
          </div>
          <span className="text-[11px] text-slate-400 font-normal shrink-0">
            {itemsCount} {itemsCount === 1 ? 'item' : 'items'} · {c.defaultExpanded ? 'Starts expanded' : 'Starts collapsed'}
          </span>
        </div>
      );
    }
    // ─── Bulletin-only embedded blocks ────────────────────────────────────────
    case 'embedded_note':
      return (
        <div className="rounded-xl border border-indigo-200 dark:border-indigo-700 bg-indigo-50 dark:bg-indigo-900/20 p-3 text-sm text-indigo-700 dark:text-indigo-300 flex items-center gap-2">
          <FileText size={14} /> Note: {c.title || c.itemId || 'Select a note…'}
        </div>
      );
    case 'embedded_poll':
      return (
        <div className="rounded-xl border border-violet-200 dark:border-violet-700 bg-violet-50 dark:bg-violet-900/20 p-3 text-sm text-violet-700 dark:text-violet-300 flex items-center gap-2">
          <List size={14} /> Poll: {c.title || c.itemId || 'Select a poll…'}
        </div>
      );
    case 'embedded_form':
      return (
        <div className="rounded-xl border border-emerald-200 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-900/20 p-3 text-sm text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
          <ClipboardList size={14} /> Form: {c.title || c.itemId || 'Select a form…'}
        </div>
      );
    case 'pco_form':
      return (
        <div className="rounded-xl border border-emerald-200 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-900/20 p-3 text-sm text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
          <ClipboardList size={14} /> Planning Center Form: {c.title || c.name || c.itemId || 'Select a form…'}
        </div>
      );
    case 'pco_giving_form':
      return (
        <div className="rounded-xl border border-rose-200 dark:border-rose-700 bg-rose-50 dark:bg-rose-900/20 p-3 text-sm text-rose-700 dark:text-rose-300 flex items-center gap-2">
          <Heart size={14} /> Giving Form: {c.url ? 'Configured' : 'Needs configuration'}
        </div>
      );
    case 'pco_pledge_campaign': {
      const goal = (c.goalCents || 0) / 100;
      const received = (c.totalReceivedCents || 0) / 100;
      const pledged = (c.totalPledgedCents || 0) / 100;
      const receivedPct = goal > 0 ? Math.min(100, Math.round((received / goal) * 100)) : 0;
      const pledgedPct = goal > 0 ? Math.min(100, Math.round((pledged / goal) * 100)) : 0;

      return (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-700 overflow-hidden bg-white dark:bg-slate-800 shadow-sm text-left">
          {c.imageUrl ? (
            <img src={c.imageUrl} alt={c.name} className="w-full h-36 object-cover" />
          ) : (
            <div className="w-full h-20 bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 flex items-center justify-center p-4 text-center">
              <span className="text-sm font-black text-white">{c.headline || c.name || 'Pledge Campaign'}</span>
            </div>
          )}
          <div className="p-4 space-y-3">
            <div>
              <div className="text-[10px] font-black uppercase tracking-wider text-indigo-600 dark:text-indigo-400">Pledge Campaign</div>
              <div className="text-sm font-bold text-slate-900 dark:text-white mt-0.5">{c.headline || c.name || 'Pledge Campaign'}</div>
              {c.description && (
                <div className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2 mt-1" dangerouslySetInnerHTML={{ __html: sanitizeHtml(c.description) }} />
              )}
            </div>

            {/* Progress Bar */}
            <div>
              <div className="flex justify-between text-[11px] font-bold mb-1">
                <span className="text-emerald-600 dark:text-emerald-400">${Math.round(received).toLocaleString()} ({receivedPct}% Given)</span>
                <span className="text-slate-400">Goal: ${Math.round(goal).toLocaleString()}</span>
              </div>
              <div className="h-3 rounded-full bg-slate-100 dark:bg-slate-700 overflow-hidden flex">
                <div style={{ width: `${receivedPct}%` }} className="bg-emerald-500 h-full" />
                <div style={{ width: `${pledgedPct}%` }} className="bg-indigo-500 h-full opacity-80" />
              </div>
            </div>

            {/* Metric Chips */}
            <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100 dark:border-slate-700 text-center">
              <div className="p-2 rounded-xl bg-slate-50 dark:bg-slate-750">
                <div className="text-[9px] font-bold text-slate-400 uppercase">Given</div>
                <div className="text-xs font-black text-emerald-600 dark:text-emerald-400">${Math.round(received).toLocaleString()}</div>
              </div>
              <div className="p-2 rounded-xl bg-slate-50 dark:bg-slate-750">
                <div className="text-[9px] font-bold text-slate-400 uppercase">Pledged</div>
                <div className="text-xs font-black text-indigo-600 dark:text-indigo-400">${Math.round(pledged).toLocaleString()}</div>
              </div>
              <div className="p-2 rounded-xl bg-slate-50 dark:bg-slate-750">
                <div className="text-[9px] font-bold text-slate-400 uppercase">Goal</div>
                <div className="text-xs font-bold text-slate-700 dark:text-slate-200">${Math.round(goal).toLocaleString()}</div>
              </div>
            </div>

            {/* Buttons */}
            <div className="flex gap-2 pt-1">
              <div className="flex-1 py-2 px-3 rounded-xl bg-indigo-600 text-white font-bold text-xs text-center flex items-center justify-center gap-1.5 shadow-sm">
                <Heart size={13} /> {c.pledgeButtonText || 'Pledge Now'}
              </div>
              <div className="flex-1 py-2 px-3 rounded-xl bg-slate-900 dark:bg-slate-700 text-white font-bold text-xs text-center flex items-center justify-center gap-1.5 shadow-sm">
                <DollarSign size={13} className="text-emerald-400" /> {c.givingButtonText || 'Give Online'}
              </div>
            </div>
          </div>
        </div>
      );
    }
    default:
      return <div className="text-xs text-slate-400">{block.type}</div>;
  }
};

// ─── Shared upload hook ───────────────────────────────────────────────────────

const IMAGE_EXT_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  avif: 'image/avif',
  heic: 'image/heic',
  heif: 'image/heif',
  bmp: 'image/bmp',
  ico: 'image/x-icon',
};

function inferContentType(file: File): string {
  if (file.type) return file.type;
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  return IMAGE_EXT_MIME[ext] || 'application/octet-stream';
}

function isImageFile(file: File): boolean {
  if (file.type && file.type.startsWith('image/')) return true;
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  return ext in IMAGE_EXT_MIME;
}

function useUpload(folder: string) {
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const upload = useCallback(async (file: File, churchId?: string): Promise<string> => {
    setUploading(true);
    setProgress(0);
    try {
      const fileId = `file_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
      const contentType = inferContentType(file);
      const path = churchId
        ? `tenants/${churchId}/uploads/${fileId}_${safeName}`
        : `${folder}/${Date.now()}_${safeName}`;
      const sRef = storageRef(storage, path);
      await new Promise<void>((resolve, reject) => {
        const task = uploadBytesResumable(sRef, file, { contentType });
        task.on('state_changed',
          snap => {
            if (snap.totalBytes > 0) {
              setProgress(Math.round((snap.bytesTransferred / snap.totalBytes) * 100));
            }
          },
          reject,
          () => resolve()
        );
      });
      const url = await getDownloadURL(sRef);

      if (churchId) {
        try {
          const uploaderUid = auth.currentUser?.uid || 'system';
          const tenantFile = {
            id: fileId,
            churchId,
            uploaderUid,
            originalName: file.name,
            mimeType: contentType,
            sizeBytes: file.size,
            publicUrl: url,
            gcsPath: path,
            createdAt: Date.now(),
            folder: 'email picture gallery',
            tags: ['email']
          };
          await firestore.saveTenantFile(tenantFile);
        } catch (err) {
          console.error('Failed to save tenant file metadata:', err);
        }
      }

      return url;
    } catch (err) {
      console.error('EmailBuilder upload failed:', err);
      throw err;
    } finally {
      setUploading(false);
    }
  }, [folder]);
  return { upload, uploading, progress };
}

// ─── Media library picker ─────────────────────────────────────────────────────

const MediaLibraryPicker: React.FC<{
  churchId?: string;
  onPick: (url: string) => void;
  onClose: () => void;
}> = ({ churchId, onPick, onClose }) => {
  const [images, setImages] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    const loadImages = async () => {
      const urls: string[] = [];
      const seen = new Set<string>();
      const addUrl = (u?: string) => {
        if (u && !seen.has(u)) {
          seen.add(u);
          urls.push(u);
        }
      };

      if (churchId) {
        try {
          const tenantFiles = await firestore.getTenantFiles(churchId);
          tenantFiles
            .filter((f: any) => f.publicUrl && (f.mimeType?.startsWith('image/') || /\.(png|jpe?g|gif|webp|svg|avif)$/i.test(f.originalName || '')))
            .forEach((f: any) => addUrl(f.publicUrl));
        } catch (err) {
          console.warn('Failed to load tenant images for media library:', err);
        }
      }

      try {
        const imagesRef = storageRef(storage, 'email_images');
        const res = await listAll(imagesRef);
        const legacyUrls = await Promise.all(res.items.map(item => getDownloadURL(item)));
        legacyUrls.forEach(addUrl);
      } catch {
        // Ignore legacy folder errors
      }

      if (!cancelled) {
        setImages(urls);
        setLoading(false);
      }
    };
    loadImages();
    return () => { cancelled = true; };
  }, [churchId]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40" onClick={onClose}>
      <div
        className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl w-[600px] max-h-[70vh] flex flex-col overflow-hidden"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 dark:border-slate-700">
          <h3 className="font-bold text-slate-900 dark:text-white text-sm">Media Library</h3>
          <button onClick={onClose} title="Close Media Library" className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 transition">
            <X size={18} />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-4">
          {loading && <div className="flex justify-center py-10"><Loader2 size={22} className="animate-spin text-indigo-400" /></div>}
          {!loading && images.length === 0 && (
            <div className="text-center py-10 text-slate-400 text-sm">No images uploaded yet.</div>
          )}
          <div className="grid grid-cols-3 gap-3">
            {images.map((url, i) => (
              <button
                key={i}
                onClick={() => onPick(url)}
                title="Select image"
                className="aspect-square overflow-hidden rounded-xl border-2 border-transparent hover:border-indigo-500 transition group"
              >
                <img src={url} alt="" className="w-full h-full object-cover group-hover:scale-105 transition-transform" />
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

const InsertResourceModal: React.FC<{
  isOpen: boolean;
  onClose: () => void;
  churchId: string;
  onConfirm: (url: string, text: string) => void;
}> = ({ isOpen, onClose, churchId, onConfirm }) => {
  const [activeTab, setActiveTab] = useState<'forms' | 'polls' | 'notes'>('forms');
  const [search, setSearch] = useState('');
  const [linkText, setLinkText] = useState('');
  const [selectedItem, setSelectedItem] = useState<{ id: string; title: string; url: string } | null>(null);
  
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [forms, setForms] = useState<any[]>([]);
  const [polls, setPolls] = useState<Poll[]>([]);
  const [notes, setNotes] = useState<ChurchNote[]>([]);

  useEffect(() => {
    if (!isOpen || !churchId) return;
    
    const fetchResources = async () => {
      setLoading(true);
      setError('');
      try {
        const [formsSnap, pollsList, notesList] = await Promise.all([
          getDocs(query(collection(db, 'pco_forms'), where('churchId', '==', churchId))),
          firestore.getPolls(churchId),
          firestore.getNotes(churchId)
        ]);
        
        setForms(formsSnap.docs.map(doc => {
          const data = doc.data();
          return {
            id: doc.id,
            title: data.name || data.title || 'Untitled Form',
            url: `${window.location.origin}/form/${churchId}/${doc.id}`
          };
        }));
        
        setPolls((pollsList || []).map(p => ({
          id: p.id,
          title: p.title || 'Untitled Poll',
          url: `${window.location.origin}/poll/${p.id}`
        })) as any);

        setNotes((notesList || []).map(n => ({
          id: n.id,
          title: n.title || 'Untitled Note',
          url: `${window.location.origin}/note/${n.id}`
        })) as any);
      } catch (err: any) {
        console.error('Error fetching resources:', err);
        setError('Failed to load resources. Please check your connection.');
      } finally {
        setLoading(false);
      }
    };

    fetchResources();
    setSelectedItem(null);
    setLinkText('');
    setSearch('');
  }, [isOpen, churchId]);

  if (!isOpen) return null;

  const getFilteredItems = () => {
    const list = activeTab === 'forms' ? forms : activeTab === 'polls' ? polls : notes;
    return list.filter(item => 
      item.title.toLowerCase().includes(search.toLowerCase())
    );
  };

  const handleSelect = (item: { id: string; title: string; url: string }) => {
    setSelectedItem(item);
    setLinkText(item.title);
  };

  const handleConfirm = () => {
    if (!selectedItem) return;
    onConfirm(selectedItem.url, linkText || selectedItem.title);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40" onClick={onClose}>
      <div 
        className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl w-[500px] max-h-[80vh] flex flex-col overflow-hidden border border-slate-200 dark:border-slate-800"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50">
          <h3 className="font-bold text-slate-900 dark:text-white text-sm flex items-center gap-2">
            <ClipboardList size={16} className="text-indigo-500" />
            Insert Resource Link
          </h3>
          <button onClick={onClose} title="Close" className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 transition">
            <X size={18} />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/30 px-4">
          {(['forms', 'polls', 'notes'] as const).map(tab => (
            <button
              key={tab}
              onClick={() => {
                setActiveTab(tab);
                setSelectedItem(null);
                setSearch('');
              }}
              className={`px-4 py-2.5 text-xs font-semibold border-b-2 capitalize transition ${
                activeTab === tab
                  ? 'border-indigo-500 text-indigo-600 dark:text-indigo-400'
                  : 'border-transparent text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>

        {/* Search */}
        <div className="p-4 border-b border-slate-100 dark:border-slate-800">
          <div className="relative">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder={`Search ${activeTab}…`}
              title={`Search ${activeTab}`}
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition"
            />
          </div>
        </div>

        {/* List Content */}
        <div className="flex-1 overflow-y-auto p-4 min-h-[200px] max-h-[300px]">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-10 text-slate-400 gap-2 text-xs">
              <Loader2 size={20} className="animate-spin text-indigo-500" />
              <span>Loading resources…</span>
            </div>
          ) : error ? (
            <div className="text-center py-10 text-red-500 text-xs font-medium">{error}</div>
          ) : getFilteredItems().length === 0 ? (
            <div className="text-center py-10 text-slate-400 text-xs">No {activeTab} found.</div>
          ) : (
            <div className="space-y-1">
              {getFilteredItems().map(item => {
                const isSelected = selectedItem?.id === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => handleSelect(item)}
                    className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-left text-xs font-medium transition ${
                      isSelected
                        ? 'bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 border border-indigo-200 dark:border-indigo-800/60'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/50 text-slate-700 dark:text-slate-300 border border-transparent'
                    }`}
                  >
                    <span className="truncate pr-4">{item.title}</span>
                    {isSelected && <Check size={14} className="text-indigo-500 shrink-0" />}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Link customization & actions */}
        <div className="p-4 border-t border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/30 space-y-3">
          <div>
            <label className="block text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-1.5">
              Link Text
            </label>
            <input
              type="text"
              placeholder={selectedItem ? "Enter customized link text…" : "Select a resource first"}
              title="Link Text"
              value={linkText}
              onChange={e => setLinkText(e.target.value)}
              disabled={!selectedItem}
              className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 disabled:opacity-60 transition"
            />
          </div>

          <div className="flex gap-2 justify-end">
            <button
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
            >
              Cancel
            </button>
            <button
              onClick={handleConfirm}
              disabled={!selectedItem}
              className="px-4 py-2 rounded-xl text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 transition"
            >
              Insert Link
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

// ─── Inline text editor (embedded Tiptap) ─────────────────────────────────────

const ALL_MERGE_TAGS = GLOBAL_VARIABLES.filter(
  v => v.category === 'Contact' || v.category === 'Church'
).slice(0, 12);

const InlineTextEditor: React.FC<{
  block: EmailBlock;
  onUpdate: (content: any) => void;
  churchId?: string;
}> = ({ block, onUpdate, churchId }) => {
  const [showLinkInput, setShowLinkInput] = useState(false);
  const [showResourceModal, setShowResourceModal] = useState(false);
  const [showHtmlCode, setShowHtmlCode] = useState(false);
  const [htmlCode, setHtmlCode] = useState(block.content?.text || block.content?.html || '');
  const [linkUrl, setLinkUrl] = useState('');
  const [align, setAlign] = useState<'left' | 'center' | 'right'>(
    block.content?.align || 'left'
  );

  const editor = useEditor({
    extensions: [StarterKit],
    content: block.content?.text || block.content?.html || '',
    onUpdate: ({ editor }) => {
      const html = editor.getHTML();
      setHtmlCode(html);
      onUpdate({ ...block.content, text: html, html, align });
    },
  });

  // Re-sync when block id changes
  useEffect(() => {
    const content = block.content?.text || block.content?.html || '';
    if (editor) {
      if (editor.getHTML() !== content) editor.commands.setContent(content);
    }
    setHtmlCode(content);
    setAlign(block.content?.align || 'left');
  }, [block.id]);

  const handleAlignChange = (a: 'left' | 'center' | 'right') => {
    setAlign(a);
    const contentHtml = showHtmlCode ? htmlCode : (editor?.getHTML() || '');
    onUpdate({ ...block.content, text: contentHtml, html: contentHtml, align: a });
  };

  const handleToggleHtml = () => {
    if (!showHtmlCode) {
      const current = editor ? editor.getHTML() : (block.content?.text || block.content?.html || '');
      setHtmlCode(current);
      setShowHtmlCode(true);
    } else {
      if (editor) {
        editor.commands.setContent(htmlCode);
      }
      onUpdate({ ...block.content, text: htmlCode, html: htmlCode, align });
      setShowHtmlCode(false);
    }
  };

  const handleHtmlChange = (newHtml: string) => {
    setHtmlCode(newHtml);
    onUpdate({ ...block.content, text: newHtml, html: newHtml, align });
  };

  const handleInsertLink = () => {
    if (!editor || !linkUrl) return;
    const { from, to } = editor.state.selection;
    const selectedText = editor.state.doc.textBetween(from, to);
    if (selectedText) {
      editor.chain().focus().extendMarkRange('bold').unsetAllMarks()
        .insertContentAt({ from, to }, `<a href="${linkUrl}" target="_blank">${selectedText}</a>`)
        .run();
    } else {
      editor.chain().focus().insertContent(`<a href="${linkUrl}" target="_blank">${linkUrl}</a>`).run();
    }
    setLinkUrl('');
    setShowLinkInput(false);
    onUpdate({ ...block.content, text: editor.getHTML(), html: editor.getHTML(), align });
  };

  const handleInsertResourceLink = (url: string, text: string) => {
    if (!editor) return;
    editor.chain().focus().insertContent(`<a href="${url}" target="_blank" style="color: #6366f1; text-decoration: underline; font-weight: 600;">${text}</a>`).run();
    onUpdate({ ...block.content, text: editor.getHTML(), html: editor.getHTML(), align });
  };

  const handleInsertMergeTag = (tag: string) => {
    if (showHtmlCode) {
      const newHtml = (htmlCode || '') + tag;
      setHtmlCode(newHtml);
      onUpdate({ ...block.content, text: newHtml, html: newHtml, align });
    } else {
      editor?.chain().focus().insertContent(tag).run();
    }
  };

  const btn = (active: boolean) =>
    `p-1 rounded transition text-xs ${
      active ? 'bg-indigo-100 dark:bg-indigo-900/40 text-indigo-700 dark:text-indigo-300'
             : 'hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-400'
    }`;

  return (
    <div className="border border-indigo-200 dark:border-indigo-700 rounded-xl overflow-hidden" onClick={e => e.stopPropagation()}>
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-0.5 px-2 py-1.5 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-700">
        {/* Format */}
        <button onClick={() => editor?.chain().focus().toggleBold().run()} disabled={showHtmlCode} title="Bold" className={btn(!showHtmlCode && !!editor?.isActive('bold'))}><Bold size={12} /></button>
        <button onClick={() => editor?.chain().focus().toggleItalic().run()} disabled={showHtmlCode} title="Italic" className={btn(!showHtmlCode && !!editor?.isActive('italic'))}><Italic size={12} /></button>
        <button onClick={() => editor?.chain().focus().toggleHeading({ level: 1 }).run()} disabled={showHtmlCode} title="Heading 1" className={btn(!showHtmlCode && !!editor?.isActive('heading', { level: 1 }))}><span className="font-bold text-[11px]">H1</span></button>
        <button onClick={() => editor?.chain().focus().toggleHeading({ level: 2 }).run()} disabled={showHtmlCode} title="Heading 2" className={btn(!showHtmlCode && !!editor?.isActive('heading', { level: 2 }))}><span className="font-bold text-[11px]">H2</span></button>
        <div className="w-px h-4 bg-slate-200 dark:bg-slate-700 mx-0.5" />
        {/* Lists */}
        <button onClick={() => editor?.chain().focus().toggleBulletList().run()} disabled={showHtmlCode} title="Bullet List" className={btn(!showHtmlCode && !!editor?.isActive('bulletList'))}><List size={12} /></button>
        <button onClick={() => editor?.chain().focus().toggleOrderedList().run()} disabled={showHtmlCode} title="Ordered List" className={btn(!showHtmlCode && !!editor?.isActive('orderedList'))}><ListOrdered size={12} /></button>
        <div className="w-px h-4 bg-slate-200 dark:bg-slate-700 mx-0.5" />
        {/* Alignment (stored in content.align, applied as wrapper style) */}
        <button onClick={() => handleAlignChange('left')} className={btn(align === 'left')} title="Align left"><AlignLeft size={12} /></button>
        <button onClick={() => handleAlignChange('center')} className={btn(align === 'center')} title="Align center"><AlignCenter size={12} /></button>
        <button onClick={() => handleAlignChange('right')} className={btn(align === 'right')} title="Align right"><AlignRight size={12} /></button>
        <div className="w-px h-4 bg-slate-200 dark:bg-slate-700 mx-0.5" />
        {/* Link */}
        <button onClick={() => setShowLinkInput(v => !v)} disabled={showHtmlCode} className={btn(!showHtmlCode && showLinkInput)} title="Insert link"><Link size={12} /></button>
        {churchId && (
          <button 
            onClick={() => setShowResourceModal(true)} 
            disabled={showHtmlCode}
            className={btn(!showHtmlCode && showResourceModal)} 
            title="Insert Link to Form, Poll, or Note"
          >
            <ClipboardList size={12} />
          </button>
        )}
        <div className="w-px h-4 bg-slate-200 dark:bg-slate-700 mx-0.5" />
        {/* HTML Toggle Button */}
        <button
          type="button"
          onClick={handleToggleHtml}
          className={`flex items-center gap-1 px-1.5 py-0.5 rounded text-xs font-semibold transition ${
            showHtmlCode
              ? 'bg-indigo-600 text-white shadow-sm'
              : 'hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-400'
          }`}
          title={showHtmlCode ? 'Switch to Visual Editor' : 'Show HTML Code'}
        >
          <Code size={12} />
          <span className="text-[10px]">HTML</span>
        </button>
      </div>
      {/* Insert Resource Modal */}
      {churchId && (
        <InsertResourceModal
          isOpen={showResourceModal}
          onClose={() => setShowResourceModal(false)}
          churchId={churchId}
          onConfirm={handleInsertResourceLink}
        />
      )}
      {/* Link input row */}
      {showLinkInput && (
        <div className="flex items-center gap-1.5 px-2 py-1.5 bg-indigo-50 dark:bg-indigo-900/20 border-b border-indigo-100 dark:border-indigo-800">
          <input
            type="url"
            value={linkUrl}
            onChange={e => setLinkUrl(e.target.value)}
            onKeyDown={e => { if (e.nativeEvent.isComposing || e.keyCode === 229) return; if (e.key === 'Enter') handleInsertLink(); if (e.key === 'Escape') setShowLinkInput(false); }}
            placeholder="https://…"
            title="Link URL input"
            className="flex-1 text-xs border border-indigo-200 dark:border-indigo-700 rounded px-2 py-1 bg-white dark:bg-slate-800 text-slate-900 dark:text-white outline-none"
            autoFocus
          />
          <button onClick={handleInsertLink} className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline px-1">Insert</button>
          <button onClick={() => setShowLinkInput(false)} title="Cancel" className="text-slate-400 hover:text-slate-600"><X size={13} /></button>
        </div>
      )}
      {/* Editor area */}
      {showHtmlCode ? (
        <div className="p-3 bg-slate-900 dark:bg-slate-950">
          <div className="flex items-center justify-between mb-1.5 text-[10px] text-slate-400 font-mono">
            <span className="font-semibold uppercase tracking-wider text-slate-300 flex items-center gap-1">
              <Code size={11} className="text-indigo-400" /> HTML Source
            </span>
            <span className="text-slate-500">Edit HTML directly</span>
          </div>
          <textarea
            value={htmlCode}
            onChange={e => handleHtmlChange(e.target.value)}
            placeholder="<p>Enter HTML code here...</p>"
            rows={6}
            className="w-full font-mono text-xs text-indigo-200 bg-slate-800 dark:bg-slate-900 border border-slate-700 dark:border-slate-800 rounded-lg p-2.5 leading-relaxed focus:outline-none focus:ring-1 focus:ring-indigo-500 resize-y"
            spellCheck={false}
          />
        </div>
      ) : (
        <div className={align === 'left' ? 'text-left' : align === 'right' ? 'text-right' : 'text-center'}>
          <EditorContent
            editor={editor}
            className="prose prose-sm max-w-none p-3 min-h-[100px] bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus-within:outline-none"
          />
        </div>
      )}
      <div className="px-3 py-2 bg-slate-50 dark:bg-slate-900/50 border-t border-slate-100 dark:border-slate-800 flex flex-wrap gap-1.5 items-center">
        <VariablePicker churchId={churchId} onInsert={handleInsertMergeTag} buttonLabel="All Variables" />
        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mr-1">Quick:</span>
        {ALL_MERGE_TAGS.map(({ tag, label }) => (
          <button
            key={tag}
            type="button"
            title={`Insert ${label}`}
            onClick={() => handleInsertMergeTag(tag)}
            className="px-2 py-1 text-[10px] font-mono font-semibold bg-indigo-50 dark:bg-indigo-900/20 text-indigo-700 dark:text-indigo-300 rounded hover:bg-indigo-100 dark:hover:bg-indigo-900/40 border border-indigo-200 dark:border-indigo-800 transition"
          >
            {tag}
          </button>
        ))}
      </div>
    </div>
  );
};

// ─── Inline media editor ───────────────────────────────────────────────────────

const InlineMediaEditor: React.FC<{
  block: EmailBlock;
  onUpdate: (content: any) => void;
  churchId?: string;
}> = ({ block, onUpdate, churchId }) => {
  const c = block.content || {};
  const contentRef = useRef(c);
  contentRef.current = c;
  const [showLibrary, setShowLibrary] = useState(false);
  const [showCanva, setShowCanva] = useState(!!c.autoOpenCanva);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const imageUpload = useUpload('email_images');
  const fileUpload = useUpload('email_files');
  const imgInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    // If block was dropped as a Canva block, clear the flag so it doesn't auto-open again on next render
    if (c.autoOpenCanva) {
      onUpdate({ ...c, autoOpenCanva: false });
    }
  }, []);

  const handleImageFile = async (file: File) => {
    setUploadError(null);
    if (!isImageFile(file)) {
      setUploadError('Please select a valid image file (PNG, JPG, GIF, WebP, SVG).');
      return;
    }
    try {
      const url = await imageUpload.upload(file, churchId);
      onUpdate({ ...contentRef.current, src: url });
    } catch (err: any) {
      const detail = err?.code === 'storage/unauthorized'
        ? 'Upload not authorized. Please sign in again and retry.'
        : (err?.message || 'Upload failed. Please try again.');
      setUploadError(detail);
    }
  };

  if (block.type === 'image') {
    const handleDragOver = (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (!isDraggingFile) setIsDraggingFile(true);
    };
    const handleDragLeave = (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDraggingFile(false);
    };
    const handleDrop = (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDraggingFile(false);
      const file = e.dataTransfer.files?.[0];
      if (file) handleImageFile(file);
    };

    return (
      <div
        className="space-y-3"
        onClick={e => e.stopPropagation()}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        {/* Preview / Drop zone */}
        {c.src ? (
          <div className={`relative rounded-lg overflow-hidden ${isDraggingFile ? 'ring-2 ring-indigo-500' : ''}`}>
            <img src={c.src} alt={c.alt || ''} className="w-full max-h-48 object-cover rounded-lg" />
            {isDraggingFile && (
              <div className="absolute inset-0 bg-indigo-600/70 text-white text-xs font-semibold flex items-center justify-center">
                Drop image to replace
              </div>
            )}
          </div>
        ) : (
          <button
            type="button"
            onClick={() => imgInputRef.current?.click()}
            disabled={imageUpload.uploading}
            className={`w-full h-28 rounded-lg border-2 border-dashed flex flex-col items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-50 ${
              isDraggingFile
                ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-300'
                : 'border-slate-200 dark:border-slate-600 bg-slate-100 dark:bg-slate-700/70 text-slate-400 hover:border-indigo-400 hover:text-indigo-500'
            }`}
          >
            {imageUpload.uploading ? (
              <>
                <Loader2 size={24} className="animate-spin text-indigo-500" />
                <span className="text-xs font-medium text-indigo-600 dark:text-indigo-300">Uploading… {imageUpload.progress}%</span>
              </>
            ) : (
              <>
                <ImageIcon size={28} />
                <span className="text-xs font-medium">
                  {isDraggingFile ? 'Drop image to upload' : 'Click or drag & drop an image'}
                </span>
              </>
            )}
          </button>
        )}

        {/* Upload + Library row */}
        <div className="flex gap-2">
          <input
            ref={imgInputRef}
            type="file"
            accept="image/*,.png,.jpg,.jpeg,.gif,.webp,.svg,.avif,.heic,.heif"
            title="Upload Image file"
            className="hidden"
            onChange={async e => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
              await handleImageFile(file);
            }}
          />
          <button
            type="button"
            onClick={() => imgInputRef.current?.click()}
            disabled={imageUpload.uploading}
            className="flex-1 flex items-center justify-center gap-1.5 text-xs font-semibold border-2 border-dashed border-slate-200 dark:border-slate-600 rounded-lg py-2 hover:border-indigo-400 hover:text-indigo-600 dark:hover:border-indigo-500 dark:hover:text-indigo-400 transition text-slate-500 dark:text-slate-400 disabled:opacity-50"
          >
            {imageUpload.uploading ? <><Loader2 size={13} className="animate-spin" /> {imageUpload.progress}%</> : <><Upload size={13} /> Upload Image</>}
          </button>
          <button
            type="button"
            onClick={() => setShowLibrary(true)}
            className="flex items-center gap-1.5 text-xs font-semibold px-3 py-2 border border-slate-200 dark:border-slate-600 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-400 transition"
          >
            <Images size={13} /> Library
          </button>
          <button
            type="button"
            onClick={() => setShowCanva(true)}
            className="flex items-center gap-1.5 text-xs font-semibold px-3 py-2 border border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-900/30 rounded-lg hover:bg-indigo-100 dark:hover:bg-indigo-800 text-indigo-700 dark:text-indigo-400 transition"
          >
            <ImageIcon size={13} /> Canva
          </button>
        </div>

        {uploadError && (
          <div className="text-xs text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-900/20 border border-rose-200 dark:border-rose-800 rounded-lg px-2.5 py-1.5">
            {uploadError}
          </div>
        )}

        {/* URL input */}
        <div>
          <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1">Or paste URL</label>
          <input type="url" value={c.src || ''} onChange={e => onUpdate({ ...c, src: e.target.value })} placeholder="https://…" title="Image URL"
            className="w-full text-xs border border-slate-200 dark:border-slate-600 rounded-lg px-2.5 py-1.5 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-indigo-500" />
        </div>
        <div>
          <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1">Alt text</label>
          <input type="text" value={c.alt || ''} onChange={e => onUpdate({ ...c, alt: e.target.value })} placeholder="Describe the image…" title="Alt text"
            className="w-full text-xs border border-slate-200 dark:border-slate-600 rounded-lg px-2.5 py-1.5 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-indigo-500" />
        </div>
        <div>
          <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1">Link URL (optional)</label>
          <input type="url" value={c.link || ''} onChange={e => onUpdate({ ...c, link: e.target.value })} placeholder="https://…" title="Link URL"
            className="w-full text-xs border border-slate-200 dark:border-slate-600 rounded-lg px-2.5 py-1.5 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-indigo-500" />
        </div>

        {showLibrary && <MediaLibraryPicker churchId={churchId} onPick={url => { onUpdate({ ...contentRef.current, src: url }); setShowLibrary(false); }} onClose={() => setShowLibrary(false)} />}
        {showCanva && <CanvaPickerModal churchId={churchId || ''} onSelectImage={url => { onUpdate({ ...contentRef.current, src: url }); setShowCanva(false); }} onClose={() => setShowCanva(false)} />}
      </div>
    );
  }
  if (block.type === 'video') {
    // Extract YouTube ID for live thumbnail preview
    const extractYtId = (url: string): string | null => {
      if (!url) return null;
      const m = url.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/);
      return m ? m[1] : null;
    };
    const ytId = extractYtId(c.src || '');

    return (
      <div className="space-y-3" onClick={e => e.stopPropagation()}>
        {/* Live thumbnail preview */}
        {ytId ? (
          <div className="relative rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 group/thumb">
            <img
              src={`https://img.youtube.com/vi/${ytId}/hqdefault.jpg`}
              alt="YouTube thumbnail"
              className="w-full block rounded-xl"
              onError={e => { (e.target as HTMLImageElement).style.background = '#000'; }}
            />
            {/* Play button overlay */}
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
              <div className="w-14 h-14 rounded-full bg-black/65 flex items-center justify-center">
                <svg width={24} height={24} viewBox="0 0 24 24" fill="white">
                  <polygon points="8,6 8,18 18,12" />
                </svg>
              </div>
            </div>
            {/* YouTube badge */}
            <div className="absolute bottom-2 right-2 bg-red-600 text-white text-[11px] font-black px-1.5 py-0.5 rounded pointer-events-none tracking-wide">
              ▶ YouTube
            </div>
            {/* Remove button */}
            <button
              onClick={() => onUpdate({ ...c, src: '' })}
              className="absolute top-2 right-2 p-1 bg-black/50 text-white rounded-full hover:bg-black/70 transition opacity-0 group-hover/thumb:opacity-100"
              title="Remove video"
            >
              <X size={12} />
            </button>
          </div>
        ) : (
          <div className="w-full h-24 bg-slate-100 dark:bg-slate-700 rounded-xl flex flex-col items-center justify-center gap-1.5 text-slate-400">
            <Video size={24} />
            <span className="text-[10px]">Paste a YouTube URL below</span>
          </div>
        )}

        {/* URL input */}
        <div>
          <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1">YouTube URL</label>
          <input
            type="url"
            value={c.src || ''}
            onChange={e => onUpdate({ ...c, src: e.target.value })}
            placeholder="https://youtube.com/watch?v=…"
            title="YouTube URL"
            className="w-full text-xs border border-slate-200 dark:border-slate-600 rounded-lg px-2.5 py-1.5 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-indigo-500"
          />
        </div>

        {/* Info note */}
        <p className="text-[10px] text-slate-400 dark:text-slate-500 leading-relaxed">
          📧 Email recipients will see the video thumbnail above. Clicking it opens YouTube in their browser — email clients don't support embedded video.
        </p>
      </div>
    );
  }
  if (block.type === 'button') {
    const btnBg = c.color || '#6366f1';
    const btnTc = c.textColor || '#ffffff';
    const btnRad = c.borderRadius === 'pill' ? 999 : c.borderRadius === 'square' ? 4 : 8;
    const btnPad = c.size === 'small' ? '6px 14px' : c.size === 'large' ? '12px 32px' : '8px 22px';
    const btnFs = c.size === 'small' ? 12 : c.size === 'large' ? 16 : 14;
    const alignClass = c.align === 'left' ? 'justify-start' : c.align === 'right' ? 'justify-end' : 'justify-center';
    const inputCls = 'w-full text-xs border border-slate-200 dark:border-slate-600 rounded-lg px-2.5 py-1.5 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-indigo-500';
    const labelCls = 'block text-[10px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1';
    const segBtn = (active: boolean) =>
      `flex-1 text-[11px] font-semibold py-1.5 rounded-lg border transition ${
        active
          ? 'bg-indigo-600 text-white border-indigo-600'
          : 'bg-white dark:bg-slate-700 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-600 hover:border-indigo-300'
      }`;
    return (
      <div className="space-y-3" onClick={e => e.stopPropagation()}>
        {/* Live preview */}
        <div className={`flex ${alignClass} py-2 px-1 bg-slate-50 dark:bg-slate-900 rounded-xl border border-slate-100 dark:border-slate-700`}>
          <span style={{ background: btnBg, color: btnTc, borderRadius: btnRad, padding: btnPad, fontSize: btnFs, fontWeight: 600, display: 'inline-block' }}>
            {c.text || 'Button'}
          </span>
        </div>

        {/* Label */}
        <div>
          <label className={labelCls}>Button Label</label>
          <input type="text" value={c.text || ''} onChange={e => onUpdate({ ...c, text: e.target.value })} placeholder="Click Here" title="Button Label" className={inputCls} />
        </div>

        {/* URL */}
        <div>
          <label className={labelCls}>Link URL</label>
          <input type="url" value={c.url || ''} onChange={e => onUpdate({ ...c, url: e.target.value })} placeholder="https://…" title="Button Link URL" className={inputCls} />
        </div>

        {/* Colors */}
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className={labelCls}>Button Color</label>
            <div className="flex items-center gap-1.5">
              <input type="color" value={btnBg} onChange={e => onUpdate({ ...c, color: e.target.value })}
                title="Button color picker" className="w-8 h-7 rounded cursor-pointer border border-slate-200 dark:border-slate-600 p-0" />
              <input type="text" value={btnBg} onChange={e => onUpdate({ ...c, color: e.target.value })}
                title="Button color hex code" placeholder="#ffffff" className="flex-1 text-[11px] font-mono border border-slate-200 dark:border-slate-600 rounded-lg px-2 py-1.5 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-indigo-500" />
            </div>
          </div>
          <div>
            <label className={labelCls}>Text Color</label>
            <div className="flex items-center gap-1.5">
              <input type="color" value={btnTc} onChange={e => onUpdate({ ...c, textColor: e.target.value })}
                title="Button text color picker" className="w-8 h-7 rounded cursor-pointer border border-slate-200 dark:border-slate-600 p-0" />
              <input type="text" value={btnTc} onChange={e => onUpdate({ ...c, textColor: e.target.value })}
                title="Button text color hex code" placeholder="#ffffff" className="flex-1 text-[11px] font-mono border border-slate-200 dark:border-slate-600 rounded-lg px-2 py-1.5 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-indigo-500" />
            </div>
          </div>
        </div>

        {/* Shape */}
        <div>
          <label className={labelCls}>Shape</label>
          <div className="flex gap-1">
            {(['square', 'rounded', 'pill'] as const).map(r => (
              <button key={r} onClick={() => onUpdate({ ...c, borderRadius: r })} className={segBtn((c.borderRadius || 'rounded') === r)}>
                {r === 'pill' ? '● Pill' : r === 'square' ? '■ Square' : '▢ Rounded'}
              </button>
            ))}
          </div>
        </div>

        {/* Size */}
        <div>
          <label className={labelCls}>Size</label>
          <div className="flex gap-1">
            {(['small', 'medium', 'large'] as const).map(s => (
              <button key={s} onClick={() => onUpdate({ ...c, size: s })} className={segBtn((c.size || 'medium') === s)}>
                {s.charAt(0).toUpperCase() + s.slice(1)}
              </button>
            ))}
          </div>
        </div>

        {/* Alignment */}
        <div>
          <label className={labelCls}>Alignment</label>
          <div className="flex gap-1">
            {(['left', 'center', 'right'] as const).map(a => (
              <button key={a} onClick={() => onUpdate({ ...c, align: a })} className={segBtn((c.align || 'center') === a)}>
                {a === 'left' ? '⬅ Left' : a === 'right' ? 'Right ➡' : '↔ Center'}
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }
  if (block.type === 'file') {
    return (
      <div className="space-y-2" onClick={e => e.stopPropagation()}>
        {/* Upload */}
        <input ref={fileInputRef} type="file" title="Upload file" className="hidden" onChange={async e => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          setUploadError(null);
          try {
            const url = await fileUpload.upload(file, churchId);
            onUpdate({ ...contentRef.current, name: file.name, url });
          } catch (err: any) {
            setUploadError(err?.message || 'Upload failed. Please try again.');
          }
        }} />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={fileUpload.uploading}
          className="w-full flex items-center justify-center gap-1.5 text-xs font-semibold border-2 border-dashed border-slate-200 dark:border-slate-600 rounded-lg py-2.5 hover:border-indigo-400 hover:text-indigo-600 dark:hover:border-indigo-500 dark:hover:text-indigo-400 transition text-slate-500 dark:text-slate-400 disabled:opacity-50"
        >
          {fileUpload.uploading ? <><Loader2 size={13} className="animate-spin" /> {fileUpload.progress}%</> : <><Upload size={13} /> Upload File</>}
        </button>
        {uploadError && (
          <div className="text-xs text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-900/20 border border-rose-200 dark:border-rose-800 rounded-lg px-2.5 py-1.5">
            {uploadError}
          </div>
        )}

        {c.name && (
          <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800 rounded-lg px-3 py-2">
            <File size={14} className="text-indigo-400" />
            <span className="truncate">{c.name}</span>
          </div>
        )}

        <div>
          <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1">File Name</label>
          <input type="text" value={c.name || ''} onChange={e => onUpdate({ ...c, name: e.target.value })} placeholder="document.pdf" title="File Name"
            className="w-full text-xs border border-slate-200 dark:border-slate-600 rounded-lg px-2.5 py-1.5 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-indigo-500" />
        </div>
        <div>
          <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1">Or paste URL</label>
          <input type="url" value={c.url || ''} onChange={e => onUpdate({ ...c, url: e.target.value })} placeholder="https://…" title="File URL"
            className="w-full text-xs border border-slate-200 dark:border-slate-600 rounded-lg px-2.5 py-1.5 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-indigo-500" />
        </div>
      </div>
    );
  }
  if (block.type === 'html') {
    return (
      <div className="space-y-3 p-3">
        <div>
          <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1">Raw HTML</label>
          <textarea
            value={c.html || ''}
            onChange={e => onUpdate({ ...c, html: e.target.value })}
            placeholder="<div>Your HTML here</div>"
            className="w-full h-40 text-xs font-mono border border-slate-200 dark:border-slate-600 rounded-lg px-2.5 py-1.5 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-indigo-500"
          />
        </div>
      </div>
    );
  }
  if (block.type === 'pco_form') {
    return (
      <div className="space-y-3 p-3">
        <div className="text-[11px] text-slate-500 mb-2 font-semibold">Planning Center Form: {c.name || 'Untitled'}</div>
        <div>
          <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1">Display Mode</label>
          <select
            value={c.displayMode || 'embed'}
            onChange={e => onUpdate({ ...c, displayMode: e.target.value })}
            className="w-full text-xs border border-slate-200 dark:border-slate-600 rounded-lg px-2.5 py-1.5 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-indigo-500"
          >
            <option value="link">Button Link (Email Safe)</option>
            <option value="embed">Fully Embedded (Bulletins Only)</option>
          </select>
        </div>
      </div>
    );
  }
  if (block.type === 'pco_giving_form') {
    return (
      <div className="space-y-3 p-3">
        <div>
          <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1">Giving URL</label>
          <input type="url" value={c.url || ''} onChange={e => onUpdate({ ...c, url: e.target.value })} placeholder="https://..." title="Giving URL"
            className="w-full text-xs border border-slate-200 dark:border-slate-600 rounded-lg px-2.5 py-1.5 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-indigo-500" />
        </div>
        <div>
          <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1">Button Text</label>
          <input type="text" value={c.text || ''} onChange={e => onUpdate({ ...c, text: e.target.value })} placeholder="Give Online" title="Button Text"
            className="w-full text-xs border border-slate-200 dark:border-slate-600 rounded-lg px-2.5 py-1.5 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-indigo-500" />
        </div>
      </div>
    );
  }
  if (block.type === 'pco_pledge_campaign') {
    return (
      <div className="space-y-3 p-3">
        <div className="text-[11px] text-slate-500 mb-1 font-bold flex items-center justify-between">
          <span>Campaign: {c.name || 'Pledge Campaign'}</span>
          <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-extrabold uppercase tracking-wide">
            {c.goalCents > 0 ? `${Math.round(((c.totalReceivedCents || 0) / c.goalCents) * 100)}% Reached` : ''}
          </span>
        </div>
        <div>
          <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1">Headline</label>
          <input
            type="text"
            value={c.headline || ''}
            onChange={e => onUpdate({ ...c, headline: e.target.value })}
            placeholder={c.name || 'Campaign Headline'}
            className="w-full text-xs border border-slate-200 dark:border-slate-600 rounded-lg px-2.5 py-1.5 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-indigo-500"
          />
        </div>
        <div>
          <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1">Banner Image URL</label>
          <input
            type="url"
            value={c.imageUrl || ''}
            onChange={e => onUpdate({ ...c, imageUrl: e.target.value })}
            placeholder="https://..."
            className="w-full text-xs border border-slate-200 dark:border-slate-600 rounded-lg px-2.5 py-1.5 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-indigo-500"
          />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1">Giving Button Text</label>
            <input
              type="text"
              value={c.givingButtonText || ''}
              onChange={e => onUpdate({ ...c, givingButtonText: e.target.value })}
              placeholder="Give Online"
              className="w-full text-xs border border-slate-200 dark:border-slate-600 rounded-lg px-2.5 py-1.5 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-indigo-500"
            />
          </div>
          <div>
            <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1">Pledge Button Text</label>
            <input
              type="text"
              value={c.pledgeButtonText || ''}
              onChange={e => onUpdate({ ...c, pledgeButtonText: e.target.value })}
              placeholder="Pledge Now"
              className="w-full text-xs border border-slate-200 dark:border-slate-600 rounded-lg px-2.5 py-1.5 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-indigo-500"
            />
          </div>
        </div>
        <div>
          <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1">Church Center Giving / Campaign URL</label>
          <input
            type="url"
            value={c.churchCenterUrl || c.url || ''}
            onChange={e => onUpdate({ ...c, churchCenterUrl: e.target.value, url: e.target.value })}
            placeholder="https://...churchcenter.com/giving"
            className="w-full text-xs border border-slate-200 dark:border-slate-600 rounded-lg px-2.5 py-1.5 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-indigo-500"
          />
        </div>
      </div>
    );
  }
  if (['pco_group', 'pco_registration', 'pco_event', 'pco_announcement'].includes(block.type)) {
    const isEventLike = block.type === 'pco_event' || block.type === 'pco_registration';
    const defaultBtnText = block.type === 'pco_group' ? 'Join Group' : block.type === 'pco_registration' ? 'Register Now' : 'Learn More';
    const typeLabel = block.type === 'pco_group' ? 'Group' : block.type === 'pco_registration' ? 'Registration' : block.type === 'pco_announcement' ? 'Announcement' : 'Event';
    const currentLayout: PcoEventCardLayout = c.cardLayout || 'featured';
    const currentButtonStyle: PcoEventButtonStyle = c.buttonStyle || 'solid';
    const effectiveLocation = getEffectiveEventLocation(c, block.type);
    const showImage = c.showImage !== false;
    const showDirections = c.showDirections !== undefined ? Boolean(c.showDirections) : Boolean(effectiveLocation && block.type === 'pco_event');

    return (
      <div className="space-y-3 p-3" onClick={e => e.stopPropagation()}>
        <div className="text-[11px] text-slate-500 font-bold flex items-center justify-between">
          <span>Planning Center {typeLabel}: {c.name || 'Untitled'}</span>
        </div>

        {/* Visual Card Style Picker for Events & Registrations */}
        {isEventLike && (
          <div>
            <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1.5">Card Style</label>
            <div className="grid grid-cols-4 gap-1.5">
              {PCO_EVENT_CARD_LAYOUTS.map(opt => {
                const active = currentLayout === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => onUpdate({ ...c, cardLayout: opt.value })}
                    className={`flex flex-col items-center gap-1 px-2 py-2 rounded-xl border text-center transition ${
                      active
                        ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-900/30 text-indigo-700 dark:text-indigo-300'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:border-indigo-300'
                    }`}
                  >
                    {/* Mini layout wireframe */}
                    <div className="w-8 h-6 flex flex-col justify-center gap-0.5">
                      {opt.value === 'featured' && (
                        <>
                          <div className="h-3 w-full rounded-sm bg-current opacity-25" />
                          <div className="h-1 w-5 rounded-sm bg-current opacity-60" />
                          <div className="h-1 w-full rounded-sm bg-current opacity-35" />
                        </>
                      )}
                      {opt.value === 'date_badge' && (
                        <div className="flex items-center gap-1">
                          <div className="w-3 h-4 rounded-sm bg-current opacity-35 shrink-0" />
                          <div className="flex-1 space-y-0.5">
                            <div className="h-1 w-full rounded-sm bg-current opacity-60" />
                            <div className="h-1 w-3 rounded-sm bg-current opacity-30" />
                          </div>
                        </div>
                      )}
                      {opt.value === 'side_photo' && (
                        <div className="flex items-center gap-1">
                          <div className="w-3.5 h-4 rounded-sm bg-current opacity-25 shrink-0" />
                          <div className="flex-1 space-y-0.5">
                            <div className="h-1 w-full rounded-sm bg-current opacity-60" />
                            <div className="h-1 w-4 rounded-sm bg-current opacity-30" />
                          </div>
                        </div>
                      )}
                      {opt.value === 'compact' && (
                        <div className="flex items-center justify-between gap-1">
                          <div className="flex-1 space-y-0.5">
                            <div className="h-1 w-4 rounded-sm bg-current opacity-60" />
                            <div className="h-1 w-3 rounded-sm bg-current opacity-30" />
                          </div>
                          <div className="w-2.5 h-2 rounded-full bg-current opacity-40 shrink-0" />
                        </div>
                      )}
                    </div>
                    <span className="text-[10px] font-semibold leading-tight">{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div>
          <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1">Title / Name</label>
          <input
            type="text"
            value={c.name || ''}
            onChange={e => onUpdate({ ...c, name: e.target.value })}
            placeholder="Name"
            className="w-full text-xs border border-slate-200 dark:border-slate-600 rounded-lg px-2.5 py-1.5 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-indigo-500"
          />
        </div>

        {isEventLike && (
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1">Date</label>
              <input
                type="text"
                value={c.date || ''}
                onChange={e => onUpdate({ ...c, date: e.target.value })}
                placeholder="e.g. Sep 7, 2026"
                className="w-full text-xs border border-slate-200 dark:border-slate-600 rounded-lg px-2.5 py-1.5 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-indigo-500"
              />
            </div>
            <div>
              <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1">Time</label>
              <input
                type="text"
                value={c.time || ''}
                onChange={e => onUpdate({ ...c, time: e.target.value })}
                placeholder="e.g. 9:00 AM"
                className="w-full text-xs border border-slate-200 dark:border-slate-600 rounded-lg px-2.5 py-1.5 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-indigo-500"
              />
            </div>
          </div>
        )}

        {isEventLike && (
          <div>
            <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1">Location / Address</label>
            <input
              type="text"
              value={effectiveLocation}
              onChange={e => onUpdate({ ...c, location: e.target.value, meta: block.type === 'pco_event' ? e.target.value : c.meta })}
              placeholder="e.g. Main Sanctuary or 123 Oak St"
              className="w-full text-xs border border-slate-200 dark:border-slate-600 rounded-lg px-2.5 py-1.5 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-indigo-500"
            />
          </div>
        )}

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1">Button Text</label>
            <input
              type="text"
              value={c.buttonText ?? defaultBtnText}
              onChange={e => onUpdate({ ...c, buttonText: e.target.value })}
              placeholder={defaultBtnText}
              className="w-full text-xs border border-slate-200 dark:border-slate-600 rounded-lg px-2.5 py-1.5 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-indigo-500"
            />
          </div>
          {isEventLike ? (
            <div>
              <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1">Button Style</label>
              <div className="flex rounded-lg overflow-hidden border border-slate-200 dark:border-slate-600">
                {(['solid', 'tinted'] as const).map(style => (
                  <button
                    key={style}
                    type="button"
                    onClick={() => onUpdate({ ...c, buttonStyle: style })}
                    className={`flex-1 py-1.5 text-xs font-semibold capitalize transition ${
                      currentButtonStyle === style
                        ? 'bg-indigo-600 text-white'
                        : 'bg-white dark:bg-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-600'
                    }`}
                  >
                    {style}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div>
              <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1">Meta / Subtitle</label>
              <input
                type="text"
                value={c.meta || ''}
                onChange={e => onUpdate({ ...c, meta: e.target.value })}
                placeholder="e.g. 12 members"
                className="w-full text-xs border border-slate-200 dark:border-slate-600 rounded-lg px-2.5 py-1.5 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-indigo-500"
              />
            </div>
          )}
        </div>

        {isEventLike && (
          <div className="flex flex-wrap items-center gap-4 pt-0.5">
            {(currentLayout === 'featured' || currentLayout === 'side_photo') && (
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showImage}
                  onChange={e => onUpdate({ ...c, showImage: e.target.checked })}
                  className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                Show image
              </label>
            )}
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={showDirections}
                onChange={e => onUpdate({ ...c, showDirections: e.target.checked })}
                className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
              />
              Show "Get directions" link
            </label>
          </div>
        )}

        <div>
          <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1">Button URL / Link</label>
          <input
            type="url"
            value={c.url || ''}
            onChange={e => onUpdate({ ...c, url: e.target.value })}
            placeholder="https://groups.planningcenteronline.com/..."
            className="w-full text-xs border border-slate-200 dark:border-slate-600 rounded-lg px-2.5 py-1.5 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-indigo-500"
          />
        </div>
        <div>
          <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1">Description</label>
          <textarea
            value={c.description || ''}
            onChange={e => onUpdate({ ...c, description: e.target.value })}
            placeholder="Brief description..."
            rows={3}
            className="w-full text-xs border border-slate-200 dark:border-slate-600 rounded-lg px-2.5 py-1.5 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-indigo-500"
          />
        </div>
      </div>
    );
  }
  return null;
};

// ─── Inline embedded-item picker (bulletin context) ──────────────────────────

const EmbedBlockEditor: React.FC<{ block: EmailBlock; onUpdate: (content: any) => void; churchId?: string }> = ({ block, onUpdate, churchId }) => {
  const [items, setItems] = useState<{ id: string; title: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const c = block.content || {};

  useEffect(() => {
    if (!churchId) { setLoading(false); return; }
    const load = async () => {
      try {
        if (block.type === 'embedded_note') {
          const data = await firestore.getNotes(churchId);
          setItems(data.map(n => ({ id: n.id, title: n.title })));
        } else if (block.type === 'embedded_poll') {
          const data = await firestore.getPolls(churchId);
          setItems(data.map(p => ({ id: p.id, title: p.title })));
        } else if (block.type === 'embedded_form') {
          const data = await firestore.getForms(churchId);
          setItems(data.map(f => ({ id: f.id, title: f.title })));
        }
      } catch { /* non-fatal */ } finally {
        setLoading(false);
      }
    };
    load();
  }, [block.type, churchId]);

  const typeLabel = block.type === 'embedded_note' ? 'Note' : block.type === 'embedded_poll' ? 'Poll' : 'Form';

  return (
    <div className="space-y-3 p-3">
      <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">Select {typeLabel}</label>
      {loading ? (
        <div className="text-xs text-slate-400">Loading…</div>
      ) : items.length === 0 ? (
        <div className="text-xs text-slate-400">No {typeLabel.toLowerCase()}s found.</div>
      ) : (
        <select
          value={c.itemId || ''}
          onChange={e => {
            const found = items.find(i => i.id === e.target.value);
            onUpdate({ ...c, itemId: e.target.value, title: found?.title || '' });
          }}
          className="w-full text-xs border border-slate-200 dark:border-slate-600 rounded-lg px-2.5 py-1.5 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-indigo-500"
        >
          <option value="">— Choose a {typeLabel.toLowerCase()} —</option>
          {items.map(item => (
            <option key={item.id} value={item.id}>{item.title}</option>
          ))}
        </select>
      )}
      {c.itemId && (
        <div className="flex items-center justify-between mt-2">
          <div className="text-[11px] text-slate-400">ID: {c.itemId}</div>
          {block.type === 'embedded_form' && (
            <select
              value={c.displayMode || 'link'}
              onChange={e => onUpdate({ ...c, displayMode: e.target.value })}
              className="text-[11px] border border-slate-200 dark:border-slate-600 rounded px-1.5 py-0.5 bg-white dark:bg-slate-700 text-slate-700 dark:text-slate-300 focus:outline-none"
            >
              <option value="link">Button Link</option>
              <option value="embed">Fully Embedded</option>
            </select>
          )}
        </div>
      )}
    </div>
  );
};

// ─── Sortable canvas block ────────────────────────────────────────────────────

const INLINE_EDITABLE = new Set([
  'text', 'header', 'html', 'image', 'video', 'button', 'file',
  'embedded_note', 'embedded_poll', 'embedded_form',
  'pco_giving_form', 'pco_form', 'pco_pledge_campaign',
  'pco_group', 'pco_registration', 'pco_event', 'pco_announcement',
  ...Array.from(CHURCH_SECTION_BLOCK_TYPES),
]);

const SortableCanvasBlock: React.FC<{
  block: EmailBlock;
  isSelected: boolean;
  onSelect: () => void;
  onEdit?: () => void;
  onDelete: () => void;
  onDuplicate: () => void;
  onUpdate: (content: any) => void;
  churchId?: string;
}> = ({ block, isSelected, onSelect, onDelete, onDuplicate, onUpdate, churchId }) => {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: block.id });
  const style = { transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.4 : 1 };
  const isEditable = INLINE_EDITABLE.has(block.type);
  const isTextBlock = ['text', 'header'].includes(block.type);

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`group relative rounded-xl border-2 transition-all ${
        isSelected
          ? 'border-indigo-500 shadow-md shadow-indigo-100 dark:shadow-indigo-900/20'
          : 'border-transparent hover:border-slate-300 dark:hover:border-slate-600 cursor-pointer'
      }`}
      onClick={!isSelected ? onSelect : undefined}
    >
      {/* Drag handle */}
      <div
        {...attributes}
        {...listeners}
        className={`absolute -left-7 top-3 cursor-grab p-1 rounded text-slate-300 dark:text-slate-600 hover:text-slate-500 dark:hover:text-slate-400 opacity-0 group-hover:opacity-100 transition ${isSelected ? 'opacity-100' : ''}`}
        onClick={e => e.stopPropagation()}
      >
        <GripVertical size={16} />
      </div>

      {/* Block content — thumbnail normally, inline editor when selected */}
      <div className="bg-white dark:bg-slate-800 rounded-xl min-h-[40px] overflow-hidden">
        {isSelected && isEditable ? (
          <div className="p-3">
            {isTextBlock ? (
              <InlineTextEditor block={block} onUpdate={onUpdate} churchId={churchId} />
            ) : CHURCH_SECTION_BLOCK_TYPES.has(block.type) ? (
              <ChurchSectionEditor type={block.type} content={block.content} churchId={churchId} onUpdate={onUpdate} />
            ) : ['embedded_note', 'embedded_poll', 'embedded_form'].includes(block.type) ? (
              <EmbedBlockEditor block={block} onUpdate={onUpdate} churchId={churchId} />
            ) : (
              <InlineMediaEditor block={block} onUpdate={onUpdate} churchId={churchId} />
            )}
          </div>
        ) : (
          <div className="p-4">
            {block.type === 'columns' ? (
              <ColumnBlockRenderer block={block} onChange={content => onUpdate(content)} churchId={churchId} />
            ) : block.type === 'collapsible_section' ? (
              <CollapsibleSectionBlockRenderer block={block} onChange={content => onUpdate(content)} churchId={churchId} />
            ) : (
              <BlockThumbnail block={block} />
            )}
          </div>
        )}
      </div>

      {/* Floating action buttons — top right */}
      <div
        className={`absolute -top-3 right-2 flex items-center gap-1 opacity-0 group-hover:opacity-100 transition ${isSelected ? 'opacity-100' : ''}`}
        onClick={e => e.stopPropagation()}
      >
        {isSelected && (
          <button
            onClick={onSelect}
            className="flex items-center gap-1 px-2 py-1 bg-indigo-600 text-white border border-indigo-600 rounded-lg shadow-sm text-xs font-medium"
          >
            ✓ Done
          </button>
        )}
        <button
          onClick={onDuplicate}
          className="p-1.5 bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg shadow-sm text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition"
          title="Duplicate"
        >
          <Copy size={12} />
        </button>
        <button
          onClick={onDelete}
          className="p-1.5 bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg shadow-sm text-slate-400 hover:text-red-500 transition"
          title="Delete"
        >
          <Trash2 size={12} />
        </button>
      </div>
    </div>
  );
};

// ─── Column Layout renderer ──────────────────────────────────────────────────

const COLUMN_GRID: Record<ColumnLayout, string> = {
  '1':   'grid-cols-1',
  '2':   'grid-cols-2',
  '3':   'grid-cols-3',
  '2:1': 'grid-cols-[2fr_1fr]',
  '1:2': 'grid-cols-[1fr_2fr]',
};

const MINI_BLOCK_TYPES = [
  { type: 'text'   as const, label: 'Text',   default: { text: '<p>Type here…</p>' } },
  { type: 'image'  as const, label: 'Image',  default: { src: '' } },
  { type: 'button' as const, label: 'Button', default: { text: 'Click Here', url: '#' } },
];

const MiniBlockView: React.FC<{ b: { id: string; type: string; content: any } }> = ({ b }) => {
  const c = b.content || {};
  if (b.type === 'text') return (
    <div className="text-xs text-slate-700 dark:text-slate-300 prose prose-xs max-w-none pointer-events-none line-clamp-3"
      dangerouslySetInnerHTML={{ __html: sanitizeHtml(c.text || '') }} />
  );
  if (b.type === 'image') return c.src
    ? <img src={c.src} alt="" className="w-full rounded object-cover max-h-24" />
    : <div className="w-full h-12 bg-slate-100 dark:bg-slate-700 rounded flex items-center justify-center text-slate-300"><ImageIcon size={18} /></div>;
  if (b.type === 'button') {
    const btnBg = c.color || '#6366f1';
    const btnTc = c.textColor || '#ffffff';
    const btnRad = c.borderRadius === 'pill' ? 999 : c.borderRadius === 'square' ? 4 : 6;
    const alignClass = c.align === 'left' ? 'justify-start' : c.align === 'right' ? 'justify-end' : 'justify-center';
    return (
      <div className={`flex ${alignClass}`}>
        <span style={{ background: btnBg, color: btnTc, borderRadius: btnRad, padding: '4px 12px', fontSize: 12, fontWeight: 600, display: 'inline-block' }}>{c.text || 'Button'}</span>
      </div>
    );
  }
  if (b.type === 'html') {
    return <div className="pointer-events-none" dangerouslySetInnerHTML={{ __html: sanitizeHtml(c.html || '') }} />;
  }
  return null;
};

const ColumnBlockRenderer: React.FC<{
  block: EmailBlock;
  onChange: (newContent: any) => void;
  churchId?: string;
}> = ({ block, onChange, churchId }) => {
  const layout: ColumnLayout = block.content?.layout || '2';
  const cells: ColumnCell[] = block.content?.cells || [];
  const [addingInCell, setAddingInCell] = useState<string | null>(null);
  const [selectedMiniId, setSelectedMiniId] = useState<string | null>(null);

  const addMiniBlock = (cellId: string, type: 'text' | 'image' | 'button') => {
    const def = MINI_BLOCK_TYPES.find(d => d.type === type)!;
    const newMini = { id: `mini_${Date.now()}`, type, content: { ...def.default } };
    const newCells = cells.map(cell =>
      cell.id === cellId ? { ...cell, blocks: [...cell.blocks, newMini] } : cell
    );
    onChange({ ...block.content, cells: newCells });
    setAddingInCell(null);
    setSelectedMiniId(newMini.id);
  };

  const removeMiniBlock = (cellId: string, miniId: string) => {
    const newCells = cells.map(cell =>
      cell.id === cellId ? { ...cell, blocks: cell.blocks.filter(b => b.id !== miniId) } : cell
    );
    onChange({ ...block.content, cells: newCells });
    if (selectedMiniId === miniId) setSelectedMiniId(null);
  };

  const updateMiniBlock = (cellId: string, miniId: string, newContent: any) => {
    const newCells = cells.map(cell =>
      cell.id === cellId
        ? { ...cell, blocks: cell.blocks.map(b => b.id === miniId ? { ...b, content: newContent } : b) }
        : cell
    );
    onChange({ ...block.content, cells: newCells });
  };

  return (
    <div className={`grid gap-3 ${COLUMN_GRID[layout]}`}>
      {cells.map(cell => (
        <div key={cell.id} className="relative border border-dashed border-slate-300 dark:border-slate-600 rounded-lg p-2 min-h-[60px] bg-slate-50 dark:bg-slate-900">
          {/* Mini blocks in this cell */}
          <div className="space-y-2 mb-2">
            {cell.blocks.map(mb => {
              const isSelected = selectedMiniId === mb.id;
              const isTextLike = ['text', 'header'].includes(mb.type);
              const isMediaLike = ['image', 'video', 'button', 'file', 'html'].includes(mb.type);
              const asMiniBlock: EmailBlock = { id: mb.id, type: mb.type as BlockType, content: mb.content };

              return (
                <div
                  key={mb.id}
                  className={`relative group/mini rounded-lg border-2 transition-all ${
                    isSelected
                      ? 'border-indigo-400 bg-white dark:bg-slate-800'
                      : 'border-transparent hover:border-slate-300 dark:hover:border-slate-600 cursor-pointer'
                  }`}
                  onClick={!isSelected ? () => setSelectedMiniId(mb.id) : undefined}
                >
                  {/* Inline editor when selected */}
                  {isSelected && isTextLike && (
                    <div className="p-2" onClick={e => e.stopPropagation()}>
                      <InlineTextEditor
                        block={asMiniBlock}
                        onUpdate={(content) => updateMiniBlock(cell.id, mb.id, content)}
                        churchId={churchId}
                      />
                    </div>
                  )}
                  {isSelected && isMediaLike && (
                    <div className="p-2" onClick={e => e.stopPropagation()}>
                      <InlineMediaEditor
                        block={asMiniBlock}
                        onUpdate={(content) => updateMiniBlock(cell.id, mb.id, content)}
                        churchId={churchId}
                      />
                    </div>
                  )}

                  {/* Thumbnail when not selected */}
                  {!isSelected && (
                    <div className="p-2">
                      <MiniBlockView b={mb} />
                    </div>
                  )}

                  {/* Action bar */}
                  <div className="absolute -top-2 right-1 flex items-center gap-1 opacity-0 group-hover/mini:opacity-100 transition" onClick={e => e.stopPropagation()}>
                    {isSelected && (
                      <button
                        onClick={() => setSelectedMiniId(null)}
                        className="px-1.5 py-0.5 bg-indigo-600 text-white rounded text-[11px] font-bold"
                      >
                        ✓ Done
                      </button>
                    )}
                    <button
                      onClick={() => removeMiniBlock(cell.id, mb.id)}
                      className="w-4 h-4 bg-red-500 text-white rounded-full flex items-center justify-center text-[10px]"
                    >×</button>
                  </div>
                </div>
              );
            })}
          </div>
          {/* Add mini block to this cell */}
          <div className="relative">
            {addingInCell === cell.id ? (
              <div className="flex flex-wrap gap-1">
                {MINI_BLOCK_TYPES.map(({ type, label }) => (
                  <button
                    key={type}
                    onClick={() => addMiniBlock(cell.id, type)}
                    className="px-2 py-1 rounded text-[10px] font-medium bg-indigo-100 dark:bg-indigo-900/40 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-200 dark:hover:bg-indigo-800/60 transition"
                  >{label}</button>
                ))}
                <button onClick={() => setAddingInCell(null)} className="px-2 py-1 rounded text-[10px] text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700 transition">Cancel</button>
              </div>
            ) : (
              <button
                onClick={() => setAddingInCell(cell.id)}
                className="w-full flex items-center justify-center gap-1 py-1 text-[10px] text-slate-400 dark:text-slate-500 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 rounded transition"
              >
                <Plus size={9} /> Add block
              </button>
            )}
          </div>
        </div>
      ))}
    </div>
  );
};


const SidebarSection: React.FC<{ title: string; icon: React.ReactNode; children: React.ReactNode; defaultOpen?: boolean }> = ({
  title, icon, children, defaultOpen = false
}) => {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="border-t border-slate-100 dark:border-slate-700">
      <button
        onClick={() => setOpen(p => !p)}
        className="w-full flex items-center justify-between px-4 py-3 text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition"
      >
        <span className="flex items-center gap-2">{icon}{title}</span>
        {open ? <ChevronDown size={14} className="text-slate-400" /> : <ChevronRight size={14} className="text-slate-400" />}
      </button>
      {open && <div className="px-4 pb-4">{children}</div>}
    </div>
  );
};

// ─── PCO Quick Picker (inline, single-item) ──────────────────────────────────

type PcoPickType = 'pco_registration' | 'pco_group' | 'pco_event' | 'pco_service_plan' | 'pco_form' | 'pco_pledge_campaign';

const PCO_PICK_CONFIG: Record<PcoPickType, {
  label: string;
  icon: React.ReactNode;
  fetch: (churchId: string) => Promise<any[]>;
  map: (item: any) => { id: string; name: string; date?: string; imageUrl?: string; description?: string; meta?: string; url?: string; rawPlan?: any; [key: string]: any };
}> = {
  pco_registration: {
    label: 'Registration',
    icon: <ClipboardList size={14} />,
    fetch: (id) => pcoService.getRegistrations(id),
    map: (item) => {
      const attrs = item.attributes || {};
      const targetDate = attrs.starts_at || attrs.open_at;
      const dateStr = targetDate
        ? new Date(targetDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
        : undefined;
      return {
        id: item.id,
        name: attrs.name || 'Unnamed',
        date: dateStr,
        startsAt: targetDate || undefined,
        time: formatPcoEventTime(targetDate),
        location: attrs.location || '',
        imageUrl: attrs.logo_url,
        description: attrs.description,
        meta: attrs.archived ? 'Archived' : 'Active',
        url: attrs.new_registration_url || (item.id ? `https://registrations.planningcenteronline.com/events/${item.id}` : undefined)
      };
    }
  },

  pco_group: {
    label: 'Group',
    icon: <Users size={14} />,
    fetch: (id) => pcoService.getGroups(id),
    map: (item) => ({
      id: item.id,
      name: item.attributes?.name || 'Unnamed',
      imageUrl: item.attributes?.header_image?.medium || item.attributes?.header_image?.thumbnail,
      description: item.attributes?.description,
      meta: `${item.attributes?.memberships_count ?? '?'} members`,
      buttonText: 'Join Group',
      url: item.attributes?.public_church_center_web_url || (item.id ? `https://groups.planningcenteronline.com/groups/${item.id}` : undefined)
    })
  },
  pco_event: {
    label: 'Calendar Event',
    icon: <Calendar size={14} />,
    fetch: (id) => pcoService.getEvents(id),
    map: (item) => ({
      id: item.id,
      name: item.attributes?.name || 'Unnamed',
      date: item.attributes?.starts_at ? new Date(item.attributes.starts_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : undefined,
      startsAt: item.attributes?.starts_at || undefined,
      time: formatPcoEventTime(item.attributes?.starts_at),
      location: item.attributes?.location || '',
      imageUrl: item.attributes?.image_url,
      description: item.attributes?.description,
      meta: item.attributes?.location || '',
      url: item.attributes?.registration_url || item.attributes?.app_info?.desktop_url
    })
  },
  pco_service_plan: {
    label: 'Service Plan',
    icon: <Calendar size={14} />,
    fetch: async (churchId) => {
      const allPlans = await firestore.getServicePlans(churchId);
      const now = new Date();
      now.setHours(0,0,0,0);
      return allPlans.filter(plan => {
        const planDate = plan.planTimes && plan.planTimes.length > 0
          ? new Date(plan.planTimes[0].startsAt)
          : new Date(plan.sortDate);
        return planDate >= now;
      });
    },
    map: (item) => {
      const planDate = item.planTimes && item.planTimes.length > 0
        ? new Date(item.planTimes[0].startsAt)
        : new Date(item.sortDate);
      const dateStr = planDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
      return {
        id: item.id,
        name: item.serviceTypeName ? `${item.serviceTypeName}: ${item.title || 'Service Plan'}` : (item.title || 'Service Plan'),
        date: dateStr,
        imageUrl: undefined,
        description: item.seriesTitle ? `Series: ${item.seriesTitle}` : undefined,
        meta: `${item.items?.length || 0} items • ${item.positionsNeeded || 0} open positions`,
        rawPlan: item
      };
    }
  },
  pco_form: {
    label: 'Form',
    icon: <ClipboardList size={14} />,
    fetch: async (churchId) => pcoService.getForms(churchId),
    map: (item) => ({
      id: item.id,
      name: item.attributes?.title || item.attributes?.name || 'Untitled Form',
      description: item.attributes?.description || 'No description',
      url: item.attributes?.public_url || '#'
    })
  },
  pco_pledge_campaign: {
    label: 'Pledge Campaign',
    icon: <Heart size={14} className="text-rose-500" />,
    fetch: async (churchId) => {
      const res = await fetch(`/api/public/pledge-campaigns/${churchId}`);
      if (!res.ok) throw new Error('Failed to load pledge campaigns');
      const data = await res.json();
      return Array.isArray(data) ? data : [];
    },
    map: (c: any) => ({
      id: c.id,
      campaignId: c.id,
      name: c.name || 'Pledge Campaign',
      headline: c.headline || c.name || '',
      description: c.description || '',
      imageUrl: c.bannerUrl || c.imageUrl,
      goalCents: c.goalCents || 0,
      totalReceivedCents: c.totalReceivedCents || 0,
      totalPledgedCents: c.totalPledgedCents || 0,
      pledgeCount: c.pledgeCount || 0,
      donorsCount: c.donorsCount || 0,
      churchCenterUrl: c.churchCenterUrl || '',
      givingButtonText: c.givingButtonText || 'Give Online',
      pledgeButtonText: c.pledgeButtonText || 'Pledge Now',
      meta: `Goal: $${Math.round((c.goalCents || 0) / 100).toLocaleString()} · $${Math.round((c.totalReceivedCents || 0) / 100).toLocaleString()} Given`,
      url: c.churchCenterUrl || ''
    })
  }
};

const PcoQuickPicker: React.FC<{
  type: PcoPickType;
  churchId: string;
  onPick: (type: PcoPickType, item: any) => void;
  onClose: () => void;
}> = ({ type, churchId, onPick, onClose }) => {
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const config = PCO_PICK_CONFIG[type];

  useEffect(() => {
    config.fetch(churchId)
      .then(raw => {
        // For registrations, exclude events archived in Planning Center
        const filtered = type === 'pco_registration'
          ? (raw || []).filter((item: any) => !item.attributes?.archived)
          : (raw || []);
        setItems(filtered.map(config.map));
        setLoading(false);
      })
      .catch(e => { setError(e?.message || 'Failed to load'); setLoading(false); });
  }, [type, churchId]);

  const filtered = items.filter(i =>
    !search.trim() || i.name.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="mt-2 border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden bg-white dark:bg-slate-800">
      {/* Header */}
      <div className="flex items-center justify-between px-3 py-2 border-b border-slate-100 dark:border-slate-700 bg-slate-50 dark:bg-slate-900">
        <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">{config.icon} Pick a {config.label}</span>
        <button onClick={onClose} title="Close picker" className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"><X size={13} /></button>
      </div>
      {/* Search */}
      <div className="px-2 py-2 border-b border-slate-100 dark:border-slate-700">
        <div className="relative">
          <Search size={11} className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            placeholder={`Search ${config.label.toLowerCase()}s…`}
            title={`Search ${config.label.toLowerCase()}s`}
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="w-full pl-6 pr-2 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-indigo-500"
            autoFocus
          />
        </div>
      </div>
      {/* List */}
      <div className="max-h-60 overflow-y-auto">
        {loading ? (
          <div className="flex items-center justify-center py-6 text-slate-400 gap-2 text-xs">
            <Loader2 size={14} className="animate-spin" /> Loading…
          </div>
        ) : error ? (
          <div className="p-3 space-y-1">
            <div className="text-xs text-red-500 font-medium">{error}</div>
            {(error.toLowerCase().includes('authenticated') || error.toLowerCase().includes('401') || error.toLowerCase().includes('token')) && (
              <div className="text-[10px] text-slate-400">Go to Settings → Planning Center to reconnect your PCO account.</div>
            )}
            {(error.includes('404') || error.toLowerCase().includes('not accessible') || error.includes('[requiresReauth]')) && type === 'pco_registration' && (
              <div className="text-[10px] text-slate-400">
                Your PCO connection needs to be updated to grant Registrations access.
                Go to <strong>Settings → Planning Center</strong> and click <strong>Setup Integration</strong> to reconnect.
              </div>
            )}
          </div>
        ) : filtered.length === 0 ? (
          <div className="text-xs text-slate-400 text-center py-6">No {config.label.toLowerCase()}s found</div>
        ) : (
          filtered.map(item => (
            <button
              key={item.id}
              onClick={() => onPick(type, item)}
              className="w-full flex items-center gap-2.5 px-3 py-2.5 hover:bg-indigo-50 dark:hover:bg-indigo-900/30 transition text-left border-b border-slate-50 dark:border-slate-700 last:border-0"
            >
              {item.imageUrl ? (
                <img src={item.imageUrl} alt={item.name} className="w-9 h-9 rounded-lg object-cover shrink-0 bg-slate-100"
                  onError={e => { (e.target as HTMLImageElement).style.display = 'none'; }} />
              ) : (
                <div className="w-9 h-9 rounded-lg bg-gradient-to-br from-indigo-100 to-indigo-200 dark:from-indigo-900/40 dark:to-indigo-800/40 shrink-0 flex items-center justify-center">
                  {config.icon}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">{item.name}</div>
                {item.date && <div className="text-[10px] text-indigo-600 dark:text-indigo-400">{item.date}</div>}
                {item.meta && <div className="text-[10px] text-slate-400">{item.meta}</div>}
              </div>
              <Plus size={13} className="text-indigo-500 shrink-0" />
            </button>
          ))
        )}
      </div>
    </div>
  );
};

// ─── Collapsible Section Block Renderer ───────────────────────────────────────

const SUB_BLOCK_TYPES: { type: BlockType; label: string; icon: React.ReactNode; default: any }[] = [
  { type: 'text', label: 'Text', icon: <Type size={14} />, default: { text: '<p>Enter details here…</p>' } },
  { type: 'header', label: 'Heading', icon: <HeadingIcon size={14} />, default: { text: '<h3>Section Heading</h3>' } },
  { type: 'image', label: 'Image', icon: <ImageIcon size={14} />, default: { src: '' } },
  { type: 'button', label: 'Button', icon: <MousePointerClick size={14} />, default: { text: 'Click Here', url: '#', align: 'center', size: 'medium', borderRadius: 'rounded', color: '', textColor: '#ffffff' } },
  { type: 'file', label: 'File', icon: <File size={14} />, default: { name: 'document.pdf', url: '#' } },
  { type: 'divider', label: 'Divider', icon: <Minus size={14} />, default: {} },
  { type: 'video', label: 'Video', icon: <Video size={14} />, default: { src: '' } },
  { type: 'html', label: 'HTML', icon: <Code size={14} />, default: { html: '<p>Custom HTML</p>' } },
  { type: 'embedded_note', label: 'Note', icon: <FileText size={14} />, default: { itemId: '', title: '' } },
  { type: 'embedded_poll', label: 'Poll', icon: <List size={14} />, default: { itemId: '', title: '' } },
  { type: 'embedded_form', label: 'Form', icon: <ClipboardList size={14} />, default: { itemId: '', title: '', displayMode: 'link' } },
  { type: 'pco_giving_form', label: 'Giving Form', icon: <Heart size={14} />, default: { text: 'Give Online', url: '' } },
];

const CollapsibleSectionBlockRenderer: React.FC<{
  block: EmailBlock;
  onChange: (newContent: any) => void;
  churchId?: string;
}> = ({ block, onChange, churchId }) => {
  const c = block.content || {};
  const [isOpenInEditor, setIsOpenInEditor] = useState(true);
  const [selectedSubId, setSelectedSubId] = useState<string | null>(null);
  const [showAddMenu, setShowAddMenu] = useState(false);
  const [quickPickType, setQuickPickType] = useState<PcoPickType | null>(null);

  const title = c.title !== undefined ? c.title : 'Groups';
  const subtitle = c.subtitle || '';
  const defaultExpanded = !!c.defaultExpanded;
  const subBlocks: EmailBlock[] = c.blocks || [];

  const handleTitleChange = (newTitle: string) => {
    onChange({ ...c, title: newTitle });
  };

  const handleSubtitleChange = (newSub: string) => {
    onChange({ ...c, subtitle: newSub });
  };

  const toggleDefaultExpanded = () => {
    onChange({ ...c, defaultExpanded: !defaultExpanded });
  };

  const addSubBlock = (type: BlockType, defaultContent?: any) => {
    const def = SUB_BLOCK_TYPES.find(d => d.type === type) || BLOCK_DEFS.find(d => d.type === type);
    const newBlock: EmailBlock = {
      id: `sub_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      type,
      content: defaultContent || (def?.default ? { ...def.default } : {}),
    };
    onChange({ ...c, blocks: [...subBlocks, newBlock] });
    setSelectedSubId(newBlock.id);
    setShowAddMenu(false);
    setIsOpenInEditor(true);
  };

  const updateSubBlock = (id: string, newSubContent: any) => {
    const updated = subBlocks.map(b => b.id === id ? { ...b, content: newSubContent } : b);
    onChange({ ...c, blocks: updated });
  };

  const deleteSubBlock = (id: string) => {
    onChange({ ...c, blocks: subBlocks.filter(b => b.id !== id) });
    if (selectedSubId === id) setSelectedSubId(null);
  };

  const duplicateSubBlock = (id: string) => {
    const target = subBlocks.find(b => b.id === id);
    if (!target) return;
    const clone: EmailBlock = {
      ...target,
      id: `sub_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      content: { ...target.content },
    };
    const idx = subBlocks.findIndex(b => b.id === id);
    const next = [...subBlocks];
    next.splice(idx + 1, 0, clone);
    onChange({ ...c, blocks: next });
    setSelectedSubId(clone.id);
  };

  const moveSubBlock = (index: number, direction: 'up' | 'down') => {
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= subBlocks.length) return;
    const next = [...subBlocks];
    const [moved] = next.splice(index, 1);
    next.splice(targetIndex, 0, moved);
    onChange({ ...c, blocks: next });
  };

  const handlePcoQuickPick = (type: PcoPickType, item: any) => {
    const newBlock: EmailBlock = {
      id: `sub_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      type,
      content: {
        name: item.name,
        headline: item.headline || item.name,
        description: item.description,
        date: item.date,
        startsAt: item.startsAt,
        time: item.time,
        location: item.location,
        imageUrl: item.imageUrl,
        meta: item.meta,
        url: item.url || item.churchCenterUrl,
        ...(type === 'pco_event' || type === 'pco_registration' ? {
          cardLayout: 'featured',
          showImage: true,
          showDirections: Boolean(item.location?.trim()),
          buttonStyle: 'solid',
        } : {}),
        churchCenterUrl: item.churchCenterUrl,
        givingButtonText: item.givingButtonText || 'Give Online',
        pledgeButtonText: item.pledgeButtonText || 'Pledge Now',
        goalCents: item.goalCents,
        totalReceivedCents: item.totalReceivedCents,
        totalPledgedCents: item.totalPledgedCents,
        pledgeCount: item.pledgeCount,
        donorsCount: item.donorsCount,
        pcoId: item.id,
        campaignId: item.campaignId || item.id,
        rawPlan: item.rawPlan,
      },
    };
    onChange({ ...c, blocks: [...subBlocks, newBlock] });
    setSelectedSubId(newBlock.id);
    setQuickPickType(null);
    setShowAddMenu(false);
    setIsOpenInEditor(true);
  };

  return (
    <div className="rounded-xl border border-indigo-200 dark:border-indigo-800 bg-white dark:bg-slate-800 shadow-sm overflow-hidden text-left">
      {/* ── Header Bar ── */}
      <div className="bg-gradient-to-r from-slate-50 to-indigo-50/40 dark:from-slate-800 dark:to-indigo-950/40 p-3.5 border-b border-indigo-100 dark:border-indigo-900/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 flex-1 min-w-0">
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); setIsOpenInEditor(p => !p); }}
            className="p-1 rounded-lg text-indigo-600 dark:text-indigo-400 hover:bg-indigo-100 dark:hover:bg-indigo-900/40 transition shrink-0"
            title={isOpenInEditor ? 'Collapse in editor' : 'Expand in editor'}
          >
            {isOpenInEditor ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
          </button>
          <div className="flex-1 min-w-0">
            <input
              type="text"
              value={title}
              onChange={(e) => handleTitleChange(e.target.value)}
              onClick={(e) => e.stopPropagation()}
              placeholder="Section Name (e.g. Groups)"
              className="w-full text-sm font-bold text-slate-900 dark:text-white bg-transparent border-b border-transparent hover:border-slate-300 dark:hover:border-slate-600 focus:border-indigo-500 focus:outline-none px-1 py-0.5 rounded transition"
            />
            <input
              type="text"
              value={subtitle}
              onChange={(e) => handleSubtitleChange(e.target.value)}
              onClick={(e) => e.stopPropagation()}
              placeholder="Optional subtitle / description..."
              className="w-full text-xs text-slate-500 dark:text-slate-400 bg-transparent border-b border-transparent hover:border-slate-300 dark:hover:border-slate-600 focus:border-indigo-500 focus:outline-none px-1 py-0.5 rounded mt-0.5 transition"
            />
          </div>
        </div>

        {/* Action / Config Controls */}
        <div className="flex items-center gap-2 shrink-0 self-end sm:self-center" onClick={(e) => e.stopPropagation()}>
          {/* Initial State Toggle */}
          <button
            type="button"
            onClick={toggleDefaultExpanded}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold transition border ${
              defaultExpanded
                ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700'
                : 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-300 dark:border-amber-700'
            }`}
            title="Configure whether this section is expanded or collapsed when someone views the bulletin"
          >
            <span>Starts:</span>
            <span className="font-bold underline">{defaultExpanded ? 'Expanded' : 'Collapsed'}</span>
          </button>

          {/* Sub-blocks count badge */}
          <span className="text-[11px] font-medium px-2 py-1 rounded-lg bg-slate-200/70 dark:bg-slate-700 text-slate-600 dark:text-slate-300">
            {subBlocks.length} {subBlocks.length === 1 ? 'item' : 'items'}
          </span>
        </div>
      </div>

      {/* ── Sub-blocks Content Area (when expanded in editor) ── */}
      {isOpenInEditor && (
        <div className="p-3 bg-slate-50/50 dark:bg-slate-900/30 space-y-3">
          {subBlocks.length === 0 ? (
            <div className="py-8 px-4 text-center border-2 border-dashed border-slate-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-800">
              <Folder size={24} className="mx-auto mb-2 text-indigo-400 opacity-60" />
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">This section is empty</p>
              <p className="text-[11px] text-slate-400 mt-1">Add items below that will be inside "{title}".</p>
            </div>
          ) : (
            <div className="space-y-2">
              {subBlocks.map((sb, idx) => {
                const isSelected = selectedSubId === sb.id;
                const isTextBlock = ['text', 'header'].includes(sb.type);
                const isEmbedBlock = ['embedded_note', 'embedded_poll', 'embedded_form'].includes(sb.type);
                const isEditable = INLINE_EDITABLE.has(sb.type);

                return (
                  <div
                    key={sb.id}
                    className={`group/sub relative rounded-xl border-2 transition-all ${
                      isSelected
                        ? 'border-indigo-500 bg-white dark:bg-slate-800 shadow-md shadow-indigo-100 dark:shadow-indigo-900/20'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:border-slate-300 cursor-pointer'
                    }`}
                    onClick={!isSelected ? (e) => { e.stopPropagation(); setSelectedSubId(sb.id); } : undefined}
                  >
                    {/* Content */}
                    <div className="p-3">
                      {isSelected && isEditable ? (
                        <div onClick={(e) => e.stopPropagation()}>
                          {isTextBlock ? (
                            <InlineTextEditor block={sb} onUpdate={(content) => updateSubBlock(sb.id, content)} churchId={churchId} />
                          ) : isEmbedBlock ? (
                            <EmbedBlockEditor block={sb} onUpdate={(content) => updateSubBlock(sb.id, content)} churchId={churchId} />
                          ) : (
                            <InlineMediaEditor block={sb} onUpdate={(content) => updateSubBlock(sb.id, content)} churchId={churchId} />
                          )}
                        </div>
                      ) : (
                        <BlockThumbnail block={sb} />
                      )}
                    </div>

                    {/* Sub-block action bar */}
                    <div
                      className={`absolute -top-2.5 right-2 flex items-center gap-1 opacity-0 group-hover/sub:opacity-100 transition ${isSelected ? 'opacity-100' : ''}`}
                      onClick={(e) => e.stopPropagation()}
                    >
                      {isSelected && (
                        <button
                          type="button"
                          onClick={() => setSelectedSubId(null)}
                          className="px-2 py-0.5 bg-indigo-600 text-white rounded-lg text-xs font-semibold shadow-sm"
                        >
                          ✓ Done
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => moveSubBlock(idx, 'up')}
                        disabled={idx === 0}
                        className="p-1 bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 disabled:opacity-30"
                        title="Move Up"
                      >
                        <ChevronUp size={11} />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveSubBlock(idx, 'down')}
                        disabled={idx === subBlocks.length - 1}
                        className="p-1 bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 disabled:opacity-30"
                        title="Move Down"
                      >
                        <ChevronDown size={11} />
                      </button>
                      <button
                        type="button"
                        onClick={() => duplicateSubBlock(sb.id)}
                        className="p-1 bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                        title="Duplicate"
                      >
                        <Copy size={11} />
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteSubBlock(sb.id)}
                        className="p-1 bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-md text-slate-400 hover:text-red-500"
                        title="Delete"
                      >
                        <Trash2 size={11} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Add items to section footer */}
          <div className="pt-2" onClick={(e) => e.stopPropagation()}>
            {showAddMenu ? (
              <div className="p-3 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-300">Add Item to "{title}"</span>
                  <button
                    type="button"
                    onClick={() => { setShowAddMenu(false); setQuickPickType(null); }}
                    className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                  >
                    <X size={14} />
                  </button>
                </div>

                {/* Quick block buttons */}
                <div className="grid grid-cols-3 sm:grid-cols-4 gap-1.5">
                  {SUB_BLOCK_TYPES.map(def => (
                    <button
                      key={def.type}
                      type="button"
                      onClick={() => addSubBlock(def.type)}
                      className="flex items-center gap-1.5 p-2 rounded-lg bg-slate-50 dark:bg-slate-700/50 hover:bg-indigo-50 dark:hover:bg-indigo-900/30 hover:text-indigo-600 dark:hover:text-indigo-400 text-slate-600 dark:text-slate-300 text-xs font-medium border border-transparent hover:border-indigo-200 transition"
                    >
                      {def.icon}
                      <span className="truncate">{def.label}</span>
                    </button>
                  ))}
                </div>

                {/* PCO Pickers within section */}
                {churchId && (
                  <div className="pt-2 border-t border-slate-100 dark:border-slate-700">
                    <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider mb-1.5 flex items-center gap-1">
                      <img src="https://planningcenter.com/favicon.ico" alt="PCO" className="w-3 h-3" />
                      <span>Planning Center</span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                      {(['pco_group', 'pco_event', 'pco_registration', 'pco_service_plan', 'pco_form'] as PcoPickType[]).map(pt => {
                        const cfg = PCO_PICK_CONFIG[pt];
                        const isPicking = quickPickType === pt;
                        return (
                          <div key={pt} className="relative">
                            <button
                              type="button"
                              onClick={() => setQuickPickType(isPicking ? null : pt)}
                              className={`w-full flex items-center justify-between p-2 rounded-lg text-xs font-medium border transition ${
                                isPicking
                                  ? 'bg-indigo-600 text-white border-indigo-600'
                                  : 'bg-slate-50 dark:bg-slate-700/50 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-600 hover:border-indigo-300'
                              }`}
                            >
                              <span className="flex items-center gap-1.5 truncate">{cfg.icon} {cfg.label}</span>
                              {isPicking ? <ChevronUp size={10} /> : <ChevronDown size={10} />}
                            </button>
                          </div>
                        );
                      })}
                    </div>

                    {quickPickType && (
                      <div className="mt-2">
                        <PcoQuickPicker
                          type={quickPickType}
                          churchId={churchId}
                          onPick={handlePcoQuickPick}
                          onClose={() => setQuickPickType(null)}
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setShowAddMenu(true)}
                className="w-full flex items-center justify-center gap-1.5 py-2 px-3 border border-dashed border-indigo-300 dark:border-indigo-700 rounded-xl text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/30 transition"
              >
                <Plus size={13} /> Add item to "{title}"
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

// ─── AI Writing Panel ────────────────────────────────────────────────────────

// ─── Extract Summary Across All Blocks ────────────────────────────────────────

export const extractEmailBlocksSummary = (blocks: EmailBlock[]): string => {
  if (!blocks || blocks.length === 0) return '';

  const stripHtml = (html: string) =>
    html ? html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim() : '';

  const summaries: string[] = [];

  blocks.forEach((block, index) => {
    const c = block.content || {};
    const num = index + 1;

    switch (block.type) {
      case 'text':
      case 'header': {
        const text = stripHtml(c.text || c.html || '');
        if (text) {
          summaries.push(`Block ${num} [${block.type === 'header' ? 'Heading' : 'Text'}]: "${text}"`);
        }
        break;
      }
      case 'button': {
        if (c.text) {
          summaries.push(`Block ${num} [Button CTA]: "${c.text}" (URL: ${c.url || '#'})`);
        }
        break;
      }
      case 'pco_event': {
        const parts = [`Block ${num} [Church Event]: "${c.name || c.title || 'Untitled Event'}"`];
        if (c.date) parts.push(`Date/Time: ${c.date}`);
        if (c.location) parts.push(`Location: ${c.location}`);
        if (c.description) parts.push(`Details: ${stripHtml(c.description)}`);
        summaries.push(parts.join(' | '));
        break;
      }
      case 'pco_registration': {
        const parts = [`Block ${num} [Event Registration]: "${c.name || c.title || 'Registration'}"`];
        if (c.date) parts.push(`Date: ${c.date}`);
        if (c.description) parts.push(`Details: ${stripHtml(c.description)}`);
        if (c.url) parts.push(`Link: ${c.url}`);
        summaries.push(parts.join(' | '));
        break;
      }
      case 'pco_service_plan': {
        const plan = c.rawPlan;
        const parts = [`Block ${num} [Worship Service Plan]:`];
        if (plan?.seriesTitle) parts.push(`Series: "${plan.seriesTitle}"`);
        if (plan?.title) parts.push(`Plan: "${plan.title}"`);
        if (plan?.serviceTypeName) parts.push(`Service: ${plan.serviceTypeName}`);
        if (plan?.sortDate) {
          const d = new Date(plan.sortDate);
          if (!isNaN(d.getTime())) parts.push(`Date: ${d.toLocaleDateString()}`);
        }
        if (plan?.items && Array.isArray(plan.items)) {
          const songs = plan.items.filter((it: any) => it.type === 'song').map((it: any) => it.title);
          const headers = plan.items.filter((it: any) => it.type === 'header').map((it: any) => it.title);
          if (headers.length > 0) parts.push(`Order: ${headers.slice(0, 4).join(', ')}`);
          if (songs.length > 0) parts.push(`Songs: ${songs.slice(0, 4).join(', ')}`);
        }
        summaries.push(parts.join(' | '));
        break;
      }
      case 'pco_group':
      case 'pco_groups_widget': {
        const parts = [`Block ${num} [Group / Ministry]: "${c.name || 'Group'}"`];
        if (c.schedule || c.meta) parts.push(`Schedule: ${stripHtml(c.schedule || c.meta || '')}`);
        if (c.location) parts.push(`Location: ${c.location}`);
        if (c.description) parts.push(`Description: ${stripHtml(c.description)}`);
        summaries.push(parts.join(' | '));
        break;
      }
      case 'pco_announcement': {
        const parts = [`Block ${num} [Announcement]: "${c.name || c.title || 'Announcement'}"`];
        if (c.description || c.body) parts.push(`Content: ${stripHtml(c.description || c.body || '')}`);
        summaries.push(parts.join(' | '));
        break;
      }
      case 'pco_pledge_campaign': {
        const parts = [`Block ${num} [Pledge / Stewardship Campaign]: "${c.headline || c.name || 'Pledge Campaign'}"`];
        if (c.goalCents) parts.push(`Goal: $${Math.round(c.goalCents / 100).toLocaleString()}`);
        if (c.totalReceivedCents) parts.push(`Received: $${Math.round(c.totalReceivedCents / 100).toLocaleString()}`);
        if (c.totalPledgedCents) parts.push(`Pledged: $${Math.round(c.totalPledgedCents / 100).toLocaleString()}`);
        if (c.description) parts.push(`Details: ${stripHtml(c.description)}`);
        summaries.push(parts.join(' | '));
        break;
      }
      case 'pco_giving_form':
      case 'pco_form': {
        const parts = [`Block ${num} [Form / Giving]: "${c.title || c.name || 'Form'}"`];
        if (c.description) parts.push(`Details: ${stripHtml(c.description)}`);
        summaries.push(parts.join(' | '));
        break;
      }
      case 'columns': {
        if (c.columns && Array.isArray(c.columns)) {
          const colTexts: string[] = [];
          c.columns.forEach((col: any) => {
            if (col.blocks && Array.isArray(col.blocks)) {
              col.blocks.forEach((mb: any) => {
                if (mb.type === 'text' && mb.content?.text) {
                  colTexts.push(stripHtml(mb.content.text));
                } else if (mb.type === 'button' && mb.content?.text) {
                  colTexts.push(`Button: ${mb.content.text}`);
                }
              });
            }
          });
          if (colTexts.length > 0) {
            summaries.push(`Block ${num} [Columns]: ${colTexts.join('; ')}`);
          }
        }
        break;
      }
      case 'embedded_note':
      case 'embedded_poll':
      case 'embedded_form': {
        const parts = [`Block ${num} [Interactive ${block.type.replace('embedded_', '')}]: "${c.title || c.question || ''}"`];
        if (c.content || c.description) parts.push(stripHtml(c.content || c.description));
        summaries.push(parts.join(' | '));
        break;
      }
      case 'file': {
        if (c.name) summaries.push(`Block ${num} [Attached File]: "${c.name}"`);
        break;
      }
      default:
        break;
    }
  });

  return summaries.join('\n');
};

// ─── AI Writing Panel ────────────────────────────────────────────────────────

type AiMessage = {
  role: 'user' | 'model';
  text: string;
  html?: string;
  subjects?: CampaignWriterResult['subjectVariants'];
  previewText?: string;
  report?: CampaignWriterResult['readability'];
  warnings?: string[];
};
const AI_TONES = ['Warm & Pastoral', 'Formal', 'Friendly', 'Inspirational', 'Urgent'] as const;
type AiTone = typeof AI_TONES[number];
const AI_LENGTHS = ['short', 'medium', 'long'] as const;
type AiLength = typeof AI_LENGTHS[number];
const AI_GOALS = ['inform', 'invite', 'remind', 'thank'] as const;
type AiGoal = typeof AI_GOALS[number];

const EmailAIPanel: React.FC<{
  isOpen: boolean;
  onClose: () => void;
  selectedBlock: EmailBlock | null;
  campaignSubject?: string;
  churchId?: string;
  churchName?: string;
  senderName?: string;
  channel?: 'email' | 'bulletin';
  allBlocks?: EmailBlock[];
  onInsert: (html: string, replaceSelectedBlock: boolean) => void;
  onInsertAtTop?: (html: string) => void;
  onPickSubject?: (subject: string) => void;
  onPickPreviewText?: (previewText: string) => void;
  onAbVariantsSelect?: (variants: { text: string; style: string }[]) => void;
}> = ({ isOpen, onClose, selectedBlock, campaignSubject, churchId, churchName, senderName, channel = 'email', allBlocks = [], onInsert, onInsertAtTop, onPickSubject, onPickPreviewText, onAbVariantsSelect }) => {
  const [messages, setMessages] = useState<AiMessage[]>([]);
  const [input, setInput] = useState('');
  const [tone, setTone] = useState<AiTone>('Warm & Pastoral');
  const [length, setLength] = useState<AiLength>('medium');
  const [goal, setGoal] = useState<AiGoal>('inform');
  const [targetGrade, setTargetGrade] = useState(8);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastHtml, setLastHtml] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<'chat' | 'suggest'>('chat');
  const [recommendations, setRecommendations] = useState<RecommendedContentItem[]>([]);
  const [loadingRecs, setLoadingRecs] = useState(false);
  const [recError, setRecError] = useState<string | null>(null);
  const [selectedRecIds, setSelectedRecIds] = useState<Set<string>>(new Set());
  const [recFilter, setRecFilter] = useState<'all' | 'registration' | 'calendar' | 'group' | 'announcement'>('all');
  const [daysAhead, setDaysAhead] = useState(14);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const loadRecommendations = async (overrideDays?: number) => {
    if (!churchId) return;
    setLoadingRecs(true);
    setRecError(null);
    try {
      const res = await fetchContentRecommendations(churchId, overrideDays || daysAhead);
      setRecommendations(res.recommendations || []);
      if (selectedRecIds.size === 0 && res.recommendations?.length > 0) {
        setSelectedRecIds(new Set(res.recommendations.slice(0, 3).map(r => r.id)));
      }
    } catch (e: any) {
      setRecError(e?.message || 'Failed to load recommendations.');
    } finally {
      setLoadingRecs(false);
    }
  };

  const toggleRec = (id: string) => {
    setSelectedRecIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleDraftFromSelectedRecs = async () => {
    const chosen = recommendations.filter(r => selectedRecIds.has(r.id));
    if (chosen.length === 0) return;
    const items: CampaignWriterItem[] = chosen.map(c => ({
      label: c.label,
      description: c.description,
      url: c.url,
      date: c.date,
    }));
    setActiveTab('chat');
    const promptSummary = `Feature ${chosen.length} selected item${chosen.length === 1 ? '' : 's'}: ${chosen.map(c => c.label).join(', ')}`;
    await runWriter(promptSummary, {
      topic: `Write an engaging church announcement covering these ${chosen.length} items. Introduce them warmly and include all links and dates.`,
      items,
    });
  };

  // Strip HTML tags for display
  const stripHtml = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();

  // Auto-scroll to bottom when messages update
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, loading]);

  // Default the reading-grade slider to the church's saved voice profile
  useEffect(() => {
    if (!isOpen || !churchId) return;
    let cancelled = false;
    getDoc(doc(db, 'churchVoice', churchId))
      .then(snap => {
        const g = snap.exists() ? Number((snap.data() as any).targetGrade) : NaN;
        if (!cancelled && Number.isFinite(g)) setTargetGrade(Math.min(12, Math.max(5, g)));
      })
      .catch(() => { /* optional profile — ignore */ });
    return () => { cancelled = true; };
  }, [isOpen, churchId]);

  // Focus input when panel opens
  useEffect(() => {
    if (isOpen) setTimeout(() => inputRef.current?.focus(), 100);
  }, [isOpen]);

  const selectedBlockText = selectedBlock
    ? stripHtml(selectedBlock.content?.text || selectedBlock.content?.html || '')
    : undefined;

  const blocksSummary = extractEmailBlocksSummary(allBlocks);
  const nonEmptyBlockCount = allBlocks.length;

  const runWriter = async (
    userText: string,
    req: { topic?: string; existingText?: string; simplify?: boolean; items?: CampaignWriterItem[] },
  ) => {
    setError(null);
    setMessages(prev => [...prev, { role: 'user', text: userText }]);
    setLoading(true);
    try {
      const result = await generateCampaignContent({
        channel: channel === 'bulletin' ? 'bulletin' : 'email',
        churchId,
        churchName,
        senderName,
        tone,
        length,
        goal,
        targetGrade,
        subjectCount: 3,
        ...req,
      });
      const html = result.body;
      setMessages(prev => [...prev, {
        role: 'model',
        text: stripHtml(html),
        html,
        subjects: result.subjectVariants,
        previewText: result.previewText,
        report: result.readability,
        warnings: result.warnings,
      }]);
      setLastHtml(html);
    } catch (e: any) {
      setError(e?.message || 'Something went wrong.');
    } finally {
      setLoading(false);
    }
  };

  const handleSend = async (customPrompt?: string, isPastorMode = false) => {
    const trimmed = (customPrompt !== undefined ? customPrompt : input).trim();
    if (!trimmed || loading) return;
    if (customPrompt === undefined) setInput('');

    const asPastor = isPastorMode || trimmed.toLowerCase().includes('pastor');
    const context: string[] = [];
    if (campaignSubject) context.push(`Campaign subject: "${campaignSubject}".`);
    if (asPastor) {
      context.push(`Write as a personal, inspiring letter from the pastor to the congregation. Weave the following email content together naturally rather than listing it.`);
    }
    if (blocksSummary && (asPastor || !selectedBlockText)) {
      context.push(`Email content already in this campaign:\n${blocksSummary}`);
    }
    const topic = [trimmed, ...context].join('\n');

    // Follow-up turns refine the previous draft; a selected block is rewritten in place.
    const base = selectedBlockText || (lastHtml ? stripHtml(lastHtml) : undefined);
    await runWriter(trimmed, base ? { topic, existingText: base } : { topic });
  };

  const handleSimplify = async (html: string) => {
    if (loading) return;
    await runWriter(`Simplify to grade ${targetGrade}`, {
      existingText: stripHtml(html),
      simplify: true,
    });
  };

  const handleDraftPastorEmail = () => {
    const promptText = nonEmptyBlockCount > 0
      ? `Write a warm, inspiring email from the pastor to the congregation based on all the content blocks in this email.`
      : `Write a warm and encouraging email from the pastor to the congregation.`;
    handleSend(promptText, true);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleCopy = () => {
    if (!lastHtml) return;
    navigator.clipboard.writeText(stripHtml(lastHtml));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleClear = () => {
    setMessages([]);
    setLastHtml(null);
    setError(null);
  };

  // Suggestion chips shown when the conversation is empty
  const suggestions = selectedBlock
    ? [
        'Make this shorter',
        'Make this more compelling',
        'Add a clear call to action',
        'Rewrite in a more formal tone',
      ]
    : nonEmptyBlockCount > 0
    ? [
        'Suggest a Pastor\'s letter summarizing all blocks',
        'Write a welcome message for new visitors',
        'Announce our upcoming service series',
        'Write a giving appeal for the general fund',
      ]
    : [
        'Write a welcome message for new visitors',
        'Announce our upcoming service series',
        'Write a giving appeal for the general fund',
        'Draft an invitation to our small groups',
      ];

  return (
    <div
      className={`flex flex-col h-full bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-700 transition-all duration-300 ease-in-out overflow-hidden ${
        isOpen ? 'w-80 shrink-0' : 'w-0'
      }`}
    >
      {isOpen && (
        <>
          {/* ── Panel Header ── */}
          <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100 dark:border-slate-700 bg-gradient-to-r from-indigo-600 to-violet-600 shrink-0">
            <div className="flex items-center gap-2">
              <Sparkles size={16} className="text-white/90" />
              <span className="text-sm font-bold text-white">AI Writing Assistant</span>
            </div>
            <div className="flex items-center gap-1">
              {churchId && (
                <button
                  onClick={() => setVoiceOpen(true)}
                  title="Set your church's writing voice"
                  className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white/15 text-white hover:bg-white/25 transition"
                >
                  Voice
                </button>
              )}
              {voiceOpen && churchId && (
                <ChurchVoiceEditor
                  churchId={churchId}
                  onClose={() => setVoiceOpen(false)}
                  onSaved={v => setTargetGrade(v.targetGrade || 8)}
                />
              )}
              {messages.length > 0 && (
                <button
                  onClick={handleClear}
                  title="Clear conversation"
                  className="p-1 rounded text-white/70 hover:text-white hover:bg-white/10 transition"
                >
                  <RotateCcw size={13} />
                </button>
              )}
              <button
                onClick={onClose}
                title="Close AI panel"
                className="p-1 rounded text-white/70 hover:text-white hover:bg-white/10 transition"
              >
                <X size={15} />
              </button>
            </div>
          </div>

          {/* ── Sub-navigation: Write vs Suggest Content ── */}
          <div className="flex border-b border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 shrink-0">
            <button
              onClick={() => setActiveTab('chat')}
              className={`flex-1 py-2 text-xs font-bold text-center border-b-2 transition ${
                activeTab === 'chat'
                  ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400 bg-white dark:bg-slate-900'
                  : 'border-transparent text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'
              }`}
            >
              Write & Refine
            </button>
            <button
              onClick={() => {
                setActiveTab('suggest');
                if (recommendations.length === 0 && !loadingRecs) loadRecommendations();
              }}
              className={`flex-1 py-2 text-xs font-bold text-center border-b-2 transition flex items-center justify-center gap-1.5 ${
                activeTab === 'suggest'
                  ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400 bg-white dark:bg-slate-900'
                  : 'border-transparent text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'
              }`}
            >
              <Sparkles size={12} className="text-indigo-500" />
              Suggest Content
              {recommendations.length > 0 && (
                <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-indigo-100 dark:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 font-bold">
                  {recommendations.length}
                </span>
              )}
            </button>
          </div>

          {activeTab === 'chat' && (
            <>

          {/* ── Context badge (selected block) ── */}
          {selectedBlock && (
            <div className="px-3 py-1.5 bg-indigo-50 dark:bg-indigo-900/20 border-b border-indigo-100 dark:border-indigo-800 shrink-0">
              <p className="text-[10px] font-semibold text-indigo-600 dark:text-indigo-400 uppercase tracking-wide mb-0.5">Editing selected block</p>
              <p className="text-[11px] text-slate-600 dark:text-slate-400 truncate">
                {selectedBlockText?.slice(0, 60) || '(empty block)'}…
              </p>
            </div>
          )}

          {/* ── Tone selector ── */}
          <div className="px-3 pt-3 pb-1 shrink-0">
            <p className="text-[11px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wide mb-1.5">Tone</p>
            <div className="flex flex-wrap gap-1">
              {AI_TONES.map(t => (
                <button
                  key={t}
                  onClick={() => setTone(t)}
                  className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border transition ${
                    tone === t
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : 'bg-white dark:bg-slate-800 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-600 hover:border-indigo-300'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>

          {/* ── Length / Goal / Reading level ── */}
          <div className="px-3 pb-2 shrink-0 space-y-2">
            <div>
              <p className="text-[11px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wide mb-1">Length</p>
              <div className="flex gap-1">
                {AI_LENGTHS.map(l => (
                  <button
                    key={l}
                    onClick={() => setLength(l)}
                    className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border capitalize transition ${
                      length === l
                        ? 'bg-indigo-600 text-white border-indigo-600'
                        : 'bg-white dark:bg-slate-800 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-600 hover:border-indigo-300'
                    }`}
                  >
                    {l}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <p className="text-[11px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wide mb-1">Goal</p>
              <div className="flex flex-wrap gap-1">
                {AI_GOALS.map(g => (
                  <button
                    key={g}
                    onClick={() => setGoal(g)}
                    className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border capitalize transition ${
                      goal === g
                        ? 'bg-indigo-600 text-white border-indigo-600'
                        : 'bg-white dark:bg-slate-800 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-600 hover:border-indigo-300'
                    }`}
                  >
                    {g}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <label htmlFor="ai-target-grade" className="text-[11px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wide">Reading grade</label>
              <input
                id="ai-target-grade"
                type="range" min={5} max={12} value={targetGrade}
                onChange={e => setTargetGrade(Number(e.target.value))}
                className="flex-1 accent-indigo-600"
              />
              <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 w-4 text-right">{targetGrade}</span>
            </div>
          </div>

          {/* ── Message area ── */}
          <div ref={scrollRef} className="flex-1 overflow-y-auto px-3 py-2 space-y-3">
            {messages.length === 0 && !loading && (
              <>
                {/* ── Pastor's Email from All Blocks Action Card ── */}
                {nonEmptyBlockCount > 0 && (
                  <div className="p-3 bg-gradient-to-br from-indigo-50 via-violet-50 to-purple-50 dark:from-indigo-950/40 dark:via-violet-950/40 dark:to-purple-950/40 rounded-2xl border border-indigo-200/80 dark:border-indigo-800/60 shadow-xs mb-2">
                    <div className="flex items-center gap-1.5 mb-1">
                      <Sparkles size={13} className="text-indigo-600 dark:text-indigo-400" />
                      <span className="text-xs font-bold text-indigo-900 dark:text-indigo-200">Email from the Pastor</span>
                      <span className="ml-auto text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-indigo-100 dark:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300">
                        {nonEmptyBlockCount} block{nonEmptyBlockCount === 1 ? '' : 's'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed mb-2.5">
                      Analyzes all events, service plans, giving campaigns, and announcements in this email to craft a cohesive pastoral letter.
                    </p>
                    <button
                      onClick={handleDraftPastorEmail}
                      disabled={loading}
                      className="w-full flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-700 hover:to-violet-700 text-white text-xs font-bold shadow-sm hover:shadow transition group"
                    >
                      <Sparkles size={12} className="group-hover:animate-pulse" />
                      Suggest Pastor's Email
                    </button>
                  </div>
                )}

                <div className="flex flex-col items-center justify-center py-4 text-center">
                  <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-indigo-100 to-violet-100 dark:from-indigo-900/40 dark:to-violet-900/40 flex items-center justify-center mb-2">
                    <Sparkles size={20} className="text-indigo-500" />
                  </div>
                  <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">What would you like to write?</p>
                  <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-0.5">Describe your content or pick an idea below.</p>
                </div>
                <div className="space-y-1.5">
                  {suggestions.map(s => (
                    <button
                      key={s}
                      onClick={() => {
                        if (s.startsWith('Suggest a Pastor')) {
                          handleDraftPastorEmail();
                        } else {
                          setInput(s);
                          inputRef.current?.focus();
                        }
                      }}
                      className="w-full text-left text-xs px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:border-indigo-300 dark:hover:border-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 hover:text-indigo-700 dark:hover:text-indigo-300 transition"
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </>
            )}

            {messages.map((msg, idx) => (
              <div key={idx} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                {msg.role === 'user' ? (
                  <div className="max-w-[85%] bg-indigo-600 text-white rounded-2xl rounded-tr-sm px-3 py-2 text-xs leading-relaxed">
                    {msg.text}
                  </div>
                ) : (
                  <div className="max-w-[95%] space-y-2">
                    <div className="bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl rounded-tl-sm px-3 py-2.5">
                      <div
                        className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed prose prose-xs max-w-none"
                        dangerouslySetInnerHTML={{ __html: sanitizeHtml(msg.html || msg.text) }}
                      />
                    </div>
                    {/* Action row for latest model message */}
                    {idx === messages.length - 1 && msg.html && (
                      <div className="flex flex-wrap items-center gap-1.5 px-1 pt-0.5">
                        {onInsertAtTop && (
                          <button
                            onClick={() => onInsertAtTop(msg.html!)}
                            title="Insert as intro block at the top of the email"
                            className="flex items-center gap-1 text-[10px] font-bold px-2.5 py-1 bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-700 hover:to-indigo-700 text-white rounded-lg transition shadow-xs"
                          >
                            <ArrowUpToLine size={10} />
                            Insert at Top
                          </button>
                        )}
                        <button
                          onClick={() => onInsert(msg.html!, !!selectedBlock)}
                          className="flex items-center gap-1 text-[10px] font-bold px-2.5 py-1 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg transition"
                        >
                          <Plus size={10} />
                          {selectedBlock ? 'Replace block' : 'Insert block'}
                        </button>
                        <button
                          onClick={handleCopy}
                          className="flex items-center gap-1 text-[10px] font-semibold px-2 py-1 border border-slate-200 dark:border-slate-600 text-slate-500 dark:text-slate-400 hover:border-indigo-300 hover:text-indigo-600 rounded-lg transition bg-white dark:bg-slate-800"
                        >
                          {copied ? <><Check size={10} /> Copied</> : <><Copy size={10} /> Copy</>}
                        </button>
                      </div>
                    )}
                    {/* Subject variants + quality checks for latest message */}
                    {idx === messages.length - 1 && msg.report && (
                      <div className="space-y-1.5 px-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                            msg.report.grade <= targetGrade + 1
                              ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300'
                              : 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300'
                          }`}>
                            Grade {msg.report.grade} · target {targetGrade}
                          </span>
                          <span className="text-[10px] text-slate-400">{msg.report.wordCount} words</span>
                          {msg.report.grade > targetGrade + 1 && msg.html && (
                            <button
                              onClick={() => handleSimplify(msg.html!)}
                              disabled={loading}
                              className="text-[10px] font-bold px-2 py-0.5 rounded-full border border-indigo-300 text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 transition"
                            >
                              Simplify
                            </button>
                          )}
                        </div>
                        {msg.subjects && msg.subjects.length > 0 && (
                          <div className="space-y-1">
                            <div className="flex items-center justify-between">
                              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wide">Subject ideas</p>
                              {onAbVariantsSelect && msg.subjects.length >= 2 && (
                                <button
                                  type="button"
                                  onClick={() => onAbVariantsSelect(msg.subjects!.slice(0, 2).map(s => ({ text: s.text, style: s.style })))}
                                  className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1"
                                  title="Populate Variant A and Variant B in Campaign settings"
                                >
                                  Use top 2 as A/B Test →
                                </button>
                              )}
                            </div>
                            {msg.subjects.map(s => (
                              <button
                                key={s.id}
                                onClick={() => onPickSubject?.(s.text)}
                                disabled={!onPickSubject}
                                title={onPickSubject ? 'Use as subject' : 'Subject can be set in the campaign settings'}
                                className="w-full text-left text-[11px] px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:border-indigo-300 transition"
                              >
                                <span className="block">{s.text}</span>
                                <span className="text-[9px] uppercase tracking-wide text-slate-400">{s.style}</span>
                              </button>
                            ))}
                            {msg.previewText && (
                              onPickPreviewText ? (
                                <button
                                  type="button"
                                  onClick={() => onPickPreviewText(msg.previewText!)}
                                  title="Use as email preview text (preheader)"
                                  className="w-full text-left text-[10px] px-2 py-1 rounded-lg border border-dashed border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:border-indigo-400 hover:text-indigo-600 dark:hover:text-indigo-300 transition"
                                >
                                  Preview: {msg.previewText} <span className="font-semibold text-indigo-500">· Use</span>
                                </button>
                              ) : (
                                <p className="text-[10px] text-slate-400">Preview: {msg.previewText}</p>
                              )
                            )}
                          </div>
                        )}
                        {msg.warnings && msg.warnings.length > 0 && (
                          <ul className="text-[10px] text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-lg px-2 py-1.5 list-disc list-inside space-y-0.5">
                            {msg.warnings.map((w, i) => <li key={i}>{w}</li>)}
                          </ul>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}

            {loading && (
              <div className="flex justify-start">
                <div className="bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl rounded-tl-sm px-4 py-3 flex items-center gap-2">
                  <span className="flex gap-0.5">
                    {[0,1,2].map(i => (
                      <span
                        key={i}
                        className="w-1.5 h-1.5 rounded-full bg-indigo-400 animate-bounce"
                        style={{ animationDelay: `${i * 150}ms` }}
                      />
                    ))}
                  </span>
                  <span className="text-[11px] text-slate-400">Writing…</span>
                </div>
              </div>
            )}

            {error && (
              <div className="text-[11px] text-red-500 bg-red-50 dark:bg-red-900/20 rounded-xl px-3 py-2 border border-red-200 dark:border-red-800">
                {error}
              </div>
            )}
          </div>

          {/* ── Input row ── */}
          <div className="px-3 pb-3 pt-2 border-t border-slate-100 dark:border-slate-700 shrink-0">
            <div className="flex items-end gap-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-600 rounded-2xl px-3 py-2 focus-within:border-indigo-400 focus-within:ring-1 focus-within:ring-indigo-400 transition">
              <textarea
                ref={inputRef}
                rows={2}
                value={input}
                onChange={e => setInput(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Describe what to write…"
                title="AI prompt input"
                className="flex-1 bg-transparent text-xs text-slate-900 dark:text-white placeholder-slate-400 resize-none outline-none leading-relaxed"
                disabled={loading}
              />
              <button
                onClick={() => handleSend()}
                disabled={!input.trim() || loading}
                title="Send"
                className="p-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 dark:disabled:bg-slate-600 text-white transition shrink-0 self-end"
              >
                <Send size={13} />
              </button>
            </div>
            <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-1 text-center">Enter to send · Shift+Enter for new line</p>
          </div>
            </>
          )}

          {/* ── Tab: Suggest Content ── */}
          {activeTab === 'suggest' && (
            <div className="flex flex-col flex-1 overflow-hidden">
              {/* Header with window selector, reload, and filter pills */}
              <div className="p-3 border-b border-slate-100 dark:border-slate-800 space-y-2 shrink-0 bg-slate-50/50 dark:bg-slate-800/30">
                <div className="flex items-center justify-between">
                  <p className="text-[11px] font-bold text-slate-700 dark:text-slate-300">Upcoming Opportunities</p>
                  <div className="flex items-center gap-1.5">
                    <select
                      value={daysAhead}
                      onChange={e => {
                        const d = Number(e.target.value);
                        setDaysAhead(d);
                        loadRecommendations(d);
                      }}
                      className="text-[10px] bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-1.5 py-0.5 text-slate-600 dark:text-slate-300 outline-none"
                    >
                      <option value={7}>Next 7 days</option>
                      <option value={14}>Next 14 days</option>
                      <option value={30}>Next 30 days</option>
                    </select>
                    <button
                      onClick={() => loadRecommendations()}
                      disabled={loadingRecs}
                      title="Refresh recommendations"
                      className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition"
                    >
                      <RotateCcw size={12} className={loadingRecs ? 'animate-spin' : ''} />
                    </button>
                  </div>
                </div>

                {/* Filter pills */}
                <div className="flex flex-wrap gap-1">
                  {(['all', 'registration', 'calendar', 'group', 'announcement'] as const).map(f => (
                    <button
                      key={f}
                      onClick={() => setRecFilter(f)}
                      className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border capitalize transition ${
                        recFilter === f
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-white dark:bg-slate-800 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700 hover:border-indigo-300'
                      }`}
                    >
                      {f === 'all' ? 'All' : f === 'registration' ? 'Registrations' : f === 'calendar' ? 'Calendar' : f === 'group' ? 'Groups' : 'Announcements'}
                    </button>
                  ))}
                </div>
              </div>

              {/* Scrollable list of recommendations */}
              <div className="flex-1 overflow-y-auto p-3 space-y-2">
                {loadingRecs && (
                  <div className="py-12 flex flex-col items-center justify-center text-center">
                    <Loader2 size={20} className="animate-spin text-indigo-500 mb-2" />
                    <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">Scanning events and groups…</p>
                    <p className="text-[10px] text-slate-400">Finding upcoming deadlines & open spots</p>
                  </div>
                )}

                {recError && !loadingRecs && (
                  <div className="p-3 bg-red-50 dark:bg-red-900/20 text-red-600 dark:text-red-300 text-xs rounded-xl border border-red-200 dark:border-red-800">
                    {recError}
                  </div>
                )}

                {!loadingRecs && !recError && recommendations.length === 0 && (
                  <div className="py-12 text-center text-slate-400 text-xs">
                    No upcoming events or open groups found for this window.
                  </div>
                )}

                {!loadingRecs && recommendations
                  .filter(r => recFilter === 'all' || r.type === recFilter)
                  .map(r => {
                    const isSelected = selectedRecIds.has(r.id);
                    const typeColor =
                      r.type === 'registration' ? 'bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300' :
                      r.type === 'calendar' ? 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300' :
                      r.type === 'group' ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300' :
                      r.type === 'service' ? 'bg-violet-100 text-violet-700 dark:bg-violet-900/40 dark:text-violet-300' :
                      'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300';

                    return (
                      <div
                        key={r.id}
                        onClick={() => toggleRec(r.id)}
                        className={`p-2.5 rounded-xl border transition cursor-pointer text-left ${
                          isSelected
                            ? 'bg-indigo-50/70 dark:bg-indigo-950/30 border-indigo-300 dark:border-indigo-700'
                            : 'bg-white dark:bg-slate-800/80 border-slate-200 dark:border-slate-700 hover:border-slate-300'
                        }`}
                      >
                        <div className="flex items-start gap-2">
                          <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); toggleRec(r.id); }}
                            className="mt-0.5 text-indigo-600 dark:text-indigo-400 shrink-0"
                          >
                            {isSelected ? <CheckSquare size={14} /> : <Square size={14} className="text-slate-300 dark:text-slate-600" />}
                          </button>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap mb-1">
                              <span className={`text-[9px] font-bold px-1.5 py-0.2 rounded-md uppercase tracking-wider ${typeColor}`}>
                                {r.type}
                              </span>
                              <span className="text-[10px] font-semibold text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-900/30 px-1.5 py-0.2 rounded-md">
                                {r.urgencyReason}
                              </span>
                            </div>
                            <p className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">{r.label}</p>
                            {r.date && (
                              <p className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1 mt-0.5">
                                <Calendar size={11} className="shrink-0 text-slate-400" />
                                {r.date}
                              </p>
                            )}
                            {r.description && (
                              <p className="text-[10px] text-slate-400 dark:text-slate-500 line-clamp-2 mt-1 leading-snug">
                                {r.description}
                              </p>
                            )}
                            {r.url && (
                              <a
                                href={r.url}
                                target="_blank"
                                rel="noreferrer"
                                onClick={e => e.stopPropagation()}
                                className="inline-flex items-center gap-0.5 text-[10px] text-indigo-600 dark:text-indigo-400 hover:underline mt-1"
                              >
                                Church Center link <ExternalLink size={9} />
                              </a>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
              </div>

              {/* Bottom action bar */}
              <div className="p-3 border-t border-slate-100 dark:border-slate-800 shrink-0 bg-white dark:bg-slate-900 space-y-2">
                <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                  <span>{selectedRecIds.size} selected</span>
                  <div className="space-x-2">
                    <button
                      type="button"
                      onClick={() => setSelectedRecIds(new Set(recommendations.map(r => r.id)))}
                      className="text-indigo-600 dark:text-indigo-400 hover:underline"
                    >
                      Select all
                    </button>
                    <span>·</span>
                    <button
                      type="button"
                      onClick={() => setSelectedRecIds(new Set())}
                      className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                    >
                      Clear
                    </button>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleDraftFromSelectedRecs}
                  disabled={selectedRecIds.size === 0 || loading}
                  className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-700 hover:to-violet-700 text-white text-xs font-bold shadow-sm transition disabled:opacity-50"
                >
                  <Sparkles size={13} />
                  Draft with Selected ({selectedRecIds.size})
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};

// ─── Main EmailBuilder ────────────────────────────────────────────────────────

export const EmailBuilder: React.FC<EmailBuilderProps> = ({
  blocks = [], setBlocks, onImportPco, onOpenPastoralCare, onOpenDataChart, onOpenSettings, churchId = '',
  campaignSubject, churchName, senderName, context = 'email', onSubjectSelect, onPreviewTextSelect, onAbVariantsSelect,
}) => {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [quickPickType, setQuickPickType] = useState<PcoPickType | null>(null);
  const [sidebarTab, setSidebarTab] = useState<'sections' | 'blocks'>('sections');
  const [aiPanelOpen, setAiPanelOpen] = useState(false);
  const [addingBlockAtIndex, setAddingBlockAtIndex] = useState<number | 'end' | 'empty' | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } })
  );

  const handleDragStart = (event: any) => setActiveId(event.active.id);
  const handleDragEnd = (event: any) => {
    setActiveId(null);
    const { active, over } = event;
    if (over && active.id !== over.id) {
      setBlocks(items => {
        const oldIndex = items.findIndex(i => i.id === active.id);
        const newIndex = items.findIndex(i => i.id === over.id);
        return arrayMove(items, oldIndex, newIndex);
      });
    }
  };

  const insertBlockHelper = (prev: EmailBlock[], newBlock: EmailBlock, insertAfterIndex?: number) => {
    if (insertAfterIndex !== undefined) {
      const arr = [...prev];
      arr.splice(insertAfterIndex + 1, 0, newBlock);
      return arr;
    }
    if (selectedId) {
      const idx = prev.findIndex(b => b.id === selectedId);
      if (idx !== -1) {
        const arr = [...prev];
        arr.splice(idx + 1, 0, newBlock);
        return arr;
      }
    }
    return [...prev, newBlock];
  };

  const addBlock = (def: typeof BLOCK_DEFS[number], insertAfterIndex?: number) => {
    const newBlock: EmailBlock = { id: `block_${Date.now()}_${Math.random().toString(36).slice(2,5)}`, type: def.type, content: def.default || {} };
    setBlocks(prev => insertBlockHelper(prev, newBlock, insertAfterIndex));
    setSelectedId(newBlock.id);
    return newBlock;
  };

  const addChurchSection = (def: ChurchSectionTemplateDef) => {
    const clonedContent = JSON.parse(JSON.stringify(def.defaultContent || {}));
    const newBlock: EmailBlock = {
      id: `sec_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      type: def.type,
      content: clonedContent,
    };
    setBlocks(prev => insertBlockHelper(prev, newBlock));
    setSelectedId(newBlock.id);
  };

  const deleteBlock = (id: string) => {
    setBlocks(prev => prev.filter(b => b.id !== id));
    if (selectedId === id) setSelectedId(null);
  };

  const duplicateBlock = (id: string) => {
    const block = blocks.find(b => b.id === id);
    if (!block) return;
    const clone: EmailBlock = { ...block, id: `block_${Date.now()}`, content: { ...block.content } };
    setBlocks(prev => {
      const idx = prev.findIndex(b => b.id === id);
      const arr = [...prev];
      arr.splice(idx + 1, 0, clone);
      return arr;
    });
    setSelectedId(clone.id);
  };

  const handleQuickPick = (type: PcoPickType, item: any) => {
    const newBlock: EmailBlock = {
      id: `block_${Date.now()}`,
      type,
      content: {
        name: item.name,
        headline: item.headline || item.name,
        description: item.description,
        date: item.date,
        startsAt: item.startsAt,
        time: item.time,
        location: item.location,
        imageUrl: item.imageUrl,
        meta: item.meta,
        url: item.url || item.churchCenterUrl,
        ...(type === 'pco_event' || type === 'pco_registration' ? {
          cardLayout: 'featured',
          showImage: true,
          showDirections: Boolean(item.location?.trim()),
          buttonStyle: 'solid',
        } : {}),
        churchCenterUrl: item.churchCenterUrl,
        givingButtonText: item.givingButtonText || 'Give Online',
        pledgeButtonText: item.pledgeButtonText || 'Pledge Now',
        goalCents: item.goalCents,
        totalReceivedCents: item.totalReceivedCents,
        totalPledgedCents: item.totalPledgedCents,
        pledgeCount: item.pledgeCount,
        donorsCount: item.donorsCount,
        pcoId: item.id,
        campaignId: item.campaignId || item.id,
        rawPlan: item.rawPlan
      }
    };
    setBlocks(prev => insertBlockHelper(prev, newBlock));
    setSelectedId(newBlock.id);
    setQuickPickType(null);
  };

  const activeBlock = blocks.find(b => b.id === activeId);
  const selectedBlock = blocks.find(b => b.id === selectedId) ?? null;
  const selectedIsTextBlock = selectedBlock && ['text', 'header'].includes(selectedBlock.type);

  // Handle AI insert: replace selected text block OR append a new one
  const handleAiInsert = (html: string, replaceSelected: boolean) => {
    if (replaceSelected && selectedId && selectedIsTextBlock) {
      setBlocks(prev => prev.map(b =>
        b.id === selectedId ? { ...b, content: { ...b.content, text: html, html } } : b
      ));
    } else {
      const newBlock: EmailBlock = {
        id: `block_${Date.now()}`,
        type: 'text',
        content: { text: html, html },
      };
      setBlocks(prev => [...prev, newBlock]);
      setSelectedId(newBlock.id);
    }
  };

  // Handle AI insert at top: prepend as the very first block
  const handleAiInsertAtTop = (html: string) => {
    const newBlock: EmailBlock = {
      id: `block_${Date.now()}`,
      type: 'text',
      content: { text: html, html },
    };
    setBlocks(prev => [newBlock, ...prev]);
    setSelectedId(newBlock.id);
  };

  return (
    <div className="flex h-full min-h-[600px]">

      {/* ── Left Sidebar ── */}
      <div className="w-72 shrink-0 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-700 overflow-y-auto flex flex-col">

        {/* Sections / Blocks switcher */}
        <div className="p-4">
          <div className="flex rounded-xl bg-slate-100 dark:bg-slate-800 p-0.5 mb-3">
            <button
              type="button"
              onClick={() => setSidebarTab('sections')}
              className={`flex-1 py-1.5 text-xs font-bold rounded-lg transition ${
                sidebarTab === 'sections'
                  ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-xs'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-700'
              }`}
            >
              Church Sections
            </button>
            <button
              type="button"
              onClick={() => setSidebarTab('blocks')}
              className={`flex-1 py-1.5 text-xs font-bold rounded-lg transition ${
                sidebarTab === 'blocks'
                  ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-xs'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-700'
              }`}
            >
              Basic Blocks
            </button>
          </div>

          {sidebarTab === 'sections' ? (
            <ChurchSectionPalette onInsertSection={addChurchSection} />
          ) : (
            <div className="grid grid-cols-3 gap-2">
              {BLOCK_DEFS.map(def => (
                <button
                  key={def.type}
                  onClick={() => addBlock(def)}
                  className="flex flex-col items-center gap-1.5 p-3 rounded-xl bg-slate-50 dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-900/30 hover:text-indigo-700 dark:hover:text-indigo-300 text-slate-600 dark:text-slate-400 transition group border border-transparent hover:border-indigo-200 dark:hover:border-indigo-700"
                >
                  <span className="group-hover:scale-110 transition">{def.icon}</span>
                  <span className="text-[11px] font-medium">{def.label}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Layouts section */}
        <div className="px-4 pb-3 border-t border-slate-100 dark:border-slate-800 pt-3">
          <div className="flex items-center gap-1.5 mb-2">
            <LayoutGrid size={13} className="text-slate-400" />
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">Layouts</span>
          </div>
          <div className="grid grid-cols-5 gap-1.5">
            {([
              { layout: '1'   as const, cols: 1, svg: '█' },
              { layout: '2'   as const, cols: 2, svg: '▌▐' },
              { layout: '3'   as const, cols: 3, svg: '▍▍▍' },
              { layout: '2:1' as const, cols: 2, svg: '▌▍' },
              { layout: '1:2' as const, cols: 2, svg: '▍▌' },
            ]).map(({ layout, cols }) => (
              <button
                key={layout}
                title={`${layout} column layout`}
                onClick={() => {
                  const cells = Array.from({ length: cols }, (_, i) => ({
                    id: `cell_${Date.now()}_${i}`, blocks: []
                  }));
                  const newBlock: EmailBlock = {
                    id: `block_${Date.now()}_${Math.random().toString(36).slice(2,5)}`, type: 'columns',
                    content: { layout, cells }
                  };
                  setBlocks(prev => insertBlockHelper(prev, newBlock));
                  setSelectedId(newBlock.id);
                }}
                className="flex flex-col items-center gap-1 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-900/30 hover:text-indigo-700 dark:hover:text-indigo-300 text-slate-500 dark:text-slate-400 border border-transparent hover:border-indigo-200 dark:hover:border-indigo-700 transition"
              >
                {/* Visual column diagram */}
                <div className={`flex gap-0.5 w-full px-2 ${layout === '2:1' ? '' : layout === '1:2' ? '' : ''}`}>
                  {layout === '1'   && <div className="flex-1 h-5 bg-current rounded opacity-30" />}
                  {layout === '2'   && <><div className="flex-1 h-5 bg-current rounded opacity-30" /><div className="flex-1 h-5 bg-current rounded opacity-30" /></>}
                  {layout === '3'   && <><div className="flex-1 h-5 bg-current rounded opacity-30" /><div className="flex-1 h-5 bg-current rounded opacity-30" /><div className="flex-1 h-5 bg-current rounded opacity-30" /></>}
                  {layout === '2:1' && <><div className="grow-[2] h-5 bg-current rounded opacity-30" /><div className="grow-[1] h-5 bg-current rounded opacity-30" /></>}
                  {layout === '1:2' && <><div className="grow-[1] h-5 bg-current rounded opacity-30" /><div className="grow-[2] h-5 bg-current rounded opacity-30" /></>}
                </div>
                <span className="text-[10px] font-mono">{layout}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Planning Center section */}
        <div className="px-4 pb-3">
          <div className="flex items-center gap-1.5 mb-2">
            <img src="https://planningcenter.com/favicon.ico" alt="PCO" className="w-3.5 h-3.5" />
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">Planning Center</span>
          </div>
          <div className="space-y-1.5">
            {(['pco_registration', 'pco_group', 'pco_event', 'pco_service_plan', 'pco_form', 'pco_pledge_campaign'] as PcoPickType[]).map(type => {
              const cfg = PCO_PICK_CONFIG[type];
              const isOpen = quickPickType === type;
              return (
                <div key={type}>
                  <button
                    onClick={() => setQuickPickType(isOpen ? null : type)}
                    className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-medium transition border ${
                      isOpen
                        ? 'bg-indigo-600 text-white border-indigo-600'
                        : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-indigo-300 dark:hover:border-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-900/20'
                    }`}
                  >
                    <span className="flex items-center gap-2">{cfg.icon} {cfg.label}</span>
                    {isOpen ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                  </button>
                  {isOpen && churchId && (
                    <PcoQuickPicker
                      type={type}
                      churchId={churchId}
                      onPick={handleQuickPick}
                      onClose={() => setQuickPickType(null)}
                    />
                  )}
                  {isOpen && !churchId && (
                    <div className="mt-1 px-3 py-2 text-xs text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-900/20 rounded-xl">
                      PCO not connected. Check Settings.
                    </div>
                  )}
                </div>
              );
            })}
            <button
              onClick={onImportPco}
              className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs text-slate-500 dark:text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-slate-50 dark:hover:bg-slate-800 transition"
            >
              <Plus size={11} /> Import multiple items…
            </button>
          </div>
        </div>

        {/* Collapsible sections */}
        <SidebarSection title="Styles" icon={<Palette size={14} />}>
          <button onClick={onOpenSettings} className="w-full text-left text-xs text-indigo-600 dark:text-indigo-400 hover:underline">
            Open Template Settings →
          </button>
        </SidebarSection>

        <SidebarSection title="Pastoral Care" icon={<AtSign size={14} />}>
          <div className="space-y-1.5">
            <button onClick={onOpenPastoralCare} className="w-full text-left px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 text-xs text-slate-700 dark:text-slate-300 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 transition">
              Insert Pastoral Care Chart
            </button>
            <button onClick={onOpenDataChart} className="w-full text-left px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 text-xs text-slate-700 dark:text-slate-300 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 transition">
              Insert Data Chart
            </button>
          </div>
        </SidebarSection>

        {/* Bulletin-only: Embed Content section */}
        {context === 'bulletin' && (
          <SidebarSection title="Embed Content" icon={<FileText size={14} />}>
            <div className="space-y-1.5">
              {([
                { type: 'embedded_note'  as BlockType, label: 'Church Note', icon: <FileText size={13} />, color: 'indigo' },
                { type: 'embedded_poll'  as BlockType, label: 'Poll',        icon: <List size={13} />,     color: 'violet' },
                { type: 'embedded_form'  as BlockType, label: 'Form',        icon: <ClipboardList size={13} />, color: 'emerald' },
                { type: 'pco_giving_form' as BlockType, label: 'Giving Form', icon: <Heart size={13} />, color: 'rose' },
              ]).map(({ type, label, icon }) => (
                <button
                  key={type}
                  onClick={() => {
                    const def = BLOCK_DEFS.find(b => b.type === type);
                    if (def) addBlock(def);
                  }}
                  className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:border-indigo-300 dark:hover:border-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 transition"
                >
                  {icon} {label}
                </button>
              ))}
            </div>
          </SidebarSection>
        )}
      </div>

      {/* ── Canvas ── */}
      <div className="flex-1 overflow-y-auto bg-slate-100 dark:bg-slate-950 p-8 relative">
        {/* Floating AI button */}
        {!aiPanelOpen && (
          <button
            onClick={() => setAiPanelOpen(true)}
            title="Open AI Writing Assistant"
            className="fixed right-4 bottom-8 z-40 flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-700 hover:to-violet-700 text-white text-sm font-bold shadow-lg hover:shadow-indigo-500/30 transition-all group"
          >
            <Sparkles size={16} className="group-hover:animate-pulse" />
            <span className="hidden sm:inline">AI Writer</span>
          </button>
        )}
        <div className="max-w-2xl mx-auto">

          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragStart={handleDragStart}
            onDragEnd={handleDragEnd}
          >
            <SortableContext items={blocks.map(b => b.id)} strategy={verticalListSortingStrategy}>
              {blocks.length === 0 ? (
                addingBlockAtIndex === 'empty' ? (
                  <div className="flex flex-col items-center justify-center h-64 border-2 border-slate-200 dark:border-slate-700 rounded-2xl p-6">
                    <p className="text-sm font-medium text-slate-500 mb-4">Choose a block to start</p>
                    <div className="flex flex-wrap justify-center gap-2 max-w-md">
                      {BLOCK_DEFS.map(def => (
                        <button
                          key={def.type}
                          onClick={() => { addBlock(def); setAddingBlockAtIndex(null); }}
                          className="flex flex-col items-center gap-1.5 p-3 w-16 rounded-xl bg-slate-50 dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-900/30 hover:text-indigo-700 dark:hover:text-indigo-300 text-slate-600 dark:text-slate-400 transition"
                        >
                          {def.icon}
                          <span className="text-[10px] font-medium">{def.label}</span>
                        </button>
                      ))}
                    </div>
                    <button onClick={() => setAddingBlockAtIndex(null)} className="mt-4 text-xs text-slate-400 hover:text-slate-600 dark:hover:text-slate-300">Cancel</button>
                  </div>
                ) : (
                  <div
                    className="flex flex-col items-center justify-center h-64 border-2 border-dashed border-slate-300 dark:border-slate-600 rounded-2xl text-slate-400 dark:text-slate-500 cursor-pointer hover:border-indigo-400 dark:hover:border-indigo-600 hover:text-indigo-500 transition"
                    onClick={() => setAddingBlockAtIndex('empty')}
                  >
                    <Plus size={28} className="mb-2" />
                    <p className="text-sm font-medium">Click a block in the sidebar to get started</p>
                    <p className="text-xs mt-1">or click here to add a block</p>
                  </div>
                )
              ) : (
                <div className="space-y-1 pl-8">
                  {blocks.map((block, idx) => (
                    <React.Fragment key={block.id}>
                      <SortableCanvasBlock
                        block={block}
                        isSelected={selectedId === block.id}
                        onSelect={() => setSelectedId(selectedId === block.id ? null : block.id)}
                        onDelete={() => deleteBlock(block.id)}
                        onDuplicate={() => duplicateBlock(block.id)}
                        onUpdate={content => setBlocks(prev => prev.map(b => b.id === block.id ? { ...b, content } : b))}
                        churchId={churchId}
                      />
                      {/* "+ Add block" between rows — visible on hover or when adding */}
                      <div className={`flex items-center gap-2 transition min-h-[16px] py-1 ${addingBlockAtIndex === idx ? 'opacity-100' : 'opacity-0 hover:opacity-100 group/add'}`}>
                        <div className="flex-1 h-px bg-slate-200 dark:bg-slate-700 group-hover/add:bg-indigo-300" />
                        {addingBlockAtIndex === idx ? (
                          <div className="flex flex-wrap gap-1 justify-center bg-white dark:bg-slate-900 p-1 rounded-lg border border-indigo-200 dark:border-indigo-700 shadow-sm z-10">
                            {BLOCK_DEFS.map(def => (
                              <button
                                key={def.type}
                                onClick={() => { addBlock(def, idx); setAddingBlockAtIndex(null); }}
                                className="flex items-center gap-1 px-2 py-1 rounded text-[10px] font-medium bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-indigo-50 dark:hover:bg-indigo-900/30 hover:text-indigo-600 transition"
                                title={`Add ${def.label}`}
                              >
                                {def.icon}
                              </button>
                            ))}
                            <button onClick={() => setAddingBlockAtIndex(null)} className="px-2 py-1 rounded text-[10px] text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition">Cancel</button>
                          </div>
                        ) : (
                          <button
                            onClick={() => setAddingBlockAtIndex(idx)}
                            className="flex items-center gap-1 px-2 py-0.5 text-[10px] text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 rounded-full border border-slate-200 dark:border-slate-700 hover:border-indigo-300 transition"
                          >
                            <Plus size={9} /> Add block
                          </button>
                        )}
                        <div className="flex-1 h-px bg-slate-200 dark:bg-slate-700" />
                      </div>
                    </React.Fragment>
                  ))}
                </div>
              )}
            </SortableContext>

            <DragOverlay>
              {activeBlock && (
                <div className="p-4 bg-white dark:bg-slate-800 rounded-xl border-2 border-indigo-400 shadow-xl opacity-90 max-w-xl">
                  <BlockThumbnail block={activeBlock} />
                </div>
              )}
            </DragOverlay>
          </DndContext>

          {/* Bottom add button (always visible when there are blocks) */}
          {blocks.length > 0 && (
            <div className="pl-8 mt-2 pb-8">
              {addingBlockAtIndex === 'end' ? (
                <div className="flex flex-wrap gap-2 justify-center p-3 bg-white dark:bg-slate-900 rounded-xl border border-indigo-200 dark:border-indigo-700 shadow-sm">
                  {BLOCK_DEFS.map(def => (
                    <button
                      key={def.type}
                      onClick={() => { addBlock(def); setAddingBlockAtIndex(null); }}
                      className="flex flex-col items-center gap-1.5 p-2 rounded-lg bg-slate-50 dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-900/30 hover:text-indigo-700 dark:hover:text-indigo-300 text-slate-600 dark:text-slate-400 transition"
                    >
                      {def.icon} <span className="text-[10px] font-medium">{def.label}</span>
                    </button>
                  ))}
                  <button onClick={() => setAddingBlockAtIndex(null)} className="flex items-center justify-center p-2 rounded-lg text-xs text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition">Cancel</button>
                </div>
              ) : (
                <button
                  onClick={() => setAddingBlockAtIndex('end')}
                  className="w-full flex items-center justify-center gap-2 py-2.5 text-sm text-slate-400 dark:text-slate-500 hover:text-indigo-600 dark:hover:text-indigo-400 border-2 border-dashed border-slate-200 dark:border-slate-700 hover:border-indigo-300 dark:hover:border-indigo-600 rounded-xl transition"
                >
                  <Plus size={14} /> Add block
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* ── AI Panel ── */}
      <EmailAIPanel
        isOpen={aiPanelOpen}
        onClose={() => setAiPanelOpen(false)}
        selectedBlock={selectedIsTextBlock ? selectedBlock : null}
        campaignSubject={campaignSubject}
        churchId={churchId}
        churchName={churchName}
        senderName={senderName}
        channel={context}
        allBlocks={blocks}
        onInsert={handleAiInsert}
        onInsertAtTop={handleAiInsertAtTop}
        onPickSubject={onSubjectSelect}
        onPickPreviewText={onPreviewTextSelect}
        onAbVariantsSelect={onAbVariantsSelect}
      />
    </div>
  );
};
