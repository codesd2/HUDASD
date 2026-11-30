import { ArrowRight } from 'lucide-react';
import { ProductCategory } from '../types';

interface HeroSectionProps {
  onSelectCategory: (cat: ProductCategory | 'all') => void;
  onOpenCustomProduct: () => void;
}

export function HeroSection({ onSelectCategory, onOpenCustomProduct }: HeroSectionProps) {
  return (
    <section className="bg-white border-b border-[#D2E4E8]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-10 lg:py-12">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-12 items-stretch">
          {/* Editorial Copy Column */}
          <div className="lg:col-span-5 flex flex-col justify-between py-1">
            <div>
              <p className="text-[11px] sm:text-xs font-medium tracking-wider text-[#006D77] mb-2 sm:mb-3">
                Handloom Sarees · Customization · Jewellery
              </p>
              <h1
                className="text-2xl sm:text-4xl lg:text-[2.75rem] font-semibold leading-[1.12] tracking-tight text-[#0F292E]"
                style={{ fontFamily: 'var(--font-display)', textWrap: 'balance' }}
              >
                Heirloom textiles and custom craft, tailored to every occasion.
              </h1>
              <p className="mt-3 sm:mt-4 text-sm sm:text-base leading-relaxed text-[#466369] max-w-xl">
                Explore pure Varanasi silks, customizable apparel with DTG, puff, embroidery, glitter, and
                metallic finishes, and handcrafted Kundan jewellery — with instant UPI QR or 25% advance COD
                checkout.
              </p>
            </div>

            <div className="mt-5 sm:mt-8 grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2.5 sm:gap-3">
              <button
                type="button"
                onClick={() => onSelectCategory('all')}
                className="inline-flex items-center justify-center gap-2 px-4 sm:px-5 py-3 min-h-[44px] rounded-xl bg-[#006D77] text-white text-xs sm:text-sm font-semibold hover:bg-[#00575F] transition-colors cursor-pointer whitespace-nowrap"
              >
                <span>Shop Collections</span>
                <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={onOpenCustomProduct}
                className="inline-flex items-center justify-center gap-2 px-4 sm:px-5 py-3 min-h-[44px] rounded-xl bg-[#FFDDD2] text-[#0F292E] text-xs sm:text-sm font-semibold hover:bg-[#f5cbbd] transition-colors cursor-pointer whitespace-nowrap"
              >
                <span>Customization</span>
              </button>
            </div>
          </div>

          {/* 3:2 Editorial Brand & Collection Showcase */}
          <div className="lg:col-span-7">
            <div className="relative aspect-[3/2] lg:aspect-auto lg:h-full min-h-[220px] lg:min-h-[320px] rounded-2xl overflow-hidden bg-[#FBF1DF] border border-[#D2E4E8]">
              <img
                src="/assets/aistudio/Vastrotam__Tradition_in_Every_Detail_95beda48.png"
                alt="Vastrotam showcase featuring Banarasi silk saree, custom branded apparel, and Kundan temple jewellery"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover object-center"
              />
              <div className="absolute inset-x-0 bottom-0 h-16 sm:h-20 bg-gradient-to-t from-[#0F292E]/85 via-[#0F292E]/40 to-transparent flex items-end p-3.5 sm:p-5">
                <p className="text-[11px] sm:text-sm text-white font-medium">
                  Jaipur &amp; Varanasi Craft Atelier · City-wise delivery · Live order tracking
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
