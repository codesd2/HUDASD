import { ArrowRight } from 'lucide-react';
import { ProductCategory } from '../types';

interface HeroSectionProps {
  onSelectCategory: (cat: ProductCategory | 'all') => void;
  onOpenCustomProduct: () => void;
}

export function HeroSection({ onSelectCategory, onOpenCustomProduct }: HeroSectionProps) {
  return (
    <section className="bg-white border-b border-[#D2E4E8]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 lg:py-14">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
          {/* Editorial Copy Column */}
          <div className="lg:col-span-5 flex flex-col justify-between py-2">
            <div>
              <p className="text-xs font-medium tracking-wider text-[#006D77] mb-3">
                Handloom Sarees · Customization · Jewellery
              </p>
              <h1
                className="text-3xl sm:text-4xl lg:text-[2.85rem] font-semibold leading-[1.12] tracking-tight text-[#0F292E]"
                style={{ fontFamily: 'var(--font-display)', textWrap: 'balance' }}
              >
                Heirloom textiles and custom craft, tailored to every occasion.
              </h1>
              <p className="mt-4 text-base leading-relaxed text-[#466369] max-w-xl">
                Explore pure Varanasi silks, customizable apparel with DTG, puff, embroidery, glitter, and
                metallic finishes, and handcrafted Kundan jewellery — with instant UPI QR or 25% advance COD
                checkout and real-time order updates.
              </p>
            </div>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => onSelectCategory('all')}
                className="inline-flex items-center gap-2 px-5 py-3 min-h-[44px] rounded-lg bg-[#006D77] text-white text-sm font-semibold hover:bg-[#00575F] transition-colors cursor-pointer whitespace-nowrap"
              >
                <span>Shop Collections</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={onOpenCustomProduct}
                className="inline-flex items-center gap-2 px-5 py-3 min-h-[44px] rounded-lg bg-[#FFDDD2] text-[#0F292E] text-sm font-semibold hover:bg-[#f5cbbd] transition-colors cursor-pointer whitespace-nowrap"
              >
                <span>Customization</span>
              </button>
            </div>
          </div>

          {/* 16:9 Editorial Still-Life Photography */}
          <div className="lg:col-span-7">
            <div className="relative h-64 sm:h-80 lg:h-full min-h-[280px] rounded-xl overflow-hidden bg-[#EDF6F9] border border-[#D2E4E8]">
              <img
                src="/src/assets/images/hero_kora_zari_1795444899389.jpg"
                alt="Handloom teal Banarasi silk saree, customized kurta, and Kundan jewellery"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover object-center"
              />
              <div className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-[#0F292E]/75 via-[#0F292E]/30 to-transparent flex items-end p-5">
                <p className="text-xs sm:text-sm text-white font-medium">
                  Jaipur &amp; Varanasi Craft Atelier · City-wise delivery rates · Live order tracking
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Clean 3-column category quick links strip */}
        <div className="mt-10 pt-8 border-t border-[#E4EFF2] grid grid-cols-1 sm:grid-cols-3 gap-4">
          {[
            { id: 'sarees' as const, title: 'Sarees', note: 'Banarasi, Chanderi & Organza', action: () => onSelectCategory('sarees') },
            { id: 'customization' as const, title: 'Customization', note: 'DTG, Puff, Embroidery, Glitter & Metallic', action: () => onSelectCategory('customization') },
            { id: 'jewellery' as const, title: 'Jewellery', note: 'Kundan, temple & meenakari', action: () => onSelectCategory('jewellery') },
          ].map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={cat.action}
              className="text-left p-4 rounded-xl bg-[#EDF6F9] hover:bg-[#FFDDD2]/55 border border-[#D2E4E8] transition-colors cursor-pointer group"
            >
              <p className="text-sm font-semibold text-[#0F292E] group-hover:text-[#006D77] transition-colors">
                {cat.title}
              </p>
              <p className="mt-1 text-xs text-[#466369]">{cat.note}</p>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
