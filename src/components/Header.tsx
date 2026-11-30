import { Menu, ShoppingBag, X } from 'lucide-react';
import { useState } from 'react';

export type AppView = 'storefront' | 'product' | 'tracking' | 'profile' | 'checkout' | 'admin';

interface HeaderProps {
  activeView: AppView;
  onNavigate: (view: AppView) => void;
  cartCount: number;
  onOpenCart: () => void;
}

const NAV_ITEMS: Array<{ id: AppView; label: string }> = [
  { id: 'storefront', label: 'Home' },
  { id: 'tracking', label: 'Track Order' },
  { id: 'profile', label: 'Profile' },
  { id: 'admin', label: 'Admin' },
];

export function Header({ activeView, onNavigate, cartCount, onOpenCart }: HeaderProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const handleSelect = (view: AppView) => {
    onNavigate(view);
    setMobileMenuOpen(false);
  };

  return (
    <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-[#D2E4E8]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-14 md:h-16 flex items-center justify-between gap-3 md:gap-8">
        {/* Zone 1: Vastrotam Logo + Single-line Brand Wordmark */}
        <button
          type="button"
          onClick={() => handleSelect('storefront')}
          className="inline-flex items-center gap-2.5 text-xl sm:text-2xl font-semibold tracking-tight text-[#006D77] whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#006D77] rounded"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          <img
            src="/vastrotam-logo.svg"
            alt="Vastrotam logo"
            className="w-8 h-8 md:w-9 md:h-9 rounded-lg shrink-0"
          />
          <span>Vastrotam</span>
        </button>

        {/* Zone 2: Concise single-line text links */}
        <nav aria-label="Primary Navigation" className="hidden md:flex items-center gap-7 text-sm font-medium">
          {NAV_ITEMS.map((item) => {
            const isActive = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelect(item.id)}
                className={`py-1 whitespace-nowrap shrink-0 cursor-pointer transition-colors border-b-2 focus-visible:outline-2 focus-visible:outline-[#006D77] ${
                  isActive
                    ? 'text-[#006D77] border-[#006D77] font-semibold'
                    : 'text-[#39575D] border-transparent hover:text-[#006D77] hover:border-[#83C5BE]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Primary Action + Mobile Menu Trigger */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenCart}
            className="inline-flex items-center gap-2 px-3.5 sm:px-4 py-2 min-h-[38px] md:min-h-[40px] rounded-lg bg-[#006D77] text-white text-xs sm:text-sm font-medium hover:bg-[#00575F] transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#006D77]"
          >
            <ShoppingBag className="w-4 h-4" aria-hidden="true" />
            <span>Bag</span>
            <span className="font-mono tabular-nums text-xs bg-white/15 px-1.5 py-0.5 rounded">
              {cartCount}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setMobileMenuOpen((v) => !v)}
            aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={mobileMenuOpen}
            className="md:hidden inline-flex items-center justify-center w-10 h-10 rounded-lg border border-[#D2E4E8] text-[#0F292E] hover:bg-[#EDF6F9] cursor-pointer"
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="md:hidden bg-white border-b border-[#D2E4E8] px-4 py-3 space-y-1">
          {NAV_ITEMS.map((item) => {
            const isActive = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelect(item.id)}
                className={`w-full text-left px-3 py-3 min-h-[44px] rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-[#EDF6F9] text-[#006D77] font-semibold'
                    : 'text-[#0F292E] hover:bg-[#EDF6F9]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      )}
    </header>
  );
}
