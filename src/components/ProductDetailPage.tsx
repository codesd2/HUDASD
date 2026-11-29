import { ArrowLeft, Upload } from 'lucide-react';
import { ChangeEvent, useMemo, useState } from 'react';
import { formatINR } from '../lib/api';
import {
  ColorSwatch,
  CustomizationConfig,
  ItemCustomization,
  Product,
} from '../types';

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

  const placements = customizationConfig.placements.length > 0
    ? customizationConfig.placements
    : ['Left Chest', 'Center Chest', 'Full Back', 'Sleeve'];

  const [selectedColor, setSelectedColor] = useState(product.available_colors[0] || 'Black');

  // Quantity per size map: defaults first size to 1, others to 0
  const [sizeQuantities, setSizeQuantities] = useState<Record<string, number>>(() => {
    const initial: Record<string, number> = {};
    product.available_sizes.forEach((s, idx) => {
      initial[s] = idx === 0 ? 1 : 0;
    });
    return initial;
  });

  const [applyCustom, setApplyCustom] = useState(product.is_customizable);
  const [activeTechniqueName, setActiveTechniqueName] = useState<string>(
    activeTechniques[0]?.name || 'DTG'
  );
  const [placement, setPlacement] = useState<string>(placements[0] || 'Left Chest');
  const [finishColor, setFinishColor] = useState<ColorSwatch>(
    customizationConfig.colors[0] || { name: 'Deep Teal', hex: '#006D77' }
  );
  const [artworkName, setArtworkName] = useState('');
  const [artworkPreviewUrl, setArtworkPreviewUrl] = useState('');

  const selectedTechnique =
    activeTechniques.find((t) => t.name === activeTechniqueName) || activeTechniques[0];

  const surcharge =
    product.is_customizable && applyCustom && selectedTechnique
      ? selectedTechnique.surcharge
      : 0;

  const totalSelectedQty = Object.values(sizeQuantities).reduce((sum, q) => sum + Math.max(0, q), 0);
  const unitPrice = product.price + surcharge;
  const grandTotal = unitPrice * totalSelectedQty;

  const handleSetSizeQty = (sizeLabel: string, nextVal: number) => {
    const clamped = Math.max(0, Math.min(product.stock, Math.floor(Number.isFinite(nextVal) ? nextVal : 0)));
    setSizeQuantities((prev) => ({ ...prev, [sizeLabel]: clamped }));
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
            finishColor: finishColor.hex,
            finishColorName: finishColor.name,
            surcharge: selectedTechnique.surcharge,
          }
        : undefined;

    for (const sizeLabel of product.available_sizes) {
      const qty = sizeQuantities[sizeLabel] || 0;
      if (qty > 0) {
        entries.push({
          product,
          quantity: qty,
          size: sizeLabel,
          color: selectedColor,
          customization: customizationPayload,
        });
      }
    }

    if (entries.length === 0) return;
    onAddItemsToCart(entries);
  };

  const garmentHex = resolveColorHex(selectedColor, customizationConfig.colors);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10 pb-20">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-2 text-sm font-medium text-[#006D77] hover:underline mb-6 cursor-pointer"
      >
        <ArrowLeft className="w-4 h-4" aria-hidden="true" />
        <span>Back to Catalog</span>
      </button>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
        {/* Left Sticky Column: Product Image & Live Preview */}
        <div className="lg:col-span-5 lg:sticky lg:top-24 space-y-4">
          <div className="aspect-[4/3] rounded-2xl overflow-hidden bg-white border border-[#D2E4E8]">
            <img
              src={product.image_url}
              alt={product.name}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          </div>

          {product.is_customizable && applyCustom && selectedTechnique && (
            <div className="p-4 sm:p-5 rounded-2xl bg-white border border-[#D2E4E8] space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[#0F292E]">
                  Live {selectedTechnique.name} Preview
                </span>
                <span className="font-mono text-[#006D77]">{placement}</span>
              </div>

              <div className="h-48 rounded-xl bg-[#EDF6F9] border border-[#D2E4E8] flex items-center justify-center p-4">
                <svg viewBox="0 0 220 160" className="w-full h-full max-w-[240px]" aria-label="Garment customization preview">
                  <path
                    d="M55 24 L82 14 C94 22 126 22 138 14 L165 24 L190 54 L168 72 L154 58 L154 146 L66 146 L66 58 L52 72 L30 54 Z"
                    fill={garmentHex}
                    stroke="#0F292E"
                    strokeOpacity="0.25"
                    strokeWidth="2"
                  />
                  <g
                    transform={
                      placement.toLowerCase().includes('left')
                        ? 'translate(120, 56)'
                        : placement.toLowerCase().includes('sleeve')
                          ? 'translate(162, 46) scale(0.7)'
                          : 'translate(96, 62) scale(1.15)'
                    }
                  >
                    {artworkPreviewUrl ? (
                      <image href={artworkPreviewUrl} x="-8" y="-8" width="32" height="32" />
                    ) : (
                      <rect
                        x="0"
                        y="0"
                        width="24"
                        height="24"
                        rx="4"
                        fill={finishColor.hex}
                        fillOpacity="0.25"
                        stroke={finishColor.hex}
                        strokeWidth={selectedTechnique.name === 'Embroidery' ? '2' : '2.2'}
                        strokeDasharray={selectedTechnique.name === 'Embroidery' ? '3 1.5' : undefined}
                      />
                    )}
                  </g>
                </svg>
              </div>

              <p className="text-xs text-[#466369]">
                {selectedColor} · {selectedTechnique.name} on {placement} · {product.fabric_or_material}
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

          {/* 1. Circular Colour Swatch Selector (matching uploaded reference) */}
          <div className="space-y-2.5">
            <p className="text-xs font-semibold tracking-wider text-[#466369]">COLOUR</p>
            <div className="flex flex-wrap items-center gap-2.5">
              {product.available_colors.map((colorName) => {
                const hex = resolveColorHex(colorName, customizationConfig.colors);
                const selected = selectedColor === colorName;
                return (
                  <button
                    key={colorName}
                    type="button"
                    onClick={() => setSelectedColor(colorName)}
                    title={colorName}
                    aria-label={`Select colour ${colorName}`}
                    aria-pressed={selected}
                    className={`w-8 h-8 rounded-full transition-transform cursor-pointer flex items-center justify-center ${
                      selected
                        ? 'ring-2 ring-[#006D77] ring-offset-2 scale-105'
                        : 'border border-[#C6DCE1] hover:scale-105'
                    }`}
                    style={{ backgroundColor: hex }}
                  />
                );
              })}
              <span className="ml-1 text-sm font-medium text-[#0F292E]">{selectedColor}</span>
            </div>
          </div>

          {/* 2. Size × Quantity Numeric Selector */}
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

              {/* Clean Placement, Finish Shade & Artwork Upload (No Design Motif / Custom Text) */}
              {applyCustom && selectedTechnique && (
                <div className="p-4 rounded-xl bg-[#EDF6F9] border border-[#D2E4E8] space-y-4">
                  <div>
                    <label className="block text-xs font-medium text-[#0F292E] mb-1.5">
                      Placement
                    </label>
                    <div className="flex flex-wrap gap-2">
                      {placements.map((p) => (
                        <button
                          key={p}
                          type="button"
                          onClick={() => setPlacement(p)}
                          className={`px-3 py-2 min-h-[38px] text-xs font-medium rounded-lg border cursor-pointer ${
                            placement === p
                              ? 'bg-[#006D77] text-white border-[#006D77]'
                              : 'bg-white text-[#0F292E] border-[#D2E4E8]'
                          }`}
                        >
                          {p}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div className="space-y-1.5">
                      <span className="block text-xs font-medium text-[#0F292E]">
                        Print / Thread Colour ({finishColor.name})
                      </span>
                      <div className="flex flex-wrap items-center gap-2">
                        {customizationConfig.colors.slice(0, 8).map((sw) => (
                          <button
                            key={sw.name}
                            type="button"
                            onClick={() => setFinishColor(sw)}
                            title={sw.name}
                            className={`w-7 h-7 rounded-full cursor-pointer ${
                              finishColor.name === sw.name
                                ? 'ring-2 ring-[#006D77] ring-offset-2'
                                : 'border border-[#C6DCE1]'
                            }`}
                            style={{ backgroundColor: sw.hex }}
                          />
                        ))}
                      </div>
                    </div>

                    <label className="inline-flex items-center gap-2 px-3.5 py-2.5 min-h-[40px] rounded-lg bg-white border border-[#D2E4E8] text-xs font-semibold text-[#006D77] hover:bg-[#FFDDD2]/40 cursor-pointer">
                      <Upload className="w-4 h-4" aria-hidden="true" />
                      <span>{artworkName ? artworkName.slice(0, 22) : 'Upload Artwork File'}</span>
                      <input type="file" accept="image/*" onChange={handleFileUpload} className="sr-only" />
                    </label>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Add to Bag Row */}
          <div className="pt-4 border-t border-[#D2E4E8] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <p className="text-xl font-semibold text-[#0F292E] font-mono tabular-nums">
                {formatINR(grandTotal)}
              </p>
              <p className="text-xs text-[#466369]">
                {totalSelectedQty > 0
                  ? `${totalSelectedQty} piece${totalSelectedQty > 1 ? 's' : ''} across selected sizes`
                  : 'Select at least 1 size quantity above'}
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
    </div>
  );
}
