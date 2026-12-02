/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import { BellRing, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AdminDashboard } from './components/AdminDashboard';
import { CartDrawer } from './components/CartDrawer';
import { CheckoutView } from './components/CheckoutView';
import { AppView, Header } from './components/Header';
import { HeroSection } from './components/HeroSection';
import { MobileBottomNav } from './components/MobileBottomNav';
import { OrderTrackingView } from './components/OrderTrackingView';
import { CatalogTab, ProductCatalog } from './components/ProductCatalog';
import { ProductDetailPage } from './components/ProductDetailPage';
import { ProfileView } from './components/ProfileView';
import { api, formatINR } from './lib/api';
import { connectOrderSocket, triggerBrowserPushNotification } from './lib/wsClient';
import {
  CartItem,
  CityRate,
  CustomizationConfig,
  EmailNotificationLog,
  FrontpageConfig,
  ItemCustomization,
  OrderRecord,
  Product,
  ProductCategory,
  SavedAddress,
  UserProfile,
} from './types';

const FALLBACK_CUSTOM_CONFIG: CustomizationConfig = {
  techniques: [
    { id: 'tech-dtg', name: 'DTG', surcharge: 250, description: 'Direct-to-garment high-resolution print', active: true },
    { id: 'tech-puff', name: 'Puff Print', surcharge: 350, description: '3D raised tactile puff-ink print', active: true },
    { id: 'tech-embroidery', name: 'Embroidery', surcharge: 500, description: 'Precision stitched embroidery finish', active: true },
    { id: 'tech-glitter', name: 'Glitter Print', surcharge: 390, description: 'Sparkle-flake heat-cured print', active: true },
    { id: 'tech-metallic', name: 'Metallic Print', surcharge: 420, description: 'Mirror-sheen metallic foil finish', active: true },
  ],
  placements: [
    'Full Front (12" x 14")',
    'Medium Front (8" x 8")',
    'Center Chest (5" x 5")',
    'Right Chest (5" x 5")',
    'Left Chest (5" x 5")',
    'Across Chest (4" x 12")',
    'Right Vertical (5" x 14")',
    'Left Vertical (5" x 14")',
    'Front Bottom Right (5" x 6")',
    'Front Bottom Left (5" x 6")',
    'Full Back (12" x 14")',
    'Medium Back (8" x 8")',
    'Locker Patch Area (4" x 4")',
    'Across Shoulders (4" x 14")',
  ],
  colors: [
    { name: 'Black', hex: '#1C1C1E' },
    { name: 'Cream', hex: '#F3ECE1' },
    { name: 'White', hex: '#FFFFFF' },
    { name: 'Heather Grey', hex: '#C7C9CC' },
    { name: 'Lite Blue', hex: '#B4C7E7' },
    { name: 'Brown', hex: '#5C3A21' },
    { name: 'Navy', hex: '#1F2A44' },
    { name: 'Lilac', hex: '#C8B6E2' },
    { name: 'Sage', hex: '#6B7565' },
    { name: 'Maroon', hex: '#6E1D2B' },
    { name: 'Deep Teal', hex: '#006D77' },
    { name: 'Terracotta', hex: '#E29578' },
  ],
  fabrics: ['260 GSM Combed Organic Cotton', '100% Pre-Washed Flax Linen'],
  categories: [
    {
      slug: 'sarees',
      label: 'Sarees',
      image_url: '/src/assets/images/product_banarasi_saree_1795444899339.jpg',
    },
    {
      slug: 'customization',
      label: 'Customization',
      image_url: '/src/assets/images/product_mens_printable_1795444900163.jpg',
    },
    {
      slug: 'jewellery',
      label: 'Jewellery',
      image_url: '/src/assets/images/product_heirloom_jewellery_1795444899445.jpg',
    },
  ],
  subcategories: [
    'Banarasi Silk',
    'Chanderi & Organza',
    'Custom Tees',
    'Custom Shirts',
    'Custom Polos',
    'Custom Kurtas',
    'Custom Ethnic',
    'Custom Outerwear',
    'Kundan & Bridal',
    'Temple Jewellery',
    'Meenakari',
  ],
  sizes: [
    'Standard (5.5m + Blouse)',
    'XS',
    'S',
    'M',
    'L',
    'XL',
    'XXL',
    '3XL',
    'Free Size',
    '2.4',
    '2.6',
    '2.8',
    'Adjustable',
  ],
};

const DEFAULT_FRONTPAGE_CONFIG: FrontpageConfig = {
  heroImageUrl: '/assets/aistudio/Vastrotam__Saree__Style_and_Gold_6875f4e4.png',
  heroEyebrow: 'Handloom Sarees · Customization · Jewellery',
  heroTitle: 'Heirloom textiles and custom craft, tailored to every occasion.',
  heroSubtitle:
    'Explore pure Varanasi silks, customizable apparel with DTG, puff, embroidery, glitter, and metallic finishes, and handcrafted Kundan jewellery — with instant UPI QR or 25% advance COD checkout.',
  heroBadgeText: '',
  sectionTitle: 'Featured Collections',
  sectionSubtitle: 'Browse our curated sarees, customizable apparel, and heirloom jewellery.',
  allTabMode: 'featured_first',
  categoryTabs: [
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
  ],
};

export default function App() {
  const [activeView, setActiveView] = useState<AppView>('storefront');
  const [products, setProducts] = useState<Product[]>([]);
  const [loadingProducts, setLoadingProducts] = useState(true);
  const [selectedCategory, setSelectedCategory] = useState<CatalogTab>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const [cityRates, setCityRates] = useState<CityRate[]>([]);
  const [customConfig, setCustomConfig] = useState<CustomizationConfig>(FALLBACK_CUSTOM_CONFIG);
  const [frontpageConfig, setFrontpageConfig] = useState<FrontpageConfig>(DEFAULT_FRONTPAGE_CONFIG);
  const [addresses, setAddresses] = useState<SavedAddress[]>([]);
  const [myOrders, setMyOrders] = useState<OrderRecord[]>([]);
  const [user, setUser] = useState<UserProfile | null>(null);

  const [cart, setCart] = useState<CartItem[]>(() => {
    try {
      const saved = window.sessionStorage.getItem('vastrotam_cart_v1');
      if (!saved) return [];
      const parsed = JSON.parse(saved);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [cartOpen, setCartOpen] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);

  useEffect(() => {
    try {
      window.sessionStorage.setItem('vastrotam_cart_v1', JSON.stringify(cart));
    } catch {
      // Ignore storage quota/privacy errors
    }
  }, [cart]);

  const [trackedOrderId, setTrackedOrderId] = useState<string>('KZ-1042');
  const [wsConnected, setWsConnected] = useState(false);
  const [liveOrderUpdate, setLiveOrderUpdate] = useState<OrderRecord | null>(null);
  const [liveEmailLog, setLiveEmailLog] = useState<EmailNotificationLog | null>(null);
  const [pushToast, setPushToast] = useState<{ title: string; body: string; orderId?: string } | null>(null);

  const refreshProducts = useCallback(async () => {
    setLoadingProducts(true);
    try {
      const res = await api.getProducts();
      setProducts(res.products);
      setSelectedProduct((prev) => (prev ? res.products.find((p) => p.id === prev.id) || prev : null));
    } finally {
      setLoadingProducts(false);
    }
  }, []);

  const refreshCityRates = useCallback(async () => {
    try {
      const res = await api.getCityRates();
      setCityRates(res.rates);
    } catch {
      // Ignore transient errors
    }
  }, []);

  const refreshCustomConfig = useCallback(async () => {
    try {
      const res = await api.getCustomizationConfig();
      setCustomConfig(res.config);
    } catch {
      // Ignore transient errors
    }
  }, []);

  const refreshFrontpageConfig = useCallback(async () => {
    try {
      const res = await api.getFrontpageConfig();
      setFrontpageConfig(res.config);
    } catch {
      // Ignore transient errors
    }
  }, []);

  const refreshAddresses = useCallback(async () => {
    try {
      const res = await api.getAddresses();
      setAddresses(res.addresses);
    } catch {
      // Ignore
    }
  }, []);

  const refreshMyOrders = useCallback(async () => {
    try {
      const res = await api.getMyOrders();
      setMyOrders(res.orders);
    } catch {
      // Ignore
    }
  }, []);

  useEffect(() => {
    refreshProducts();
    refreshCityRates();
    refreshCustomConfig();
    refreshFrontpageConfig();
    refreshAddresses();
    refreshMyOrders();
  }, [refreshProducts, refreshCityRates, refreshCustomConfig, refreshFrontpageConfig, refreshAddresses, refreshMyOrders]);

  useEffect(() => {
    const disconnect = connectOrderSocket(
      (msg) => {
        if ((msg.type === 'order:updated' || msg.type === 'order:created') && msg.order) {
          const updated = msg.order;
          setLiveOrderUpdate(updated);
          if (msg.emailLog) setLiveEmailLog(msg.emailLog);

          setMyOrders((prev) => {
            const exists = prev.some((o) => o.id === updated.id);
            if (exists) {
              return prev.map((o) => (o.id === updated.id ? updated : o));
            }
            return prev;
          });

          if (msg.type === 'order:updated') {
            const title = `Order ${updated.id} — ${updated.status}`;
            const body = `Update for ${updated.customer_name} (${updated.city}). WhatsApp update logged for ${updated.customer_phone}.`;
            triggerBrowserPushNotification(title, body);
            setPushToast({ title, body, orderId: updated.id });
          }
        }
      },
      (connected) => setWsConnected(connected)
    );
    return disconnect;
  }, []);

  useEffect(() => {
    if (!pushToast) return;
    const t = window.setTimeout(() => setPushToast(null), 6500);
    return () => window.clearTimeout(t);
  }, [pushToast]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const matched = products.filter((p) => {
      if (
        selectedCategory !== 'all' &&
        p.category !== selectedCategory &&
        !(p.categories && p.categories.includes(selectedCategory))
      ) {
        return false;
      }
      if (q) {
        return (
          p.name.toLowerCase().includes(q) ||
          p.subcategory.toLowerCase().includes(q) ||
          p.description.toLowerCase().includes(q)
        );
      }
      return true;
    });

    return [...matched].sort((a, b) => {
      if (a.is_featured !== b.is_featured) return a.is_featured ? -1 : 1;
      if (a.featured_order !== b.featured_order) return a.featured_order - b.featured_order;
      return b.created_at.localeCompare(a.created_at);
    });
  }, [products, selectedCategory, searchQuery]);

  const handleOpenProductPage = (product: Product) => {
    setSelectedProduct(product);
    setActiveView('product');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleAddEntriesToCart = (
    entries: Array<{
      product: Product;
      quantity: number;
      size: string;
      color: string;
      customization?: ItemCustomization;
    }>
  ) => {
    setCart((prev) => {
      let next = [...prev];
      for (const params of entries) {
        const customSig = params.customization ? JSON.stringify(params.customization) : 'plain';
        const cartItemId = `${params.product.id}::${params.size}::${params.color}::${customSig}`;
        const existingIdx = next.findIndex((c) => c.cartItemId === cartItemId);
        if (existingIdx >= 0) {
          const existing = next[existingIdx];
          next[existingIdx] = {
            ...existing,
            quantity: Math.min(params.product.stock, existing.quantity + params.quantity),
          };
        } else {
          next.push({
            cartItemId,
            product: params.product,
            quantity: params.quantity,
            size: params.size,
            color: params.color,
            customization: params.customization,
          });
        }
      }
      return next;
    });
    setCartOpen(true);
  };

  const handleQuickAdd = (product: Product) => {
    handleAddEntriesToCart([
      {
        product,
        quantity: 1,
        size: product.show_size === false ? '' : product.available_sizes[0] || 'Standard',
        color: product.show_color === false ? '' : product.available_colors[0] || 'Default',
      },
    ]);
  };

  const handleUpdateQty = (cartItemId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((c) => (c.cartItemId === cartItemId ? { ...c, quantity: c.quantity + delta } : c))
        .filter((c) => c.quantity > 0)
    );
  };

  const handleRemoveCartItem = (cartItemId: string) => {
    setCart((prev) => prev.filter((c) => c.cartItemId !== cartItemId));
  };

  const handleCategoryJump = (cat: ProductCategory | 'all') => {
    setSelectedCategory(cat);
    setActiveView('storefront');
    window.setTimeout(() => {
      document.getElementById('catalog-section')?.scrollIntoView({ behavior: 'smooth' });
    }, 60);
  };

  const totalBagCount = cart.reduce((s, i) => s + i.quantity, 0);

  return (
    <div className="min-h-screen flex flex-col bg-[#EDF6F9] text-[#0F292E]">
      <Header
        activeView={activeView === 'product' ? 'storefront' : activeView}
        onNavigate={(view) => {
          setActiveView(view);
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        cartCount={totalBagCount}
        onOpenCart={() => setCartOpen(true)}
      />

      {pushToast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-20 md:bottom-4 right-4 left-4 sm:left-auto z-50 sm:max-w-sm bg-white border border-[#006D77] rounded-xl shadow-lg p-4 flex items-start gap-3"
        >
          <BellRing className="w-5 h-5 text-[#006D77] shrink-0 mt-0.5" aria-hidden="true" />
          <div className="flex-1 min-w-0">
            <p className="text-sm font-semibold text-[#0F292E]">{pushToast.title}</p>
            <p className="mt-0.5 text-xs text-[#466369] leading-relaxed">{pushToast.body}</p>
            {pushToast.orderId && (
              <button
                type="button"
                onClick={() => {
                  setTrackedOrderId(pushToast.orderId!);
                  setActiveView('tracking');
                  setPushToast(null);
                }}
                className="mt-2 text-xs font-semibold text-[#006D77] hover:underline cursor-pointer"
              >
                Open Live Tracker
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => setPushToast(null)}
            aria-label="Dismiss notification"
            className="p-1 text-[#466369] hover:text-[#0F292E] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <main className="flex-1 pb-16 md:pb-0">
        {activeView === 'storefront' && (
          <>
            <HeroSection
              frontpageConfig={frontpageConfig}
              onSelectCategory={handleCategoryJump}
              onOpenCustomProduct={() => {
                const firstCustomizable = products.find((p) => p.is_customizable);
                if (firstCustomizable) {
                  handleOpenProductPage(firstCustomizable);
                } else {
                  handleCategoryJump('customization');
                }
              }}
            />
            <ProductCatalog
              products={filteredProducts}
              loading={loadingProducts}
              selectedCategory={selectedCategory}
              onSelectCategory={setSelectedCategory}
              searchQuery={searchQuery}
              onSearchChange={setSearchQuery}
              frontpageConfig={frontpageConfig}
              categories={customConfig.categories}
              onOpenProduct={handleOpenProductPage}
              onQuickAdd={handleQuickAdd}
            />

            <section className="bg-white border-t border-[#D2E4E8] py-12">
              <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
                <div className="lg:col-span-6 space-y-3">
                  <p className="text-xs font-medium text-[#006D77]">
                    Flexible UPI &amp; COD · City-Smart Delivery · Live Alerts
                  </p>
                  <h2 className="text-2xl sm:text-3xl font-semibold text-[#0F292E]" style={{ fontFamily: 'var(--font-display)', textWrap: 'balance' }}>
                    Transparent city shipping rates and instant order updates.
                  </h2>
                  <p className="text-sm text-[#466369] leading-relaxed">
                    Every city has a clear delivery fee and free-shipping threshold managed directly by our Jaipur
                    fulfillment team. Pay in full via UPI QR or reserve sarees, custom apparel, and jewellery with
                    a 25% UPI advance and Cash on Delivery.
                  </p>
                </div>

                <div className="lg:col-span-6 grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {cityRates.slice(0, 6).map((rate) => (
                    <div key={rate.id} className="p-3.5 rounded-xl bg-[#EDF6F9] border border-[#D2E4E8]">
                      <p className="text-sm font-semibold text-[#0F292E]">{rate.city}</p>
                      <p className="mt-1 text-xs font-mono tabular-nums text-[#006D77] font-semibold">
                        {formatINR(rate.delivery_fee)} shipping
                      </p>
                      <p className="mt-0.5 text-[11px] text-[#466369]">
                        Free above {formatINR(rate.free_above)} · {rate.eta_days}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </section>
          </>
        )}

        {activeView === 'product' && selectedProduct && (
          <ProductDetailPage
            key={selectedProduct.id}
            product={selectedProduct}
            customizationConfig={customConfig}
            onBack={() => setActiveView('storefront')}
            onAddItemsToCart={handleAddEntriesToCart}
          />
        )}

        {activeView === 'checkout' && (
          <CheckoutView
            cart={cart}
            cityRates={cityRates}
            addresses={addresses}
            user={user}
            onRefreshAddresses={refreshAddresses}
            onOrderCreated={(order) => {
              setCart([]);
              setMyOrders((prev) => [order, ...prev]);
              setTrackedOrderId(order.id);
              setActiveView('tracking');
              refreshProducts();
              setPushToast({
                title: `Order ${order.id} Confirmed`,
                body: `WhatsApp tracking updates enabled for ${order.customer_phone}. Live tracking is now active.`,
                orderId: order.id,
              });
            }}
            onBackToStore={() => setActiveView('storefront')}
          />
        )}

        {activeView === 'tracking' && (
          <OrderTrackingView
            initialOrderId={trackedOrderId}
            liveOrderUpdate={liveOrderUpdate}
            liveEmailLog={liveEmailLog}
            wsConnected={wsConnected}
            onOpenProfile={() => setActiveView('profile')}
          />
        )}

        {activeView === 'profile' && (
          <ProfileView
            user={user}
            onUserChange={setUser}
            addresses={addresses}
            onRefreshAddresses={refreshAddresses}
            orders={myOrders}
            onRefreshOrders={refreshMyOrders}
            cityRates={cityRates}
            onTrackOrder={(orderId) => {
              setTrackedOrderId(orderId);
              setActiveView('tracking');
            }}
          />
        )}

        {activeView === 'admin' && (
          <AdminDashboard
            onCatalogChanged={refreshProducts}
            onCityRatesChanged={refreshCityRates}
            onCustomizationConfigChanged={refreshCustomConfig}
            onFrontpageConfigChanged={refreshFrontpageConfig}
            liveOrderEvent={liveOrderUpdate}
          />
        )}
      </main>

      <footer className="bg-white border-t border-[#D2E4E8] py-8 pb-24 md:pb-8">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#466369]">
          <p className="font-medium text-[#0F292E]">
            Vastrotam — Sarees, Customization &amp; Jewellery
          </p>
          <div className="flex items-center gap-6">
            <button type="button" onClick={() => setActiveView('storefront')} className="hover:text-[#006D77] cursor-pointer">
              Catalog
            </button>
            <button type="button" onClick={() => setActiveView('tracking')} className="hover:text-[#006D77] cursor-pointer">
              Track Order
            </button>
            <button type="button" onClick={() => setActiveView('profile')} className="hover:text-[#006D77] cursor-pointer">
              Saved Addresses
            </button>
            <button type="button" onClick={() => setActiveView('admin')} className="hover:text-[#006D77] cursor-pointer">
              Admin
            </button>
          </div>
        </div>
      </footer>

      {activeView !== 'product' && activeView !== 'checkout' && (
        <MobileBottomNav
          activeView={activeView}
          cartCount={totalBagCount}
          onNavigate={(view) => {
            setActiveView(view);
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          onShopCatalog={() => {
            setActiveView('storefront');
            window.setTimeout(() => {
              document.getElementById('catalog-section')?.scrollIntoView({ behavior: 'smooth' });
            }, 60);
          }}
          onOpenCart={() => setCartOpen(true)}
        />
      )}

      <CartDrawer
        open={cartOpen}
        items={cart}
        onClose={() => setCartOpen(false)}
        onUpdateQty={handleUpdateQty}
        onRemove={handleRemoveCartItem}
        onCheckout={() => {
          setCartOpen(false);
          setActiveView('checkout');
        }}
      />
    </div>
  );
}
