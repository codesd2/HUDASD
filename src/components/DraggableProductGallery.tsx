import { ChevronLeft, ChevronRight, MoveHorizontal } from 'lucide-react';
import { PointerEvent, useEffect, useRef, useState } from 'react';
import { getImageFocalStyle } from '../lib/imageFocal';
import type { ImageFocalPoint } from '../types';

interface DraggableProductGalleryProps {
  images: string[];
  focalPoints?: ImageFocalPoint[];
  defaultFocalPoint?: ImageFocalPoint;
  productName: string;
}

export function DraggableProductGallery({
  images,
  focalPoints,
  defaultFocalPoint,
  productName,
}: DraggableProductGalleryProps) {
  const safeImages = images.length > 0 ? images : ['/src/assets/images/hero_kora_zari_1795444899389.jpg'];
  const [activeIndex, setActiveIndex] = useState(0);
  const [dragOffsetPx, setDragOffsetPx] = useState(0);
  const [isDragging, setIsDragging] = useState(false);

  const startXRef = useRef<number | null>(null);
  const containerWidthRef = useRef<number>(360);

  useEffect(() => {
    if (activeIndex >= safeImages.length) {
      setActiveIndex(0);
    }
  }, [activeIndex, safeImages.length]);

  const goTo = (nextIdx: number) => {
    const clamped = Math.max(0, Math.min(safeImages.length - 1, nextIdx));
    setActiveIndex(clamped);
  };

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (safeImages.length <= 1) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    containerWidthRef.current = e.currentTarget.getBoundingClientRect().width || 360;
    startXRef.current = e.clientX;
    setIsDragging(true);
    setDragOffsetPx(0);
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!isDragging || startXRef.current === null) return;
    const delta = e.clientX - startXRef.current;
    // Slight resistance at edges
    if ((activeIndex === 0 && delta > 0) || (activeIndex === safeImages.length - 1 && delta < 0)) {
      setDragOffsetPx(delta * 0.3);
    } else {
      setDragOffsetPx(delta);
    }
  };

  const finishDrag = (e: PointerEvent<HTMLDivElement>) => {
    if (!isDragging) return;
    const threshold = Math.min(70, containerWidthRef.current * 0.18);
    if (dragOffsetPx < -threshold && activeIndex < safeImages.length - 1) {
      setActiveIndex((prev) => prev + 1);
    } else if (dragOffsetPx > threshold && activeIndex > 0) {
      setActiveIndex((prev) => prev - 1);
    }
    startXRef.current = null;
    setIsDragging(false);
    setDragOffsetPx(0);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore if already released
    }
  };

  return (
    <div className="space-y-3">
      <div
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
        className={`relative aspect-[4/3] rounded-2xl overflow-hidden bg-white border border-[#D2E4E8] select-none ${
          safeImages.length > 1
            ? isDragging
              ? 'cursor-grabbing touch-pan-y'
              : 'cursor-grab touch-pan-y'
            : ''
        }`}
      >
        <div
          className={`flex h-full w-full ${isDragging ? '' : 'transition-transform duration-300 ease-out'}`}
          style={{
            transform: `translate3d(calc(-${activeIndex * 100}% + ${dragOffsetPx}px), 0, 0)`,
          }}
        >
          {safeImages.map((src, idx) => {
            const fp = focalPoints?.[idx] || (idx === 0 ? defaultFocalPoint : undefined);
            return (
              <div key={`${idx}-${src.slice(0, 40)}`} className="w-full h-full shrink-0 overflow-hidden">
                <img
                  src={src}
                  alt={`${productName} — photo ${idx + 1}`}
                  referrerPolicy="no-referrer"
                  draggable={false}
                  style={getImageFocalStyle(fp)}
                  className="w-full h-full object-cover pointer-events-none select-none"
                />
              </div>
            );
          })}
        </div>

        {safeImages.length > 1 && (
          <>
            <div className="absolute top-3 left-3 pointer-events-none inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#0F292E]/75 text-white text-[11px] font-medium backdrop-blur-xs">
              <MoveHorizontal className="w-3.5 h-3.5 text-[#83C5BE]" aria-hidden="true" />
              <span>Drag to view photos</span>
            </div>

            <span className="absolute top-3 right-3 pointer-events-none px-2.5 py-1 rounded-full bg-white/90 text-[#0F292E] border border-[#D2E4E8] text-[11px] font-mono tabular-nums font-semibold">
              {activeIndex + 1} / {safeImages.length}
            </span>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                goTo(activeIndex - 1);
              }}
              onPointerDown={(e) => e.stopPropagation()}
              disabled={activeIndex === 0}
              aria-label="Previous product photo"
              className="absolute left-2.5 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-white/90 border border-[#D2E4E8] flex items-center justify-center text-[#0F292E] hover:bg-white disabled:opacity-35 cursor-pointer shadow-xs"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                goTo(activeIndex + 1);
              }}
              onPointerDown={(e) => e.stopPropagation()}
              disabled={activeIndex === safeImages.length - 1}
              aria-label="Next product photo"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-white/90 border border-[#D2E4E8] flex items-center justify-center text-[#0F292E] hover:bg-white disabled:opacity-35 cursor-pointer shadow-xs"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </>
        )}
      </div>

      {/* Thumbnail strip when multiple photos exist */}
      {safeImages.length > 1 && (
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {safeImages.map((src, idx) => {
            const fp = focalPoints?.[idx] || (idx === 0 ? defaultFocalPoint : undefined);
            return (
              <button
                key={`${idx}-${src.slice(0, 40)}`}
                type="button"
                onClick={() => goTo(idx)}
                aria-label={`View photo ${idx + 1}`}
                className={`w-16 h-12 rounded-lg overflow-hidden border shrink-0 transition-all cursor-pointer ${
                  activeIndex === idx
                    ? 'border-[#006D77] ring-2 ring-[#006D77]/35'
                    : 'border-[#D2E4E8] opacity-75 hover:opacity-100'
                }`}
              >
                <img
                  src={src}
                  alt={`${productName} thumbnail ${idx + 1}`}
                  referrerPolicy="no-referrer"
                  style={getImageFocalStyle(fp)}
                  className="w-full h-full object-cover"
                />
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
