import { Compass, Home, PackageSearch, ShoppingBag, User } from 'lucide-react';
import { AppView } from './Header';

interface MobileBottomNavProps {
  activeView: AppView;
  cartCount: number;
  onNavigate: (view: AppView) => void;
  onShopCatalog: () => void;
  onOpenCart: () => void;
}

export function MobileBottomNav({
  activeView,
  cartCount,
  onNavigate,
  onShopCatalog,
  onOpenCart,
}: MobileBottomNavProps) {
  return (
    <nav
      aria-label="Mobile Quick Navigation"
      className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-[#D2E4E8] shadow-[0_-4px_16px_rgba(15,41,46,0.06)] pb-[env(safe-area-inset-bottom)]"
    >
      <div className="grid grid-cols-5 h-[58px]">
        <button
          type="button"
          onClick={() => {
            onNavigate('storefront');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium cursor-pointer transition-colors ${
            activeView === 'storefront' ? 'text-[#006D77] font-semibold' : 'text-[#466369]'
          }`}
        >
          <Home className="w-[18px] h-[18px]" aria-hidden="true" />
          <span>Home</span>
        </button>

        <button
          type="button"
          onClick={onShopCatalog}
          className="flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-[#466369] hover:text-[#006D77] cursor-pointer transition-colors"
        >
          <Compass className="w-[18px] h-[18px]" aria-hidden="true" />
          <span>Shop</span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('tracking')}
          className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium cursor-pointer transition-colors ${
            activeView === 'tracking' ? 'text-[#006D77] font-semibold' : 'text-[#466369]'
          }`}
        >
          <PackageSearch className="w-[18px] h-[18px]" aria-hidden="true" />
          <span>Track</span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('profile')}
          className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium cursor-pointer transition-colors ${
            activeView === 'profile' ? 'text-[#006D77] font-semibold' : 'text-[#466369]'
          }`}
        >
          <User className="w-[18px] h-[18px]" aria-hidden="true" />
          <span>Profile</span>
        </button>

        <button
          type="button"
          onClick={onOpenCart}
          className="relative flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-[#466369] hover:text-[#006D77] cursor-pointer transition-colors"
        >
          <div className="relative">
            <ShoppingBag className="w-[18px] h-[18px]" aria-hidden="true" />
            {cartCount > 0 && (
              <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-[#B85A3A] text-white text-[10px] font-mono font-semibold flex items-center justify-center leading-none tabular-nums">
                {cartCount}
              </span>
            )}
          </div>
          <span>Bag</span>
        </button>
      </div>
    </nav>
  );
}
