import { ArrowLeft, ArrowRight, GripVertical, Link2, Plus, Trash2, Upload } from 'lucide-react';
import { ChangeEvent, DragEvent, useState } from 'react';
import { DEFAULT_FOCAL_POINT, getImageFocalStyle, normalizeFocalPoint } from '../lib/imageFocal';
import type { ImageFocalPoint } from '../types';
import { ImageFocalRepositionBox } from './ImageFocalRepositionBox';

interface AdminImageDragManagerProps {
  images: string[];
  focalPoints?: ImageFocalPoint[];
  onChange: (nextImages: string[], nextFocalPoints: ImageFocalPoint[]) => void;
  onUploadFiles: (files: FileList) => Promise<void>;
  compact?: boolean;
}

export function AdminImageDragManager({
  images,
  focalPoints,
  onChange,
  onUploadFiles,
  compact = false,
}: AdminImageDragManagerProps) {
  const [urlDraft, setUrlDraft] = useState('');
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [overIdx, setOverIdx] = useState<number | null>(null);
  const [selectedIdx, setSelectedIdx] = useState(0);

  const alignedFocalPoints: ImageFocalPoint[] = images.map((_, i) =>
    normalizeFocalPoint(focalPoints?.[i] ?? DEFAULT_FOCAL_POINT)
  );
  const safeSelectedIdx = images.length > 0 ? Math.min(selectedIdx, images.length - 1) : 0;

  const handleAddUrl = () => {
    const clean = urlDraft.trim();
    if (!clean) return;
    if (
      !clean.startsWith('/') &&
      !clean.startsWith('https://') &&
      !clean.startsWith('http://') &&
      !clean.startsWith('data:image/')
    ) {
      return;
    }
    const nextImages = [...images, clean];
    const nextFocals = [...alignedFocalPoints, { ...DEFAULT_FOCAL_POINT }];
    onChange(nextImages, nextFocals);
    setSelectedIdx(nextImages.length - 1);
    setUrlDraft('');
  };

  const moveImage = (fromIdx: number, toIdx: number) => {
    if (fromIdx === toIdx || toIdx < 0 || toIdx >= images.length) return;
    const nextImages = [...images];
    const [movedImg] = nextImages.splice(fromIdx, 1);
    nextImages.splice(toIdx, 0, movedImg);

    const nextFocals = [...alignedFocalPoints];
    const [movedFp] = nextFocals.splice(fromIdx, 1);
    nextFocals.splice(toIdx, 0, movedFp);

    onChange(nextImages, nextFocals);
    if (safeSelectedIdx === fromIdx) {
      setSelectedIdx(toIdx);
    }
  };

  const removeImage = (idx: number) => {
    const nextImages = images.filter((_, i) => i !== idx);
    const nextFocals = alignedFocalPoints.filter((_, i) => i !== idx);
    onChange(nextImages, nextFocals);
    if (safeSelectedIdx >= nextImages.length) {
      setSelectedIdx(Math.max(0, nextImages.length - 1));
    }
  };

  const updateSelectedFocalPoint = (nextFp: ImageFocalPoint) => {
    const nextFocals = [...alignedFocalPoints];
    nextFocals[safeSelectedIdx] = nextFp;
    onChange(images, nextFocals);
  };

  const handleDragStart = (idx: number, e: DragEvent<HTMLDivElement>) => {
    setDragIdx(idx);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', String(idx));
  };

  const handleDragOver = (idx: number, e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (overIdx !== idx) setOverIdx(idx);
  };

  const handleDrop = (targetIdx: number, e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const sourceIdx = dragIdx ?? Number(e.dataTransfer.getData('text/plain'));
    if (Number.isInteger(sourceIdx) && sourceIdx >= 0 && sourceIdx < images.length) {
      moveImage(sourceIdx, targetIdx);
    }
    setDragIdx(null);
    setOverIdx(null);
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      await onUploadFiles(e.target.files);
    }
    e.target.value = '';
  };

  return (
    <div className="p-3.5 rounded-xl bg-[#EDF6F9] border border-[#D2E4E8] space-y-3.5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <p className="text-xs font-semibold text-[#0F292E]">
            Product Photos ({images.length}) — Reposition Focal Point &amp; Drag to Reorder
          </p>
          <p className="text-[11px] text-[#466369]">
            Click any photo below to adjust its framing in the 4:3 preview, or drag cards to change display order (#1 is the cover).
          </p>
        </div>

        <label className="inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[36px] rounded-lg bg-white border border-[#D2E4E8] text-xs font-semibold text-[#006D77] hover:bg-[#FFDDD2]/40 cursor-pointer shrink-0 whitespace-nowrap">
          <Upload className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Upload Photo(s)</span>
          <input
            type="file"
            accept="image/*"
            multiple
            onChange={handleFileChange}
            className="sr-only"
          />
        </label>
      </div>

      {images.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Interactive Drag-to-Reposition Preview Box */}
          <div className="lg:col-span-5">
            <ImageFocalRepositionBox
              imageUrl={images[safeSelectedIdx]}
              label={safeSelectedIdx === 0 ? 'Cover (#1)' : `Slide #${safeSelectedIdx + 1}`}
              focalPoint={alignedFocalPoints[safeSelectedIdx]}
              onChange={updateSelectedFocalPoint}
            />
          </div>

          {/* Photo Cards & Link Bar */}
          <div className="lg:col-span-7 space-y-3">
            <div className={`grid gap-2.5 ${compact ? 'grid-cols-2 sm:grid-cols-3' : 'grid-cols-2 sm:grid-cols-3 xl:grid-cols-4'}`}>
              {images.map((imgUrl, idx) => {
                const isDragging = dragIdx === idx;
                const isDropTarget = overIdx === idx && dragIdx !== null && dragIdx !== idx;
                const isSelected = idx === safeSelectedIdx;
                return (
                  <div
                    key={`${idx}-${imgUrl.slice(0, 48)}`}
                    draggable
                    onClick={() => setSelectedIdx(idx)}
                    onDragStart={(e) => handleDragStart(idx, e)}
                    onDragOver={(e) => handleDragOver(idx, e)}
                    onDrop={(e) => handleDrop(idx, e)}
                    onDragEnd={() => {
                      setDragIdx(null);
                      setOverIdx(null);
                    }}
                    className={`group relative rounded-xl bg-white border overflow-hidden transition-all cursor-grab active:cursor-grabbing ${
                      isDragging
                        ? 'opacity-50 border-[#006D77] scale-95'
                        : isDropTarget
                          ? 'border-2 border-[#006D77] ring-2 ring-[#83C5BE]'
                          : isSelected
                            ? 'border-[#006D77] ring-2 ring-[#006D77]/35'
                            : 'border-[#D2E4E8] hover:border-[#83C5BE]'
                    }`}
                  >
                    <div className="aspect-[4/3] bg-[#F7FAFB] overflow-hidden">
                      <img
                        src={imgUrl}
                        alt={`Product view ${idx + 1}`}
                        referrerPolicy="no-referrer"
                        draggable={false}
                        style={getImageFocalStyle(alignedFocalPoints[idx])}
                        className="w-full h-full object-cover pointer-events-none select-none"
                      />
                    </div>

                    {/* Top Left Badge (#1 Cover / #2...) */}
                    <div
                      className={`absolute top-1.5 left-1.5 inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                        isSelected ? 'bg-[#006D77] text-white' : 'bg-[#0F292E]/80 text-white'
                      }`}
                    >
                      <GripVertical className="w-2.5 h-2.5 text-[#83C5BE]" aria-hidden="true" />
                      <span>{idx === 0 ? 'Cover' : `#${idx + 1}`}</span>
                    </div>

                    {/* Remove button */}
                    {images.length > 1 && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          removeImage(idx);
                        }}
                        aria-label={`Remove photo ${idx + 1}`}
                        className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-white/95 border border-[#D2E4E8] flex items-center justify-center text-[#466369] hover:text-red-700 cursor-pointer shadow-xs"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}

                    {/* Bottom quick reorder arrows */}
                    {images.length > 1 && (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="px-1.5 py-1 bg-white border-t border-[#EDF6F9] flex items-center justify-between gap-1"
                      >
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => moveImage(idx, idx - 1)}
                          aria-label={`Move photo ${idx + 1} earlier`}
                          className="p-1 rounded text-[#466369] hover:text-[#006D77] hover:bg-[#EDF6F9] disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowLeft className="w-3 h-3" />
                        </button>
                        <span className="text-[10px] font-mono text-[#466369]">
                          {isSelected ? 'Framing' : idx === 0 ? 'Main' : `Slide ${idx + 1}`}
                        </span>
                        <button
                          type="button"
                          disabled={idx === images.length - 1}
                          onClick={() => moveImage(idx, idx + 1)}
                          aria-label={`Move photo ${idx + 1} later`}
                          className="p-1 rounded text-[#466369] hover:text-[#006D77] hover:bg-[#EDF6F9] disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowRight className="w-3 h-3" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Paste Image URL Link */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <div className="relative flex-1">
                <Link2 className="w-3.5 h-3.5 text-[#466369] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={urlDraft}
                  onChange={(e) => setUrlDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      e.stopPropagation();
                      handleAddUrl();
                    }
                  }}
                  placeholder="Paste image link (https://... or /src/assets/images/...)"
                  className="w-full pl-8 pr-3 py-2 rounded-lg bg-white border border-[#D2E4E8] text-xs font-mono"
                />
              </div>
              <button
                type="button"
                onClick={handleAddUrl}
                disabled={!urlDraft.trim()}
                className="inline-flex items-center justify-center gap-1 px-3.5 py-2 min-h-[36px] rounded-lg bg-[#006D77] text-white text-xs font-semibold hover:bg-[#00575F] disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Image Link</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {images.length === 0 && (
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
          <div className="relative flex-1">
            <Link2 className="w-3.5 h-3.5 text-[#466369] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={urlDraft}
              onChange={(e) => setUrlDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  e.stopPropagation();
                  handleAddUrl();
                }
              }}
              placeholder="Paste image link (https://... or /src/assets/images/...) or upload above to reposition"
              className="w-full pl-8 pr-3 py-2 rounded-lg bg-white border border-[#D2E4E8] text-xs font-mono"
            />
          </div>
          <button
            type="button"
            onClick={handleAddUrl}
            disabled={!urlDraft.trim()}
            className="inline-flex items-center justify-center gap-1 px-3.5 py-2 min-h-[36px] rounded-lg bg-[#006D77] text-white text-xs font-semibold hover:bg-[#00575F] disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Image Link</span>
          </button>
        </div>
      )}
    </div>
  );
}
