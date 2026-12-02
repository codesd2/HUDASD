import { ArrowRight, ChevronDown, ChevronLeft, ChevronRight, Search, SlidersHorizontal, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { formatINR } from '../lib/api';
import { getImageFocalStyle } from '../lib/imageFocal';
import {
  CatalogTab,
  CategoryDefinition,
  CategoryTabItem,
  FrontpageConfig,
  Product,
  ProductCategory,
  PromoTone,
} from '../types';

export type { CatalogTab };

interface ProductCatalogProps {
  products: Product[];
  loading: boolean;
  selectedCategory: CatalogTab;
  onSelectCategory: (cat: CatalogTab) => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  frontpageConfig: FrontpageConfig;
  categories?: CategoryDefinition[];
  onOpenProduct: (product: Product) => void;
  onQuickAdd: (product: Product) => void;
}

const DEFAULT_TABS: CategoryTabItem[] = [
  {
    id: 'all',
    label: 'All Collections',
    image_url: '/src/assets/images/hero_kora_zari_1795444899389.jpg',
  },
  {
    id: 'sarees',
    label: 'Sarees',
    image_url: '/src/assets/images/product_banarasi_saree_1795444899339.jpg',
  },
  {
    id: 'customization',
    label: 'Customization',
    image_url: '/src/assets/images/product_mens_printable_1795444900163.jpg',
  },
  {
    id: 'jewellery',
    label: 'Jewellery',
    image_url: '/src/assets/images/product_heirloom_jewellery_1795444899445.jpg',
  },
];

const TAB_SUBTITLES: Record<CatalogTab, string> = {
  all: 'Curated Atelier',
  sarees: 'Silk & Organza',
  customization: 'Prints & Stitch',
  jewellery: 'Kundan & Temple',
};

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
  categoryLabelMap: Record<string, string>;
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
  categoryLabelMap,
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

  const itemsSignature = items.map((p) => `${p.id}:${p.featured_order}`).join('|');

  const updateScrollState = useCallback(() => {
    const el = carouselRef.current;
    if (!el) return;
    const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
    if (maxScroll <= 8) {
      setCanScrollPrev(false);
      setCanScrollNext(false);
      setDotCount(1);
      setActiveDot(0);
      return;
    }

    setCanScrollPrev(el.scrollLeft > 8);
    setCanScrollNext(el.scrollLeft < maxScroll - 8);

    const visiblePages = Math.max(2, Math.ceil((el.scrollWidth - 8) / Math.max(1, el.clientWidth)));
    setDotCount(visiblePages);
    const progress = el.scrollLeft / maxScroll;
    setActiveDot(Math.min(visiblePages - 1, Math.round(progress * (visiblePages - 1))));
  }, []);

  useEffect(() => {
    if (carouselRef.current) {
      carouselRef.current.scrollTo({ left: 0, behavior: 'auto' });
    }
    const timer = window.setTimeout(updateScrollState, 50);
    return () => window.clearTimeout(timer);
  }, [resetKey, itemsSignature, updateScrollState]);

  useEffect(() => {
    const el = carouselRef.current;
    const onResize = () => updateScrollState();
    window.addEventListener('resize', onResize);

    let observer: ResizeObserver | null = null;
    if (el && typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => updateScrollState());
      observer.observe(el);
    }

    return () => {
      window.removeEventListener('resize', onResize);
      observer?.disconnect();
    };
  }, [updateScrollState]);

  const scrollCarousel = (direction: -1 | 1) => {
    const el = carouselRef.current;
    if (!el) return;
    const step = Math.max(260, el.clientWidth * 0.85);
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
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5 flex-wrap">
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
          <p className="mt-0.5 text-xs sm:text-sm text-[#466369] line-clamp-2 sm:line-clamp-none">{subtitle}</p>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <span className="hidden sm:inline text-xs font-mono tabular-nums text-[#466369] mr-1">
            {items.length} {items.length === 1 ? 'item' : 'items'}
          </span>
          <button
            type="button"
            onClick={() => scrollCarousel(-1)}
            disabled={!canScrollPrev}
            aria-label={`Previous ${title} products`}
            className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-white border border-[#D2E4E8] flex items-center justify-center text-[#0F292E] hover:border-[#006D77] hover:text-[#006D77] disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4 sm:w-5 sm:h-5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => scrollCarousel(1)}
            disabled={!canScrollNext}
            aria-label={`Next ${title} products`}
            className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-white border border-[#D2E4E8] flex items-center justify-center text-[#0F292E] hover:border-[#006D77] hover:text-[#006D77] disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            <ChevronRight className="w-4 h-4 sm:w-5 sm:h-5" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div
        ref={carouselRef}
        onScroll={updateScrollState}
        role="region"
        aria-label={`${title} product carousel`}
        className="flex gap-4 sm:gap-6 overflow-x-auto snap-x snap-mandatory scroll-smooth no-scrollbar pb-2"
      >
        {items.map((product) => (
          <article
            key={product.id}
            className="w-[78%] sm:w-[calc(50%-12px)] lg:w-[calc(33.333%-16px)] shrink-0 snap-start bg-white rounded-2xl sm:rounded-xl border border-[#D2E4E8] overflow-hidden flex flex-col transition-transform duration-200 hover:-translate-y-0.5 hover:shadow-md"
          >
            <div className="relative">
              {product.promo_badge && (
                <span
                  className={`absolute top-2.5 left-2.5 sm:top-3 sm:left-3 z-10 inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold leading-none tracking-wide shadow-sm ${getBubbleClasses(
                    product.promo_tone
                  )}`}
                >
                  {product.promo_badge}
                </span>
              )}

              <button
                type="button"
                onClick={() => onOpenProduct(product)}
                className="group block w-full aspect-[4/3] bg-[#EDF6F9] overflow-hidden cursor-pointer focus-visible:outline-2 focus-visible:outline-[#006D77]"
              >
                <div className="w-full h-full transition-transform duration-300 group-hover:scale-[1.03]">
                  <img
                    src={product.image_url}
                    alt={product.name}
                    referrerPolicy="no-referrer"
                    style={getImageFocalStyle(product.image_focal_point)}
                    className="w-full h-full object-cover"
                  />
                </div>
              </button>
            </div>

            <div className="p-4 sm:p-5 flex-1 flex flex-col justify-between gap-3 sm:gap-4">
              <div>
                <div className="flex items-center flex-wrap gap-1.5 text-[11px] sm:text-xs text-[#466369]">
                  <span className="font-medium text-[#006D77]">
                    {categoryLabelMap[product.category] || CATEGORY_LABELS[product.category] || product.category}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="truncate">{product.subcategory}</span>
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

                <h4 className="mt-1 text-sm sm:text-base font-semibold text-[#0F292E] leading-snug">
                  <button
                    type="button"
                    onClick={() => onOpenProduct(product)}
                    className="text-left hover:text-[#006D77] transition-colors cursor-pointer line-clamp-2"
                  >
                    {product.name}
                  </button>
                </h4>

                <p className="mt-1 text-xs sm:text-sm text-[#466369] line-clamp-2 leading-relaxed">
                  {product.description}
                </p>
              </div>

              <div className="pt-3 border-t border-[#EDF6F9] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3">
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
                  <p className="text-[11px] sm:text-xs text-[#466369] truncate">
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
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 min-h-[44px] sm:min-h-[40px] rounded-xl sm:rounded-lg bg-[#FFDDD2] text-[#0F292E] text-xs sm:text-sm font-semibold hover:bg-[#f7cdbf] disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Customize</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={product.stock === 0}
                    onClick={() => onQuickAdd(product)}
                    className="w-full sm:w-auto inline-flex items-center justify-center px-3.5 py-2.5 min-h-[44px] sm:min-h-[40px] rounded-xl sm:rounded-lg bg-[#006D77] text-white text-xs sm:text-sm font-medium hover:bg-[#00575F] disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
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
  categories,
  onOpenProduct,
  onQuickAdd,
}: ProductCatalogProps) {
  const categoryTabs = useMemo<CategoryTabItem[]>(() => {
    const base =
      frontpageConfig.categoryTabs && frontpageConfig.categoryTabs.length > 0
        ? [...frontpageConfig.categoryTabs]
        : [...DEFAULT_TABS];
    if (categories && categories.length > 0) {
      for (const cat of categories) {
        if (!base.some((t) => t.id === cat.slug)) {
          base.push({
            id: cat.slug,
            label: cat.label,
            image_url: cat.image_url || '/src/assets/images/hero_kora_zari_1795444899389.jpg',
          });
        }
      }
    }
    return base;
  }, [frontpageConfig.categoryTabs, categories]);

  const categoryLabelMap = useMemo<Record<string, string>>(() => {
    const map: Record<string, string> = { ...CATEGORY_LABELS };
    for (const tab of categoryTabs) {
      if (tab.id !== 'all') map[tab.id] = tab.label;
    }
    for (const cat of categories || []) {
      map[cat.slug] = cat.label;
    }
    return map;
  }, [categoryTabs, categories]);

  const featuredSections = useMemo(() => {
    const base = [...FEATURED_SECTIONS];
    for (const cat of categories || []) {
      if (!base.some((sec) => sec.category === cat.slug)) {
        base.push({
          category: cat.slug,
          title: cat.label,
          subtitle: `Explore curated ${cat.label.toLowerCase()} pieces from Vastrotam.`,
        });
      }
    }
    return base.map((sec) => ({
      ...sec,
      title: categoryLabelMap[sec.category] || sec.title,
    }));
  }, [categories, categoryLabelMap]);

  const isSearching = searchQuery.trim().length > 0;
  const showThreeFeaturedCollections = selectedCategory === 'all' && !isSearching;

  const featuredProducts = useMemo(
    () =>
      products
        .filter((p) => p.is_featured)
        .sort((a, b) => a.featured_order - b.featured_order || b.created_at.localeCompare(a.created_at)),
    [products]
  );

  const activeTabObj = categoryTabs.find((t) => t.id === selectedCategory);
  const singleTabTitle = isSearching
    ? `Search Results (${products.length})`
    : selectedCategory === 'sarees'
      ? activeTabObj?.label || 'Handloom Sarees'
      : selectedCategory === 'customization'
        ? activeTabObj?.label || 'Customization Studio'
        : activeTabObj?.label || categoryLabelMap[selectedCategory] || 'Heirloom Collection';

  const singleTabSubtitle = isSearching
    ? `Showing matches for "${searchQuery.trim()}"${selectedCategory !== 'all' ? ` in ${activeTabObj?.label || selectedCategory}` : ''}`
    : selectedCategory === 'sarees'
      ? 'Pure Banarasi silk, Chanderi tissue, and handwoven kora organza drapes.'
      : selectedCategory === 'customization'
        ? 'Choose your garment, colour, size quantities, and DTG, Puff, Embroidery, Glitter, or Metallic finish.'
        : selectedCategory === 'jewellery'
          ? 'Hand-set Kundan chokers, temple jhumkas, and meenakari pieces.'
          : `Curated ${activeTabObj?.label || selectedCategory} pieces crafted for effortless pairing.`;

  return (
    <section id="catalog-section" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-7 sm:py-12">
      {/* 1. Square Visual Image Category Tabs (All Collections, Sarees, Customization, Jewellery) */}
      <div
        role="tablist"
        aria-label="Shop by collection"
        className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-5"
      >
        {categoryTabs.map((tab) => {
          const active = selectedCategory === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onSelectCategory(tab.id)}
              className={`relative aspect-square w-full rounded-2xl overflow-hidden text-left transition-all cursor-pointer group focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#006D77] ${
                active
                  ? 'ring-2 ring-[#006D77] ring-offset-2 ring-offset-[#EDF6F9] shadow-md'
                  : 'border border-[#D2E4E8] hover:border-[#006D77]/60 shadow-xs'
              }`}
            >
              <img
                src={tab.image_url}
                alt={tab.label}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover object-center transition-transform duration-300 group-hover:scale-105"
              />

              {/* Contrast Scrim */}
              <div
                className={`absolute inset-0 transition-opacity ${
                  active
                    ? 'bg-gradient-to-t from-[#004A52]/92 via-[#0F292E]/35 to-transparent'
                    : 'bg-gradient-to-t from-[#0F292E]/88 via-[#0F292E]/30 to-transparent'
                }`}
              />

              {/* Active Status Indicator */}
              {active && (
                <span className="absolute top-2.5 right-2.5 inline-flex items-center px-2 py-0.5 rounded-full bg-[#006D77] text-white text-[10px] font-semibold tracking-wide shadow-sm">
                  Selected
                </span>
              )}

              <div className="absolute inset-x-0 bottom-0 p-3 sm:p-4">
                <p className="text-[10px] sm:text-[11px] font-medium text-[#FFDDD2] tracking-wide">
                  {TAB_SUBTITLES[tab.id] || 'Curated Collection'}
                </p>
                <p
                  className="text-sm sm:text-lg font-semibold text-white leading-tight mt-0.5 truncate"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  {tab.label}
                </p>
              </div>
            </button>
          );
        })}
      </div>

      {/* 2. Search Bar with Dropdown Menu of Tabs directly below the square tabs */}
      <div className="mt-4 sm:mt-5 pb-6 border-b border-[#D2E4E8]">
        <div className="bg-white border border-[#D2E4E8] rounded-2xl p-1.5 sm:p-2 flex flex-col sm:flex-row items-stretch sm:items-center gap-1.5 sm:gap-2 shadow-xs">
          {/* Tab Dropdown Menu */}
          <div className="relative sm:w-56 shrink-0">
            <select
              value={selectedCategory}
              onChange={(e) => onSelectCategory(e.target.value as CatalogTab)}
              aria-label="Filter collection tab"
              className="w-full appearance-none pl-3.5 pr-9 py-2.5 min-h-[44px] rounded-xl bg-[#EDF6F9] border border-[#D2E4E8] text-xs sm:text-sm font-semibold text-[#0F292E] focus:outline-none focus:border-[#006D77] cursor-pointer"
            >
              {categoryTabs.map((tab) => (
                <option key={tab.id} value={tab.id}>
                  {tab.label}
                </option>
              ))}
            </select>
            <ChevronDown
              className="w-4 h-4 text-[#006D77] pointer-events-none absolute right-3 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
          </div>

          {/* Search Input */}
          <div className="relative flex-1">
            <Search
              className="w-4 h-4 text-[#466369] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search sarees, custom apparel, jewellery..."
              aria-label="Search catalog"
              className="w-full pl-10 pr-10 py-2.5 min-h-[44px] rounded-xl bg-white text-sm text-[#0F292E] placeholder:text-[#6B858B] focus:outline-none focus:ring-1 focus:ring-[#006D77]"
            />
            {searchQuery.trim().length > 0 && (
              <button
                type="button"
                onClick={() => onSearchChange('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg flex items-center justify-center text-[#466369] hover:text-[#0F292E] hover:bg-[#EDF6F9] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Loading Skeleton */}
      {loading && (
        <div className="mt-8 flex gap-4 sm:gap-6 overflow-hidden">
          {[1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="w-[78%] sm:w-[calc(50%-12px)] lg:w-[calc(33.333%-16px)] shrink-0 bg-white rounded-2xl sm:rounded-xl border border-[#D2E4E8] overflow-hidden animate-pulse"
            >
              <div className="aspect-[4/3] bg-[#DFECEF]" />
              <div className="p-4 sm:p-5 space-y-3">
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
        <div className="mt-8 bg-white rounded-2xl border border-[#D2E4E8] p-8 sm:p-10 text-center">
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
            className="mt-5 px-5 py-2.5 min-h-[44px] rounded-xl bg-[#006D77] text-white text-sm font-medium hover:bg-[#00575F] cursor-pointer"
          >
            Reset Filters
          </button>
        </div>
      )}

      {/* Frontpage: Admin-curated Featured Picks + Collection Carousels */}
      {!loading && products.length > 0 && showThreeFeaturedCollections && (
        <div className="mt-7 sm:mt-8 space-y-9 sm:space-y-10">
          <div>
            <h2
              className="text-2xl sm:text-3xl font-semibold text-[#0F292E]"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              {frontpageConfig.sectionTitle}
            </h2>
            <p className="mt-1 text-xs sm:text-sm text-[#466369]">{frontpageConfig.sectionSubtitle}</p>
          </div>

          {frontpageConfig.allTabMode === 'featured_only' ? (
            featuredProducts.length > 0 ? (
              <ProductCarouselRow
                title="Featured Selection"
                subtitle="Hand-picked pieces arranged by the Vastrotam studio."
                items={featuredProducts}
                resetKey={`featured-only-${featuredProducts.map((p) => `${p.id}:${p.featured_order}`).join(',')}`}
                categoryLabelMap={categoryLabelMap}
                onOpenProduct={onOpenProduct}
                onQuickAdd={onQuickAdd}
              />
            ) : (
              <div className="bg-white rounded-2xl border border-[#D2E4E8] p-8 text-center space-y-3">
                <p className="text-base font-semibold text-[#0F292E]" style={{ fontFamily: 'var(--font-display)' }}>
                  No featured products are selected yet
                </p>
                <p className="text-xs sm:text-sm text-[#466369]">
                  Explore individual collections below or select featured items from the Admin dashboard.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  {categoryTabs
                    .filter((t) => t.id !== 'all')
                    .map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => onSelectCategory(t.id)}
                        className="px-4 py-2 min-h-[40px] rounded-xl bg-[#EDF6F9] border border-[#D2E4E8] text-xs font-semibold text-[#006D77] hover:bg-[#dfeff4] cursor-pointer"
                      >
                        Browse {t.label}
                      </button>
                    ))}
                </div>
              </div>
            )
          ) : (
            <>
              {featuredProducts.length > 0 && (
                <ProductCarouselRow
                  title="Featured Picks"
                  subtitle="Curated highlights and studio offers ordered for this season."
                  items={featuredProducts}
                  resetKey={`featured-first-${featuredProducts.map((p) => `${p.id}:${p.featured_order}`).join(',')}`}
                  categoryLabelMap={categoryLabelMap}
                  onOpenProduct={onOpenProduct}
                  onQuickAdd={onQuickAdd}
                />
              )}

              {featuredSections.map((sec) => {
                const catItems = products.filter(
                  (p) => p.category === sec.category || (p.categories && p.categories.includes(sec.category))
                );
                if (catItems.length === 0) return null;
                return (
                  <ProductCarouselRow
                    key={sec.category}
                    title={sec.title}
                    subtitle={sec.subtitle}
                    items={catItems}
                    resetKey={`all-${sec.category}-${frontpageConfig.allTabMode}`}
                    categoryLabelMap={categoryLabelMap}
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
            </>
          )}
        </div>
      )}

      {/* Individual Category Tab or Search Carousel */}
      {!loading && products.length > 0 && !showThreeFeaturedCollections && (
        <div className="mt-7 sm:mt-8">
          <ProductCarouselRow
            title={singleTabTitle}
            subtitle={singleTabSubtitle}
            items={products}
            resetKey={`${selectedCategory}-${searchQuery}`}
            categoryLabelMap={categoryLabelMap}
            onOpenProduct={onOpenProduct}
            onQuickAdd={onQuickAdd}
          />
        </div>
      )}
    </section>
  );
}
