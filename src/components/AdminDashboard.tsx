import {
  ArrowDown,
  ArrowUp,
  BarChart3,
  Box,
  LayoutTemplate,
  Lock,
  LogOut,
  Mail,
  MapPin,
  Menu,
  Plus,
  Send,
  SlidersHorizontal,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import { FormEvent, useCallback, useEffect, useState } from 'react';
import { api, formatINR, getAdminToken, setAdminToken } from '../lib/api';
import {
  AdminAnalyticsOverview,
  CityRate,
  CustomizationConfig,
  EmailNotificationLog,
  FrontpageConfig,
  OrderRecord,
  OrderStatus,
  Product,
  ProductCategory,
  PromoTone,
} from '../types';

interface AdminDashboardProps {
  onCatalogChanged: () => Promise<void>;
  onCityRatesChanged: () => Promise<void>;
  onCustomizationConfigChanged: () => Promise<void>;
  onFrontpageConfigChanged: () => Promise<void>;
  liveOrderEvent: OrderRecord | null;
}

type AdminTab = 'analytics' | 'frontpage' | 'orders' | 'inventory' | 'customization' | 'rates' | 'emails';

const BUBBLE_PRESETS = ['', 'Sale', 'Discounted', '10% Off', '15% Off', '20% Off', '25% Off', '30% Off'];

const ORDER_STATUSES: OrderStatus[] = [
  'Order Placed',
  'Crafting & Quality Check',
  'Packed & Dispatched',
  'Out for Delivery',
  'Delivered',
  'Cancelled',
];

export function AdminDashboard({
  onCatalogChanged,
  onCityRatesChanged,
  onCustomizationConfigChanged,
  onFrontpageConfigChanged,
  liveOrderEvent,
}: AdminDashboardProps) {
  const [authChecking, setAuthChecking] = useState(true);
  const [authStatus, setAuthStatus] = useState<{ envConfigured: boolean; configured: boolean }>({
    envConfigured: false,
    configured: false,
  });
  const [authenticated, setAuthenticated] = useState(() => Boolean(getAdminToken()));
  const [passcodeInput, setPasscodeInput] = useState('');
  const [authError, setAuthError] = useState('');
  const [authSubmitting, setAuthSubmitting] = useState(false);

  const [activeTab, setActiveTab] = useState<AdminTab>('analytics');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [overview, setOverview] = useState<AdminAnalyticsOverview | null>(null);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [cityRates, setCityRates] = useState<CityRate[]>([]);
  const [emails, setEmails] = useState<EmailNotificationLog[]>([]);
  const [customConfig, setCustomConfig] = useState<CustomizationConfig | null>(null);
  const [frontpageConfig, setFrontpageConfig] = useState<FrontpageConfig>({
    sectionTitle: 'Featured Collections',
    sectionSubtitle: 'Browse our curated sarees, customizable apparel, and heirloom jewellery.',
    allTabMode: 'featured_first',
  });
  const [frontpageDrafts, setFrontpageDrafts] = useState<
    Record<
      string,
      {
        is_featured: boolean;
        featured_order: number;
        promo_badge: string;
        promo_tone: PromoTone;
        compare_at_price: string;
      }
    >
  >({});
  const [loadingData, setLoadingData] = useState(false);
  const [actionFeedback, setActionFeedback] = useState('');

  // Order status dispatch state
  const [orderStatusFilter, setOrderStatusFilter] = useState<string>('all');
  const [statusDrafts, setStatusDrafts] = useState<Record<string, OrderStatus>>({});
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});

  // Add product form state
  const [newProdName, setNewProdName] = useState('');
  const [newProdCategory, setNewProdCategory] = useState<ProductCategory>('customization');
  const [newProdSubcategory, setNewProdSubcategory] = useState('');
  const [newProdPrice, setNewProdPrice] = useState('');
  const [newProdStock, setNewProdStock] = useState('15');
  const [newProdFabric, setNewProdFabric] = useState('260 GSM Combed Organic Cotton');
  const [newProdSizes, setNewProdSizes] = useState('S, M, L, XL, XXL');
  const [newProdColors, setNewProdColors] = useState('Black, Cream, White, Lite Blue, Sage, Maroon');
  const [newProdDesc, setNewProdDesc] = useState('');
  const [newProdCompareAt, setNewProdCompareAt] = useState('');
  const [newProdBubble, setNewProdBubble] = useState('');
  const [newProdTone, setNewProdTone] = useState<PromoTone>('coral');
  const [newProdFeatured, setNewProdFeatured] = useState(false);
  const [newProdCustomizable, setNewProdCustomizable] = useState(true);

  // Add city rate form state
  const [newCity, setNewCity] = useState('');
  const [newState, setNewState] = useState('');
  const [newFee, setNewFee] = useState('59');
  const [newFreeAbove, setNewFreeAbove] = useState('5999');
  const [newEta, setNewEta] = useState('3–4 days');

  // Inline city rate edits
  const [rateEdits, setRateEdits] = useState<Record<string, { delivery_fee: string; free_above: string; eta_days: string }>>({});

  // Inline product edits (price, stock, fabric, sizes, colors, bubble, compare_at_price)
  const [prodEdits, setProdEdits] = useState<
    Record<
      string,
      {
        price: string;
        compare_at_price: string;
        stock: string;
        fabric: string;
        sizes: string;
        colors: string;
        promo_badge: string;
      }
    >
  >({});

  // Customization settings draft inputs
  const [newTechName, setNewTechName] = useState('');
  const [newTechSurcharge, setNewTechSurcharge] = useState('300');
  const [newTechDesc, setNewTechDesc] = useState('');
  const [newPlacement, setNewPlacement] = useState('');
  const [newColorName, setNewColorName] = useState('');
  const [newColorHex, setNewColorHex] = useState('#006D77');
  const [newFabricPreset, setNewFabricPreset] = useState('');

  useEffect(() => {
    api
      .getAdminAuthStatus()
      .then((res) => setAuthStatus(res))
      .finally(() => setAuthChecking(false));
  }, []);

  const loadAllAdminData = useCallback(async () => {
    setLoadingData(true);
    try {
      const [ov, ordRes, prodRes, rateRes, mailRes, cfgRes, fpRes] = await Promise.all([
        api.getAdminOverview(),
        api.getAdminOrders(),
        api.getAdminProducts(),
        api.getCityRates(),
        api.getAdminEmails(),
        api.getCustomizationConfig(),
        api.getFrontpageConfig(),
      ]);
      setOverview(ov);
      setOrders(ordRes.orders);
      setProducts(prodRes.products);
      setCityRates(rateRes.rates);
      setEmails(mailRes.emails);
      setCustomConfig(cfgRes.config);
      setFrontpageConfig(fpRes.config);

      const fpDrafts: Record<
        string,
        {
          is_featured: boolean;
          featured_order: number;
          promo_badge: string;
          promo_tone: PromoTone;
          compare_at_price: string;
        }
      > = {};
      prodRes.products.forEach((p, idx) => {
        fpDrafts[p.id] = {
          is_featured: Boolean(p.is_featured),
          featured_order: p.featured_order < 999 ? p.featured_order : idx + 1,
          promo_badge: p.promo_badge || '',
          promo_tone: p.promo_tone || 'coral',
          compare_at_price: p.compare_at_price ? String(p.compare_at_price) : '',
        };
      });
      setFrontpageDrafts(fpDrafts);

      const sDrafts: Record<string, OrderStatus> = {};
      for (const o of ordRes.orders) sDrafts[o.id] = o.status;
      setStatusDrafts(sDrafts);

      const rEdits: Record<string, { delivery_fee: string; free_above: string; eta_days: string }> = {};
      for (const r of rateRes.rates) {
        rEdits[r.id] = {
          delivery_fee: String(r.delivery_fee),
          free_above: String(r.free_above),
          eta_days: r.eta_days,
        };
      }
      setRateEdits(rEdits);

      const pEdits: Record<
        string,
        {
          price: string;
          compare_at_price: string;
          stock: string;
          fabric: string;
          sizes: string;
          colors: string;
          promo_badge: string;
        }
      > = {};
      for (const p of prodRes.products) {
        pEdits[p.id] = {
          price: String(p.price),
          compare_at_price: p.compare_at_price ? String(p.compare_at_price) : '',
          stock: String(p.stock),
          fabric: p.fabric_or_material,
          sizes: p.available_sizes.join(', '),
          colors: p.available_colors.join(', '),
          promo_badge: p.promo_badge || '',
        };
      }
      setProdEdits(pEdits);
    } catch (err) {
      if (err instanceof Error && err.message.includes('Admin authentication')) {
        setAdminToken(null);
        setAuthenticated(false);
      }
    } finally {
      setLoadingData(false);
    }
  }, []);

  useEffect(() => {
    if (authenticated) {
      loadAllAdminData();
    }
  }, [authenticated, loadAllAdminData]);

  useEffect(() => {
    if (authenticated && liveOrderEvent) {
      loadAllAdminData();
    }
  }, [authenticated, liveOrderEvent, loadAllAdminData]);

  const handleAuthSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setAuthSubmitting(true);
    try {
      const res = authStatus.configured
        ? await api.loginAdmin(passcodeInput)
        : await api.bootstrapAdmin(passcodeInput);
      setAdminToken(res.token);
      setAuthenticated(true);
      setPasscodeInput('');
      setAuthStatus((prev) => ({ ...prev, configured: true }));
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to verify passcode.');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const showToast = (msg: string) => {
    setActionFeedback(msg);
    window.setTimeout(() => setActionFeedback(''), 3500);
  };

  if (authChecking) {
    return (
      <div className="max-w-md mx-auto px-4 py-16 text-center text-sm text-[#466369]">
        Checking admin session...
      </div>
    );
  }

  if (!authenticated) {
    return (
      <div className="max-w-md mx-auto px-4 py-12 sm:py-16">
        <form
          onSubmit={handleAuthSubmit}
          className="bg-white rounded-2xl border border-[#D2E4E8] p-6 sm:p-8 space-y-5 shadow-xs"
        >
          <div className="w-11 h-11 rounded-xl bg-[#EDF6F9] border border-[#D2E4E8] flex items-center justify-center text-[#006D77]">
            <Lock className="w-5 h-5" aria-hidden="true" />
          </div>

          <div>
            <h1 className="text-xl font-semibold text-[#0F292E]" style={{ fontFamily: 'var(--font-display)' }}>
              {authStatus.configured ? 'Admin Dashboard Sign-In' : 'Set Up Admin Access'}
            </h1>
            <p className="mt-1.5 text-sm text-[#466369] leading-relaxed">
              {authStatus.configured
                ? 'Enter your store admin passcode to manage inventory, customization options, city delivery rates, analytics, and live dispatches.'
                : 'No admin passcode is configured yet. Create your first-run admin passcode (stored securely hashed on the server) to lock and manage the dashboard.'}
            </p>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#0F292E] mb-1.5">
              {authStatus.configured ? 'Admin Passcode' : 'Create Admin Passcode (min 6 chars)'}
            </label>
            <input
              type="password"
              required
              minLength={6}
              value={passcodeInput}
              onChange={(e) => setPasscodeInput(e.target.value)}
              placeholder="Enter passcode"
              className="w-full px-3.5 py-2.5 min-h-[44px] rounded-lg border border-[#D2E4E8] text-sm"
            />
          </div>

          {authError && (
            <p role="alert" className="text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
              {authError}
            </p>
          )}

          <button
            type="submit"
            disabled={authSubmitting}
            className="w-full py-3 min-h-[44px] rounded-lg bg-[#006D77] text-white text-sm font-semibold hover:bg-[#00575F] disabled:opacity-60 cursor-pointer"
          >
            {authSubmitting
              ? 'Verifying...'
              : authStatus.configured
                ? 'Unlock Admin Dashboard'
                : 'Claim & Unlock Admin Dashboard'}
          </button>
        </form>
      </div>
    );
  }

  const handleUpdateOrderStatus = async (orderId: string) => {
    const nextStatus = statusDrafts[orderId];
    const note = noteDrafts[orderId] || '';
    try {
      await api.updateOrderStatus(orderId, nextStatus, note);
      setNoteDrafts((prev) => ({ ...prev, [orderId]: '' }));
      await loadAllAdminData();
      showToast(`Order ${orderId} updated to "${nextStatus}" — live push & email sent.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to update order.');
    }
  };

  const handleCreateProduct = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const parsedSizes = newProdSizes
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const parsedColors = newProdColors
        .split(',')
        .map((c) => c.trim())
        .filter(Boolean);

      await api.createProduct({
        name: newProdName,
        category: newProdCategory,
        subcategory: newProdSubcategory || (newProdCategory === 'customization' ? 'Custom Apparel' : 'Atelier Edition'),
        price: Number(newProdPrice),
        compare_at_price: newProdCompareAt ? Number(newProdCompareAt) : null,
        stock: Number(newProdStock),
        fabric_or_material: newProdFabric || 'Handcrafted',
        description: newProdDesc || 'Curated Kora & Zari atelier piece.',
        is_customizable: newProdCustomizable,
        customization_type: newProdCustomizable ? 'print' : 'none',
        available_sizes: parsedSizes.length ? parsedSizes : ['Standard'],
        available_colors: parsedColors.length ? parsedColors : ['Black', 'Cream', 'White'],
        is_featured: newProdFeatured,
        featured_order: 1,
        promo_badge: newProdBubble.trim(),
        promo_tone: newProdTone,
      });
      setNewProdName('');
      setNewProdSubcategory('');
      setNewProdPrice('');
      setNewProdCompareAt('');
      setNewProdBubble('');
      setNewProdFeatured(false);
      setNewProdDesc('');
      await Promise.all([loadAllAdminData(), onCatalogChanged()]);
      showToast('New inventory item added to storefront.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to add product.');
    }
  };

  const handleSaveProductRow = async (prod: Product) => {
    const edit = prodEdits[prod.id];
    if (!edit) return;
    const parsedSizes = edit.sizes
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const parsedColors = edit.colors
      .split(',')
      .map((c) => c.trim())
      .filter(Boolean);

    await api.updateProduct(prod.id, {
      price: Number(edit.price),
      compare_at_price: edit.compare_at_price.trim() ? Number(edit.compare_at_price) : null,
      stock: Number(edit.stock),
      fabric_or_material: edit.fabric,
      available_sizes: parsedSizes.length ? parsedSizes : prod.available_sizes,
      available_colors: parsedColors.length ? parsedColors : prod.available_colors,
      promo_badge: edit.promo_badge.trim(),
    });
    await Promise.all([loadAllAdminData(), onCatalogChanged()]);
    showToast(`Saved changes for ${prod.name}.`);
  };

  const handleToggleProductActive = async (prod: Product) => {
    await api.updateProduct(prod.id, { active: !prod.active });
    await Promise.all([loadAllAdminData(), onCatalogChanged()]);
    showToast(`${prod.name} is now ${!prod.active ? 'visible' : 'hidden'}.`);
  };

  const handleToggleProductCustomizable = async (prod: Product) => {
    await api.updateProduct(prod.id, { is_customizable: !prod.is_customizable });
    await Promise.all([loadAllAdminData(), onCatalogChanged()]);
    showToast(`${prod.name} customization ${!prod.is_customizable ? 'enabled' : 'disabled'}.`);
  };

  const handleSaveFrontpageConfig = async (nextCfg: FrontpageConfig) => {
    const res = await api.saveFrontpageConfig(nextCfg);
    setFrontpageConfig(res.config);
    await onFrontpageConfigChanged();
    showToast('Frontpage title and featured display mode updated.');
  };

  const handleSaveFrontpageProducts = async () => {
    const payload = products.map((p, idx) => {
      const draft = frontpageDrafts[p.id];
      return {
        id: p.id,
        is_featured: draft ? draft.is_featured : p.is_featured,
        featured_order: draft ? Math.max(1, Number(draft.featured_order || idx + 1)) : idx + 1,
        promo_badge: draft ? draft.promo_badge.trim() : p.promo_badge,
        promo_tone: draft ? draft.promo_tone : p.promo_tone,
        compare_at_price:
          draft && draft.compare_at_price.trim() ? Number(draft.compare_at_price) : null,
      };
    });
    await api.saveFrontpageProducts(payload);
    await Promise.all([loadAllAdminData(), onCatalogChanged()]);
    showToast('Frontpage featured products, order, and sale/discount bubbles saved.');
  };

  const moveFeaturedDraft = (productId: string, direction: -1 | 1) => {
    const ordered = [...products].sort((a, b) => {
      const da = frontpageDrafts[a.id];
      const db = frontpageDrafts[b.id];
      return (da?.featured_order ?? a.featured_order) - (db?.featured_order ?? b.featured_order);
    });
    const idx = ordered.findIndex((p) => p.id === productId);
    const swapIdx = idx + direction;
    if (idx < 0 || swapIdx < 0 || swapIdx >= ordered.length) return;
    const temp = ordered[idx];
    ordered[idx] = ordered[swapIdx];
    ordered[swapIdx] = temp;

    setFrontpageDrafts((prev) => {
      const next = { ...prev };
      ordered.forEach((item, index) => {
        next[item.id] = {
          ...(next[item.id] || {
            is_featured: item.is_featured,
            featured_order: index + 1,
            promo_badge: item.promo_badge,
            promo_tone: item.promo_tone,
            compare_at_price: item.compare_at_price ? String(item.compare_at_price) : '',
          }),
          featured_order: index + 1,
        };
      });
      return next;
    });
  };

  const handleSaveCustomConfig = async (nextConfig: CustomizationConfig) => {
    const res = await api.saveCustomizationConfig(nextConfig);
    setCustomConfig(res.config);
    await onCustomizationConfigChanged();
    showToast('Customization techniques, placements, colours, and fabrics saved.');
  };

  const handleCreateCityRate = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api.saveCityRate({
        city: newCity,
        state: newState,
        delivery_fee: Number(newFee),
        free_above: Number(newFreeAbove),
        eta_days: newEta,
      });
      setNewCity('');
      setNewState('');
      await Promise.all([loadAllAdminData(), onCityRatesChanged()]);
      showToast('City delivery rate saved.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to save city rate.');
    }
  };

  const handleSaveCityRateRow = async (rate: CityRate) => {
    const edit = rateEdits[rate.id];
    if (!edit) return;
    await api.updateCityRate(rate.id, {
      delivery_fee: Number(edit.delivery_fee),
      free_above: Number(edit.free_above),
      eta_days: edit.eta_days,
    });
    await Promise.all([loadAllAdminData(), onCityRatesChanged()]);
    showToast(`Updated delivery rate for ${rate.city}.`);
  };

  const filteredOrders =
    orderStatusFilter === 'all' ? orders : orders.filter((o) => o.status === orderStatusFilter);

  const maxCatRevenue = Math.max(1, ...(overview?.revenueByCategory.map((c) => c.revenue) || [1]));

  const adminMenuItems: Array<{
    id: AdminTab;
    label: string;
    count?: number;
    icon: typeof BarChart3;
  }> = [
    { id: 'analytics', label: 'Customer Analytics', icon: BarChart3 },
    { id: 'frontpage', label: 'Frontpage & Promos', icon: LayoutTemplate },
    { id: 'orders', label: 'Orders & Dispatch', count: orders.length, icon: Truck },
    { id: 'inventory', label: 'Inventory', count: products.length, icon: Box },
    { id: 'customization', label: 'Customization Options', icon: SlidersHorizontal },
    { id: 'rates', label: 'City Delivery Rates', count: cityRates.length, icon: MapPin },
    { id: 'emails', label: 'Email Logs', count: emails.length, icon: Mail },
  ];

  const activeMenuItem = adminMenuItems.find((item) => item.id === activeTab) || adminMenuItems[0];

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 lg:py-8">
      <div className="flex flex-col lg:flex-row gap-6 items-start">
        {/* Left Sidebar Menu */}
        <aside
          aria-label="Admin Navigation"
          className="w-full lg:w-64 shrink-0 bg-white rounded-2xl border border-[#D2E4E8] p-4 lg:sticky lg:top-20 space-y-4"
        >
          <div className="flex items-center justify-between gap-3 pb-3 border-b border-[#EDF6F9]">
            <div>
              <p className="text-xs font-medium text-[#006D77]">Kora &amp; Zari</p>
              <p className="text-base font-semibold text-[#0F292E]" style={{ fontFamily: 'var(--font-display)' }}>
                Admin Menu
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSidebarOpen((v) => !v)}
              aria-label={sidebarOpen ? 'Close admin menu' : 'Open admin menu'}
              aria-expanded={sidebarOpen}
              className="lg:hidden inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-lg border border-[#D2E4E8] text-xs font-semibold text-[#0F292E] hover:bg-[#EDF6F9] cursor-pointer"
            >
              {sidebarOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
              <span>{activeMenuItem.label}</span>
            </button>
          </div>

          <nav className={`${sidebarOpen ? 'block' : 'hidden'} lg:block space-y-1`}>
            {adminMenuItems.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(tab.id);
                    setSidebarOpen(false);
                  }}
                  className={`w-full flex items-center justify-between gap-2.5 px-3 py-2.5 min-h-[42px] rounded-xl text-xs sm:text-sm font-medium transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#006D77] text-white'
                      : 'text-[#39575D] hover:bg-[#EDF6F9] hover:text-[#0F292E]'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0 truncate">
                    <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span className="truncate">{tab.label}</span>
                  </span>
                  {typeof tab.count === 'number' && (
                    <span
                      className={`text-[11px] font-mono tabular-nums px-1.5 py-0.5 rounded shrink-0 ${
                        active ? 'bg-white/20 text-white' : 'bg-[#EDF6F9] text-[#006D77]'
                      }`}
                    >
                      {tab.count}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className={`${sidebarOpen ? 'block' : 'hidden'} lg:block pt-3 border-t border-[#EDF6F9]`}>
            <button
              type="button"
              onClick={() => {
                setAdminToken(null);
                setAuthenticated(false);
              }}
              className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2.5 min-h-[42px] rounded-xl bg-[#EDF6F9] border border-[#D2E4E8] text-xs font-semibold text-[#0F292E] hover:bg-[#FFDDD2]/55 transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Lock Admin</span>
            </button>
          </div>
        </aside>

        {/* Right Main Content Viewport */}
        <div className="flex-1 min-w-0 w-full space-y-6">
          {/* Top Breadcrumb & Context Header */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#D2E4E8]">
            <div>
              <p className="text-xs font-medium text-[#006D77]">
                Admin Dashboard / {activeMenuItem.label}
              </p>
              <h1 className="text-2xl sm:text-3xl font-semibold text-[#0F292E]" style={{ fontFamily: 'var(--font-display)' }}>
                {activeMenuItem.label}
              </h1>
            </div>

            {actionFeedback && (
              <span className="text-xs font-medium text-[#006D77] bg-white border border-[#83C5BE] px-3 py-1.5 rounded-lg self-start sm:self-auto">
                {actionFeedback}
              </span>
            )}
          </div>

      {loadingData && !overview && (
        <div className="bg-white rounded-xl border border-[#D2E4E8] p-8 text-center text-sm text-[#466369]">
          Loading analytics and store operations...
        </div>
      )}

      {/* TAB 1: CUSTOMER ANALYTICS */}
      {activeTab === 'analytics' && overview && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              { label: 'Gross Revenue', value: formatINR(overview.totalRevenue), sub: `${overview.totalOrders} total orders` },
              { label: 'Avg. Order Value', value: formatINR(overview.averageOrderValue), sub: `${overview.repeatCustomerRate}% repeat rate` },
              { label: 'UPI Collected', value: formatINR(overview.advanceCollected), sub: `Pending COD: ${formatINR(overview.pendingCodBalance)}` },
              { label: 'Active Customers', value: String(overview.totalCustomers), sub: `${overview.lowStockCount} low-stock SKUs` },
            ].map((kpi) => (
              <div key={kpi.label} className="bg-white rounded-xl border border-[#D2E4E8] p-4 sm:p-5">
                <p className="text-xs font-medium text-[#466369]">{kpi.label}</p>
                <p className="mt-1.5 text-xl sm:text-2xl font-semibold text-[#0F292E] font-mono tabular-nums">
                  {kpi.value}
                </p>
                <p className="mt-1 text-xs text-[#006D77] font-mono tabular-nums">{kpi.sub}</p>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <section className="lg:col-span-6 bg-white rounded-xl border border-[#D2E4E8] p-5 sm:p-6 space-y-4">
              <h2 className="text-base font-semibold text-[#0F292E]">Revenue by Collection</h2>
              <div className="space-y-3.5">
                {overview.revenueByCategory.map((cat) => {
                  const pct = Math.round((cat.revenue / maxCatRevenue) * 100);
                  return (
                    <div key={cat.category} className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs sm:text-sm">
                        <span className="font-medium text-[#0F292E]">
                          {cat.label} ({cat.units} units)
                        </span>
                        <span className="font-mono tabular-nums font-semibold text-[#006D77]">
                          {formatINR(cat.revenue)}
                        </span>
                      </div>
                      <div className="h-2.5 rounded-full bg-[#EDF6F9] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#006D77] transition-all duration-300"
                          style={{ width: `${Math.max(pct, cat.revenue > 0 ? 6 : 0)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            <section className="lg:col-span-6 bg-white rounded-xl border border-[#D2E4E8] p-5 sm:p-6 space-y-4">
              <h2 className="text-base font-semibold text-[#0F292E]">Orders &amp; Revenue by City</h2>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs sm:text-sm">
                  <thead>
                    <tr className="border-b border-[#D2E4E8] text-[#466369]">
                      <th className="py-2 font-medium">City</th>
                      <th className="py-2 font-medium text-right">Orders</th>
                      <th className="py-2 font-medium text-right">Revenue</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EDF6F9]">
                    {overview.ordersByCity.map((c) => (
                      <tr key={c.city}>
                        <td className="py-2.5 font-medium text-[#0F292E]">{c.city}</td>
                        <td className="py-2.5 text-right font-mono tabular-nums text-[#466369]">{c.orders}</td>
                        <td className="py-2.5 text-right font-mono tabular-nums font-semibold text-[#006D77]">
                          {formatINR(c.revenue)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>

          <section className="bg-white rounded-xl border border-[#D2E4E8] p-5 sm:p-6 space-y-4">
            <h2 className="text-base font-semibold text-[#0F292E]">Customer Lifetime Value &amp; Retention</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs sm:text-sm">
                <thead>
                  <tr className="border-b border-[#D2E4E8] text-[#466369]">
                    <th className="py-2.5 pr-4 font-medium">Customer</th>
                    <th className="py-2.5 pr-4 font-medium">Email</th>
                    <th className="py-2.5 px-4 font-medium text-right">Orders</th>
                    <th className="py-2.5 px-4 font-medium text-right">Total Spend</th>
                    <th className="py-2.5 pl-4 font-medium text-right">Last Purchase</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EDF6F9]">
                  {overview.topCustomers.map((cust) => (
                    <tr key={cust.email} className="hover:bg-[#EDF6F9]/50">
                      <td className="py-3 pr-4 font-semibold text-[#0F292E]">{cust.name}</td>
                      <td className="py-3 pr-4 text-[#466369]">{cust.email}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">{cust.ordersCount}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-[#006D77]">
                        {formatINR(cust.totalSpent)}
                      </td>
                      <td className="py-3 pl-4 text-right font-mono tabular-nums text-[#466369]">
                        {new Date(cust.lastOrderAt).toLocaleDateString('en-IN')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* TAB: FRONTPAGE FEATURED & PROMO BUBBLES */}
      {activeTab === 'frontpage' && (
        <div className="space-y-6">
          <section className="bg-white rounded-xl border border-[#D2E4E8] p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-[#0F292E]">
                  Frontpage Carousel &amp; All Collections Behavior
                </h2>
                <p className="text-xs text-[#466369]">
                  Customize the frontpage section heading and choose whether the merged All Collections carousel shows only featured products or featured products first.
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleSaveFrontpageConfig(frontpageConfig)}
                className="px-4 py-2 min-h-[40px] rounded-lg bg-[#006D77] text-white text-xs font-semibold hover:bg-[#00575F] cursor-pointer"
              >
                Save Frontpage Settings
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[#0F292E] mb-1.5">
                  Frontpage Section Title
                </label>
                <input
                  type="text"
                  value={frontpageConfig.sectionTitle}
                  onChange={(e) => setFrontpageConfig({ ...frontpageConfig, sectionTitle: e.target.value })}
                  className="w-full px-3 py-2.5 rounded-lg border border-[#D2E4E8] text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0F292E] mb-1.5">
                  Frontpage Subtitle
                </label>
                <input
                  type="text"
                  value={frontpageConfig.sectionSubtitle}
                  onChange={(e) => setFrontpageConfig({ ...frontpageConfig, sectionSubtitle: e.target.value })}
                  className="w-full px-3 py-2.5 rounded-lg border border-[#D2E4E8] text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0F292E] mb-1.5">
                  All Collections Carousel Filter
                </label>
                <select
                  value={frontpageConfig.allTabMode}
                  onChange={(e) =>
                    setFrontpageConfig({
                      ...frontpageConfig,
                      allTabMode: e.target.value === 'featured_only' ? 'featured_only' : 'featured_first',
                    })
                  }
                  className="w-full px-3 py-2.5 rounded-lg border border-[#D2E4E8] text-sm bg-white"
                >
                  <option value="featured_first">Show Featured Products First (Full Catalog)</option>
                  <option value="featured_only">Show Only Admin-Selected Featured Products</option>
                </select>
              </div>
            </div>
          </section>

          <section className="bg-white rounded-xl border border-[#D2E4E8] p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-[#0F292E]">
                  Featured Product Selection &amp; Sale / Discount Bubbles
                </h2>
                <p className="text-xs text-[#466369]">
                  Pick which products appear as featured on the frontpage, arrange their carousel order, and set small bubbles like Sale, Discounted, or 10% Off.
                </p>
              </div>
              <button
                type="button"
                onClick={handleSaveFrontpageProducts}
                className="px-5 py-2.5 min-h-[40px] rounded-lg bg-[#006D77] text-white text-xs font-semibold hover:bg-[#00575F] cursor-pointer"
              >
                Save Featured &amp; Bubbles
              </button>
            </div>

            <div className="space-y-3">
              {[...products]
                .sort((a, b) => {
                  const da = frontpageDrafts[a.id];
                  const db = frontpageDrafts[b.id];
                  const fa = da ? da.is_featured : a.is_featured;
                  const fb = db ? db.is_featured : b.is_featured;
                  if (fa !== fb) return fa ? -1 : 1;
                  return (da?.featured_order ?? a.featured_order) - (db?.featured_order ?? b.featured_order);
                })
                .map((prod) => {
                  const draft = frontpageDrafts[prod.id] || {
                    is_featured: prod.is_featured,
                    featured_order: prod.featured_order,
                    promo_badge: prod.promo_badge,
                    promo_tone: prod.promo_tone,
                    compare_at_price: prod.compare_at_price ? String(prod.compare_at_price) : '',
                  };
                  const mrpNum = Number(draft.compare_at_price);
                  const computedPct =
                    Number.isFinite(mrpNum) && mrpNum > prod.price
                      ? Math.round(((mrpNum - prod.price) / mrpNum) * 100)
                      : 0;

                  return (
                    <div
                      key={prod.id}
                      className={`p-4 rounded-xl border transition-colors space-y-3 ${
                        draft.is_featured
                          ? 'bg-[#EDF6F9] border-[#83C5BE]'
                          : 'bg-white border-[#D2E4E8]'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <img
                            src={prod.image_url}
                            alt={prod.name}
                            className="w-12 h-12 rounded-lg object-cover border border-[#D2E4E8] shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="flex items-center flex-wrap gap-2">
                              <p className="text-sm font-semibold text-[#0F292E] truncate">{prod.name}</p>
                              {draft.promo_badge.trim() && (
                                <span
                                  className={`inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold leading-none ${
                                    draft.promo_tone === 'teal'
                                      ? 'bg-[#006D77] text-white'
                                      : draft.promo_tone === 'peach'
                                        ? 'bg-[#FFDDD2] text-[#0F292E] border border-[#E29578]'
                                        : 'bg-[#B85A3A] text-white'
                                  }`}
                                >
                                  {draft.promo_badge.trim()}
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-[#466369] font-mono tabular-nums">
                              {prod.category === 'customization' ? 'Customization' : prod.category} · Sale {formatINR(prod.price)}
                              {mrpNum > prod.price ? ` · MRP ${formatINR(mrpNum)} (${computedPct}% off)` : ''}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => moveFeaturedDraft(prod.id, -1)}
                            aria-label={`Move ${prod.name} earlier`}
                            className="p-2 rounded-lg bg-white border border-[#D2E4E8] text-[#0F292E] hover:border-[#006D77] cursor-pointer"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => moveFeaturedDraft(prod.id, 1)}
                            aria-label={`Move ${prod.name} later`}
                            className="p-2 rounded-lg bg-white border border-[#D2E4E8] text-[#0F292E] hover:border-[#006D77] cursor-pointer"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setFrontpageDrafts((prev) => ({
                                ...prev,
                                [prod.id]: { ...draft, is_featured: !draft.is_featured },
                              }))
                            }
                            className={`px-3 py-2 min-h-[36px] rounded-lg text-xs font-semibold cursor-pointer border ${
                              draft.is_featured
                                ? 'bg-[#006D77] text-white border-[#006D77]'
                                : 'bg-white text-[#39575D] border-[#D2E4E8]'
                            }`}
                          >
                            {draft.is_featured ? 'Featured on Frontpage' : 'Not Featured'}
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                        <div className="sm:col-span-2">
                          <label className="block text-[11px] font-medium text-[#466369] mb-1">Order #</label>
                          <input
                            type="number"
                            min={1}
                            value={draft.featured_order}
                            onChange={(e) =>
                              setFrontpageDrafts((prev) => ({
                                ...prev,
                                [prod.id]: { ...draft, featured_order: Math.max(1, Number(e.target.value || 1)) },
                              }))
                            }
                            className="w-full px-2.5 py-2 rounded-lg bg-white border border-[#D2E4E8] text-xs font-mono tabular-nums"
                          />
                        </div>

                        <div className="sm:col-span-3">
                          <label className="block text-[11px] font-medium text-[#466369] mb-1">
                            Small Bubble Text
                          </label>
                          <input
                            type="text"
                            value={draft.promo_badge}
                            onChange={(e) =>
                              setFrontpageDrafts((prev) => ({
                                ...prev,
                                [prod.id]: { ...draft, promo_badge: e.target.value },
                              }))
                            }
                            placeholder="e.g. Sale, Discounted, 20% Off"
                            className="w-full px-2.5 py-2 rounded-lg bg-white border border-[#D2E4E8] text-xs"
                          />
                        </div>

                        <div className="sm:col-span-2">
                          <label className="block text-[11px] font-medium text-[#466369] mb-1">Bubble Colour</label>
                          <select
                            value={draft.promo_tone}
                            onChange={(e) =>
                              setFrontpageDrafts((prev) => ({
                                ...prev,
                                [prod.id]: { ...draft, promo_tone: e.target.value as PromoTone },
                              }))
                            }
                            className="w-full px-2.5 py-2 rounded-lg bg-white border border-[#D2E4E8] text-xs"
                          >
                            <option value="coral">Coral Sale</option>
                            <option value="teal">Deep Teal</option>
                            <option value="peach">Blush Peach</option>
                          </select>
                        </div>

                        <div className="sm:col-span-3">
                          <label className="block text-[11px] font-medium text-[#466369] mb-1">
                            Original MRP (₹, optional)
                          </label>
                          <input
                            type="number"
                            min={0}
                            value={draft.compare_at_price}
                            onChange={(e) =>
                              setFrontpageDrafts((prev) => ({
                                ...prev,
                                [prod.id]: { ...draft, compare_at_price: e.target.value },
                              }))
                            }
                            placeholder="Crossed-out MRP"
                            className="w-full px-2.5 py-2 rounded-lg bg-white border border-[#D2E4E8] text-xs font-mono tabular-nums"
                          />
                        </div>

                        <div className="sm:col-span-2">
                          {computedPct > 0 && (
                            <button
                              type="button"
                              onClick={() =>
                                setFrontpageDrafts((prev) => ({
                                  ...prev,
                                  [prod.id]: { ...draft, promo_badge: `${computedPct}% Off` },
                                }))
                              }
                              className="w-full px-2.5 py-2 rounded-lg bg-white border border-[#83C5BE] text-[11px] font-semibold text-[#006D77] hover:bg-[#EDF6F9] cursor-pointer"
                            >
                              Use {computedPct}% Off
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] text-[#466369] mr-1">Quick bubbles:</span>
                        {BUBBLE_PRESETS.map((preset) => (
                          <button
                            key={preset || 'none'}
                            type="button"
                            onClick={() =>
                              setFrontpageDrafts((prev) => ({
                                ...prev,
                                [prod.id]: { ...draft, promo_badge: preset },
                              }))
                            }
                            className={`px-2 py-1 rounded-full text-[11px] font-medium cursor-pointer border ${
                              draft.promo_badge === preset
                                ? 'bg-[#006D77] text-white border-[#006D77]'
                                : 'bg-white text-[#39575D] border-[#D2E4E8] hover:border-[#006D77]'
                            }`}
                          >
                            {preset || 'No Bubble'}
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })}
            </div>
          </section>
        </div>
      )}

      {/* TAB 2: ORDERS & REAL-TIME DISPATCH */}
      {activeTab === 'orders' && (
        <div className="space-y-4">
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {['all', ...ORDER_STATUSES].map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setOrderStatusFilter(st)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer border ${
                  orderStatusFilter === st
                    ? 'bg-[#006D77] text-white border-[#006D77]'
                    : 'bg-white text-[#39575D] border-[#D2E4E8]'
                }`}
              >
                {st === 'all' ? 'All Orders' : st}
              </button>
            ))}
          </div>

          <div className="space-y-4">
            {filteredOrders.map((ord) => (
              <div key={ord.id} className="bg-white rounded-xl border border-[#D2E4E8] p-5 space-y-4">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-[#EDF6F9]">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-mono font-semibold text-[#006D77]">{ord.id}</span>
                      <span>·</span>
                      <span className="font-semibold text-[#0F292E]">{ord.customer_name}</span>
                      <span>·</span>
                      <span className="text-[#466369]">{ord.customer_email}</span>
                      <span>·</span>
                      <span className="font-mono text-[#466369]">{ord.city}</span>
                    </div>
                    <p className="mt-1 text-xs text-[#466369]">
                      {ord.items
                        .map((i) => {
                          const custTag = i.customization
                            ? ` [${i.customization.technique || 'Custom'} · ${i.customization.placement}]`
                            : '';
                          return `${i.name} (${i.size}, ${i.color} ×${i.quantity})${custTag}`;
                        })
                        .join(' · ')}
                    </p>
                  </div>

                  <div className="text-left lg:text-right text-xs font-mono tabular-nums">
                    <p className="text-sm font-semibold text-[#0F292E]">
                      Total {formatINR(ord.total_amount)} (Ship {formatINR(ord.delivery_fee)})
                    </p>
                    <p className="text-[#006D77]">
                      UPI {formatINR(ord.advance_paid)} ({ord.upi_ref}) · COD {formatINR(ord.cod_balance)}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
                  <div className="sm:col-span-4">
                    <select
                      value={statusDrafts[ord.id] || ord.status}
                      onChange={(e) =>
                        setStatusDrafts((prev) => ({ ...prev, [ord.id]: e.target.value as OrderStatus }))
                      }
                      aria-label={`Status for ${ord.id}`}
                      className="w-full px-3 py-2.5 min-h-[40px] rounded-lg border border-[#D2E4E8] text-xs sm:text-sm bg-white"
                    >
                      {ORDER_STATUSES.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="sm:col-span-5">
                    <input
                      type="text"
                      value={noteDrafts[ord.id] || ''}
                      onChange={(e) =>
                        setNoteDrafts((prev) => ({ ...prev, [ord.id]: e.target.value }))
                      }
                      placeholder="Dispatch note (included in push & email)..."
                      className="w-full px-3 py-2.5 min-h-[40px] rounded-lg border border-[#D2E4E8] text-xs sm:text-sm"
                    />
                  </div>

                  <div className="sm:col-span-3">
                    <button
                      type="button"
                      onClick={() => handleUpdateOrderStatus(ord.id)}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 min-h-[40px] rounded-lg bg-[#006D77] text-white text-xs font-semibold hover:bg-[#00575F] cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Update &amp; Notify</span>
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 3: INVENTORY MANAGEMENT (EDITABLE SIZE, FABRIC, COLOURS, PRICE, STOCK) */}
      {activeTab === 'inventory' && (
        <div className="space-y-6">
          <form onSubmit={handleCreateProduct} className="bg-white rounded-xl border border-[#D2E4E8] p-5 space-y-4">
            <h2 className="text-base font-semibold text-[#0F292E]">Add New Inventory Item</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <input
                type="text"
                required
                value={newProdName}
                onChange={(e) => setNewProdName(e.target.value)}
                placeholder="Product Name"
                className="px-3 py-2.5 rounded-lg border border-[#D2E4E8] text-sm"
              />
              <select
                value={newProdCategory}
                onChange={(e) => setNewProdCategory(e.target.value as ProductCategory)}
                className="px-3 py-2.5 rounded-lg border border-[#D2E4E8] text-sm bg-white"
              >
                <option value="sarees">Sarees</option>
                <option value="customization">Customization</option>
                <option value="jewellery">Jewellery</option>
              </select>
              <input
                type="text"
                value={newProdSubcategory}
                onChange={(e) => setNewProdSubcategory(e.target.value)}
                placeholder="Subcategory"
                className="px-3 py-2.5 rounded-lg border border-[#D2E4E8] text-sm"
              />
              <input
                type="text"
                list="fabric-preset-options"
                value={newProdFabric}
                onChange={(e) => setNewProdFabric(e.target.value)}
                placeholder="Fabric / Material"
                className="px-3 py-2.5 rounded-lg border border-[#D2E4E8] text-sm"
              />
              <datalist id="fabric-preset-options">
                {customConfig?.fabrics.map((f) => (
                  <option key={f} value={f} />
                ))}
              </datalist>
              <input
                type="number"
                required
                min={1}
                value={newProdPrice}
                onChange={(e) => setNewProdPrice(e.target.value)}
                placeholder="Price (INR)"
                className="px-3 py-2.5 rounded-lg border border-[#D2E4E8] text-sm font-mono"
              />
              <input
                type="number"
                required
                min={0}
                value={newProdStock}
                onChange={(e) => setNewProdStock(e.target.value)}
                placeholder="Stock Qty"
                className="px-3 py-2.5 rounded-lg border border-[#D2E4E8] text-sm font-mono"
              />
              <input
                type="text"
                value={newProdSizes}
                onChange={(e) => setNewProdSizes(e.target.value)}
                placeholder="Sizes (comma-separated: S, M, L, XL)"
                className="px-3 py-2.5 rounded-lg border border-[#D2E4E8] text-sm"
              />
              <input
                type="text"
                value={newProdColors}
                onChange={(e) => setNewProdColors(e.target.value)}
                placeholder="Colours (comma-separated)"
                className="px-3 py-2.5 rounded-lg border border-[#D2E4E8] text-sm"
              />
              <input
                type="number"
                min={0}
                value={newProdCompareAt}
                onChange={(e) => setNewProdCompareAt(e.target.value)}
                placeholder="Original MRP (₹, optional)"
                className="px-3 py-2.5 rounded-lg border border-[#D2E4E8] text-sm font-mono"
              />
              <input
                type="text"
                value={newProdBubble}
                onChange={(e) => setNewProdBubble(e.target.value)}
                placeholder="Promo Bubble (e.g. Sale, 10% Off)"
                className="px-3 py-2.5 rounded-lg border border-[#D2E4E8] text-sm"
              />
              <select
                value={newProdTone}
                onChange={(e) => setNewProdTone(e.target.value as PromoTone)}
                className="px-3 py-2.5 rounded-lg border border-[#D2E4E8] text-sm bg-white"
              >
                <option value="coral">Bubble: Coral Sale</option>
                <option value="teal">Bubble: Deep Teal</option>
                <option value="peach">Bubble: Blush Peach</option>
              </select>
              <label className="inline-flex items-center gap-2 px-3 py-2.5 rounded-lg border border-[#D2E4E8] text-xs text-[#0F292E] cursor-pointer">
                <input
                  type="checkbox"
                  checked={newProdFeatured}
                  onChange={(e) => setNewProdFeatured(e.target.checked)}
                  className="w-4 h-4 accent-[#006D77]"
                />
                <span>Feature on Frontpage</span>
              </label>
              <input
                type="text"
                value={newProdDesc}
                onChange={(e) => setNewProdDesc(e.target.value)}
                placeholder="Short Description"
                className="sm:col-span-2 lg:col-span-4 px-3 py-2.5 rounded-lg border border-[#D2E4E8] text-sm"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="inline-flex items-center gap-2 text-xs text-[#0F292E] cursor-pointer">
                <input
                  type="checkbox"
                  checked={newProdCustomizable}
                  onChange={(e) => setNewProdCustomizable(e.target.checked)}
                  className="w-4 h-4 accent-[#006D77]"
                />
                <span>Enable Customization tabs (DTG, Puff Print, Embroidery, Glitter, Metallic) on product page</span>
              </label>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-5 py-2.5 min-h-[40px] rounded-lg bg-[#006D77] text-white text-xs font-semibold hover:bg-[#00575F] cursor-pointer"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>Add Product</span>
              </button>
            </div>
          </form>

          <div className="space-y-3">
            {products.map((prod) => (
              <div key={prod.id} className="bg-white rounded-xl border border-[#D2E4E8] p-4 sm:p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-medium text-[#006D77]">
                      {prod.category === 'customization' ? 'Customization' : prod.category} · {prod.subcategory}
                    </p>
                    <h3 className="text-sm sm:text-base font-semibold text-[#0F292E]">{prod.name}</h3>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleToggleProductCustomizable(prod)}
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer border ${
                        prod.is_customizable
                          ? 'bg-[#EDF6F9] text-[#006D77] border-[#83C5BE]'
                          : 'bg-white text-[#466369] border-[#D2E4E8]'
                      }`}
                    >
                      {prod.is_customizable ? 'Customizable' : 'Standard'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleProductActive(prod)}
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                        prod.active ? 'bg-[#EDF6F9] text-[#006D77]' : 'bg-[#FFDDD2] text-[#0F292E]'
                      }`}
                    >
                      {prod.active ? 'Active' : 'Hidden'}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await api.deleteProduct(prod.id);
                        await Promise.all([loadAllAdminData(), onCatalogChanged()]);
                      }}
                      aria-label={`Delete ${prod.name}`}
                      className="p-2 text-[#466369] hover:text-red-700 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end">
                  <div className="lg:col-span-1">
                    <label className="block text-[11px] font-medium text-[#466369] mb-1">Price (₹)</label>
                    <input
                      type="number"
                      value={prodEdits[prod.id]?.price ?? String(prod.price)}
                      onChange={(e) =>
                        setProdEdits((prev) => ({
                          ...prev,
                          [prod.id]: { ...prev[prod.id], price: e.target.value },
                        }))
                      }
                      className="w-full px-2.5 py-2 rounded-lg border border-[#D2E4E8] font-mono tabular-nums text-xs"
                    />
                  </div>
                  <div className="lg:col-span-2">
                    <label className="block text-[11px] font-medium text-[#466369] mb-1">MRP (₹)</label>
                    <input
                      type="number"
                      value={prodEdits[prod.id]?.compare_at_price ?? ''}
                      placeholder="Optional"
                      onChange={(e) =>
                        setProdEdits((prev) => ({
                          ...prev,
                          [prod.id]: { ...prev[prod.id], compare_at_price: e.target.value },
                        }))
                      }
                      className="w-full px-2.5 py-2 rounded-lg border border-[#D2E4E8] font-mono tabular-nums text-xs"
                    />
                  </div>
                  <div className="lg:col-span-1">
                    <label className="block text-[11px] font-medium text-[#466369] mb-1">Stock</label>
                    <input
                      type="number"
                      value={prodEdits[prod.id]?.stock ?? String(prod.stock)}
                      onChange={(e) =>
                        setProdEdits((prev) => ({
                          ...prev,
                          [prod.id]: { ...prev[prod.id], stock: e.target.value },
                        }))
                      }
                      className="w-full px-2.5 py-2 rounded-lg border border-[#D2E4E8] font-mono tabular-nums text-xs"
                    />
                  </div>
                  <div className="lg:col-span-2">
                    <label className="block text-[11px] font-medium text-[#466369] mb-1">Bubble</label>
                    <input
                      type="text"
                      value={prodEdits[prod.id]?.promo_badge ?? prod.promo_badge}
                      placeholder="Sale / 10% Off"
                      onChange={(e) =>
                        setProdEdits((prev) => ({
                          ...prev,
                          [prod.id]: { ...prev[prod.id], promo_badge: e.target.value },
                        }))
                      }
                      className="w-full px-2.5 py-2 rounded-lg border border-[#D2E4E8] text-xs"
                    />
                  </div>
                  <div className="lg:col-span-2">
                    <label className="block text-[11px] font-medium text-[#466369] mb-1">Fabric / Material</label>
                    <input
                      type="text"
                      list="fabric-preset-options"
                      value={prodEdits[prod.id]?.fabric ?? prod.fabric_or_material}
                      onChange={(e) =>
                        setProdEdits((prev) => ({
                          ...prev,
                          [prod.id]: { ...prev[prod.id], fabric: e.target.value },
                        }))
                      }
                      className="w-full px-2.5 py-2 rounded-lg border border-[#D2E4E8] text-xs"
                    />
                  </div>
                  <div className="lg:col-span-2">
                    <label className="block text-[11px] font-medium text-[#466369] mb-1">Sizes</label>
                    <input
                      type="text"
                      value={prodEdits[prod.id]?.sizes ?? prod.available_sizes.join(', ')}
                      onChange={(e) =>
                        setProdEdits((prev) => ({
                          ...prev,
                          [prod.id]: { ...prev[prod.id], sizes: e.target.value },
                        }))
                      }
                      className="w-full px-2.5 py-2 rounded-lg border border-[#D2E4E8] text-xs"
                    />
                  </div>
                  <div className="lg:col-span-1">
                    <label className="block text-[11px] font-medium text-[#466369] mb-1">Colours</label>
                    <input
                      type="text"
                      value={prodEdits[prod.id]?.colors ?? prod.available_colors.join(', ')}
                      onChange={(e) =>
                        setProdEdits((prev) => ({
                          ...prev,
                          [prod.id]: { ...prev[prod.id], colors: e.target.value },
                        }))
                      }
                      className="w-full px-2.5 py-2 rounded-lg border border-[#D2E4E8] text-xs"
                    />
                  </div>
                  <div className="lg:col-span-1">
                    <button
                      type="button"
                      onClick={() => handleSaveProductRow(prod)}
                      className="w-full px-3 py-2 rounded-lg bg-[#006D77] text-white text-xs font-semibold hover:bg-[#00575F] cursor-pointer"
                    >
                      Save
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 4: CUSTOMIZATION OPTIONS (TECHNIQUES, PLACEMENTS, COLOURS, FABRICS) */}
      {activeTab === 'customization' && customConfig && (
        <div className="space-y-6">
          {/* Techniques: DTG, Puff Print, Embroidery, Glitter Print, Metallic Print */}
          <section className="bg-white rounded-xl border border-[#D2E4E8] p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-[#0F292E]">
                  Customization Techniques (Product Page Tabs)
                </h2>
                <p className="text-xs text-[#466369]">
                  Edit names, surcharges, descriptions, or toggle visibility for DTG, Puff Print, Embroidery, Glitter Print, Metallic Print.
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleSaveCustomConfig(customConfig)}
                className="px-4 py-2 min-h-[38px] rounded-lg bg-[#006D77] text-white text-xs font-semibold hover:bg-[#00575F] cursor-pointer"
              >
                Save All Changes
              </button>
            </div>

            <div className="space-y-3">
              {customConfig.techniques.map((tech, idx) => (
                <div
                  key={tech.id}
                  className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center p-3 rounded-xl bg-[#EDF6F9] border border-[#D2E4E8]"
                >
                  <input
                    type="text"
                    value={tech.name}
                    onChange={(e) => {
                      const next = [...customConfig.techniques];
                      next[idx] = { ...tech, name: e.target.value };
                      setCustomConfig({ ...customConfig, techniques: next });
                    }}
                    placeholder="Technique Name"
                    className="sm:col-span-3 px-3 py-2 rounded-lg bg-white border border-[#D2E4E8] text-xs sm:text-sm font-semibold"
                  />
                  <input
                    type="number"
                    min={0}
                    value={tech.surcharge}
                    onChange={(e) => {
                      const next = [...customConfig.techniques];
                      next[idx] = { ...tech, surcharge: Number(e.target.value) };
                      setCustomConfig({ ...customConfig, techniques: next });
                    }}
                    placeholder="Surcharge (₹)"
                    className="sm:col-span-2 px-3 py-2 rounded-lg bg-white border border-[#D2E4E8] text-xs sm:text-sm font-mono"
                  />
                  <input
                    type="text"
                    value={tech.description}
                    onChange={(e) => {
                      const next = [...customConfig.techniques];
                      next[idx] = { ...tech, description: e.target.value };
                      setCustomConfig({ ...customConfig, techniques: next });
                    }}
                    placeholder="Short description"
                    className="sm:col-span-5 px-3 py-2 rounded-lg bg-white border border-[#D2E4E8] text-xs sm:text-sm"
                  />
                  <div className="sm:col-span-2 flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const next = [...customConfig.techniques];
                        next[idx] = { ...tech, active: !tech.active };
                        setCustomConfig({ ...customConfig, techniques: next });
                      }}
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                        tech.active ? 'bg-[#006D77] text-white' : 'bg-white text-[#466369] border border-[#D2E4E8]'
                      }`}
                    >
                      {tech.active ? 'Active' : 'Off'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const next = customConfig.techniques.filter((_, i) => i !== idx);
                        setCustomConfig({ ...customConfig, techniques: next });
                      }}
                      aria-label={`Remove ${tech.name}`}
                      className="p-1.5 text-[#466369] hover:text-red-700 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {/* Add Technique */}
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 pt-2 border-t border-[#EDF6F9]">
              <input
                type="text"
                value={newTechName}
                onChange={(e) => setNewTechName(e.target.value)}
                placeholder="New Technique (e.g. Puff Foil)"
                className="sm:col-span-3 px-3 py-2 rounded-lg border border-[#D2E4E8] text-xs sm:text-sm"
              />
              <input
                type="number"
                value={newTechSurcharge}
                onChange={(e) => setNewTechSurcharge(e.target.value)}
                placeholder="Price ₹"
                className="sm:col-span-2 px-3 py-2 rounded-lg border border-[#D2E4E8] text-xs sm:text-sm font-mono"
              />
              <input
                type="text"
                value={newTechDesc}
                onChange={(e) => setNewTechDesc(e.target.value)}
                placeholder="Description"
                className="sm:col-span-5 px-3 py-2 rounded-lg border border-[#D2E4E8] text-xs sm:text-sm"
              />
              <button
                type="button"
                onClick={() => {
                  if (!newTechName.trim()) return;
                  const nextConfig: CustomizationConfig = {
                    ...customConfig,
                    techniques: [
                      ...customConfig.techniques,
                      {
                        id: `tech-${Date.now()}`,
                        name: newTechName.trim(),
                        surcharge: Math.max(0, Number(newTechSurcharge || 0)),
                        description: newTechDesc.trim() || 'Custom garment finish',
                        active: true,
                      },
                    ],
                  };
                  setNewTechName('');
                  setNewTechDesc('');
                  handleSaveCustomConfig(nextConfig);
                }}
                className="sm:col-span-2 px-3 py-2 rounded-lg bg-[#006D77] text-white text-xs font-semibold hover:bg-[#00575F] cursor-pointer"
              >
                + Add Tab
              </button>
            </div>
          </section>

          {/* Placements & Fabric Presets */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="bg-white rounded-xl border border-[#D2E4E8] p-5 sm:p-6 space-y-4">
              <h2 className="text-base font-semibold text-[#0F292E]">Editable Placements</h2>
              <div className="space-y-2">
                {customConfig.placements.map((pl, idx) => (
                  <div key={`${pl}-${idx}`} className="flex items-center gap-2">
                    <input
                      type="text"
                      value={pl}
                      onChange={(e) => {
                        const next = [...customConfig.placements];
                        next[idx] = e.target.value;
                        setCustomConfig({ ...customConfig, placements: next });
                      }}
                      className="flex-1 px-3 py-2 rounded-lg border border-[#D2E4E8] text-xs sm:text-sm"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const next = customConfig.placements.filter((_, i) => i !== idx);
                        handleSaveCustomConfig({ ...customConfig, placements: next });
                      }}
                      className="p-2 text-[#466369] hover:text-red-700 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
              <div className="flex gap-2 pt-2">
                <input
                  type="text"
                  value={newPlacement}
                  onChange={(e) => setNewPlacement(e.target.value)}
                  placeholder="Add placement (e.g. Back Hem)"
                  className="flex-1 px-3 py-2 rounded-lg border border-[#D2E4E8] text-xs sm:text-sm"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!newPlacement.trim()) return;
                    const next = [...customConfig.placements, newPlacement.trim()];
                    setNewPlacement('');
                    handleSaveCustomConfig({ ...customConfig, placements: next });
                  }}
                  className="px-4 py-2 rounded-lg bg-[#006D77] text-white text-xs font-semibold hover:bg-[#00575F] cursor-pointer"
                >
                  Add
                </button>
              </div>
            </section>

            <section className="bg-white rounded-xl border border-[#D2E4E8] p-5 sm:p-6 space-y-4">
              <h2 className="text-base font-semibold text-[#0F292E]">Editable Fabric Presets</h2>
              <div className="space-y-2">
                {customConfig.fabrics.map((fab, idx) => (
                  <div key={`${fab}-${idx}`} className="flex items-center gap-2">
                    <input
                      type="text"
                      value={fab}
                      onChange={(e) => {
                        const next = [...customConfig.fabrics];
                        next[idx] = e.target.value;
                        setCustomConfig({ ...customConfig, fabrics: next });
                      }}
                      className="flex-1 px-3 py-2 rounded-lg border border-[#D2E4E8] text-xs sm:text-sm"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const next = customConfig.fabrics.filter((_, i) => i !== idx);
                        handleSaveCustomConfig({ ...customConfig, fabrics: next });
                      }}
                      className="p-2 text-[#466369] hover:text-red-700 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
              <div className="flex gap-2 pt-2">
                <input
                  type="text"
                  value={newFabricPreset}
                  onChange={(e) => setNewFabricPreset(e.target.value)}
                  placeholder="Add fabric (e.g. 300 GSM Heavy French Terry)"
                  className="flex-1 px-3 py-2 rounded-lg border border-[#D2E4E8] text-xs sm:text-sm"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!newFabricPreset.trim()) return;
                    const next = [...customConfig.fabrics, newFabricPreset.trim()];
                    setNewFabricPreset('');
                    handleSaveCustomConfig({ ...customConfig, fabrics: next });
                  }}
                  className="px-4 py-2 rounded-lg bg-[#006D77] text-white text-xs font-semibold hover:bg-[#00575F] cursor-pointer"
                >
                  Add
                </button>
              </div>
            </section>
          </div>

          {/* Editable Circular Colour Swatches */}
          <section className="bg-white rounded-xl border border-[#D2E4E8] p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-base font-semibold text-[#0F292E]">
                Editable Colour Swatches (Product &amp; Print/Thread Palette)
              </h2>
              <button
                type="button"
                onClick={() => handleSaveCustomConfig(customConfig)}
                className="px-4 py-2 rounded-lg bg-[#006D77] text-white text-xs font-semibold hover:bg-[#00575F] cursor-pointer"
              >
                Save Colours
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {customConfig.colors.map((c, idx) => (
                <div key={`${c.name}-${idx}`} className="flex items-center gap-2 p-2.5 rounded-xl bg-[#EDF6F9] border border-[#D2E4E8]">
                  <input
                    type="color"
                    value={c.hex}
                    onChange={(e) => {
                      const next = [...customConfig.colors];
                      next[idx] = { ...c, hex: e.target.value };
                      setCustomConfig({ ...customConfig, colors: next });
                    }}
                    className="w-8 h-8 rounded-full border-0 bg-transparent cursor-pointer shrink-0"
                  />
                  <input
                    type="text"
                    value={c.name}
                    onChange={(e) => {
                      const next = [...customConfig.colors];
                      next[idx] = { ...c, name: e.target.value };
                      setCustomConfig({ ...customConfig, colors: next });
                    }}
                    className="flex-1 px-2.5 py-1.5 rounded-lg bg-white border border-[#D2E4E8] text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const next = customConfig.colors.filter((_, i) => i !== idx);
                      handleSaveCustomConfig({ ...customConfig, colors: next });
                    }}
                    className="p-1.5 text-[#466369] hover:text-red-700 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#EDF6F9]">
              <input
                type="color"
                value={newColorHex}
                onChange={(e) => setNewColorHex(e.target.value)}
                className="w-9 h-9 rounded-lg border border-[#D2E4E8] cursor-pointer"
              />
              <input
                type="text"
                value={newColorName}
                onChange={(e) => setNewColorName(e.target.value)}
                placeholder="New Colour Name (e.g. Olive)"
                className="flex-1 min-w-[180px] px-3 py-2 rounded-lg border border-[#D2E4E8] text-xs sm:text-sm"
              />
              <button
                type="button"
                onClick={() => {
                  if (!newColorName.trim()) return;
                  const next = [...customConfig.colors, { name: newColorName.trim(), hex: newColorHex }];
                  setNewColorName('');
                  handleSaveCustomConfig({ ...customConfig, colors: next });
                }}
                className="px-4 py-2 rounded-lg bg-[#006D77] text-white text-xs font-semibold hover:bg-[#00575F] cursor-pointer"
              >
                + Add Colour
              </button>
            </div>
          </section>
        </div>
      )}

      {/* TAB 5: CITY DELIVERY RATES MANAGEMENT */}
      {activeTab === 'rates' && (
        <div className="space-y-6">
          <form onSubmit={handleCreateCityRate} className="bg-white rounded-xl border border-[#D2E4E8] p-5 space-y-4">
            <div>
              <h2 className="text-base font-semibold text-[#0F292E]">Add or Update City Delivery Rate</h2>
              <p className="text-xs text-[#466369]">
                Checkout automatically applies the matching city rate whenever a customer selects or pins a delivery city.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <input
                type="text"
                required
                value={newCity}
                onChange={(e) => setNewCity(e.target.value)}
                placeholder="City (e.g. Ahmedabad)"
                className="px-3 py-2.5 rounded-lg border border-[#D2E4E8] text-sm"
              />
              <input
                type="text"
                required
                value={newState}
                onChange={(e) => setNewState(e.target.value)}
                placeholder="State (e.g. Gujarat)"
                className="px-3 py-2.5 rounded-lg border border-[#D2E4E8] text-sm"
              />
              <input
                type="number"
                required
                min={0}
                value={newFee}
                onChange={(e) => setNewFee(e.target.value)}
                placeholder="Delivery Fee (₹)"
                className="px-3 py-2.5 rounded-lg border border-[#D2E4E8] text-sm font-mono"
              />
              <input
                type="number"
                required
                min={0}
                value={newFreeAbove}
                onChange={(e) => setNewFreeAbove(e.target.value)}
                placeholder="Free Above (₹)"
                className="px-3 py-2.5 rounded-lg border border-[#D2E4E8] text-sm font-mono"
              />
              <input
                type="text"
                required
                value={newEta}
                onChange={(e) => setNewEta(e.target.value)}
                placeholder="ETA (e.g. 2–3 days)"
                className="px-3 py-2.5 rounded-lg border border-[#D2E4E8] text-sm"
              />
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-5 py-2.5 min-h-[40px] rounded-lg bg-[#006D77] text-white text-xs font-semibold hover:bg-[#00575F] cursor-pointer"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>Save City Rate</span>
              </button>
            </div>
          </form>

          <div className="bg-white rounded-xl border border-[#D2E4E8] p-5 overflow-x-auto">
            <table className="w-full text-left text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-[#D2E4E8] text-[#466369]">
                  <th className="py-2.5 pr-4 font-medium">City</th>
                  <th className="py-2.5 px-3 font-medium">State</th>
                  <th className="py-2.5 px-3 font-medium">Delivery Fee (₹)</th>
                  <th className="py-2.5 px-3 font-medium">Free Above (₹)</th>
                  <th className="py-2.5 px-3 font-medium">Delivery ETA</th>
                  <th className="py-2.5 pl-3 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDF6F9]">
                {cityRates.map((rate) => (
                  <tr key={rate.id}>
                    <td className="py-3 pr-4 font-semibold text-[#0F292E] whitespace-nowrap">{rate.city}</td>
                    <td className="py-3 px-3 text-[#466369] whitespace-nowrap">{rate.state}</td>
                    <td className="py-3 px-3">
                      <input
                        type="number"
                        value={rateEdits[rate.id]?.delivery_fee ?? String(rate.delivery_fee)}
                        onChange={(e) =>
                          setRateEdits((prev) => ({
                            ...prev,
                            [rate.id]: { ...prev[rate.id], delivery_fee: e.target.value },
                          }))
                        }
                        className="w-24 px-2 py-1.5 rounded border border-[#D2E4E8] font-mono tabular-nums text-xs"
                      />
                    </td>
                    <td className="py-3 px-3">
                      <input
                        type="number"
                        value={rateEdits[rate.id]?.free_above ?? String(rate.free_above)}
                        onChange={(e) =>
                          setRateEdits((prev) => ({
                            ...prev,
                            [rate.id]: { ...prev[rate.id], free_above: e.target.value },
                          }))
                        }
                        className="w-28 px-2 py-1.5 rounded border border-[#D2E4E8] font-mono tabular-nums text-xs"
                      />
                    </td>
                    <td className="py-3 px-3">
                      <input
                        type="text"
                        value={rateEdits[rate.id]?.eta_days ?? rate.eta_days}
                        onChange={(e) =>
                          setRateEdits((prev) => ({
                            ...prev,
                            [rate.id]: { ...prev[rate.id], eta_days: e.target.value },
                          }))
                        }
                        className="w-28 px-2 py-1.5 rounded border border-[#D2E4E8] text-xs"
                      />
                    </td>
                    <td className="py-3 pl-3 text-right whitespace-nowrap space-x-2">
                      <button
                        type="button"
                        onClick={() => handleSaveCityRateRow(rate)}
                        className="px-3 py-1.5 rounded-lg bg-[#006D77] text-white text-xs font-semibold hover:bg-[#00575F] cursor-pointer"
                      >
                        Save
                      </button>
                      {rate.id !== 'city-standard' && (
                        <button
                          type="button"
                          onClick={async () => {
                            await api.deleteCityRate(rate.id);
                            await Promise.all([loadAllAdminData(), onCityRatesChanged()]);
                          }}
                          aria-label={`Delete ${rate.city}`}
                          className="p-1.5 text-[#466369] hover:text-red-700 cursor-pointer align-middle"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 6: AUTOMATED EMAIL NOTIFICATION LOGS */}
      {activeTab === 'emails' && (
        <div className="bg-white rounded-xl border border-[#D2E4E8] p-5 sm:p-6 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-[#0F292E]">Automated Email Dispatch Audit</h2>
            <p className="text-xs text-[#466369]">
              Every new order and admin status transition triggers an automated customer email (via SMTP when configured,
              and recorded here for full auditability).
            </p>
          </div>

          <div className="space-y-3">
            {emails.map((em) => (
              <div key={em.id} className="p-4 rounded-xl bg-[#EDF6F9] border border-[#D2E4E8] space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-mono font-semibold text-[#006D77]">
                    {em.order_id} · {em.status_trigger}
                  </span>
                  <span className="font-mono text-[#466369]">
                    {em.delivery_state === 'sent_smtp' ? 'Delivered via SMTP' : 'Logged Dispatch'} ·{' '}
                    {new Date(em.created_at).toLocaleString('en-IN')}
                  </span>
                </div>
                <p className="text-sm font-semibold text-[#0F292E]">{em.subject}</p>
                <p className="text-xs text-[#466369]">{em.body_preview}</p>
                <p className="text-xs font-mono text-[#0F292E]">Recipient: {em.recipient_email}</p>
              </div>
            ))}
          </div>
        </div>
      )}
        </div>
      </div>
    </div>
  );
}
