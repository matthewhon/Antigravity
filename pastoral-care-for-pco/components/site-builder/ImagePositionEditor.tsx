/**
 * Interactive drag-to-reposition & zoom photo framing tools for Barnabas Website Studio:
 * - `ImagePositionEditor`: Compact Inspector framing preview with pointer drag, zoom slider & quick presets.
 * - `CanvasPhotoDragOverlay`: Direct on-canvas drag-to-pan overlay right inside Hero, Story, Ministry & Staff frames.
 */
import React, { useRef, useState } from 'react';
import { Move, RotateCcw, ZoomIn, Check } from 'lucide-react';
import {
  getImageFocusCssStyle,
  isCustomImageFocus,
  normalizeImageFocus,
} from '../../shared/siteToolHelpers';
import type { SiteImageFocus } from '../../types/siteBuilder';

interface ImagePositionEditorProps {
  imageUrl: string;
  focus?: Partial<SiteImageFocus> | null;
  onChange: (next: SiteImageFocus) => void;
  /** Aspect class for the preview box (e.g. 'aspect-video', 'aspect-[4/3]', 'aspect-square') */
  aspectClass?: string;
  /** Optional circular mask preview (great for Staff Portraits) */
  circular?: boolean;
  label?: string;
  compact?: boolean;
}

export const ImagePositionEditor: React.FC<ImagePositionEditorProps> = ({
  imageUrl,
  focus,
  onChange,
  aspectClass = 'aspect-video',
  circular = false,
  label = 'Drag photo to reposition',
  compact = false,
}) => {
  const norm = normalizeImageFocus(focus);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startX: number;
    startY: number;
  } | null>(null);
  const [dragging, setDragging] = useState(false);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startX: norm.x,
      startY: norm.y,
    };
    setDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = dragRef.current;
    const el = boxRef.current;
    if (!st || !el || st.pointerId !== e.pointerId) return;
    e.preventDefault();
    e.stopPropagation();
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const dx = e.clientX - st.startClientX;
    const dy = e.clientY - st.startClientY;
    // Dragging the picture down reveals more of the top (decreases Y%);
    // dragging right reveals more of the left (decreases X%).
    const sensitivity = 1.15;
    const nextX = Math.max(0, Math.min(100, Math.round((st.startX - (dx / rect.width) * 100 * sensitivity) * 10) / 10));
    const nextY = Math.max(0, Math.min(100, Math.round((st.startY - (dy / rect.height) * 100 * sensitivity) * 10) / 10));
    onChange({ x: nextX, y: nextY, zoom: norm.zoom ?? 1 });
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId === e.pointerId) {
      dragRef.current = null;
      setDragging(false);
    }
  };

  const customized = isCustomImageFocus(norm);
  const zoomPct = Math.round((norm.zoom ?? 1) * 100);

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-bold text-slate-600 dark:text-slate-300 inline-flex items-center gap-1">
          <Move size={11} className="text-indigo-500" /> {label}
        </span>
        {customized && (
          <button
            type="button"
            onClick={() => onChange({ x: 50, y: 50, zoom: 1 })}
            className="inline-flex items-center gap-1 text-[10px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline"
          >
            <RotateCcw size={10} /> Reset
          </button>
        )}
      </div>

      {/* Interactive Drag-to-Move Framing Box */}
      <div className={circular ? 'flex justify-center py-1' : ''}>
        <div
          ref={boxRef}
          role="application"
          aria-label="Drag image to adjust crop position"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className={`relative overflow-hidden border-2 select-none touch-none ${
            circular ? 'w-28 h-28 rounded-full' : `w-full ${aspectClass} rounded-lg`
          } ${
            dragging
              ? 'border-indigo-500 cursor-grabbing ring-2 ring-indigo-500/30'
              : 'border-slate-300 dark:border-slate-600 cursor-grab hover:border-indigo-400'
          }`}
          style={{ background: '#0f172a' }}
        >
          <img
            src={imageUrl}
            alt=""
            draggable={false}
            className="w-full h-full object-cover pointer-events-none select-none"
            style={getImageFocusCssStyle(norm)}
          />

          {/* Subtle Rule-of-Thirds Grid While Dragging */}
          <div
            aria-hidden="true"
            className={`absolute inset-0 pointer-events-none transition-opacity ${
              dragging ? 'opacity-70' : 'opacity-0'
            }`}
            style={{
              backgroundImage:
                'linear-gradient(to right, rgba(255,255,255,0.35) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.35) 1px, transparent 1px)',
              backgroundSize: '33.333% 33.333%',
            }}
          />

          {/* Focal Point Crosshair Indicator */}
          <div
            aria-hidden="true"
            className="absolute w-3.5 h-3.5 -ml-[7px] -mt-[7px] rounded-full border-2 border-white bg-indigo-600/80 shadow pointer-events-none"
            style={{ left: `${norm.x}%`, top: `${norm.y}%` }}
          />

          {!dragging && !circular && (
            <div className="absolute bottom-1.5 left-1.5 px-2 py-0.5 rounded bg-black/65 text-white text-[9px] font-bold backdrop-blur-xs pointer-events-none">
              Drag to move · {Math.round(norm.x)}%, {Math.round(norm.y)}%
            </div>
          )}
        </div>
      </div>

      {/* Quick Presets */}
      <div className="grid grid-cols-3 gap-1">
        {(
          [
            { label: 'Top / Faces', x: 50, y: 18 },
            { label: 'Center', x: 50, y: 50 },
            { label: 'Bottom', x: 50, y: 82 },
          ] as const
        ).map(preset => {
          const isMatch = Math.abs(norm.x - preset.x) <= 2 && Math.abs(norm.y - preset.y) <= 4;
          return (
            <button
              key={preset.label}
              type="button"
              onClick={() => onChange({ x: preset.x, y: preset.y, zoom: norm.zoom ?? 1 })}
              className={`py-1 rounded-md text-[10px] font-bold border transition ${
                isMatch
                  ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:border-slate-300'
              }`}
            >
              {preset.label}
            </button>
          );
        })}
      </div>

      {/* Zoom Slider */}
      <div className="flex items-center gap-2">
        <ZoomIn size={12} className="text-slate-400 shrink-0" />
        <input
          type="range"
          aria-label="Photo zoom"
          min={100}
          max={200}
          step={5}
          value={zoomPct}
          onChange={e => onChange({ ...norm, zoom: Number(e.target.value) / 100 })}
          className="flex-1 accent-indigo-600 cursor-pointer"
        />
        <span className="text-[10px] font-mono font-bold text-slate-500 w-9 text-right">{zoomPct}%</span>
      </div>

      {/* Optional Fine Horizontal / Vertical Sliders */}
      {!compact && (
        <div className="grid grid-cols-2 gap-2 pt-0.5">
          <label className="block">
            <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400 flex justify-between">
              <span>Left / Right</span>
              <span className="font-mono">{Math.round(norm.x)}%</span>
            </span>
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={Math.round(norm.x)}
              onChange={e => onChange({ ...norm, x: Number(e.target.value) })}
              className="w-full accent-indigo-600 cursor-pointer"
            />
          </label>
          <label className="block">
            <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400 flex justify-between">
              <span>Up / Down</span>
              <span className="font-mono">{Math.round(norm.y)}%</span>
            </span>
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={Math.round(norm.y)}
              onChange={e => onChange({ ...norm, y: Number(e.target.value) })}
              className="w-full accent-indigo-600 cursor-pointer"
            />
          </label>
        </div>
      )}
    </div>
  );
};

interface CanvasPhotoDragOverlayProps {
  focus?: Partial<SiteImageFocus> | null;
  onChange: (next: SiteImageFocus) => void;
  onDone: () => void;
  compact?: boolean;
}

/**
 * Direct on-canvas drag-to-reposition overlay mounted inside a photo frame while
 * the user is adjusting that photo's position on the live WYSIWYG canvas.
 */
export const CanvasPhotoDragOverlay: React.FC<CanvasPhotoDragOverlayProps> = ({
  focus,
  onChange,
  onDone,
  compact = false,
}) => {
  const norm = normalizeImageFocus(focus);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startX: number;
    startY: number;
  } | null>(null);
  const [dragging, setDragging] = useState(false);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('[data-framing-bar]')) return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startX: norm.x,
      startY: norm.y,
    };
    setDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = dragRef.current;
    const el = overlayRef.current;
    if (!st || !el || st.pointerId !== e.pointerId) return;
    e.preventDefault();
    e.stopPropagation();
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const dx = e.clientX - st.startClientX;
    const dy = e.clientY - st.startClientY;
    const nextX = Math.max(0, Math.min(100, Math.round((st.startX - (dx / rect.width) * 100 * 1.15) * 10) / 10));
    const nextY = Math.max(0, Math.min(100, Math.round((st.startY - (dy / rect.height) * 100 * 1.15) * 10) / 10));
    onChange({ x: nextX, y: nextY, zoom: norm.zoom ?? 1 });
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId === e.pointerId) {
      dragRef.current = null;
      setDragging(false);
    }
  };

  const zoomPct = Math.round((norm.zoom ?? 1) * 100);

  return (
    <div
      ref={overlayRef}
      onClick={e => e.stopPropagation()}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      className={`absolute inset-0 z-30 select-none touch-none ring-2 ring-inset ring-indigo-400 ${
        dragging ? 'cursor-grabbing bg-indigo-950/15' : 'cursor-grab bg-black/15'
      }`}
    >
      {/* Rule-of-thirds guide grid */}
      <div
        aria-hidden="true"
        className="absolute inset-0 pointer-events-none opacity-65"
        style={{
          backgroundImage:
            'linear-gradient(to right, rgba(255,255,255,0.4) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.4) 1px, transparent 1px)',
          backgroundSize: '33.333% 33.333%',
        }}
      />

      {/* Live crosshair dot */}
      <div
        aria-hidden="true"
        className="absolute w-4 h-4 -ml-2 -mt-2 rounded-full border-2 border-white bg-indigo-600/85 shadow-lg pointer-events-none"
        style={{ left: `${norm.x}%`, top: `${norm.y}%` }}
      />

      {/* Floating Bottom Framing Controls */}
      <div
        data-framing-bar="true"
        onClick={e => e.stopPropagation()}
        onPointerDown={e => e.stopPropagation()}
        className={`absolute left-1/2 -translate-x-1/2 bottom-3 z-40 flex items-center gap-2 rounded-xl bg-slate-900/92 text-white shadow-2xl border border-white/15 backdrop-blur-md ${
          compact ? 'px-2 py-1 text-[10px]' : 'px-3 py-1.5 text-xs'
        }`}
      >
        {!compact && (
          <span className="inline-flex items-center gap-1 font-semibold text-indigo-300 whitespace-nowrap">
            <Move size={12} /> Drag photo
          </span>
        )}
        <div className="flex items-center gap-1.5">
          <ZoomIn size={12} className="opacity-75 shrink-0" />
          <input
            type="range"
            aria-label="Zoom photo"
            min={100}
            max={200}
            step={5}
            value={zoomPct}
            onChange={e => onChange({ ...norm, zoom: Number(e.target.value) / 100 })}
            className={`${compact ? 'w-14' : 'w-20'} accent-indigo-400 cursor-pointer`}
          />
          {!compact && <span className="font-mono text-[10px] w-8">{zoomPct}%</span>}
        </div>
        <button
          type="button"
          onClick={() => onChange({ x: 50, y: 50, zoom: 1 })}
          className="p-1 rounded-md hover:bg-white/15 text-slate-300 hover:text-white transition"
          title="Reset position & zoom"
        >
          <RotateCcw size={12} />
        </button>
        <button
          type="button"
          onClick={onDone}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-white font-bold transition whitespace-nowrap"
        >
          <Check size={12} /> Done
        </button>
      </div>
    </div>
  );
};
