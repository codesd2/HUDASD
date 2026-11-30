import { ImageOff, Move, RotateCcw, ZoomIn } from 'lucide-react';
import { PointerEvent, useEffect, useRef, useState } from 'react';
import { getImageFocalStyle, normalizeFocalPoint } from '../lib/imageFocal';
import type { ImageFocalPoint } from '../types';

interface ImageFocalRepositionBoxProps {
  imageUrl: string;
  label?: string;
  focalPoint?: ImageFocalPoint;
  onChange: (nextFocalPoint: ImageFocalPoint) => void;
}

export function ImageFocalRepositionBox({
  imageUrl,
  label = 'Cover Photo',
  focalPoint,
  onChange,
}: ImageFocalRepositionBoxProps) {
  const current = normalizeFocalPoint(focalPoint);
  const zoom = current.zoom ?? 1;

  const frameRef = useRef<HTMLDivElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const dragStartRef = useRef<{
    clientX: number;
    clientY: number;
    startX: number;
    startY: number;
    overflowX: number;
    overflowY: number;
    frameW: number;
    frameH: number;
  } | null>(null);

  const [isDragging, setIsDragging] = useState(false);
  const [imgError, setImgError] = useState(false);
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number } | null>(null);
  const [overflowInfo, setOverflowInfo] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  useEffect(() => {
    setImgError(false);
    setNaturalSize(null);
  }, [imageUrl]);

  const computeOverflow = (nat: { w: number; h: number } | null, currentZoom: number) => {
    const frame = frameRef.current;
    if (!frame || !nat || nat.w <= 0 || nat.h <= 0) {
      return { x: 0, y: 0, frameW: 320, frameH: 240 };
    }
    const rect = frame.getBoundingClientRect();
    const frameW = Math.max(1, rect.width);
    const frameH = Math.max(1, rect.height);
    const coverScale = Math.max(frameW / nat.w, frameH / nat.h);
    const renderedW = nat.w * coverScale * currentZoom;
    const renderedH = nat.h * coverScale * currentZoom;
    return {
      x: Math.max(0, renderedW - frameW),
      y: Math.max(0, renderedH - frameH),
      frameW,
      frameH,
    };
  };

  useEffect(() => {
    const info = computeOverflow(naturalSize, zoom);
    setOverflowInfo({ x: info.x, y: info.y });
  }, [naturalSize, zoom]);

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (imgError) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const info = computeOverflow(naturalSize, zoom);
    setOverflowInfo({ x: info.x, y: info.y });
    dragStartRef.current = {
      clientX: e.clientX,
      clientY: e.clientY,
      startX: current.x,
      startY: current.y,
      overflowX: info.x,
      overflowY: info.y,
      frameW: info.frameW,
      frameH: info.frameH,
    };
    setIsDragging(true);
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const start = dragStartRef.current;
    if (!isDragging || !start) return;
    const dx = e.clientX - start.clientX;
    const dy = e.clientY - start.clientY;

    const spanX = start.overflowX > 4 ? start.overflowX : start.frameW * 0.6;
    const spanY = start.overflowY > 4 ? start.overflowY : start.frameH * 0.6;

    const nextX = Math.max(0, Math.min(100, Math.round(start.startX - (dx / spanX) * 100)));
    const nextY = Math.max(0, Math.min(100, Math.round(start.startY - (dy / spanY) * 100)));

    onChange({ x: nextX, y: nextY, zoom });
  };

  const handlePointerUp = (e: PointerEvent<HTMLDivElement>) => {
    if (!isDragging) return;
    dragStartRef.current = null;
    setIsDragging(false);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore if already released
    }
  };

  const fitsFrameClosely = naturalSize !== null && overflowInfo.x < 4 && overflowInfo.y < 4;

  return (
    <div className="bg-white rounded-xl border border-[#D2E4E8] p-3 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-[#0F292E] truncate">
            Reposition Preview · {label}
          </p>
          <p className="text-[11px] text-[#466369]">
            Click and drag the image inside this 4:3 frame
          </p>
        </div>
        <span className="text-[11px] font-mono tabular-nums text-[#006D77] shrink-0">
          {current.x}% × {current.y}% · {zoom.toFixed(2)}×
        </span>
      </div>

      {/* Fixed 4:3 interactive drag-to-reposition frame */}
      <div
        ref={frameRef}
        role="application"
        aria-label={`Drag image to reposition focal point for ${label}`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        className={`relative aspect-[4/3] w-full rounded-lg overflow-hidden border bg-[#F7FAFB] select-none touch-none ${
          imgError
            ? 'border-[#D2E4E8] cursor-default'
            : isDragging
              ? 'border-[#006D77] ring-2 ring-[#83C5BE] cursor-grabbing'
              : 'border-[#D2E4E8] hover:border-[#006D77] cursor-grab'
        }`}
      >
        {imgError ? (
          <div className="w-full h-full flex flex-col items-center justify-center gap-1.5 text-[#466369] p-4 text-center">
            <ImageOff className="w-6 h-6 text-[#83C5BE]" aria-hidden="true" />
            <p className="text-xs font-medium">Unable to load image preview</p>
          </div>
        ) : (
          <img
            ref={imgRef}
            src={imageUrl}
            alt={`${label} focal point preview`}
            referrerPolicy="no-referrer"
            draggable={false}
            onError={() => setImgError(true)}
            onLoad={(e) => {
              const el = e.currentTarget;
              if (el.naturalWidth > 0 && el.naturalHeight > 0) {
                setNaturalSize({ w: el.naturalWidth, h: el.naturalHeight });
              }
            }}
            style={getImageFocalStyle(current)}
            className="w-full h-full object-cover pointer-events-none select-none"
          />
        )}

        {/* Rule-of-thirds alignment grid visible while dragging */}
        {!imgError && (
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute inset-0 transition-opacity duration-150 ${
              isDragging ? 'opacity-100' : 'opacity-0'
            }`}
          >
            <div className="absolute inset-y-0 left-1/3 w-px bg-white/75 shadow-xs" />
            <div className="absolute inset-y-0 left-2/3 w-px bg-white/75 shadow-xs" />
            <div className="absolute inset-x-0 top-1/3 h-px bg-white/75 shadow-xs" />
            <div className="absolute inset-x-0 top-2/3 h-px bg-white/75 shadow-xs" />
          </div>
        )}

        {/* Top hint badge */}
        {!imgError && (
          <div className="pointer-events-none absolute top-2 left-2 inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#0F292E]/75 text-white text-[10px] font-medium backdrop-blur-xs">
            <Move className="w-3 h-3 text-[#83C5BE]" aria-hidden="true" />
            <span>{isDragging ? 'Dragging focal point...' : 'Drag to reposition'}</span>
          </div>
        )}

        {/* Helpful 1-click zoom button when photo already matches 4:3 frame */}
        {!imgError && fitsFrameClosely && (
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onChange({ ...current, zoom: 1.25 });
            }}
            className="absolute bottom-2 left-2 inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white/95 border border-[#D2E4E8] text-[11px] font-semibold text-[#006D77] hover:bg-[#EDF6F9] cursor-pointer shadow-xs whitespace-nowrap"
          >
            <ZoomIn className="w-3 h-3" aria-hidden="true" />
            <span>4:3 fit · Zoom 1.25× to pan</span>
          </button>
        )}
      </div>

      {/* Zoom slider + Reset Center */}
      <div className="flex items-center gap-2.5 pt-0.5">
        <label className="flex items-center gap-2 flex-1 min-w-0 text-[11px] font-medium text-[#466369]">
          <span className="shrink-0">Zoom</span>
          <input
            type="range"
            min={1}
            max={2.2}
            step={0.05}
            value={zoom}
            onChange={(e) =>
              onChange({
                x: current.x,
                y: current.y,
                zoom: Number(e.target.value),
              })
            }
            aria-label={`Zoom level for ${label}`}
            className="w-full accent-[#006D77] cursor-pointer"
          />
        </label>

        <button
          type="button"
          onClick={() => onChange({ x: 50, y: 50, zoom: 1 })}
          disabled={current.x === 50 && current.y === 50 && zoom === 1}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#EDF6F9] border border-[#D2E4E8] text-[11px] font-semibold text-[#0F292E] hover:bg-[#dfeff4] disabled:opacity-45 cursor-pointer shrink-0 whitespace-nowrap"
        >
          <RotateCcw className="w-3 h-3" aria-hidden="true" />
          <span>Reset</span>
        </button>
      </div>
    </div>
  );
}
