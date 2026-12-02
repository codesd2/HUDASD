import { ArrowLeft, Upload } from 'lucide-react';
import { ChangeEvent, useEffect, useMemo, useState } from 'react';
import { formatINR } from '../lib/api';
import {
  ColorSwatch,
  CustomizationConfig,
  ItemCustomization,
  Product,
} from '../types';
import { DraggableProductGallery } from './DraggableProductGallery';

interface ProductDetailPageProps {
  product: Product;
  customizationConfig: CustomizationConfig;
  onBack: () => void;
  onAddItemsToCart: (
    entries: Array<{
      product: Product;
      quantity: number;
      size: string;
      color: string;
      customization?: ItemCustomization;
    }>
  ) => void;
}

const FALLBACK_COLOR_HEX: Record<string, string> = {
  black: '#1C1C1E',
  cream: '#F3ECE1',
  white: '#FFFFFF',
  'heather grey': '#C7C9CC',
  'lite blue': '#B4C7E7',
  brown: '#5C3A21',
  navy: '#1F2A44',
  lilac: '#C8B6E2',
  sage: '#6B7565',
  maroon: '#6E1D2B',
  'deep teal': '#006D77',
  terracotta: '#E29578',
  'blush peach': '#FFDDD2',
  'seafoam mint': '#83C5BE',
  'antique gold': '#C29B48',
};

function resolveColorHex(name: string, palette: ColorSwatch[]): string {
  const fromConfig = palette.find((c) => c.name.toLowerCase() === name.toLowerCase());
  if (fromConfig) return fromConfig.hex;
  const lower = name.toLowerCase();
  for (const [k, hex] of Object.entries(FALLBACK_COLOR_HEX)) {
    if (lower.includes(k)) return hex;
  }
  return '#83C5BE';
}

interface PlacementPreviewBox {
  x: number;
  y: number;
  w: number;
  h: number;
  side: 'Front View' | 'Back View';
}

function getPlacementPreviewBox(placement: string): PlacementPreviewBox {
  const p = placement.toLowerCase();
  if (p.includes('full front')) return { x: 78, y: 42, w: 64, h: 74, side: 'Front View' };
  if (p.includes('medium front')) return { x: 88, y: 48, w: 44, h: 48, side: 'Front View' };
  if (p.includes('center chest')) return { x: 96, y: 44, w: 28, h: 28, side: 'Front View' };
  if (p.includes('right chest')) return { x: 75, y: 46, w: 22, h: 22, side: 'Front View' };
  if (p.includes('left chest')) return { x: 123, y: 46, w: 22, h: 22, side: 'Front View' };
  if (p.includes('across chest')) return { x: 75, y: 46, w: 70, h: 18, side: 'Front View' };
  if (p.includes('right vertical')) return { x: 76, y: 38, w: 18, h: 92, side: 'Front View' };
  if (p.includes('left vertical')) return { x: 126, y: 38, w: 18, h: 92, side: 'Front View' };
  if (p.includes('bottom right')) return { x: 74, y: 112, w: 28, h: 24, side: 'Front View' };
  if (p.includes('bottom left')) return { x: 118, y: 112, w: 28, h: 24, side: 'Front View' };
  if (p.includes('full back')) return { x: 78, y: 42, w: 64, h: 74, side: 'Back View' };
  if (p.includes('medium back')) return { x: 88, y: 46, w: 44, h: 48, side: 'Back View' };
  if (p.includes('locker patch')) return { x: 98, y: 27, w: 24, h: 20, side: 'Back View' };
  if (p.includes('across shoulders')) return { x: 75, y: 31, w: 70, h: 16, side: 'Back View' };
  if (p.includes('sleeve')) return { x: 158, y: 42, w: 22, h: 20, side: 'Front View' };
  return { x: 90, y: 50, w: 40, h: 40, side: p.includes('back') ? 'Back View' : 'Front View' };
}

function parsePlacementLabel(label: string): { title: string; dims: string } {
  const match = label.match(/^(.+?)\s*\(([^)]+)\)$/);
  if (match) {
    return { title: match[1].trim(), dims: match[2].trim() };
  }
  return { title: label, dims: '' };
}

export function ProductDetailPage({
  product,
  customizationConfig,
  onBack,
  onAddItemsToCart,
}: ProductDetailPageProps) {
  const activeTechniques = useMemo(
    () => customizationConfig.techniques.filter((t) => t.active),
    [customizationConfig.techniques]
  );

  const placements = useMemo(
    () =>
      customizationConfig.placements.length > 0
        ? customizationConfig.placements
        : ['Full Front (12" x 14")', 'Medium Front (8" x 8")', 'Center Chest (5" x 5")', 'Left Chest (5" x 5")', 'Full Back (12" x 14")'],
    [customizationConfig.placements]
  );

  const displayColorSwatches = useMemo<ColorSwatch[]>(() => {
    if (product.is_customizable && customizationConfig.colors.length > 0) {
      return customizationConfig.colors;
    }
    return product.available_colors.map((name) => ({
      name,
      hex: resolveColorHex(name, customizationConfig.colors),
    }));
  }, [product.is_customizable, product.available_colors, customizationConfig.colors]);

  const showColor = product.show_color !== false;
  const showSize = product.show_size !== false;

  const [selectedColor, setSelectedColor] = useState(
    () => (showColor ? displayColorSwatches[0]?.name || product.available_colors[0] || 'Black' : '')
  );

  // Quantity per size map: defaults first size to 1, others to 0
  const [sizeQuantities, setSizeQuantities] = useState<Record<string, number>>(() => {
    const initial: Record<string, number> = {};
    product.available_sizes.forEach((s, idx) => {
      initial[s] = idx === 0 ? 1 : 0;
    });
    return initial;
  });
  const [singleQty, setSingleQty] = useState(1);

  const [applyCustom, setApplyCustom] = useState(product.is_customizable);
  const [activeTechniqueName, setActiveTechniqueName] = useState<string>(
    activeTechniques[0]?.name || 'DTG'
  );
  const [placement, setPlacement] = useState<string>(placements[0] || 'Full Front (12" x 14")');
  const [artworkName, setArtworkName] = useState('');
  const [artworkPreviewUrl, setArtworkPreviewUrl] = useState('');

  useEffect(() => {
    if (placements.length > 0 && !placements.includes(placement)) {
      setPlacement(placements[0]);
    }
  }, [placements, placement]);

  useEffect(() => {
    if (showColor && displayColorSwatches.length > 0 && !displayColorSwatches.some((sw) => sw.name === selectedColor)) {
      setSelectedColor(displayColorSwatches[0].name);
    }
  }, [showColor, displayColorSwatches, selectedColor]);

  useEffect(() => {
    if (activeTechniques.length > 0 && !activeTechniques.some((t) => t.name === activeTechniqueName)) {
      setActiveTechniqueName(activeTechniques[0].name);
    }
  }, [activeTechniques, activeTechniqueName]);

  useEffect(() => {
    setSizeQuantities((prev) => {
      const next: Record<string, number> = {};
      product.available_sizes.forEach((s, idx) => {
        next[s] = typeof prev[s] === 'number' ? prev[s] : idx === 0 && Object.keys(prev).length === 0 ? 1 : 0;
      });
      return next;
    });
  }, [product.available_sizes]);

  const selectedTechnique =
    activeTechniques.find((t) => t.name === activeTechniqueName) || activeTechniques[0];

  const surcharge =
    product.is_customizable && applyCustom && selectedTechnique
      ? selectedTechnique.surcharge
      : 0;

  const totalSelectedQty = showSize
    ? Object.values(sizeQuantities).reduce((sum, q) => sum + Math.max(0, q), 0)
    : Math.max(0, Math.min(product.stock, singleQty));
  const unitPrice = product.price + surcharge;
  const grandTotal = unitPrice * totalSelectedQty;

  const handleSetSizeQty = (sizeLabel: string, nextVal: number) => {
    const clamped = Math.max(0, Math.min(product.stock, Math.floor(Number.isFinite(nextVal) ? nextVal : 0)));
    setSizeQuantities((prev) => ({ ...prev, [sizeLabel]: clamped }));
  };

  const handleSetSingleQty = (nextVal: number) => {
    const clamped = Math.max(1, Math.min(Math.max(1, product.stock), Math.floor(Number.isFinite(nextVal) ? nextVal : 1)));
    setSingleQty(clamped);
  };

  const handleFileUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || file.size > 2 * 1024 * 1024) return;
    setArtworkName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setArtworkPreviewUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleAdd = () => {
    const entries: Array<{
      product: Product;
      quantity: number;
      size: string;
      color: string;
      customization?: ItemCustomization;
    }> = [];

    const customizationPayload: ItemCustomization | undefined =
      product.is_customizable && applyCustom && selectedTechnique
        ? {
            technique: selectedTechnique.name,
            placement,
            artworkName: artworkName || undefined,
            artworkPreviewUrl: artworkPreviewUrl || undefined,
            surcharge: selectedTechnique.surcharge,
          }
        : undefined;

    const colorValue = showColor ? selectedColor : '';

    if (showSize) {
      for (const sizeLabel of product.available_sizes) {
        const qty = sizeQuantities[sizeLabel] || 0;
        if (qty > 0) {
          entries.push({
            product,
            quantity: qty,
            size: sizeLabel,
            color: colorValue,
            customization: customizationPayload,
          });
        }
      }
    } else if (totalSelectedQty > 0) {
      entries.push({
        product,
        quantity: totalSelectedQty,
        size: '',
        color: colorValue,
        customization: customizationPayload,
      });
    }

    if (entries.length === 0) return;
    onAddItemsToCart(entries);
  };

  const galleryImages =
    product.images && product.images.length > 0 ? product.images : [product.image_url];
  const effectiveGarmentColor = showColor ? selectedColor : 'Cream';
  const garmentHex = showColor
    ? displayColorSwatches.find((sw) => sw.name === selectedColor)?.hex ||
      resolveColorHex(selectedColor, customizationConfig.colors)
    : '#F3ECE1';
  const previewBox = getPlacementPreviewBox(placement);
  const isDarkGarment = ['black', 'navy', 'brown', 'maroon', 'deep teal', 'sage'].some((c) =>
    effectiveGarmentColor.toLowerCase().includes(c)
  );
  const zoneStroke = isDarkGarment ? '#EDF6F9' : '#006D77';

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-10 pb-28 lg:pb-16">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-2 text-sm font-medium text-[#006D77] hover:underline mb-6 cursor-pointer"
      >
        <ArrowLeft className="w-4 h-4" aria-hidden="true" />
        <span>Back to Catalog</span>
      </button>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
        {/* Left Sticky Column: Draggable Product Photo Gallery & Garment Placement Preview */}
        <div className="lg:col-span-5 lg:sticky lg:top-24 space-y-4">
          <DraggableProductGallery
            images={galleryImages}
            focalPoints={product.image_focal_points}
            defaultFocalPoint={product.image_focal_point}
            productName={product.name}
          />

          {product.is_customizable && applyCustom && selectedTechnique && (
            <div className="p-4 sm:p-5 rounded-2xl bg-white border border-[#D2E4E8] space-y-3">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-[#0F292E]">
                  Live {selectedTechnique.name} Preview ({previewBox.side})
                </span>
                <span className="font-mono text-[#006D77] truncate">{placement}</span>
              </div>

              <div className="h-48 rounded-xl bg-[#EDF6F9] border border-[#D2E4E8] flex items-center justify-center p-4">
                <svg viewBox="0 0 220 160" className="w-full h-full max-w-[240px]" aria-label="Garment customization preview">
                  <path
                    d={
                      previewBox.side === 'Back View'
                        ? 'M55 24 L84 17 C96 20 124 20 136 17 L165 24 L190 54 L168 72 L154 58 L154 146 L66 146 L66 58 L52 72 L30 54 Z'
                        : 'M55 24 L82 14 C94 25 126 25 138 14 L165 24 L190 54 L168 72 L154 58 L154 146 L66 146 L66 58 L52 72 L30 54 Z'
                    }
                    fill={garmentHex}
                    stroke="#0F292E"
                    strokeOpacity="0.28"
                    strokeWidth="2"
                  />
                  {artworkPreviewUrl ? (
                    <image
                      href={artworkPreviewUrl}
                      x={previewBox.x}
                      y={previewBox.y}
                      width={previewBox.w}
                      height={previewBox.h}
                      preserveAspectRatio="xMidYMid meet"
                    />
                  ) : (
                    <rect
                      x={previewBox.x}
                      y={previewBox.y}
                      width={previewBox.w}
                      height={previewBox.h}
                      rx="3"
                      fill={zoneStroke}
                      fillOpacity="0.22"
                      stroke={zoneStroke}
                      strokeWidth="2"
                      strokeDasharray={selectedTechnique.name === 'Embroidery' ? '3 1.5' : undefined}
                    />
                  )}
                </svg>
              </div>

              <p className="text-xs text-[#466369]">
                {[showColor ? selectedColor : '', `${selectedTechnique.name} on ${placement}`, product.fabric_or_material]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </div>
          )}
        </div>

        {/* Right Column: Purchase & Product-Page Customization */}
        <div className="lg:col-span-7 bg-white rounded-2xl border border-[#D2E4E8] p-5 sm:p-7 space-y-6">
          <div className="border-b border-[#EDF6F9] pb-5">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#466369]">
              <span className="font-semibold text-[#006D77]">
                {product.category === 'customization' ? 'Customization' : product.subcategory}
              </span>
              <span aria-hidden="true">·</span>
              <span>Fabric: {product.fabric_or_material}</span>
              <span aria-hidden="true">·</span>
              <span>{product.stock > 0 ? `${product.stock} in stock` : 'Out of stock'}</span>
            </div>

            <h1
              className="mt-2 text-2xl sm:text-3xl font-semibold text-[#0F292E] leading-tight"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              {product.name}
            </h1>

            <div className="mt-3 flex flex-wrap items-center gap-3">
              <span className="text-2xl font-semibold text-[#006D77] font-mono tabular-nums">
                {formatINR(unitPrice)}
              </span>
              {product.compare_at_price && product.compare_at_price > product.price && (
                <span className="text-sm text-[#6B858B] line-through font-mono tabular-nums">
                  {formatINR(product.compare_at_price)}
                </span>
              )}
              {product.promo_badge && (
                <span
                  className={`inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold leading-none tracking-wide ${
                    product.promo_tone === 'teal'
                      ? 'bg-[#006D77] text-white'
                      : product.promo_tone === 'peach'
                        ? 'bg-[#FFDDD2] text-[#0F292E] border border-[#E29578]'
                        : 'bg-[#B85A3A] text-white'
                  }`}
                >
                  {product.promo_badge}
                </span>
              )}
              {surcharge > 0 && selectedTechnique && (
                <span className="text-xs text-[#466369] font-mono tabular-nums">
                  (Base {formatINR(product.price)} + {formatINR(surcharge)} {selectedTechnique.name})
                </span>
              )}
            </div>

            <p className="mt-3 text-sm text-[#466369] leading-relaxed">{product.description}</p>
          </div>

          {/* 1. Circular Colour Swatch Selector (hidden if Admin hid colour for this product) */}
          {showColor && (
            <div className="space-y-2.5">
              <p className="text-xs font-semibold tracking-wider text-[#466369]">COLOUR</p>
              <div className="flex flex-wrap items-center gap-2.5">
                {displayColorSwatches.map((swatch) => {
                  const selected = selectedColor === swatch.name;
                  return (
                    <button
                      key={swatch.name}
                      type="button"
                      onClick={() => setSelectedColor(swatch.name)}
                      title={swatch.name}
                      aria-label={`Select colour ${swatch.name}`}
                      aria-pressed={selected}
                      className={`w-8 h-8 rounded-full transition-transform cursor-pointer flex items-center justify-center ${
                        selected
                          ? 'ring-2 ring-[#006D77] ring-offset-2 scale-105'
                          : 'border border-[#C6DCE1] hover:scale-105'
                      }`}
                      style={{ backgroundColor: swatch.hex }}
                    />
                  );
                })}
                <span className="ml-1 text-sm font-medium text-[#0F292E]">{selectedColor}</span>
              </div>
            </div>
          )}

          {/* 2. Size × Quantity Numeric Selector OR Single Quantity Stepper when Size is hidden */}
          {showSize ? (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold tracking-wider text-[#466369]">
                  SIZE &amp; QUANTITY
                </p>
                <span className="text-xs font-mono tabular-nums text-[#006D77]">
                  Total Qty: {totalSelectedQty}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {product.available_sizes.map((s) => {
                  const qty = sizeQuantities[s] || 0;
                  return (
                    <div
                      key={s}
                      className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border transition-colors ${
                        qty > 0
                          ? 'bg-[#EDF6F9] border-[#006D77]'
                          : 'bg-white border-[#D2E4E8]'
                      }`}
                    >
                      <span className="text-xs sm:text-sm font-semibold text-[#0F292E] truncate">
                        {s}
                      </span>

                      <div className="inline-flex items-center bg-white border border-[#D2E4E8] rounded-lg shrink-0">
                        <button
                          type="button"
                          onClick={() => handleSetSizeQty(s, qty - 1)}
                          aria-label={`Decrease quantity for ${s}`}
                          className="w-8 h-8 text-sm font-medium text-[#0F292E] hover:bg-[#EDF6F9] cursor-pointer"
                        >
                          -
                        </button>
                        <input
                          type="number"
                          min={0}
                          max={product.stock}
                          value={qty}
                          onChange={(e) => handleSetSizeQty(s, Number(e.target.value))}
                          aria-label={`Quantity for size ${s}`}
                          className="w-11 h-8 text-center text-xs font-mono tabular-nums font-semibold text-[#0F292E] focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => handleSetSizeQty(s, qty + 1)}
                          aria-label={`Increase quantity for ${s}`}
                          className="w-8 h-8 text-sm font-medium text-[#0F292E] hover:bg-[#EDF6F9] cursor-pointer"
                        >
                          +
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="space-y-2.5">
              <p className="text-xs font-semibold tracking-wider text-[#466369]">QUANTITY</p>
              <div className="inline-flex items-center bg-[#EDF6F9] border border-[#D2E4E8] rounded-xl p-1">
                <button
                  type="button"
                  onClick={() => handleSetSingleQty(singleQty - 1)}
                  aria-label="Decrease quantity"
                  className="w-9 h-9 rounded-lg bg-white text-sm font-medium text-[#0F292E] hover:bg-[#dfeff4] cursor-pointer"
                >
                  -
                </button>
                <input
                  type="number"
                  min={1}
                  max={Math.max(1, product.stock)}
                  value={singleQty}
                  onChange={(e) => handleSetSingleQty(Number(e.target.value))}
                  aria-label="Quantity"
                  className="w-14 h-9 text-center text-sm font-mono tabular-nums font-semibold text-[#0F292E] bg-transparent focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => handleSetSingleQty(singleQty + 1)}
                  aria-label="Increase quantity"
                  className="w-9 h-9 rounded-lg bg-white text-sm font-medium text-[#0F292E] hover:bg-[#dfeff4] cursor-pointer"
                >
                  +
                </button>
              </div>
            </div>
          )}

          {/* 3. Unified Product-Page Customization Tabs (Admin-Editable) */}
          {product.is_customizable && activeTechniques.length > 0 && (
            <div className="pt-4 border-t border-[#EDF6F9] space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-[#0F292E]">Customization</h2>
                  <p className="text-xs text-[#466369]">
                    {applyCustom && selectedTechnique
                      ? `${selectedTechnique.description} (+${formatINR(selectedTechnique.surcharge)} per unit)`
                      : 'No customization selected'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setApplyCustom((v) => !v)}
                  className="text-xs font-semibold text-[#006D77] hover:underline cursor-pointer"
                >
                  {applyCustom ? 'Buy Plain Instead' : 'Add Customization'}
                </button>
              </div>

              {/* Dynamic Segmented Tab Bar */}
              <div className="overflow-x-auto pb-1">
                <div
                  role="tablist"
                  aria-label="Customization Technique"
                  className="flex min-w-max rounded-lg border border-[#C6DCE1] overflow-hidden divide-x divide-[#C6DCE1] bg-white"
                >
                  {activeTechniques.map((tech) => {
                    const isSelected = applyCustom && selectedTechnique?.id === tech.id;
                    return (
                      <button
                        key={tech.id}
                        type="button"
                        role="tab"
                        aria-selected={isSelected}
                        onClick={() => {
                          setActiveTechniqueName(tech.name);
                          setApplyCustom(true);
                        }}
                        className={`flex-1 px-4 py-2.5 min-h-[44px] text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                          isSelected
                            ? 'bg-[#006D77] text-white'
                            : 'bg-white text-[#0F292E] hover:bg-[#EDF6F9]'
                        }`}
                      >
                        {tech.name}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Clean Placement & Artwork Upload (No Print / Thread Colour) */}
              {applyCustom && selectedTechnique && (
                <div className="p-4 rounded-xl bg-[#EDF6F9] border border-[#D2E4E8] space-y-4">
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <label className="block text-xs font-semibold text-[#0F292E]">
                        Placement
                      </label>
                      <span className="text-[11px] font-mono text-[#006D77]">{placement}</span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {placements.map((p) => {
                        const parsed = parsePlacementLabel(p);
                        const active = placement === p;
                        return (
                          <button
                            key={p}
                            type="button"
                            onClick={() => setPlacement(p)}
                            className={`px-3 py-2.5 min-h-[44px] text-left rounded-xl border transition-colors cursor-pointer ${
                              active
                                ? 'bg-[#006D77] text-white border-[#006D77] shadow-xs'
                                : 'bg-white text-[#0F292E] border-[#D2E4E8] hover:border-[#006D77]/60'
                            }`}
                          >
                            <span className="block text-xs font-semibold leading-snug">
                              {parsed.title}
                            </span>
                            {parsed.dims && (
                              <span
                                className={`block text-[10px] font-mono mt-0.5 ${
                                  active ? 'text-[#FFDDD2]' : 'text-[#466369]'
                                }`}
                              >
                                {parsed.dims}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="pt-2 border-t border-[#D2E4E8] flex flex-wrap items-center justify-between gap-3">
                    <span className="text-xs text-[#466369]">
                      Upload your print or embroidery artwork file (PNG, JPG, SVG).
                    </span>
                    <label className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl bg-white border border-[#D2E4E8] text-xs font-semibold text-[#006D77] hover:bg-[#FFDDD2]/40 cursor-pointer">
                      <Upload className="w-4 h-4" aria-hidden="true" />
                      <span>{artworkName ? artworkName.slice(0, 24) : 'Upload Artwork File'}</span>
                      <input type="file" accept="image/*" onChange={handleFileUpload} className="sr-only" />
                    </label>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Add to Bag Row (Desktop) */}
          <div className="pt-4 border-t border-[#D2E4E8] hidden lg:flex flex-row items-center justify-between gap-4">
            <div>
              <p className="text-xl font-semibold text-[#0F292E] font-mono tabular-nums">
                {formatINR(grandTotal)}
              </p>
              <p className="text-xs text-[#466369]">
                {totalSelectedQty > 0
                  ? showSize
                    ? `${totalSelectedQty} piece${totalSelectedQty > 1 ? 's' : ''} across selected sizes`
                    : `${totalSelectedQty} piece${totalSelectedQty > 1 ? 's' : ''} selected`
                  : 'Select quantity above'}
              </p>
            </div>

            <button
              type="button"
              disabled={product.stock === 0 || totalSelectedQty === 0}
              onClick={handleAdd}
              className="px-6 py-3.5 min-h-[46px] rounded-lg bg-[#006D77] text-white text-sm font-semibold hover:bg-[#00575F] disabled:opacity-50 transition-colors cursor-pointer"
            >
              {product.stock === 0 ? 'Out of Stock' : `Add ${totalSelectedQty} to Bag`}
            </button>
          </div>
        </div>
      </div>

      {/* Sticky Mobile Purchase Bar */}
      <div className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-[#D2E4E8] px-4 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] flex items-center justify-between gap-3 shadow-[0_-4px_16px_rgba(15,41,46,0.08)]">
        <div className="min-w-0">
          <p className="text-lg font-semibold text-[#0F292E] font-mono tabular-nums leading-tight">
            {formatINR(grandTotal)}
          </p>
          <p className="text-[11px] text-[#466369] truncate">
            {totalSelectedQty > 0
              ? [`${totalSelectedQty} piece${totalSelectedQty > 1 ? 's' : ''}`, showColor ? selectedColor : '']
                  .filter(Boolean)
                  .join(' · ')
              : 'Select qty'}
          </p>
        </div>

        <button
          type="button"
          disabled={product.stock === 0 || totalSelectedQty === 0}
          onClick={handleAdd}
          className="px-5 py-3 min-h-[44px] rounded-xl bg-[#006D77] text-white text-xs sm:text-sm font-semibold hover:bg-[#00575F] disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          {product.stock === 0 ? 'Out of Stock' : `Add ${totalSelectedQty} to Bag`}
        </button>
      </div>
    </div>
  );
}
