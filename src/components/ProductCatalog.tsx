import { ArrowRight, ChevronLeft, ChevronRight, Search, SlidersHorizontal } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { formatINR } from '../lib/api';
import { FrontpageConfig, Product, ProductCategory, PromoTone } from '../types';

export type CatalogTab = 'all' | 'sarees' | 'customization' | 'jewellery';

interface ProductCatalogProps {
  products: Product[];
  loading: boolean;
  selectedCategory: CatalogTab;
  onSelectCategory: (cat: CatalogTab) => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  frontpageConfig: FrontpageConfig;
  onOpenProduct: (product: Product) => void;
  onQuickAdd: (product: Product) => void;
}

const CATEGORIES: Array<{ id: CatalogTab; label: string }> = [
  { id: 'all', label: 'All Collections' },
  { id: 'sarees', label: 'Sarees' },
  { id: 'customization', label: 'Customization' },
  { id: 'jewellery', label: 'Jewellery' },
];

const CATEGORY_LABELS: Record<ProductCategory, string> = {
  sarees: 'Sarees',
  customization: 'Customization',
  jewellery: 'Jewellery',
};

const FEATURED_SECTIONS: Array<{
  category: ProductCategory;
  title: string;
  subtitle: string;
}> = [
  {
    category: 'sarees',
    title: 'Sarees',
    subtitle: 'Handwoven Banarasi silk, Chanderi tissue, and kora organza drapes.',
  },
  {
    category: 'jewellery',
    title: 'Jewellery',
    subtitle: 'Hand-set Kundan chokers, temple jhumkas, and meenakari pieces.',
  },
  {
    category: 'customization',
    title: 'Customization',
    subtitle: 'Tailored apparel with DTG, Puff Print, Embroidery, Glitter, and Metallic finishes.',
  },
];

function getBubbleClasses(tone: PromoTone): string {
  if (tone === 'teal') return 'bg-[#006D77] text-white';
  if (tone === 'peach') return 'bg-[#FFDDD2] text-[#0F292E] border border-[#E29578]';
  return 'bg-[#B85A3A] text-white';
}

interface CarouselRowProps {
  title: string;
  subtitle: string;
  items: Product[];
  resetKey: string;
  onViewAll?: () => void;
  viewAllLabel?: string;
  onOpenProduct: (product: Product) => void;
  onQuickAdd: (product: Product) => void;
}

function ProductCarouselRow({
  title,
  subtitle,
  items,
  resetKey,
  onViewAll,
  viewAllLabel,
  onOpenProduct,
  onQuickAdd,
}: CarouselRowProps) {
  const carouselRef = useRef<HTMLDivElement | null>(null);
  const [canScrollPrev, setCanScrollPrev] = useState(false);
  const [canScrollNext, setCanScrollNext] = useState(false);
  const [activeDot, setActiveDot] = useState(0);
  const [dotCount, setDotCount] = useState(1);

  const updateScrollState = () => {
    const el = carouselRef.current;
    if (!el) return;
    const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
    setCanScrollPrev(el.scrollLeft > 8);
    setCanScrollNext(el.scrollLeft < maxScroll - 8);

    const visiblePages = Math.max(1, Math.ceil(el.scrollWidth / Math.max(1, el.clientWidth)));
    setDotCount(visiblePages);
    if (maxScroll <= 0) {
      setActiveDot(0);
    } else {
      const progress = el.scrollLeft / maxScroll;
      setActiveDot(Math.min(visiblePages - 1, Math.round(progress * (visiblePages - 1))));
    }
  };

  useEffect(() => {
    if (carouselRef.current) {
      carouselRef.current.scrollTo({ left: 0, behavior: 'auto' });
    }
    const timer = window.setTimeout(updateScrollState, 40);
    return () => window.clearTimeout(timer);
  }, [resetKey, items.length]);

  useEffect(() => {
    const onResize = () => updateScrollState();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const scrollCarousel = (direction: -1 | 1) => {
    const el = carouselRef.current;
    if (!el) return;
    const step = Math.max(280, el.clientWidth * 0.85);
    el.scrollBy({ left: direction * step, behavior: 'smooth' });
  };

  const scrollToDot = (idx: number) => {
    const el = carouselRef.current;
    if (!el || dotCount <= 1) return;
    const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
    const target = (idx / (dotCount - 1)) * maxScroll;
    el.scrollTo({ left: target, behavior: 'smooth' });
  };

  if (items.length === 0) return null;

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <div className="flex items-center gap-3 flex-wrap">
            <h3
              className="text-lg sm:text-xl font-semibold text-[#0F292E]"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              {title}
            </h3>
            {onViewAll && viewAllLabel && (
              <button
                type="button"
                onClick={onViewAll}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#006D77] hover:underline cursor-pointer whitespace-nowrap"
              >
                <span>{viewAllLabel}</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
          <p className="mt-0.5 text-xs sm:text-sm text-[#466369]">{subtitle}</p>
        </div>

        <div className="flex items-center gap-2 shrink-0 self-end">
          <span className="text-xs font-mono tabular-nums text-[#466369] mr-1">
            {items.length} {items.length === 1 ? 'item' : 'items'}
          </span>
          <button
            type="button"
            onClick={() => scrollCarousel(-1)}
            disabled={!canScrollPrev}
            aria-label={`Previous ${title} products`}
            className="w-10 h-10 rounded-full bg-white border border-[#D2E4E8] flex items-center justify-center text-[#0F292E] hover:border-[#006D77] hover:text-[#006D77] disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            <ChevronLeft className="w-5 h-5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => scrollCarousel(1)}
            disabled={!canScrollNext}
            aria-label={`Next ${title} products`}
            className="w-10 h-10 rounded-full bg-white border border-[#D2E4E8] flex items-center justify-center text-[#0F292E] hover:border-[#006D77] hover:text-[#006D77] disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            <ChevronRight className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div
        ref={carouselRef}
        onScroll={updateScrollState}
        role="region"
        aria-label={`${title} product carousel`}
        className="flex gap-6 overflow-x-auto snap-x snap-mandatory scroll-smooth no-scrollbar pb-2"
      >
        {items.map((product) => (
          <article
            key={product.id}
            className="w-[86%] sm:w-[calc(50%-12px)] lg:w-[calc(33.333%-16px)] shrink-0 snap-start bg-white rounded-xl border border-[#D2E4E8] overflow-hidden flex flex-col transition-transform duration-200 hover:-translate-y-0.5 hover:shadow-md"
          >
            <div className="relative">
              {product.promo_badge && (
                <span
                  className={`absolute top-3 left-3 z-10 inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold leading-none tracking-wide shadow-sm ${getBubbleClasses(
                    product.promo_tone
                  )}`}
                >
                  {product.promo_badge}
                </span>
              )}

              <button
                type="button"
                onClick={() => onOpenProduct(product)}
                className="block w-full aspect-[4/3] bg-[#EDF6F9] overflow-hidden cursor-pointer focus-visible:outline-2 focus-visible:outline-[#006D77]"
              >
                <img
                  src={product.image_url}
                  alt={product.name}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover object-center transition-transform duration-300 hover:scale-[1.03]"
                />
              </button>
            </div>

            <div className="p-5 flex-1 flex flex-col justify-between gap-4">
              <div>
                <div className="flex items-center flex-wrap gap-1.5 text-xs text-[#466369]">
                  <span className="font-medium text-[#006D77]">
                    {CATEGORY_LABELS[product.category] || 'Customization'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{product.subcategory}</span>
                  {product.stock <= 10 && product.stock > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-[#B85A3A] font-medium">{product.stock} left</span>
                    </>
                  )}
                  {product.stock === 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-red-700 font-medium">Sold out</span>
                    </>
                  )}
                </div>

                <h4 className="mt-1.5 text-base font-semibold text-[#0F292E] leading-snug">
                  <button
                    type="button"
                    onClick={() => onOpenProduct(product)}
                    className="text-left hover:text-[#006D77] transition-colors cursor-pointer"
                  >
                    {product.name}
                  </button>
                </h4>

                <p className="mt-1.5 text-sm text-[#466369] line-clamp-2 leading-relaxed">
                  {product.description}
                </p>
              </div>

              <div className="pt-3 border-t border-[#EDF6F9] flex items-center justify-between gap-3">
                <div>
                  <div className="flex items-baseline gap-2 flex-wrap">
                    <p className="text-base font-semibold text-[#0F292E] tabular-nums font-mono">
                      {formatINR(product.price)}
                    </p>
                    {product.compare_at_price && product.compare_at_price > product.price && (
                      <p className="text-xs text-[#6B858B] line-through tabular-nums font-mono">
                        {formatINR(product.compare_at_price)}
                      </p>
                    )}
                  </div>
                  <p className="text-xs text-[#466369]">
                    {product.is_customizable
                      ? 'Customization available'
                      : product.fabric_or_material.split(',')[0]}
                  </p>
                </div>

                {product.is_customizable ? (
                  <button
                    type="button"
                    disabled={product.stock === 0}
                    onClick={() => onOpenProduct(product)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-lg bg-[#FFDDD2] text-[#0F292E] text-xs sm:text-sm font-semibold hover:bg-[#f7cdbf] disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Customize</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={product.stock === 0}
                    onClick={() => onQuickAdd(product)}
                    className="inline-flex items-center px-3.5 py-2 min-h-[40px] rounded-lg bg-[#006D77] text-white text-xs sm:text-sm font-medium hover:bg-[#00575F] disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {product.stock === 0 ? 'Out of Stock' : 'Add to Bag'}
                  </button>
                )}
              </div>
            </div>
          </article>
        ))}
      </div>

      {dotCount > 1 && (
        <div className="flex items-center justify-center gap-2" aria-label={`${title} carousel pagination`}>
          {Array.from({ length: dotCount }).map((_, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => scrollToDot(idx)}
              aria-label={`Go to ${title} slide ${idx + 1}`}
              className={`h-2 rounded-full transition-all cursor-pointer ${
                activeDot === idx ? 'w-6 bg-[#006D77]' : 'w-2 bg-[#83C5BE]/60 hover:bg-[#83C5BE]'
              }`}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export function ProductCatalog({
  products,
  loading,
  selectedCategory,
  onSelectCategory,
  searchQuery,
  onSearchChange,
  frontpageConfig,
  onOpenProduct,
  onQuickAdd,
}: ProductCatalogProps) {
  const isSearching = searchQuery.trim().length > 0;
  const showThreeFeaturedCollections = selectedCategory === 'all' && !isSearching;

  const singleTabTitle =
    isSearching
      ? `Search Results (${products.length})`
      : selectedCategory === 'sarees'
        ? 'Handloom Sarees'
        : selectedCategory === 'customization'
          ? 'Customization Studio'
          : 'Heirloom Jewellery';

  const singleTabSubtitle =
    isSearching
      ? `Showing matches for "${searchQuery.trim()}"`
      : selectedCategory === 'sarees'
        ? 'Pure Banarasi silk, Chanderi tissue, and handwoven kora organza drapes.'
        : selectedCategory === 'customization'
          ? 'Choose your garment, colour, size quantities, and DTG, Puff, Embroidery, Glitter, or Metallic finish.'
          : 'Hand-set Kundan chokers, temple jhumkas, and meenakari pieces.';

  return (
    <section id="catalog-section" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-12">
      {/* Toolbar: All Collections + Sarees + Customization + Jewellery Tabs & Search */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 pb-6 border-b border-[#D2E4E8]">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 lg:pb-0">
          <div className="inline-flex items-center gap-1 p-1 bg-white border border-[#D2E4E8] rounded-lg">
            {CATEGORIES.map((cat) => {
              const active = selectedCategory === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => onSelectCategory(cat.id)}
                  className={`px-3.5 py-2 min-h-[38px] text-xs sm:text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-[#006D77] text-white'
                      : 'text-[#39575D] hover:text-[#0F292E] hover:bg-[#EDF6F9]'
                  }`}
                >
                  {cat.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="relative w-full lg:w-72 shrink-0">
          <Search className="w-4 h-4 text-[#466369] absolute left-3.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search sarees, apparel, jewellery..."
            aria-label="Search catalog"
            className="w-full pl-10 pr-4 py-2.5 min-h-[42px] rounded-lg bg-white border border-[#D2E4E8] text-sm text-[#0F292E] placeholder:text-[#6B858B] focus:outline-none focus:border-[#006D77]"
          />
        </div>
      </div>

      {/* Loading Skeleton */}
      {loading && (
        <div className="mt-8 flex gap-6 overflow-hidden">
          {[1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="w-[86%] sm:w-[calc(50%-12px)] lg:w-[calc(33.333%-16px)] shrink-0 bg-white rounded-xl border border-[#D2E4E8] overflow-hidden animate-pulse"
            >
              <div className="aspect-[4/3] bg-[#DFECEF]" />
              <div className="p-5 space-y-3">
                <div className="h-3 w-28 bg-[#DFECEF] rounded" />
                <div className="h-5 w-3/4 bg-[#DFECEF] rounded" />
                <div className="h-4 w-1/3 bg-[#DFECEF] rounded" />
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Empty State */}
      {!loading && products.length === 0 && (
        <div className="mt-8 bg-white rounded-xl border border-[#D2E4E8] p-10 text-center">
          <p className="text-lg font-semibold text-[#0F292E]" style={{ fontFamily: 'var(--font-display)' }}>
            No matching pieces found
          </p>
          <p className="mt-2 text-sm text-[#466369]">
            Try clearing your search or switching back to all collections.
          </p>
          <button
            type="button"
            onClick={() => {
              onSelectCategory('all');
              onSearchChange('');
            }}
            className="mt-5 px-4 py-2.5 rounded-lg bg-[#006D77] text-white text-sm font-medium hover:bg-[#00575F] cursor-pointer"
          >
            Reset Filters
          </button>
        </div>
      )}

      {/* Frontpage: 3 Featured Collections Carousels (Sarees, Jewellery & Customization) */}
      {!loading && products.length > 0 && showThreeFeaturedCollections && (
        <div className="mt-8 space-y-10">
          <div>
            <h2
              className="text-2xl sm:text-3xl font-semibold text-[#0F292E]"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              {frontpageConfig.sectionTitle}
            </h2>
            <p className="mt-1 text-sm text-[#466369]">{frontpageConfig.sectionSubtitle}</p>
          </div>

          {FEATURED_SECTIONS.map((sec) => {
            const catItems = products.filter((p) => p.category === sec.category);
            if (catItems.length === 0) return null;
            return (
              <ProductCarouselRow
                key={sec.category}
                title={sec.title}
                subtitle={sec.subtitle}
                items={catItems}
                resetKey={`all-${sec.category}-${frontpageConfig.allTabMode}`}
                onViewAll={() => {
                  onSelectCategory(sec.category);
                  document.getElementById('catalog-section')?.scrollIntoView({ behavior: 'smooth' });
                }}
                viewAllLabel={`View all ${sec.title}`}
                onOpenProduct={onOpenProduct}
                onQuickAdd={onQuickAdd}
              />
            );
          })}
        </div>
      )}

      {/* Individual Category Tab or Search Carousel (3-product desktop display) */}
      {!loading && products.length > 0 && !showThreeFeaturedCollections && (
        <div className="mt-8">
          <ProductCarouselRow
            title={singleTabTitle}
            subtitle={singleTabSubtitle}
            items={products}
            resetKey={`${selectedCategory}-${searchQuery}`}
            onOpenProduct={onOpenProduct}
            onQuickAdd={onQuickAdd}
          />
        </div>
      )}
    </section>
  );
}
