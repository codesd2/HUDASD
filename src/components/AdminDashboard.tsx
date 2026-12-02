import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  BarChart3,
  Box,
  CheckCircle2,
  LayoutTemplate,
  Lock,
  LogOut,
  MapPin,
  Menu,
  MessageCircle,
  Plus,
  Send,
  SlidersHorizontal,
  Tag,
  Trash2,
  Truck,
  Upload,
  X,
} from 'lucide-react';
import {
  onAuthStateChanged,
  onIdTokenChanged,
  signInWithPopup,
  signOut,
  User as FirebaseUser,
} from 'firebase/auth';
import { ChangeEvent, FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { formatINR, setAdminToken } from '../lib/api';
import { api } from '../lib/api';
import { DEFAULT_CATEGORY_TABS, DEFAULT_FRONTPAGE_CONFIG } from '../lib/defaults';
import { auth, googleProvider, PRIMARY_ADMIN_EMAIL } from '../lib/firebase';
import { DEFAULT_FOCAL_POINT, getImageFocalStyle, normalizeFocalPoint } from '../lib/imageFocal';
import {
  checkAdminAccess,
  computeAdminOverviewFromData,
  createProductInFirestore,
  deleteCityRateFromFirestore,
  deleteProductFromFirestore,
  ensureFirestoreSeeded,
  fetchCityRatesFromFirestore,
  fetchCustomizationConfigFromFirestore,
  fetchFrontpageConfigFromFirestore,
  fetchProductsFromFirestore,
  normalizeHexColor,
  saveCityRateInFirestore,
  saveCustomizationConfigToFirestore,
  saveFrontpageConfigToFirestore,
  saveFrontpageProductsInFirestore,
  syncOrdersAndLogsWithFirestore,
  updateCityRateInFirestore,
  updateOrderStatusInFirestore,
  updateProductInFirestore,
} from '../lib/storeDb';
import {
  AdminAnalyticsOverview,
  CatalogTab,
  CategoryDefinition,
  CategoryTabItem,
  CityRate,
  CustomizationConfig,
  EmailNotificationLog,
  FrontpageConfig,
  ImageFocalPoint,
  OrderRecord,
  OrderStatus,
  Product,
  PromoTone,
} from '../types';
import { AdminImageDragManager } from './AdminImageDragManager';
import { MultiSelectDropdown, MultiSelectOption } from './MultiSelectDropdown';

interface AdminDashboardProps {
  onCatalogChanged: () => Promise<void>;
  onCityRatesChanged: () => Promise<void>;
  onCustomizationConfigChanged: () => Promise<void>;
  onFrontpageConfigChanged: () => Promise<void>;
  liveOrderEvent: OrderRecord | null;
}

type AdminTab = 'analytics' | 'frontpage' | 'orders' | 'inventory' | 'customization' | 'rates' | 'emails';

const BUBBLE_PRESETS = ['', 'Sale', 'Discounted', '10% Off', '15% Off', '20% Off', '25% Off', '30% Off'];

const TAB_IMAGE_PRESETS = [
  { label: 'Vastrotam Saree, Style & Gold', url: '/assets/aistudio/Vastrotam__Saree__Style_and_Gold_6875f4e4.png' },
  { label: 'Vastrotam 3-Panel Showcase', url: '/assets/aistudio/Vastrotam__Tradition_in_Every_Detail_95beda48.png' },
  { label: 'Atelier Hero', url: '/src/assets/images/hero_kora_zari_1795444899389.jpg' },
  { label: 'Banarasi Saree', url: '/src/assets/images/product_banarasi_saree_1795444899339.jpg' },
  { label: 'Custom Apparel', url: '/src/assets/images/product_mens_printable_1795444900163.jpg' },
  { label: 'Heirloom Jewellery', url: '/src/assets/images/product_heirloom_jewellery_1795444899445.jpg' },
  { label: 'Embroidery Craft', url: '/src/assets/images/product_custom_embroidery_1795444899545.jpg' },
];

function compressImageToDataUrl(file: File, maxDim = 720, maxChars = 160_000): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.onload = () => {
        const renderAt = (targetDim: number, quality: number) => {
          const scale = Math.min(1, targetDim / Math.max(img.width, img.height));
          const w = Math.max(1, Math.round(img.width * scale));
          const h = Math.max(1, Math.round(img.height * scale));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (!ctx) return null;
          ctx.drawImage(img, 0, 0, w, h);
          return canvas.toDataURL('image/jpeg', quality);
        };

        for (const dim of [maxDim, Math.min(maxDim, 600), Math.min(maxDim, 460)]) {
          for (const q of [0.84, 0.72, 0.58, 0.45]) {
            const candidate = renderAt(dim, q);
            if (!candidate) {
              reject(new Error('Canvas not supported.'));
              return;
            }
            if (candidate.length <= maxChars) {
              resolve(candidate);
              return;
            }
          }
        }
        const fallback = renderAt(420, 0.4);
        if (!fallback) {
          reject(new Error('Canvas not supported.'));
          return;
        }
        resolve(fallback);
      };
      if (typeof reader.result === 'string') {
        img.src = reader.result;
      } else {
        reject(new Error('Unexpected file format.'));
      }
    };
    reader.readAsDataURL(file);
  });
}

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
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(() => auth.currentUser);
  const [isAuthorizedAdmin, setIsAuthorizedAdmin] = useState(false);
  const [authError, setAuthError] = useState('');
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const authenticated = Boolean(firebaseUser && isAuthorizedAdmin);

  const [activeTab, setActiveTab] = useState<AdminTab>('analytics');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [overview, setOverview] = useState<AdminAnalyticsOverview | null>(null);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [cityRates, setCityRates] = useState<CityRate[]>([]);
  const [emails, setEmails] = useState<EmailNotificationLog[]>([]);
  const [customConfig, setCustomConfig] = useState<CustomizationConfig | null>(null);
  const [savedCustomConfigJson, setSavedCustomConfigJson] = useState('');
  const [frontpageConfig, setFrontpageConfig] = useState<FrontpageConfig>(DEFAULT_FRONTPAGE_CONFIG);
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
  const [savePopup, setSavePopup] = useState<{
    title: string;
    message: string;
    variant: 'success' | 'error';
  } | null>(null);

  // Order status dispatch state
  const [orderStatusFilter, setOrderStatusFilter] = useState<string>('all');
  const [statusDrafts, setStatusDrafts] = useState<Record<string, OrderStatus>>({});
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});

  // Add product form state
  const [newProdName, setNewProdName] = useState('');
  const [newProdImages, setNewProdImages] = useState<string[]>([]);
  const [newProdFocalPoints, setNewProdFocalPoints] = useState<ImageFocalPoint[]>([]);
  const [newProdCategories, setNewProdCategories] = useState<string[]>(['customization']);
  const [newProdSubcategories, setNewProdSubcategories] = useState<string[]>([]);
  const [newProdPrice, setNewProdPrice] = useState('');
  const [newProdStock, setNewProdStock] = useState('15');
  const [newProdFabrics, setNewProdFabrics] = useState<string[]>(['260 GSM Combed Organic Cotton']);
  const [newProdSizesList, setNewProdSizesList] = useState<string[]>(['S', 'M', 'L', 'XL', 'XXL']);
  const [newProdColorsList, setNewProdColorsList] = useState<string[]>(['Black', 'Cream', 'White', 'Lite Blue', 'Sage', 'Maroon']);
  const [newProdShowColor, setNewProdShowColor] = useState(true);
  const [newProdShowSize, setNewProdShowSize] = useState(true);
  const [newProdDesc, setNewProdDesc] = useState('');
  const [newProdCompareAt, setNewProdCompareAt] = useState('');
  const [newProdBubble, setNewProdBubble] = useState('');
  const [newProdTone, setNewProdTone] = useState<PromoTone>('coral');
  const [newProdFeatured, setNewProdFeatured] = useState(false);
  const [newProdCustomizable, setNewProdCustomizable] = useState(true);

  // Taxonomy UI helpers in Inventory
  const [showTaxonomyManager, setShowTaxonomyManager] = useState(false);
  const [newCategoryLabel, setNewCategoryLabel] = useState('');
  const [newCategoryImage, setNewCategoryImage] = useState('');
  const [newSubcategoryInput, setNewSubcategoryInput] = useState('');
  const [newSizeInput, setNewSizeInput] = useState('');

  // Add city rate form state
  const [newCity, setNewCity] = useState('');
  const [newState, setNewState] = useState('');
  const [newFee, setNewFee] = useState('59');
  const [newFreeAbove, setNewFreeAbove] = useState('5999');
  const [newEta, setNewEta] = useState('3–4 days');

  // Inline city rate edits
  const [rateEdits, setRateEdits] = useState<Record<string, { delivery_fee: string; free_above: string; eta_days: string }>>({});

  // Inline product edits (images, focal_points, name, desc, categories, subcategories, fabrics, sizes, colors, show_color, show_size, price, stock)
  const [prodEdits, setProdEdits] = useState<
    Record<
      string,
      {
        name: string;
        description: string;
        images: string[];
        focal_points: ImageFocalPoint[];
        categories: string[];
        subcategories: string[];
        fabrics: string[];
        sizes: string[];
        colors: string[];
        show_color: boolean;
        show_size: boolean;
        price: string;
        compare_at_price: string;
        stock: string;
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
    const unsubAuth = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (!user) {
        setAdminToken(null);
        setIsAuthorizedAdmin(false);
        setAuthChecking(false);
        return;
      }
      try {
        const ok = await checkAdminAccess();
        if (ok) {
          const token = await user.getIdToken();
          setAdminToken(token);
          setIsAuthorizedAdmin(true);
          setAuthError('');
        } else {
          setAdminToken(null);
          setIsAuthorizedAdmin(false);
        }
      } catch {
        setAdminToken(null);
        setIsAuthorizedAdmin(false);
      } finally {
        setAuthChecking(false);
      }
    });

    const unsubToken = onIdTokenChanged(auth, async (user) => {
      if (user) {
        const token = await user.getIdToken().catch(() => null);
        if (token) setAdminToken(token);
      } else {
        setAdminToken(null);
      }
    });

    return () => {
      unsubAuth();
      unsubToken();
    };
  }, []);

  const populateProductDrafts = useCallback((prodList: Product[]) => {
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
    prodList.forEach((p, idx) => {
      fpDrafts[p.id] = {
        is_featured: Boolean(p.is_featured),
        featured_order: p.featured_order < 999 ? p.featured_order : idx + 1,
        promo_badge: p.promo_badge || '',
        promo_tone: p.promo_tone || 'coral',
        compare_at_price: p.compare_at_price ? String(p.compare_at_price) : '',
      };
    });
    setFrontpageDrafts(fpDrafts);

    const pEdits: Record<
      string,
      {
        name: string;
        description: string;
        images: string[];
        focal_points: ImageFocalPoint[];
        categories: string[];
        subcategories: string[];
        fabrics: string[];
        sizes: string[];
        colors: string[];
        show_color: boolean;
        show_size: boolean;
        price: string;
        compare_at_price: string;
        stock: string;
        promo_badge: string;
      }
    > = {};
    for (const p of prodList) {
      const parsedCats =
        Array.isArray(p.categories) && p.categories.length > 0 ? p.categories : [p.category];
      const parsedSubs = p.subcategory
        ? p.subcategory
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        : [];
      const parsedFabrics = p.fabric_or_material
        ? p.fabric_or_material
            .split(',')
            .map((f) => f.trim())
            .filter(Boolean)
        : [];
      const parsedImages =
        Array.isArray(p.images) && p.images.length > 0
          ? p.images
          : p.image_url
            ? [p.image_url]
            : [];
      const parsedFocals = parsedImages.map((_, idx) =>
        normalizeFocalPoint(
          p.image_focal_points?.[idx] ?? (idx === 0 ? p.image_focal_point : DEFAULT_FOCAL_POINT)
        )
      );
      pEdits[p.id] = {
        name: p.name,
        description: p.description,
        images: parsedImages,
        focal_points: parsedFocals,
        categories: parsedCats,
        subcategories: parsedSubs,
        fabrics: parsedFabrics,
        sizes: p.available_sizes,
        colors: p.available_colors,
        show_color: p.show_color !== false,
        show_size: p.show_size !== false,
        price: String(p.price),
        compare_at_price: p.compare_at_price ? String(p.compare_at_price) : '',
        stock: String(p.stock),
        promo_badge: p.promo_badge || '',
      };
    }
    setProdEdits(pEdits);
  }, []);

  const populateRateEdits = useCallback((ratesList: CityRate[]) => {
    const rEdits: Record<string, { delivery_fee: string; free_above: string; eta_days: string }> = {};
    for (const r of ratesList) {
      rEdits[r.id] = {
        delivery_fee: String(r.delivery_fee),
        free_above: String(r.free_above),
        eta_days: r.eta_days,
      };
    }
    setRateEdits(rEdits);
  }, []);

  const loadAllAdminData = useCallback(async () => {
    setLoadingData(true);
    try {
      const [ordRes, mailRes] = await Promise.all([
        api.getAdminOrders().catch(() => ({ orders: [] as OrderRecord[] })),
        api.getAdminEmails().catch(() => ({ emails: [] as EmailNotificationLog[] })),
      ]);

      await ensureFirestoreSeeded(ordRes.orders, mailRes.emails);

      const [fsCustomCfg, fsFrontpageCfg, fsProducts, fsRates, syncRes] = await Promise.all([
        fetchCustomizationConfigFromFirestore(),
        fetchFrontpageConfigFromFirestore(),
        fetchProductsFromFirestore(true),
        fetchCityRatesFromFirestore(true),
        syncOrdersAndLogsWithFirestore(ordRes.orders, mailRes.emails),
      ]);

      if (syncRes.restoredForServer.length > 0) {
        api.restoreAdminOrders(syncRes.restoredForServer).catch(() => {});
      }

      setCustomConfig(fsCustomCfg);
      setSavedCustomConfigJson(JSON.stringify(fsCustomCfg));
      setFrontpageConfig(fsFrontpageCfg);
      setProducts(fsProducts);
      setCityRates(fsRates);
      setOrders(syncRes.orders);
      setEmails(syncRes.logs);
      setOverview(computeAdminOverviewFromData(syncRes.orders, fsProducts, fsCustomCfg.categories));

      populateProductDrafts(fsProducts);
      populateRateEdits(fsRates);

      const sDrafts: Record<string, OrderStatus> = {};
      for (const o of syncRes.orders) sDrafts[o.id] = o.status;
      setStatusDrafts(sDrafts);

      await Promise.all([
        onCatalogChanged(),
        onCityRatesChanged(),
        onCustomizationConfigChanged(),
        onFrontpageConfigChanged(),
      ]);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to load store data.');
    } finally {
      setLoadingData(false);
    }
  }, [
    onCatalogChanged,
    onCityRatesChanged,
    onCustomizationConfigChanged,
    onFrontpageConfigChanged,
    populateProductDrafts,
    populateRateEdits,
  ]);

  const loadLiveOrderUpdates = useCallback(async () => {
    try {
      const [ordRes, mailRes] = await Promise.all([
        api.getAdminOrders().catch(() => ({ orders: [] as OrderRecord[] })),
        api.getAdminEmails().catch(() => ({ emails: [] as EmailNotificationLog[] })),
      ]);
      const syncRes = await syncOrdersAndLogsWithFirestore(ordRes.orders, mailRes.emails);
      setOrders(syncRes.orders);
      setEmails(syncRes.logs);
      setOverview(
        computeAdminOverviewFromData(
          syncRes.orders,
          products,
          customConfig?.categories || []
        )
      );
      setStatusDrafts((prev) => {
        const next: Record<string, OrderStatus> = { ...prev };
        for (const o of syncRes.orders) {
          if (!next[o.id]) next[o.id] = o.status;
        }
        return next;
      });
    } catch {
      // Ignore transient live order refresh failures
    }
  }, [customConfig?.categories, products]);

  useEffect(() => {
    if (authenticated) {
      loadAllAdminData();
    }
  }, [authenticated, loadAllAdminData]);

  useEffect(() => {
    if (authenticated && liveOrderEvent) {
      loadLiveOrderUpdates();
    }
  }, [authenticated, liveOrderEvent, loadLiveOrderUpdates]);

  useEffect(() => {
    if (!savePopup) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSavePopup(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [savePopup]);

  const handleGoogleSignIn = async () => {
    setAuthError('');
    setAuthSubmitting(true);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      const ok = await checkAdminAccess();
      if (!ok) {
        setAdminToken(null);
        setIsAuthorizedAdmin(false);
        setAuthError(
          `Signed in as ${cred.user.email || 'unknown account'}, which does not have admin permission. Sign in with ${PRIMARY_ADMIN_EMAIL}.`
        );
      } else {
        const token = await cred.user.getIdToken();
        setAdminToken(token);
        setIsAuthorizedAdmin(true);
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to complete Google Sign-In.');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleSwitchGoogleAccount = async () => {
    setAuthError('');
    setAuthSubmitting(true);
    try {
      await signOut(auth);
      setAdminToken(null);
      setIsAuthorizedAdmin(false);
      const cred = await signInWithPopup(auth, googleProvider);
      const ok = await checkAdminAccess();
      if (!ok) {
        setAuthError(
          `Signed in as ${cred.user.email || 'unknown account'}, which is not an authorized store admin.`
        );
      } else {
        const token = await cred.user.getIdToken();
        setAdminToken(token);
        setIsAuthorizedAdmin(true);
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to switch Google account.');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleAdminSignOut = async () => {
    await signOut(auth).catch(() => {});
    setAdminToken(null);
    setIsAuthorizedAdmin(false);
  };

  const showToast = (msg: string) => {
    setActionFeedback(msg);
    window.setTimeout(() => setActionFeedback(''), 3500);
  };

  const showConfirmPopup = (title: string, message: string, variant: 'success' | 'error' = 'success') => {
    setSavePopup({ title, message, variant });
  };

  const categoryDropdownOptions: MultiSelectOption[] = useMemo(
    () =>
      (customConfig?.categories || []).map((c) => ({
        value: c.slug,
        label: c.label,
      })),
    [customConfig?.categories]
  );

  const subcategoryDropdownOptions: MultiSelectOption[] = useMemo(
    () =>
      (customConfig?.subcategories || []).map((s) => ({
        value: s,
        label: s,
      })),
    [customConfig?.subcategories]
  );

  const fabricDropdownOptions: MultiSelectOption[] = useMemo(
    () =>
      (customConfig?.fabrics || []).map((f) => ({
        value: f,
        label: f,
      })),
    [customConfig?.fabrics]
  );

  const sizeDropdownOptions: MultiSelectOption[] = useMemo(
    () =>
      (customConfig?.sizes || []).map((s) => ({
        value: s,
        label: s,
      })),
    [customConfig?.sizes]
  );

  const colorDropdownOptions: MultiSelectOption[] = useMemo(
    () =>
      (customConfig?.colors || []).map((c) => ({
        value: c.name,
        label: c.name,
        colorHex: c.hex,
      })),
    [customConfig?.colors]
  );

  const categoryLabelBySlug = useMemo(() => {
    const map: Record<string, string> = {};
    for (const c of customConfig?.categories || []) map[c.slug] = c.label;
    return map;
  }, [customConfig?.categories]);

  const isCustomDirty = useMemo(
    () =>
      Boolean(
        customConfig &&
          savedCustomConfigJson &&
          JSON.stringify(customConfig) !== savedCustomConfigJson
      ),
    [customConfig, savedCustomConfigJson]
  );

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
        <div className="bg-white rounded-2xl border border-[#D2E4E8] p-6 sm:p-8 space-y-5 shadow-xs">
          <div className="w-11 h-11 rounded-xl bg-[#EDF6F9] border border-[#D2E4E8] flex items-center justify-center text-[#006D77]">
            <Lock className="w-5 h-5" aria-hidden="true" />
          </div>

          <div>
            <h1 className="text-xl font-semibold text-[#0F292E]" style={{ fontFamily: 'var(--font-display)' }}>
              Admin Dashboard Sign-In
            </h1>
            <p className="mt-1.5 text-sm text-[#466369] leading-relaxed">
              Sign in with your authorized Google account to permanently save customization options, inventory, frontpage settings, city rates, and order updates in cloud storage.
            </p>
          </div>

          {firebaseUser && !isAuthorizedAdmin && (
            <div className="p-3.5 rounded-xl bg-[#FFDDD2]/45 border border-[#E29578] text-xs text-[#0F292E] space-y-1">
              <p className="font-semibold">Signed in as: {firebaseUser.email || 'Unknown user'}</p>
              <p className="text-[#466369]">
                This Google account is not on the store admin allowlist ({PRIMARY_ADMIN_EMAIL}).
              </p>
            </div>
          )}

          {authError && (
            <p role="alert" className="text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
              {authError}
            </p>
          )}

          {firebaseUser && !isAuthorizedAdmin ? (
            <div className="flex flex-col sm:flex-row gap-2.5">
              <button
                type="button"
                disabled={authSubmitting}
                onClick={handleSwitchGoogleAccount}
                className="flex-1 py-3 min-h-[44px] rounded-lg bg-[#006D77] text-white text-sm font-semibold hover:bg-[#00575F] disabled:opacity-60 cursor-pointer"
              >
                {authSubmitting ? 'Connecting...' : 'Switch Google Account'}
              </button>
              <button
                type="button"
                disabled={authSubmitting}
                onClick={handleAdminSignOut}
                className="px-4 py-3 min-h-[44px] rounded-lg border border-[#D2E4E8] text-sm font-semibold text-[#0F292E] hover:bg-[#EDF6F9] cursor-pointer"
              >
                Sign Out
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={authSubmitting}
              onClick={handleGoogleSignIn}
              className="w-full py-3 min-h-[44px] rounded-lg bg-[#006D77] text-white text-sm font-semibold hover:bg-[#00575F] disabled:opacity-60 cursor-pointer"
            >
              {authSubmitting ? 'Signing in...' : 'Sign in with Google'}
            </button>
          )}
        </div>
      </div>
    );
  }

  const handleUpdateOrderStatus = async (orderId: string) => {
    const nextStatus = statusDrafts[orderId];
    const note = noteDrafts[orderId] || '';
    try {
      const res = await api.updateOrderStatus(orderId, nextStatus, note);
      await updateOrderStatusInFirestore(res.order, res.emailLog);
      setNoteDrafts((prev) => ({ ...prev, [orderId]: '' }));
      setOrders((prev) => prev.map((o) => (o.id === orderId ? res.order : o)));
      await loadLiveOrderUpdates();
      showConfirmPopup(
        'Order Status Saved',
        `Order ${orderId} updated to "${nextStatus}" and WhatsApp notification logged.`
      );
    } catch (err) {
      showConfirmPopup(
        'Order Update Failed',
        err instanceof Error ? err.message : 'Failed to update order.',
        'error'
      );
    }
  };

  const handleProductImagesUpload = async (
    target: 'new' | string,
    files: FileList
  ) => {
    const fileList = Array.from(files);
    if (fileList.length === 0) return;
    try {
      const dataUrls = await Promise.all(fileList.map((file) => compressImageToDataUrl(file)));
      if (target === 'new') {
        setNewProdImages((prev) => [...prev, ...dataUrls]);
        setNewProdFocalPoints((prev) => [
          ...prev,
          ...dataUrls.map(() => ({ ...DEFAULT_FOCAL_POINT })),
        ]);
        showToast(`${dataUrls.length} product photo${dataUrls.length > 1 ? 's' : ''} added — drag to reposition or reorder.`);
      } else {
        setProdEdits((prev) => ({
          ...prev,
          [target]: {
            ...prev[target],
            images: [...(prev[target]?.images || []), ...dataUrls],
            focal_points: [
              ...(prev[target]?.focal_points || []),
              ...dataUrls.map(() => ({ ...DEFAULT_FOCAL_POINT })),
            ],
          },
        }));
        showToast('Photo(s) added — drag inside the preview to reposition, then click "Save Changes".');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to process image.');
    }
  };

  const syncSingleProductState = (saved: Product) => {
    setProducts((prev) => prev.map((p) => (p.id === saved.id ? saved : p)));
    const parsedCats =
      Array.isArray(saved.categories) && saved.categories.length > 0 ? saved.categories : [saved.category];
    const parsedSubs = saved.subcategory
      ? saved.subcategory
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : [];
    const parsedFabrics = saved.fabric_or_material
      ? saved.fabric_or_material
          .split(',')
          .map((f) => f.trim())
          .filter(Boolean)
      : [];
    const parsedImages =
      Array.isArray(saved.images) && saved.images.length > 0
        ? saved.images
        : saved.image_url
          ? [saved.image_url]
          : [];
    const parsedFocals = parsedImages.map((_, idx) =>
      normalizeFocalPoint(
        saved.image_focal_points?.[idx] ?? (idx === 0 ? saved.image_focal_point : DEFAULT_FOCAL_POINT)
      )
    );
    setProdEdits((prev) => ({
      ...prev,
      [saved.id]: {
        name: saved.name,
        description: saved.description,
        images: parsedImages,
        focal_points: parsedFocals,
        categories: parsedCats,
        subcategories: parsedSubs,
        fabrics: parsedFabrics,
        sizes: saved.available_sizes,
        colors: saved.available_colors,
        show_color: saved.show_color !== false,
        show_size: saved.show_size !== false,
        price: String(saved.price),
        compare_at_price: saved.compare_at_price ? String(saved.compare_at_price) : '',
        stock: String(saved.stock),
        promo_badge: saved.promo_badge || '',
      },
    }));
    setFrontpageDrafts((prev) => ({
      ...prev,
      [saved.id]: {
        is_featured: Boolean(saved.is_featured),
        featured_order: saved.featured_order < 999 ? saved.featured_order : prev[saved.id]?.featured_order ?? 1,
        promo_badge: saved.promo_badge || '',
        promo_tone: saved.promo_tone || 'coral',
        compare_at_price: saved.compare_at_price ? String(saved.compare_at_price) : '',
      },
    }));
  };

  const handleCreateProduct = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const createdName = newProdName.trim();
      const primaryCat = newProdCategories[0] || 'customization';
      const cleanedImages = newProdImages.map((u) => u.trim()).filter(Boolean);
      const cleanedFocals = cleanedImages.map((_, idx) =>
        normalizeFocalPoint(newProdFocalPoints[idx] ?? DEFAULT_FOCAL_POINT)
      );
      const created = await createProductInFirestore({
        name: createdName,
        category: primaryCat,
        categories: newProdCategories.length > 0 ? newProdCategories : [primaryCat],
        subcategory:
          newProdSubcategories.length > 0
            ? newProdSubcategories.join(', ')
            : primaryCat === 'customization'
              ? 'Custom Apparel'
              : 'Atelier Edition',
        price: Number(newProdPrice),
        compare_at_price: newProdCompareAt ? Number(newProdCompareAt) : null,
        stock: Number(newProdStock),
        image_url: cleanedImages[0] || undefined,
        images: cleanedImages.length > 0 ? cleanedImages : undefined,
        image_focal_points: cleanedFocals.length > 0 ? cleanedFocals : undefined,
        fabric_or_material:
          newProdFabrics.length > 0 ? newProdFabrics.join(', ') : 'Handcrafted',
        description: newProdDesc || 'Curated Vastrotam atelier piece.',
        is_customizable: newProdCustomizable,
        customization_type: newProdCustomizable ? 'print' : 'none',
        available_sizes: newProdSizesList.length > 0 ? newProdSizesList : ['Standard'],
        available_colors: newProdColorsList.length > 0 ? newProdColorsList : ['Black', 'Cream', 'White'],
        show_color: newProdShowColor,
        show_size: newProdShowSize,
        is_featured: newProdFeatured,
        featured_order: 1,
        promo_badge: newProdBubble.trim(),
        promo_tone: newProdTone,
      });
      setProducts((prev) => [created, ...prev]);
      syncSingleProductState(created);
      setNewProdName('');
      setNewProdImages([]);
      setNewProdFocalPoints([]);
      setNewProdSubcategories([]);
      setNewProdPrice('');
      setNewProdCompareAt('');
      setNewProdBubble('');
      setNewProdFeatured(false);
      setNewProdShowColor(true);
      setNewProdShowSize(true);
      setNewProdDesc('');
      await Promise.all([loadAllAdminData(), onCatalogChanged()]);
      showConfirmPopup(
        'Product Added',
        `"${createdName || 'New product'}" has been saved permanently and published to the storefront.`
      );
    } catch (err) {
      showConfirmPopup(
        'Save Failed',
        err instanceof Error ? err.message : 'Unable to add product.',
        'error'
      );
    }
  };

  const handleSaveProductRow = async (prod: Product) => {
    const edit = prodEdits[prod.id];
    if (!edit) return;
    try {
      const primaryCat = edit.categories[0] || prod.category;
      const cleanedImages = edit.images.map((u) => u.trim()).filter(Boolean);
      const finalImages = cleanedImages.length > 0 ? cleanedImages : [prod.image_url];
      const finalFocals = finalImages.map((_, idx) =>
        normalizeFocalPoint(edit.focal_points?.[idx] ?? DEFAULT_FOCAL_POINT)
      );
      const saved = await updateProductInFirestore(
        prod.id,
        {
          name: edit.name.trim() || prod.name,
          description: edit.description,
          image_url: finalImages[0] || prod.image_url,
          images: finalImages,
          image_focal_points: finalFocals,
          category: primaryCat,
          categories: edit.categories.length > 0 ? edit.categories : [primaryCat],
          subcategory: edit.subcategories.length > 0 ? edit.subcategories.join(', ') : prod.subcategory,
          fabric_or_material:
            edit.fabrics.length > 0 ? edit.fabrics.join(', ') : prod.fabric_or_material,
          available_sizes: edit.sizes.length > 0 ? edit.sizes : prod.available_sizes,
          available_colors: edit.colors.length > 0 ? edit.colors : prod.available_colors,
          show_color: edit.show_color,
          show_size: edit.show_size,
          price: Number(edit.price),
          compare_at_price: edit.compare_at_price.trim() ? Number(edit.compare_at_price) : null,
          stock: Number(edit.stock),
          promo_badge: edit.promo_badge.trim(),
        },
        prod
      );
      syncSingleProductState(saved);
      await onCatalogChanged();
      showConfirmPopup(
        'Product Changes Saved',
        `Saved all updates for "${saved.name}".`
      );
    } catch (err) {
      showConfirmPopup(
        'Save Failed',
        err instanceof Error ? err.message : 'Unable to save product changes.',
        'error'
      );
    }
  };

  const handleToggleProductActive = async (prod: Product) => {
    try {
      const saved = await updateProductInFirestore(prod.id, { active: !prod.active }, prod);
      syncSingleProductState(saved);
      await onCatalogChanged();
      showConfirmPopup(
        'Visibility Updated',
        `"${prod.name}" is now ${saved.active ? 'visible' : 'hidden'} on the storefront.`
      );
    } catch (err) {
      showConfirmPopup(
        'Update Failed',
        err instanceof Error ? err.message : 'Unable to update visibility.',
        'error'
      );
    }
  };

  const handleToggleProductCustomizable = async (prod: Product) => {
    try {
      const saved = await updateProductInFirestore(
        prod.id,
        { is_customizable: !prod.is_customizable },
        prod
      );
      syncSingleProductState(saved);
      await onCatalogChanged();
      showConfirmPopup(
        'Customization Updated',
        `Customization ${saved.is_customizable ? 'enabled' : 'disabled'} for "${prod.name}".`
      );
    } catch (err) {
      showConfirmPopup(
        'Update Failed',
        err instanceof Error ? err.message : 'Unable to update customization setting.',
        'error'
      );
    }
  };

  const handleToggleProductShowColor = async (prod: Product) => {
    try {
      const nextVal = prod.show_color === false;
      const saved = await updateProductInFirestore(prod.id, { show_color: nextVal }, prod);
      syncSingleProductState(saved);
      await onCatalogChanged();
      showConfirmPopup(
        'Colour Selector Updated',
        `Colour selector is now ${nextVal ? 'shown' : 'hidden'} for "${prod.name}".`
      );
    } catch (err) {
      showConfirmPopup(
        'Update Failed',
        err instanceof Error ? err.message : 'Unable to update colour selector.',
        'error'
      );
    }
  };

  const handleToggleProductShowSize = async (prod: Product) => {
    try {
      const nextVal = prod.show_size === false;
      const saved = await updateProductInFirestore(prod.id, { show_size: nextVal }, prod);
      syncSingleProductState(saved);
      await onCatalogChanged();
      showConfirmPopup(
        'Size Selector Updated',
        `Size selector is now ${nextVal ? 'shown' : 'hidden'} for "${prod.name}".`
      );
    } catch (err) {
      showConfirmPopup(
        'Update Failed',
        err instanceof Error ? err.message : 'Unable to update size selector.',
        'error'
      );
    }
  };

  const handleSaveFrontpageConfig = async (nextCfg: FrontpageConfig) => {
    try {
      const savedFp = await saveFrontpageConfigToFirestore(nextCfg, customConfig?.categories);
      setFrontpageConfig(savedFp);
      await onFrontpageConfigChanged();
      showConfirmPopup(
        'Frontpage Settings Saved',
        'Hero showcase, section headings, square tab images, and Featured Collections mode have been saved.'
      );
    } catch (err) {
      showConfirmPopup(
        'Save Failed',
        err instanceof Error ? err.message : 'Unable to save frontpage settings.',
        'error'
      );
    }
  };

  const updateCategoryTab = (tabId: CatalogTab, patch: Partial<CategoryTabItem>) => {
    setFrontpageConfig((prev) => {
      const baseTabs = prev.categoryTabs?.length ? prev.categoryTabs : DEFAULT_CATEGORY_TABS;
      return {
        ...prev,
        categoryTabs: baseTabs.map((t) => (t.id === tabId ? { ...t, ...patch } : t)),
      };
    });
  };

  const handleTabImageUpload = async (tabId: CatalogTab, e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await compressImageToDataUrl(file, 720, 180_000);
      updateCategoryTab(tabId, { image_url: dataUrl });
      showToast('Tab image ready — click "Save Tab Images & Settings" to publish.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to process image.');
    } finally {
      e.target.value = '';
    }
  };

  const handleHeroImageUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await compressImageToDataUrl(file, 1280, 300_000);
      setFrontpageConfig((prev) => ({ ...prev, heroImageUrl: dataUrl }));
      showToast('Hero showcase image ready — click "Save Hero & Frontpage Settings" to publish.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to process image.');
    } finally {
      e.target.value = '';
    }
  };

  const handleSaveFrontpageProducts = async () => {
    try {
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
      const updatedProducts = await saveFrontpageProductsInFirestore(payload);
      setProducts(updatedProducts);
      updatedProducts.forEach((saved) => syncSingleProductState(saved));
      await onCatalogChanged();
      showConfirmPopup(
        'Featured Collections Saved',
        'Featured product selections, display order, and sale/discount bubbles have been saved.'
      );
    } catch (err) {
      showConfirmPopup(
        'Save Failed',
        err instanceof Error ? err.message : 'Unable to save featured products.',
        'error'
      );
    }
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
    try {
      let prevCategories: CategoryDefinition[] | undefined;
      if (savedCustomConfigJson) {
        try {
          prevCategories = (JSON.parse(savedCustomConfigJson) as CustomizationConfig).categories;
        } catch {
          prevCategories = undefined;
        }
      }
      const { config: savedCfg, frontpageConfig: savedFp } = await saveCustomizationConfigToFirestore(
        nextConfig,
        prevCategories
      );
      setCustomConfig(savedCfg);
      setSavedCustomConfigJson(JSON.stringify(savedCfg));
      setFrontpageConfig(savedFp);
      await Promise.all([onCustomizationConfigChanged(), onFrontpageConfigChanged()]);
      showConfirmPopup(
        'Options Saved',
        'Categories, subcategories, customization options, fabrics, sizes & colours have been saved permanently.'
      );
    } catch (err) {
      showConfirmPopup(
        'Save Failed',
        err instanceof Error ? err.message : 'Unable to save settings.',
        'error'
      );
    }
  };

  const handleAddTaxonomyOption = async (
    kind: 'category' | 'subcategory' | 'fabric' | 'size' | 'color',
    rawValue: string
  ) => {
    if (!customConfig) return;
    const clean = rawValue.trim();
    if (!clean) return;
    if (kind === 'category') {
      const slug =
        clean
          .toLowerCase()
          .replace(/[^a-z0-9-]+/g, '-')
          .replace(/(^-|-$)/g, '') || `cat-${Date.now()}`;
      if (customConfig.categories.some((c) => c.slug === slug)) return;
      await handleSaveCustomConfig({
        ...customConfig,
        categories: [
          ...customConfig.categories,
          { slug, label: clean, image_url: '/src/assets/images/hero_kora_zari_1795444899389.jpg' },
        ],
      });
    } else if (kind === 'subcategory') {
      if (customConfig.subcategories.includes(clean)) return;
      await handleSaveCustomConfig({
        ...customConfig,
        subcategories: [...customConfig.subcategories, clean],
      });
    } else if (kind === 'fabric') {
      if (customConfig.fabrics.includes(clean)) return;
      await handleSaveCustomConfig({
        ...customConfig,
        fabrics: [...customConfig.fabrics, clean],
      });
    } else if (kind === 'size') {
      if (customConfig.sizes.includes(clean)) return;
      await handleSaveCustomConfig({
        ...customConfig,
        sizes: [...customConfig.sizes, clean],
      });
    } else if (kind === 'color') {
      if (customConfig.colors.some((c) => c.name.toLowerCase() === clean.toLowerCase())) return;
      await handleSaveCustomConfig({
        ...customConfig,
        colors: [...customConfig.colors, { name: clean, hex: '#006D77' }],
      });
    }
  };

  const handleCreateCityRate = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const savedCity = newCity.trim();
      await saveCityRateInFirestore({
        city: savedCity,
        state: newState,
        delivery_fee: Number(newFee),
        free_above: Number(newFreeAbove),
        eta_days: newEta,
      });
      setNewCity('');
      setNewState('');
      const rates = await fetchCityRatesFromFirestore(true);
      setCityRates(rates);
      populateRateEdits(rates);
      await onCityRatesChanged();
      showConfirmPopup(
        'City Rate Saved',
        `Delivery rate for "${savedCity}" has been saved.`
      );
    } catch (err) {
      showConfirmPopup(
        'Save Failed',
        err instanceof Error ? err.message : 'Unable to save city rate.',
        'error'
      );
    }
  };

  const handleSaveCityRateRow = async (rate: CityRate) => {
    const edit = rateEdits[rate.id];
    if (!edit) return;
    try {
      await updateCityRateInFirestore(rate.id, {
        delivery_fee: Number(edit.delivery_fee),
        free_above: Number(edit.free_above),
        eta_days: edit.eta_days,
      });
      const rates = await fetchCityRatesFromFirestore(true);
      setCityRates(rates);
      populateRateEdits(rates);
      await onCityRatesChanged();
      showConfirmPopup(
        'City Rate Updated',
        `Saved updated delivery rate for ${rate.city}.`
      );
    } catch (err) {
      showConfirmPopup(
        'Save Failed',
        err instanceof Error ? err.message : 'Unable to update city rate.',
        'error'
      );
    }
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
    { id: 'emails', label: 'WhatsApp Logs', count: emails.length, icon: MessageCircle },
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
              <p className="text-xs font-medium text-[#006D77]">Vastrotam</p>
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

          <div className={`${sidebarOpen ? 'block' : 'hidden'} lg:block pt-3 border-t border-[#EDF6F9] space-y-2`}>
            {firebaseUser?.email && (
              <p className="text-[11px] font-mono text-[#466369] truncate px-1" title={firebaseUser.email}>
                {firebaseUser.email}
              </p>
            )}
            <button
              type="button"
              onClick={handleAdminSignOut}
              className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2.5 min-h-[42px] rounded-xl bg-[#EDF6F9] border border-[#D2E4E8] text-xs font-semibold text-[#0F292E] hover:bg-[#FFDDD2]/55 transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Sign Out Admin</span>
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
                    <th className="py-2.5 pr-4 font-medium">WhatsApp / Phone</th>
                    <th className="py-2.5 px-4 font-medium text-right">Orders</th>
                    <th className="py-2.5 px-4 font-medium text-right">Total Spend</th>
                    <th className="py-2.5 pl-4 font-medium text-right">Last Purchase</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EDF6F9]">
                  {overview.topCustomers.map((cust) => (
                    <tr key={cust.phone || cust.name} className="hover:bg-[#EDF6F9]/50">
                      <td className="py-3 pr-4 font-semibold text-[#0F292E]">{cust.name}</td>
                      <td className="py-3 pr-4 font-mono text-[#466369]">{cust.phone}</td>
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
          {/* Hero Showcase Image & Text Editor */}
          <section className="bg-white rounded-xl border border-[#D2E4E8] p-5 sm:p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-[#0F292E]">
                  Frontpage Hero Showcase Image &amp; Text
                </h2>
                <p className="text-xs text-[#466369]">
                  Change the hero showcase photo, headline, tagline, or optional bottom image caption overlay.
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleSaveFrontpageConfig(frontpageConfig)}
                className="px-4 py-2 min-h-[40px] rounded-lg bg-[#006D77] text-white text-xs font-semibold hover:bg-[#00575F] cursor-pointer"
              >
                Save Hero &amp; Frontpage Settings
              </button>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              <div className="lg:col-span-5 space-y-3">
                <div className="relative aspect-[3/2] w-full rounded-xl overflow-hidden border border-[#D2E4E8] bg-[#FBF1DF]">
                  <img
                    src={frontpageConfig.heroImageUrl || '/assets/aistudio/Vastrotam__Saree__Style_and_Gold_6875f4e4.png'}
                    alt="Hero Showcase Preview"
                    className="w-full h-full object-cover object-center"
                  />
                  {frontpageConfig.heroBadgeText?.trim() && (
                    <div className="absolute inset-x-0 bottom-0 p-3 bg-gradient-to-t from-[#0F292E]/85 via-[#0F292E]/40 to-transparent">
                      <p className="text-xs text-white font-medium">{frontpageConfig.heroBadgeText.trim()}</p>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-medium text-[#466369] mb-1">Hero Image URL</label>
                    <input
                      type="text"
                      value={frontpageConfig.heroImageUrl?.startsWith('data:') ? '' : frontpageConfig.heroImageUrl || ''}
                      onChange={(e) => setFrontpageConfig({ ...frontpageConfig, heroImageUrl: e.target.value })}
                      placeholder={frontpageConfig.heroImageUrl?.startsWith('data:') ? 'Custom uploaded image' : '/assets/aistudio/... or https://...'}
                      className="w-full px-2.5 py-2 rounded-lg bg-white border border-[#D2E4E8] text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[#466369] mb-1">Quick Preset</label>
                    <select
                      value={TAB_IMAGE_PRESETS.some((p) => p.url === frontpageConfig.heroImageUrl) ? frontpageConfig.heroImageUrl : ''}
                      onChange={(e) => {
                        if (e.target.value) setFrontpageConfig({ ...frontpageConfig, heroImageUrl: e.target.value });
                      }}
                      className="w-full px-2.5 py-2 rounded-lg bg-white border border-[#D2E4E8] text-xs"
                    >
                      <option value="">Select preset image...</option>
                      {TAB_IMAGE_PRESETS.map((preset) => (
                        <option key={preset.url} value={preset.url}>
                          {preset.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <label className="inline-flex w-full items-center justify-center gap-1.5 px-3 py-2 min-h-[38px] rounded-lg bg-[#EDF6F9] border border-[#D2E4E8] text-xs font-semibold text-[#006D77] hover:bg-[#FFDDD2]/40 cursor-pointer">
                  <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Upload New Hero Image</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleHeroImageUpload}
                    className="sr-only"
                  />
                </label>
              </div>

              <div className="lg:col-span-7 space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-[#0F292E] mb-1">
                    Hero Top Tagline
                  </label>
                  <input
                    type="text"
                    value={frontpageConfig.heroEyebrow || ''}
                    onChange={(e) => setFrontpageConfig({ ...frontpageConfig, heroEyebrow: e.target.value })}
                    placeholder="Handloom Sarees · Customization · Jewellery"
                    className="w-full px-3 py-2 rounded-lg border border-[#D2E4E8] text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#0F292E] mb-1">
                    Hero Main Headline
                  </label>
                  <input
                    type="text"
                    value={frontpageConfig.heroTitle || ''}
                    onChange={(e) => setFrontpageConfig({ ...frontpageConfig, heroTitle: e.target.value })}
                    placeholder="Heirloom textiles and custom craft, tailored to every occasion."
                    className="w-full px-3 py-2 rounded-lg border border-[#D2E4E8] text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#0F292E] mb-1">
                    Hero Subtitle Description
                  </label>
                  <textarea
                    rows={3}
                    value={frontpageConfig.heroSubtitle || ''}
                    onChange={(e) => setFrontpageConfig({ ...frontpageConfig, heroSubtitle: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-[#D2E4E8] text-sm"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-semibold text-[#0F292E]">
                      Hero Image Bottom Caption Overlay (Optional)
                    </label>
                    {frontpageConfig.heroBadgeText?.trim() && (
                      <button
                        type="button"
                        onClick={() => setFrontpageConfig({ ...frontpageConfig, heroBadgeText: '' })}
                        className="text-[11px] font-semibold text-[#006D77] hover:underline cursor-pointer"
                      >
                        Clear Overlay Text
                      </button>
                    )}
                  </div>
                  <input
                    type="text"
                    value={frontpageConfig.heroBadgeText || ''}
                    onChange={(e) => setFrontpageConfig({ ...frontpageConfig, heroBadgeText: e.target.value })}
                    placeholder="Leave blank for clean hero image without overlay text"
                    className="w-full px-3 py-2 rounded-lg border border-[#D2E4E8] text-sm"
                  />
                </div>
              </div>
            </div>
          </section>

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
                  Square Category Tab Images
                </h2>
                <p className="text-xs text-[#466369]">
                  Customize the cover photo and title shown on the 4 square collection tabs (All Collections, Sarees, Customization, Jewellery).
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleSaveFrontpageConfig(frontpageConfig)}
                className="px-4 py-2 min-h-[40px] rounded-lg bg-[#006D77] text-white text-xs font-semibold hover:bg-[#00575F] cursor-pointer"
              >
                Save Tab Images &amp; Settings
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {(frontpageConfig.categoryTabs?.length ? frontpageConfig.categoryTabs : DEFAULT_CATEGORY_TABS).map((tab) => (
                <div
                  key={tab.id}
                  className="p-3.5 rounded-xl bg-[#EDF6F9] border border-[#D2E4E8] space-y-3 flex flex-col"
                >
                  <div className="relative aspect-square max-h-40 w-full rounded-xl overflow-hidden border border-[#D2E4E8] bg-white">
                    <img
                      src={tab.image_url}
                      alt={tab.label}
                      className="w-full h-full object-cover object-center"
                    />
                    <div className="absolute inset-x-0 bottom-0 p-2.5 bg-gradient-to-t from-[#0F292E]/85 to-transparent">
                      <p className="text-xs font-semibold text-white truncate">{tab.label}</p>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-[#466369] mb-1">Tab Label</label>
                    <input
                      type="text"
                      value={tab.label}
                      onChange={(e) => updateCategoryTab(tab.id, { label: e.target.value })}
                      className="w-full px-2.5 py-2 rounded-lg bg-white border border-[#D2E4E8] text-xs font-medium"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-[#466369] mb-1">Image URL</label>
                    <input
                      type="text"
                      value={tab.image_url.startsWith('data:') ? '' : tab.image_url}
                      onChange={(e) => updateCategoryTab(tab.id, { image_url: e.target.value })}
                      placeholder={tab.image_url.startsWith('data:') ? 'Custom uploaded image' : 'https://... or /src/...'}
                      className="w-full px-2.5 py-2 rounded-lg bg-white border border-[#D2E4E8] text-xs font-mono"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-[#466369] mb-1">Quick Atelier Preset</label>
                    <select
                      value={TAB_IMAGE_PRESETS.some((p) => p.url === tab.image_url) ? tab.image_url : ''}
                      onChange={(e) => {
                        if (e.target.value) updateCategoryTab(tab.id, { image_url: e.target.value });
                      }}
                      className="w-full px-2.5 py-2 rounded-lg bg-white border border-[#D2E4E8] text-xs"
                    >
                      <option value="">Select preset image...</option>
                      {TAB_IMAGE_PRESETS.map((preset) => (
                        <option key={preset.url} value={preset.url}>
                          {preset.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <label className="mt-auto inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[38px] rounded-lg bg-white border border-[#D2E4E8] text-xs font-semibold text-[#006D77] hover:bg-[#FFDDD2]/40 cursor-pointer">
                    <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Upload Photo</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => handleTabImageUpload(tab.id, e)}
                      className="sr-only"
                    />
                  </label>
                </div>
              ))}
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
                          <div className="w-12 h-12 rounded-lg overflow-hidden border border-[#D2E4E8] shrink-0">
                            <img
                              src={prod.image_url}
                              alt={prod.name}
                              referrerPolicy="no-referrer"
                              style={getImageFocalStyle(prod.image_focal_point)}
                              className="w-full h-full object-cover"
                            />
                          </div>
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
                      <span className="font-mono text-[#466369]">{ord.customer_phone}</span>
                      <span>·</span>
                      <span className="font-mono text-[#466369]">{ord.city}</span>
                    </div>
                    <p className="mt-1 text-xs text-[#466369]">
                      {ord.items
                        .map((i) => {
                          const meta = [i.size, i.color, `×${i.quantity}`].filter(Boolean).join(', ');
                          const custTag = i.customization
                            ? ` [${i.customization.technique || 'Custom'} · ${i.customization.placement}]`
                            : '';
                          return `${i.name} (${meta})${custTag}`;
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
                      placeholder="Dispatch note (included in live push & WhatsApp alert)..."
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

      {/* TAB 3: INVENTORY MANAGEMENT (MULTI-IMAGE UPLOAD/LINK & DRAG ORDER, HIDE/SHOW SIZE & COLOUR, TAXONOMY & MULTI-SELECT) */}
      {activeTab === 'inventory' && (
        <div className="space-y-6">
          {/* Collapsible Taxonomy Manager: Edit Categories, Subcategories, Fabrics, Sizes, Colours */}
          {customConfig && (
            <section className="bg-white rounded-xl border border-[#D2E4E8] p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-lg bg-[#EDF6F9] border border-[#D2E4E8] flex items-center justify-center text-[#006D77]">
                    <Tag className="w-4 h-4" aria-hidden="true" />
                  </div>
                  <div>
                    <h2 className="text-sm sm:text-base font-semibold text-[#0F292E]">
                      Categories, Subcategories, Fabrics, Sizes &amp; Colours
                    </h2>
                    <p className="text-xs text-[#466369]">
                      Add or edit global options used in all multi-select dropdowns and storefront tabs.
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {showTaxonomyManager && (
                    <button
                      type="button"
                      onClick={() => handleSaveCustomConfig(customConfig)}
                      className="px-3.5 py-2 min-h-[38px] rounded-lg bg-[#006D77] text-white text-xs font-semibold hover:bg-[#00575F] cursor-pointer"
                    >
                      Save All Options
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowTaxonomyManager((v) => !v)}
                    className="px-3.5 py-2 min-h-[38px] rounded-lg bg-[#EDF6F9] border border-[#D2E4E8] text-xs font-semibold text-[#006D77] hover:bg-[#dfeff4] cursor-pointer"
                  >
                    {showTaxonomyManager ? 'Hide Editor' : 'Add / Edit Options'}
                  </button>
                </div>
              </div>

              {showTaxonomyManager && isCustomDirty && (
                <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-[#FFDDD2]/55 border border-[#E29578] text-xs text-[#0F292E]">
                  <span className="font-medium">You have unsaved option edits.</span>
                  <button
                    type="button"
                    onClick={() => handleSaveCustomConfig(customConfig)}
                    className="px-3.5 py-1.5 rounded-lg bg-[#006D77] text-white font-semibold hover:bg-[#00575F] cursor-pointer"
                  >
                    Save Changes Now
                  </button>
                </div>
              )}

              {showTaxonomyManager && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-3 border-t border-[#EDF6F9]">
                  {/* Editable Categories */}
                  <div className="p-4 rounded-xl bg-[#EDF6F9] border border-[#D2E4E8] space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-xs sm:text-sm font-semibold text-[#0F292E]">
                        Categories ({customConfig.categories.length})
                      </h3>
                      <span className="text-[11px] text-[#466369]">Synced with Storefront Tabs</span>
                    </div>
                    <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                      {customConfig.categories.map((cat, idx) => (
                        <div key={cat.slug} className="flex items-center gap-2">
                          <img
                            src={cat.image_url || '/src/assets/images/hero_kora_zari_1795444899389.jpg'}
                            alt={cat.label}
                            className="w-8 h-8 rounded-lg object-cover border border-[#D2E4E8] shrink-0 bg-white"
                          />
                          <input
                            type="text"
                            value={cat.label}
                            onChange={(e) => {
                              const next = [...customConfig.categories];
                              next[idx] = { ...cat, label: e.target.value };
                              setCustomConfig({ ...customConfig, categories: next });
                            }}
                            placeholder="Category Name"
                            className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-white border border-[#D2E4E8] text-xs font-medium"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              if (customConfig.categories.length <= 1) {
                                showToast('Keep at least one category.');
                                return;
                              }
                              const next = customConfig.categories.filter((_, i) => i !== idx);
                              handleSaveCustomConfig({ ...customConfig, categories: next });
                            }}
                            aria-label={`Delete category ${cat.label}`}
                            className="p-1.5 text-[#466369] hover:text-red-700 cursor-pointer shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                    <div className="flex flex-wrap gap-2 pt-2 border-t border-[#D2E4E8]">
                      <input
                        type="text"
                        value={newCategoryLabel}
                        onChange={(e) => setNewCategoryLabel(e.target.value)}
                        placeholder="New Category (e.g. Dupattas)"
                        className="flex-1 min-w-[140px] px-2.5 py-1.5 rounded-lg bg-white border border-[#D2E4E8] text-xs"
                      />
                      <input
                        type="text"
                        value={newCategoryImage}
                        onChange={(e) => setNewCategoryImage(e.target.value)}
                        placeholder="Tab Image URL (optional)"
                        className="flex-1 min-w-[140px] px-2.5 py-1.5 rounded-lg bg-white border border-[#D2E4E8] text-xs font-mono"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const label = newCategoryLabel.trim();
                          if (!label) return;
                          const slug =
                            label
                              .toLowerCase()
                              .replace(/[^a-z0-9-]+/g, '-')
                              .replace(/(^-|-$)/g, '') || `cat-${Date.now()}`;
                          if (customConfig.categories.some((c) => c.slug === slug)) {
                            showToast('Category already exists.');
                            return;
                          }
                          const next: CategoryDefinition[] = [
                            ...customConfig.categories,
                            {
                              slug,
                              label,
                              image_url:
                                newCategoryImage.trim() ||
                                '/src/assets/images/hero_kora_zari_1795444899389.jpg',
                            },
                          ];
                          setNewCategoryLabel('');
                          setNewCategoryImage('');
                          handleSaveCustomConfig({ ...customConfig, categories: next });
                        }}
                        className="px-3 py-1.5 rounded-lg bg-[#006D77] text-white text-xs font-semibold hover:bg-[#00575F] cursor-pointer"
                      >
                        + Add Category
                      </button>
                    </div>
                  </div>

                  {/* Editable Subcategories */}
                  <div className="p-4 rounded-xl bg-[#EDF6F9] border border-[#D2E4E8] space-y-3">
                    <h3 className="text-xs sm:text-sm font-semibold text-[#0F292E]">
                      Subcategories ({customConfig.subcategories.length})
                    </h3>
                    <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                      {customConfig.subcategories.map((sub, idx) => (
                        <div key={idx} className="flex items-center gap-2">
                          <input
                            type="text"
                            value={sub}
                            onChange={(e) => {
                              const next = [...customConfig.subcategories];
                              next[idx] = e.target.value;
                              setCustomConfig({ ...customConfig, subcategories: next });
                            }}
                            className="flex-1 px-2.5 py-1.5 rounded-lg bg-white border border-[#D2E4E8] text-xs"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const next = customConfig.subcategories.filter((_, i) => i !== idx);
                              handleSaveCustomConfig({ ...customConfig, subcategories: next });
                            }}
                            aria-label={`Delete subcategory ${sub}`}
                            className="p-1.5 text-[#466369] hover:text-red-700 cursor-pointer shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                    <div className="flex gap-2 pt-2 border-t border-[#D2E4E8]">
                      <input
                        type="text"
                        value={newSubcategoryInput}
                        onChange={(e) => setNewSubcategoryInput(e.target.value)}
                        placeholder="Add subcategory (e.g. Oversized Hoodies)"
                        className="flex-1 px-2.5 py-1.5 rounded-lg bg-white border border-[#D2E4E8] text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          if (!newSubcategoryInput.trim()) return;
                          const val = newSubcategoryInput.trim();
                          setNewSubcategoryInput('');
                          handleAddTaxonomyOption('subcategory', val);
                        }}
                        className="px-3 py-1.5 rounded-lg bg-[#006D77] text-white text-xs font-semibold hover:bg-[#00575F] cursor-pointer"
                      >
                        + Add
                      </button>
                    </div>
                  </div>

                  {/* Editable Sizes */}
                  <div className="p-4 rounded-xl bg-[#EDF6F9] border border-[#D2E4E8] space-y-3">
                    <h3 className="text-xs sm:text-sm font-semibold text-[#0F292E]">
                      Sizes ({customConfig.sizes.length})
                    </h3>
                    <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
                      {customConfig.sizes.map((sz, idx) => (
                        <div key={idx} className="flex items-center gap-2">
                          <input
                            type="text"
                            value={sz}
                            onChange={(e) => {
                              const next = [...customConfig.sizes];
                              next[idx] = e.target.value;
                              setCustomConfig({ ...customConfig, sizes: next });
                            }}
                            className="flex-1 px-2.5 py-1.5 rounded-lg bg-white border border-[#D2E4E8] text-xs"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const next = customConfig.sizes.filter((_, i) => i !== idx);
                              handleSaveCustomConfig({ ...customConfig, sizes: next });
                            }}
                            aria-label={`Delete size ${sz}`}
                            className="p-1.5 text-[#466369] hover:text-red-700 cursor-pointer shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                    <div className="flex gap-2 pt-2 border-t border-[#D2E4E8]">
                      <input
                        type="text"
                        value={newSizeInput}
                        onChange={(e) => setNewSizeInput(e.target.value)}
                        placeholder="Add size (e.g. 4XL or 2.10)"
                        className="flex-1 px-2.5 py-1.5 rounded-lg bg-white border border-[#D2E4E8] text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          if (!newSizeInput.trim()) return;
                          const val = newSizeInput.trim();
                          setNewSizeInput('');
                          handleAddTaxonomyOption('size', val);
                        }}
                        className="px-3 py-1.5 rounded-lg bg-[#006D77] text-white text-xs font-semibold hover:bg-[#00575F] cursor-pointer"
                      >
                        + Add
                      </button>
                    </div>
                  </div>

                  {/* Editable Fabrics / Materials */}
                  <div className="p-4 rounded-xl bg-[#EDF6F9] border border-[#D2E4E8] space-y-3">
                    <h3 className="text-xs sm:text-sm font-semibold text-[#0F292E]">
                      Fabrics / Materials ({customConfig.fabrics.length})
                    </h3>
                    <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
                      {customConfig.fabrics.map((fab, idx) => (
                        <div key={idx} className="flex items-center gap-2">
                          <input
                            type="text"
                            value={fab}
                            onChange={(e) => {
                              const next = [...customConfig.fabrics];
                              next[idx] = e.target.value;
                              setCustomConfig({ ...customConfig, fabrics: next });
                            }}
                            className="flex-1 px-2.5 py-1.5 rounded-lg bg-white border border-[#D2E4E8] text-xs"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const next = customConfig.fabrics.filter((_, i) => i !== idx);
                              handleSaveCustomConfig({ ...customConfig, fabrics: next });
                            }}
                            aria-label={`Delete fabric ${fab}`}
                            className="p-1.5 text-[#466369] hover:text-red-700 cursor-pointer shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                    <div className="flex gap-2 pt-2 border-t border-[#D2E4E8]">
                      <input
                        type="text"
                        value={newFabricPreset}
                        onChange={(e) => setNewFabricPreset(e.target.value)}
                        placeholder="Add fabric (e.g. 300 GSM French Terry)"
                        className="flex-1 px-2.5 py-1.5 rounded-lg bg-white border border-[#D2E4E8] text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          if (!newFabricPreset.trim()) return;
                          const val = newFabricPreset.trim();
                          setNewFabricPreset('');
                          handleAddTaxonomyOption('fabric', val);
                        }}
                        className="px-3 py-1.5 rounded-lg bg-[#006D77] text-white text-xs font-semibold hover:bg-[#00575F] cursor-pointer"
                      >
                        + Add
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </section>
          )}

          {/* Add New Inventory Item Form */}
          <form onSubmit={handleCreateProduct} className="bg-white rounded-xl border border-[#D2E4E8] p-5 space-y-4">
            <h2 className="text-base font-semibold text-[#0F292E]">Add New Inventory Item</h2>

            {/* Product Photos: Upload, Paste Link, Reposition Focal Point & Drag to Reorder */}
            <AdminImageDragManager
              images={newProdImages}
              focalPoints={newProdFocalPoints}
              onChange={(nextImages, nextFocalPoints) => {
                setNewProdImages(nextImages);
                setNewProdFocalPoints(nextFocalPoints);
              }}
              onUploadFiles={(files) => handleProductImagesUpload('new', files)}
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
              <div>
                <label className="block text-[11px] font-medium text-[#466369] mb-1">Product Name</label>
                <input
                  type="text"
                  required
                  value={newProdName}
                  onChange={(e) => setNewProdName(e.target.value)}
                  placeholder="Product Name"
                  className="w-full px-3 py-2 rounded-lg border border-[#D2E4E8] text-xs sm:text-sm"
                />
              </div>

              <MultiSelectDropdown
                label="Categories (Multi-select)"
                options={categoryDropdownOptions}
                selected={newProdCategories}
                onChange={setNewProdCategories}
                placeholder="Select categories..."
                allowAdd
                onAddOption={(val) => handleAddTaxonomyOption('category', val)}
                addPlaceholder="New category..."
                minSelected={1}
              />

              <MultiSelectDropdown
                label="Subcategories (Multi-select)"
                options={subcategoryDropdownOptions}
                selected={newProdSubcategories}
                onChange={setNewProdSubcategories}
                placeholder="Select subcategories..."
                allowAdd
                onAddOption={(val) => handleAddTaxonomyOption('subcategory', val)}
                addPlaceholder="New subcategory..."
              />

              <MultiSelectDropdown
                label="Fabric / Material (Multi-select)"
                options={fabricDropdownOptions}
                selected={newProdFabrics}
                onChange={setNewProdFabrics}
                placeholder="Select fabrics..."
                allowAdd
                onAddOption={(val) => handleAddTaxonomyOption('fabric', val)}
                addPlaceholder="New fabric..."
              />

              <div className={newProdShowSize ? '' : 'opacity-55'}>
                <MultiSelectDropdown
                  label={newProdShowSize ? 'Sizes (Multi-select)' : 'Sizes (Hidden on storefront)'}
                  options={sizeDropdownOptions}
                  selected={newProdSizesList}
                  onChange={setNewProdSizesList}
                  placeholder="Select sizes..."
                  allowAdd
                  onAddOption={(val) => handleAddTaxonomyOption('size', val)}
                  addPlaceholder="New size..."
                />
              </div>

              <div className={newProdShowColor ? '' : 'opacity-55'}>
                <MultiSelectDropdown
                  label={newProdShowColor ? 'Colours (Multi-select)' : 'Colours (Hidden on storefront)'}
                  options={colorDropdownOptions}
                  selected={newProdColorsList}
                  onChange={setNewProdColorsList}
                  placeholder="Select colours..."
                  allowAdd
                  onAddOption={(val) => handleAddTaxonomyOption('color', val)}
                  addPlaceholder="New colour..."
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-[#466369] mb-1">Price (INR)</label>
                <input
                  type="number"
                  required
                  min={1}
                  value={newProdPrice}
                  onChange={(e) => setNewProdPrice(e.target.value)}
                  placeholder="Price (₹)"
                  className="w-full px-3 py-2 rounded-lg border border-[#D2E4E8] text-xs sm:text-sm font-mono"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-[#466369] mb-1">Stock Qty</label>
                <input
                  type="number"
                  required
                  min={0}
                  value={newProdStock}
                  onChange={(e) => setNewProdStock(e.target.value)}
                  placeholder="Stock Qty"
                  className="w-full px-3 py-2 rounded-lg border border-[#D2E4E8] text-xs sm:text-sm font-mono"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-[#466369] mb-1">Original MRP (₹)</label>
                <input
                  type="number"
                  min={0}
                  value={newProdCompareAt}
                  onChange={(e) => setNewProdCompareAt(e.target.value)}
                  placeholder="Optional"
                  className="w-full px-3 py-2 rounded-lg border border-[#D2E4E8] text-xs sm:text-sm font-mono"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-[#466369] mb-1">Promo Bubble</label>
                <input
                  type="text"
                  value={newProdBubble}
                  onChange={(e) => setNewProdBubble(e.target.value)}
                  placeholder="Sale / 10% Off"
                  className="w-full px-3 py-2 rounded-lg border border-[#D2E4E8] text-xs sm:text-sm"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-[#466369] mb-1">Bubble Style</label>
                <select
                  value={newProdTone}
                  onChange={(e) => setNewProdTone(e.target.value as PromoTone)}
                  className="w-full px-3 py-2 rounded-lg border border-[#D2E4E8] text-xs sm:text-sm bg-white"
                >
                  <option value="coral">Coral Sale</option>
                  <option value="teal">Deep Teal</option>
                  <option value="peach">Blush Peach</option>
                </select>
              </div>

              <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-[#D2E4E8] text-xs text-[#0F292E] cursor-pointer min-h-[38px]">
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
              <div className="flex flex-wrap items-center gap-4">
                <label className="inline-flex items-center gap-2 text-xs text-[#0F292E] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newProdCustomizable}
                    onChange={(e) => setNewProdCustomizable(e.target.checked)}
                    className="w-4 h-4 accent-[#006D77]"
                  />
                  <span>Enable Customization</span>
                </label>

                <label className="inline-flex items-center gap-2 text-xs text-[#0F292E] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newProdShowColor}
                    onChange={(e) => setNewProdShowColor(e.target.checked)}
                    className="w-4 h-4 accent-[#006D77]"
                  />
                  <span>Show Colour on Product Page</span>
                </label>

                <label className="inline-flex items-center gap-2 text-xs text-[#0F292E] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newProdShowSize}
                    onChange={(e) => setNewProdShowSize(e.target.checked)}
                    className="w-4 h-4 accent-[#006D77]"
                  />
                  <span>Show Size on Product Page</span>
                </label>
              </div>

              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-5 py-2.5 min-h-[40px] rounded-lg bg-[#006D77] text-white text-xs font-semibold hover:bg-[#00575F] cursor-pointer"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>Add Product</span>
              </button>
            </div>
          </form>

          {/* Existing Inventory Rows */}
          <div className="space-y-4">
            {products.map((prod) => {
              const edit = prodEdits[prod.id];
              const currentImages =
                edit?.images && edit.images.length > 0
                  ? edit.images
                  : prod.images && prod.images.length > 0
                    ? prod.images
                    : [prod.image_url];
              const currentFocalPoints =
                edit?.focal_points && edit.focal_points.length > 0
                  ? edit.focal_points
                  : prod.image_focal_points && prod.image_focal_points.length > 0
                    ? prod.image_focal_points
                    : [prod.image_focal_point || DEFAULT_FOCAL_POINT];
              const displayImage = currentImages[0] || prod.image_url;
              const currentCategories = edit?.categories || prod.categories || [prod.category];
              const isColorShown = edit ? edit.show_color : prod.show_color !== false;
              const isSizeShown = edit ? edit.show_size : prod.show_size !== false;

              return (
                <div key={prod.id} className="bg-white rounded-xl border border-[#D2E4E8] p-4 sm:p-5 space-y-4">
                  {/* Top Header + Name + Storefront Visibility Toggles */}
                  <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
                    <div className="flex items-start gap-3.5 flex-1 min-w-0">
                      <div className="w-16 h-16 rounded-xl overflow-hidden border border-[#D2E4E8] bg-[#EDF6F9] shrink-0">
                        <img
                          src={displayImage}
                          alt={edit?.name || prod.name}
                          referrerPolicy="no-referrer"
                          style={getImageFocalStyle(currentFocalPoints[0])}
                          className="w-full h-full object-cover"
                        />
                      </div>

                      <div className="flex-1 min-w-0 space-y-2">
                        <div className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-[#006D77]">
                          <span>
                            {currentCategories
                              .map((slug) => categoryLabelBySlug[slug] || slug)
                              .join(', ')}
                          </span>
                          <span>·</span>
                          <span className="text-[#466369] truncate">
                            {edit?.subcategories.join(', ') || prod.subcategory}
                          </span>
                          <span>·</span>
                          <span className="text-[#466369]">
                            {currentImages.length} photo{currentImages.length > 1 ? 's' : ''}
                          </span>
                        </div>

                        <input
                          type="text"
                          value={edit?.name ?? prod.name}
                          onChange={(e) =>
                            setProdEdits((prev) => ({
                              ...prev,
                              [prod.id]: { ...prev[prod.id], name: e.target.value },
                            }))
                          }
                          aria-label={`Product name for ${prod.name}`}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-[#D2E4E8] text-xs sm:text-sm font-semibold text-[#0F292E]"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleToggleProductShowColor(prod)}
                        className={`px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer border whitespace-nowrap ${
                          isColorShown
                            ? 'bg-[#EDF6F9] text-[#006D77] border-[#83C5BE]'
                            : 'bg-[#FFDDD2]/60 text-[#0F292E] border-[#E29578]'
                        }`}
                      >
                        {isColorShown ? 'Colour: Shown' : 'Colour: Hidden'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleProductShowSize(prod)}
                        className={`px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer border whitespace-nowrap ${
                          isSizeShown
                            ? 'bg-[#EDF6F9] text-[#006D77] border-[#83C5BE]'
                            : 'bg-[#FFDDD2]/60 text-[#0F292E] border-[#E29578]'
                        }`}
                      >
                        {isSizeShown ? 'Size: Shown' : 'Size: Hidden'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleProductCustomizable(prod)}
                        className={`px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer border whitespace-nowrap ${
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
                        className={`px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer whitespace-nowrap ${
                          prod.active ? 'bg-[#EDF6F9] text-[#006D77]' : 'bg-[#FFDDD2] text-[#0F292E]'
                        }`}
                      >
                        {prod.active ? 'Active' : 'Hidden'}
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await deleteProductFromFirestore(prod.id);
                            setProducts((prev) => prev.filter((p) => p.id !== prod.id));
                            await onCatalogChanged();
                            showConfirmPopup(
                              'Product Deleted',
                              `"${prod.name}" has been removed from inventory.`
                            );
                          } catch (err) {
                            showConfirmPopup(
                              'Delete Failed',
                              err instanceof Error ? err.message : 'Unable to delete product.',
                              'error'
                            );
                          }
                        }}
                        aria-label={`Delete ${prod.name}`}
                        className="p-2 text-[#466369] hover:text-red-700 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Draggable Product Photos & Focal Point Reposition Manager */}
                  <AdminImageDragManager
                    images={currentImages}
                    focalPoints={currentFocalPoints}
                    onChange={(nextImages, nextFocalPoints) =>
                      setProdEdits((prev) => ({
                        ...prev,
                        [prod.id]: {
                          ...prev[prod.id],
                          images: nextImages,
                          focal_points: nextFocalPoints,
                        },
                      }))
                    }
                    onUploadFiles={(files) => handleProductImagesUpload(prod.id, files)}
                    compact
                  />

                  {/* Multi-Select Dropdowns for Category, Subcategory, Fabric/Material, Size, Colour */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
                    <MultiSelectDropdown
                      label="Categories"
                      options={categoryDropdownOptions}
                      selected={edit?.categories ?? [prod.category]}
                      onChange={(next) =>
                        setProdEdits((prev) => ({
                          ...prev,
                          [prod.id]: { ...prev[prod.id], categories: next },
                        }))
                      }
                      allowAdd
                      onAddOption={(val) => handleAddTaxonomyOption('category', val)}
                      addPlaceholder="Add category..."
                      minSelected={1}
                    />

                    <MultiSelectDropdown
                      label="Subcategories"
                      options={subcategoryDropdownOptions}
                      selected={edit?.subcategories ?? (prod.subcategory ? [prod.subcategory] : [])}
                      onChange={(next) =>
                        setProdEdits((prev) => ({
                          ...prev,
                          [prod.id]: { ...prev[prod.id], subcategories: next },
                        }))
                      }
                      allowAdd
                      onAddOption={(val) => handleAddTaxonomyOption('subcategory', val)}
                      addPlaceholder="Add subcategory..."
                    />

                    <MultiSelectDropdown
                      label="Fabric / Material"
                      options={fabricDropdownOptions}
                      selected={edit?.fabrics ?? (prod.fabric_or_material ? [prod.fabric_or_material] : [])}
                      onChange={(next) =>
                        setProdEdits((prev) => ({
                          ...prev,
                          [prod.id]: { ...prev[prod.id], fabrics: next },
                        }))
                      }
                      allowAdd
                      onAddOption={(val) => handleAddTaxonomyOption('fabric', val)}
                      addPlaceholder="Add fabric..."
                    />

                    <div className={isSizeShown ? '' : 'opacity-55'}>
                      <MultiSelectDropdown
                        label={isSizeShown ? 'Sizes' : 'Sizes (Hidden)'}
                        options={sizeDropdownOptions}
                        selected={edit?.sizes ?? prod.available_sizes}
                        onChange={(next) =>
                          setProdEdits((prev) => ({
                            ...prev,
                            [prod.id]: { ...prev[prod.id], sizes: next },
                          }))
                        }
                        allowAdd
                        onAddOption={(val) => handleAddTaxonomyOption('size', val)}
                        addPlaceholder="Add size..."
                      />
                    </div>

                    <div className={isColorShown ? '' : 'opacity-55'}>
                      <MultiSelectDropdown
                        label={isColorShown ? 'Colours' : 'Colours (Hidden)'}
                        options={colorDropdownOptions}
                        selected={edit?.colors ?? prod.available_colors}
                        onChange={(next) =>
                          setProdEdits((prev) => ({
                            ...prev,
                            [prod.id]: { ...prev[prod.id], colors: next },
                          }))
                        }
                        allowAdd
                        onAddOption={(val) => handleAddTaxonomyOption('color', val)}
                        addPlaceholder="Add colour..."
                      />
                    </div>
                  </div>

                  {/* Numeric / Bubble / Description / Save Row */}
                  <div className="grid grid-cols-2 sm:grid-cols-6 lg:grid-cols-12 gap-3 items-end">
                    <div className="lg:col-span-2">
                      <label className="block text-[11px] font-medium text-[#466369] mb-1">Price (₹)</label>
                      <input
                        type="number"
                        value={edit?.price ?? String(prod.price)}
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
                        value={edit?.compare_at_price ?? ''}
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
                        value={edit?.stock ?? String(prod.stock)}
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
                        value={edit?.promo_badge ?? prod.promo_badge}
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
                    <div className="col-span-2 sm:col-span-4 lg:col-span-3">
                      <label className="block text-[11px] font-medium text-[#466369] mb-1">Description</label>
                      <input
                        type="text"
                        value={edit?.description ?? prod.description}
                        onChange={(e) =>
                          setProdEdits((prev) => ({
                            ...prev,
                            [prod.id]: { ...prev[prod.id], description: e.target.value },
                          }))
                        }
                        className="w-full px-2.5 py-2 rounded-lg border border-[#D2E4E8] text-xs"
                      />
                    </div>
                    <div className="col-span-2 sm:col-span-2 lg:col-span-2">
                      <button
                        type="button"
                        onClick={() => handleSaveProductRow(prod)}
                        className="w-full px-3 py-2 min-h-[36px] rounded-lg bg-[#006D77] text-white text-xs font-semibold hover:bg-[#00575F] cursor-pointer"
                      >
                        Save Changes
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 4: CUSTOMIZATION OPTIONS (TECHNIQUES, PLACEMENTS, COLOURS, FABRICS) */}
      {activeTab === 'customization' && customConfig && (
        <div className="space-y-6">
          {isCustomDirty && (
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl bg-[#FFDDD2]/55 border border-[#E29578] text-xs sm:text-sm text-[#0F292E]">
              <span className="font-medium">
                You have unsaved edits in Customization Options. Save to keep them permanently.
              </span>
              <button
                type="button"
                onClick={() => handleSaveCustomConfig(customConfig)}
                className="px-4 py-2 rounded-lg bg-[#006D77] text-white text-xs font-semibold hover:bg-[#00575F] cursor-pointer"
              >
                Save All Customization Options
              </button>
            </div>
          )}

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
                        handleSaveCustomConfig({ ...customConfig, techniques: next });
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
                        handleSaveCustomConfig({ ...customConfig, techniques: next });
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
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold text-[#0F292E]">Editable Placements</h2>
                  <p className="text-xs text-[#466369]">
                    Add, rename, or remove shirt print &amp; embroidery placement zones.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      handleSaveCustomConfig({
                        ...customConfig,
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
                      })
                    }
                    className="px-3 py-1.5 rounded-lg bg-[#EDF6F9] border border-[#D2E4E8] text-xs font-medium text-[#006D77] hover:bg-[#dfeff4] cursor-pointer"
                  >
                    Load 14 Shirt Placements
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSaveCustomConfig(customConfig)}
                    className="px-3.5 py-1.5 rounded-lg bg-[#006D77] text-white text-xs font-semibold hover:bg-[#00575F] cursor-pointer"
                  >
                    Save Placements
                  </button>
                </div>
              </div>
              <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
                {customConfig.placements.map((pl, idx) => (
                  <div key={idx} className="flex items-center gap-2">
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
                      aria-label={`Remove ${pl}`}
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
                  placeholder='Add placement (e.g. Left Sleeve (4" x 4"))'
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
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold text-[#0F292E]">Editable Fabric Presets</h2>
                  <p className="text-xs text-[#466369]">
                    Rename, add, or remove fabric &amp; material choices.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleSaveCustomConfig(customConfig)}
                  className="px-3.5 py-1.5 rounded-lg bg-[#006D77] text-white text-xs font-semibold hover:bg-[#00575F] cursor-pointer"
                >
                  Save Fabrics
                </button>
              </div>
              <div className="space-y-2">
                {customConfig.fabrics.map((fab, idx) => (
                  <div key={idx} className="flex items-center gap-2">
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

          {/* Editable Circular Garment Colour Swatches */}
          <section className="bg-white rounded-xl border border-[#D2E4E8] p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-[#0F292E]">
                  Editable Garment Colour Swatches
                </h2>
                <p className="text-xs text-[#466369]">
                  Shown on customizable apparel pages. Pick a swatch colour, edit its name or hex code, and click Save Colours.
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleSaveCustomConfig(customConfig)}
                className="px-4 py-2 min-h-[38px] rounded-lg bg-[#006D77] text-white text-xs font-semibold hover:bg-[#00575F] cursor-pointer"
              >
                Save Colours
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {customConfig.colors.map((c, idx) => {
                const safeHex = normalizeHexColor(c.hex);
                return (
                  <div
                    key={idx}
                    className="flex items-center gap-2 p-2.5 rounded-xl bg-[#EDF6F9] border border-[#D2E4E8]"
                  >
                    <label
                      className="relative w-8 h-8 rounded-full border border-[#C6DCE1] shrink-0 overflow-hidden cursor-pointer shadow-xs"
                      style={{ backgroundColor: safeHex }}
                      title={`Pick colour for ${c.name || 'swatch'}`}
                    >
                      <input
                        type="color"
                        value={safeHex}
                        onChange={(e) => {
                          const next = [...customConfig.colors];
                          next[idx] = { ...c, hex: e.target.value };
                          setCustomConfig({ ...customConfig, colors: next });
                        }}
                        aria-label={`Colour picker for ${c.name}`}
                        className="opacity-0 absolute inset-0 w-full h-full cursor-pointer"
                      />
                    </label>
                    <input
                      type="text"
                      value={c.name}
                      onChange={(e) => {
                        const next = [...customConfig.colors];
                        next[idx] = { ...c, name: e.target.value };
                        setCustomConfig({ ...customConfig, colors: next });
                      }}
                      placeholder="Colour name"
                      className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-white border border-[#D2E4E8] text-xs font-medium text-[#0F292E]"
                    />
                    <input
                      type="text"
                      value={c.hex}
                      onChange={(e) => {
                        const next = [...customConfig.colors];
                        next[idx] = { ...c, hex: e.target.value };
                        setCustomConfig({ ...customConfig, colors: next });
                      }}
                      aria-label={`Hex code for ${c.name}`}
                      maxLength={7}
                      className="w-20 px-2 py-1.5 rounded-lg bg-white border border-[#D2E4E8] text-[11px] font-mono text-[#466369]"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (customConfig.colors.length <= 1) {
                          showToast('Keep at least one garment colour swatch.');
                          return;
                        }
                        const next = customConfig.colors.filter((_, i) => i !== idx);
                        handleSaveCustomConfig({ ...customConfig, colors: next });
                      }}
                      aria-label={`Remove ${c.name}`}
                      className="p-1.5 text-[#466369] hover:text-red-700 cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#EDF6F9]">
              <label
                className="relative w-9 h-9 rounded-lg border border-[#D2E4E8] cursor-pointer overflow-hidden shrink-0"
                style={{ backgroundColor: normalizeHexColor(newColorHex) }}
                title="Pick new colour"
              >
                <input
                  type="color"
                  value={normalizeHexColor(newColorHex)}
                  onChange={(e) => setNewColorHex(e.target.value)}
                  aria-label="New colour picker"
                  className="opacity-0 absolute inset-0 w-full h-full cursor-pointer"
                />
              </label>
              <input
                type="text"
                value={newColorHex}
                onChange={(e) => setNewColorHex(e.target.value)}
                maxLength={7}
                aria-label="New colour hex code"
                className="w-24 px-2.5 py-2 rounded-lg border border-[#D2E4E8] text-xs font-mono"
              />
              <input
                type="text"
                value={newColorName}
                onChange={(e) => setNewColorName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    if (!newColorName.trim()) return;
                    const next = [...customConfig.colors, { name: newColorName.trim(), hex: newColorHex }];
                    setNewColorName('');
                    handleSaveCustomConfig({ ...customConfig, colors: next });
                  }
                }}
                placeholder="New Colour Name (e.g. Olive)"
                className="flex-1 min-w-[180px] px-3 py-2 rounded-lg border border-[#D2E4E8] text-xs sm:text-sm"
              />
              <button
                type="button"
                onClick={() => {
                  if (!newColorName.trim()) {
                    showToast('Enter a colour name before adding.');
                    return;
                  }
                  const next = [...customConfig.colors, { name: newColorName.trim(), hex: newColorHex }];
                  setNewColorName('');
                  handleSaveCustomConfig({ ...customConfig, colors: next });
                }}
                className="px-4 py-2 min-h-[38px] rounded-lg bg-[#006D77] text-white text-xs font-semibold hover:bg-[#00575F] cursor-pointer"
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
                            try {
                              await deleteCityRateFromFirestore(rate.id);
                              setCityRates((prev) => prev.filter((r) => r.id !== rate.id));
                              await onCityRatesChanged();
                              showConfirmPopup(
                                'City Rate Deleted',
                                `Removed delivery rate for ${rate.city}.`
                              );
                            } catch (err) {
                              showConfirmPopup(
                                'Delete Failed',
                                err instanceof Error ? err.message : 'Unable to delete city rate.',
                                'error'
                              );
                            }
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

      {/* TAB 6: WHATSAPP & LIVE STATUS NOTIFICATION LOGS */}
      {activeTab === 'emails' && (
        <div className="bg-white rounded-xl border border-[#D2E4E8] p-5 sm:p-6 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-[#0F292E]">WhatsApp &amp; Live Status Alert Audit</h2>
            <p className="text-xs text-[#466369]">
              Every new order and admin status transition logs a WhatsApp-linked customer status update for live order tracking.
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
                    WhatsApp Alert · {new Date(em.created_at).toLocaleString('en-IN')}
                  </span>
                </div>
                <p className="text-sm font-semibold text-[#0F292E]">{em.subject}</p>
                <p className="text-xs text-[#466369]">{em.body_preview}</p>
                <p className="text-xs font-mono text-[#0F292E]">
                  WhatsApp: {em.recipient_phone || 'Not provided'}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}
        </div>
      </div>

      {/* Save / Action Confirmation Popup Modal */}
      {savePopup && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-confirm-popup-title"
          onClick={() => setSavePopup(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F292E]/45 backdrop-blur-xs p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white rounded-2xl border border-[#D2E4E8] shadow-xl p-6 space-y-4 relative"
          >
            <button
              type="button"
              onClick={() => setSavePopup(null)}
              aria-label="Close confirmation popup"
              className="absolute top-4 right-4 w-8 h-8 rounded-lg flex items-center justify-center text-[#466369] hover:text-[#0F292E] hover:bg-[#EDF6F9] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="flex items-start gap-3.5 pr-6">
              <div
                className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
                  savePopup.variant === 'error'
                    ? 'bg-red-50 border border-red-200 text-red-700'
                    : 'bg-[#EDF6F9] border border-[#83C5BE] text-[#006D77]'
                }`}
              >
                {savePopup.variant === 'error' ? (
                  <AlertCircle className="w-5 h-5" aria-hidden="true" />
                ) : (
                  <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
                )}
              </div>
              <div className="min-w-0">
                <h3
                  id="admin-confirm-popup-title"
                  className="text-lg font-semibold text-[#0F292E]"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  {savePopup.title}
                </h3>
                <p className="mt-1 text-sm text-[#466369] leading-relaxed">{savePopup.message}</p>
              </div>
            </div>

            <div className="pt-2 flex justify-end">
              <button
                type="button"
                onClick={() => setSavePopup(null)}
                className={`px-6 py-2.5 min-h-[42px] rounded-xl text-sm font-semibold text-white cursor-pointer transition-colors ${
                  savePopup.variant === 'error'
                    ? 'bg-red-700 hover:bg-red-800'
                    : 'bg-[#006D77] hover:bg-[#00575F]'
                }`}
              >
                OK
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
