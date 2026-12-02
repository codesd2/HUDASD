import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  AdminAnalyticsOverview,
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
import {
  DEFAULT_CATEGORY_TABS,
  DEFAULT_CITY_RATES,
  DEFAULT_CUSTOMIZATION_CONFIG,
  DEFAULT_FRONTPAGE_CONFIG,
  DEFAULT_HERO_IMAGE_URL,
  DEFAULT_SEED_PRODUCTS,
} from './defaults';
import { auth, db, handleFirestoreError, OperationType, PRIMARY_ADMIN_EMAIL } from './firebase';
import { DEFAULT_FOCAL_POINT, normalizeFocalPoint } from './imageFocal';

export function isCurrentUserAdmin(): boolean {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return false;
  return user.email?.toLowerCase() === PRIMARY_ADMIN_EMAIL.toLowerCase();
}

export async function checkAdminAccess(): Promise<boolean> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return false;
  if (user.email?.toLowerCase() === PRIMARY_ADMIN_EMAIL.toLowerCase()) return true;
  const path = `admins/${user.uid}`;
  try {
    const snap = await getDoc(doc(db, 'admins', user.uid));
    return snap.exists();
  } catch {
    return false;
  }
}

export function normalizeHexColor(raw: unknown): string {
  const trimmed = String(raw || '').trim();
  const shortMatch = trimmed.match(/^#?([0-9a-fA-F]{3})$/);
  if (shortMatch) {
    const [r, g, b] = shortMatch[1].split('');
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  const fullMatch = trimmed.match(/^#?([0-9a-fA-F]{6})$/);
  if (fullMatch) {
    return `#${fullMatch[1].toUpperCase()}`;
  }
  return '#006D77';
}

function isValidImageUrl(val: unknown): val is string {
  return (
    typeof val === 'string' &&
    val.trim().length > 0 &&
    val.length <= 450_000 &&
    (val.trim().startsWith('/') ||
      val.trim().startsWith('https://') ||
      val.trim().startsWith('http://') ||
      val.trim().startsWith('data:image/'))
  );
}

function sanitizeCategoryId(raw: string): string {
  return (
    raw
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/(^-|-$)/g, '') || `cat-${Date.now()}`
  );
}

export function sanitizeCustomizationConfig(
  input: CustomizationConfig,
  fallbackCategories: CategoryDefinition[] = DEFAULT_CUSTOMIZATION_CONFIG.categories
): CustomizationConfig {
  const techniques = Array.isArray(input.techniques)
    ? input.techniques
        .filter((t) => t && typeof t.name === 'string' && t.name.trim().length > 0)
        .slice(0, 30)
        .map((t, idx) => ({
          id: String(t.id || `tech-${idx}-${Date.now()}`)
            .replace(/[^a-zA-Z0-9_-]/g, '-')
            .slice(0, 64),
          name: String(t.name).trim().slice(0, 60),
          surcharge: Math.max(0, Math.round(Number(t.surcharge || 0))),
          description: String(t.description || '').trim().slice(0, 140),
          active: t.active !== false,
        }))
    : [];

  const placements = Array.isArray(input.placements)
    ? input.placements
        .map((p) => String(p).trim().slice(0, 100))
        .filter(Boolean)
        .slice(0, 80)
    : [];

  const colors = Array.isArray(input.colors)
    ? input.colors
        .filter((c) => c && typeof c.name === 'string' && c.name.trim().length > 0)
        .slice(0, 80)
        .map((c) => ({
          name: String(c.name).trim().slice(0, 60),
          hex: normalizeHexColor(c.hex),
        }))
    : [];

  const fabrics = Array.isArray(input.fabrics)
    ? Array.from(
        new Set(
          input.fabrics
            .map((f) => String(f).trim().slice(0, 100))
            .filter(Boolean)
        )
      ).slice(0, 80)
    : [];

  const rawCategories = Array.isArray(input.categories)
    ? input.categories
        .filter((c) => c && typeof c.label === 'string' && c.label.trim().length > 0)
        .slice(0, 30)
        .map((c) => ({
          slug: sanitizeCategoryId(c.slug || c.label).slice(0, 64),
          label: String(c.label).trim().slice(0, 60),
          image_url: isValidImageUrl(c.image_url)
            ? c.image_url.trim()
            : '/src/assets/images/hero_kora_zari_1795444899389.jpg',
        }))
    : [];

  const categories = rawCategories.length > 0 ? rawCategories : fallbackCategories;

  const subcategories = Array.isArray(input.subcategories)
    ? Array.from(
        new Set(
          input.subcategories
            .map((s) => String(s).trim().slice(0, 80))
            .filter(Boolean)
        )
      ).slice(0, 100)
    : [];

  const sizes = Array.isArray(input.sizes)
    ? Array.from(
        new Set(
          input.sizes
            .map((s) => String(s).trim().slice(0, 60))
            .filter(Boolean)
        )
      ).slice(0, 80)
    : [];

  return {
    techniques,
    placements,
    colors,
    fabrics,
    categories,
    subcategories,
    sizes,
  };
}

function buildSyncedCategoryTabs(
  categories: CategoryDefinition[],
  existingTabs?: CategoryTabItem[],
  previousCategories?: CategoryDefinition[]
): CategoryTabItem[] {
  const prevTabs = Array.isArray(existingTabs) ? existingTabs : [];
  const allMatch = prevTabs.find((t) => t && t.id === 'all');
  const allTab: CategoryTabItem = {
    id: 'all',
    label:
      typeof allMatch?.label === 'string' && allMatch.label.trim()
        ? allMatch.label.trim().slice(0, 32)
        : DEFAULT_CATEGORY_TABS[0].label,
    image_url: isValidImageUrl(allMatch?.image_url)
      ? allMatch.image_url.trim()
      : DEFAULT_CATEGORY_TABS[0].image_url,
  };

  const catTabs: CategoryTabItem[] = categories.map((cat) => {
    const existingTab = prevTabs.find((t) => t && t.id === cat.slug);
    const oldCat = previousCategories?.find((p) => p.slug === cat.slug);
    const wasRenamed = Boolean(oldCat && oldCat.label !== cat.label);
    const labelShouldFollowCategory =
      !existingTab || !existingTab.label?.trim() || (wasRenamed && existingTab.label.trim() === oldCat?.label.trim());

    return {
      id: cat.slug,
      label: labelShouldFollowCategory ? cat.label.slice(0, 32) : existingTab.label.trim().slice(0, 32),
      image_url: isValidImageUrl(existingTab?.image_url)
        ? existingTab.image_url.trim()
        : isValidImageUrl(cat.image_url)
          ? cat.image_url.trim()
          : DEFAULT_CATEGORY_TABS.find((d) => d.id === cat.slug)?.image_url ||
            '/src/assets/images/hero_kora_zari_1795444899389.jpg',
    };
  });

  return [allTab, ...catTabs];
}

export function sanitizeFrontpageConfig(
  input: Partial<FrontpageConfig>,
  categories: CategoryDefinition[]
): FrontpageConfig {
  return {
    heroImageUrl: isValidImageUrl(input.heroImageUrl)
      ? input.heroImageUrl.trim()
      : DEFAULT_HERO_IMAGE_URL,
    heroEyebrow:
      typeof input.heroEyebrow === 'string' && input.heroEyebrow.trim()
        ? input.heroEyebrow.trim().slice(0, 120)
        : DEFAULT_FRONTPAGE_CONFIG.heroEyebrow,
    heroTitle:
      typeof input.heroTitle === 'string' && input.heroTitle.trim()
        ? input.heroTitle.trim().slice(0, 160)
        : DEFAULT_FRONTPAGE_CONFIG.heroTitle,
    heroSubtitle:
      typeof input.heroSubtitle === 'string' && input.heroSubtitle.trim()
        ? input.heroSubtitle.trim().slice(0, 400)
        : DEFAULT_FRONTPAGE_CONFIG.heroSubtitle,
    heroBadgeText:
      typeof input.heroBadgeText === 'string' ? input.heroBadgeText.trim().slice(0, 140) : '',
    sectionTitle:
      typeof input.sectionTitle === 'string' && input.sectionTitle.trim()
        ? input.sectionTitle.trim().slice(0, 80)
        : DEFAULT_FRONTPAGE_CONFIG.sectionTitle,
    sectionSubtitle:
      typeof input.sectionSubtitle === 'string' && input.sectionSubtitle.trim()
        ? input.sectionSubtitle.trim().slice(0, 200)
        : DEFAULT_FRONTPAGE_CONFIG.sectionSubtitle,
    allTabMode: input.allTabMode === 'featured_only' ? 'featured_only' : 'featured_first',
    categoryTabs: buildSyncedCategoryTabs(categories, input.categoryTabs),
  };
}

function normalizeProductDoc(id: string, data: Record<string, unknown>): Product {
  const images = Array.isArray(data.images)
    ? data.images.filter((u): u is string => isValidImageUrl(u)).map((u) => u.trim())
    : [];
  const primaryImage = images[0] || (isValidImageUrl(data.image_url) ? data.image_url.trim() : '/src/assets/images/product_banarasi_saree_1795444899339.jpg');
  const finalImages = images.length > 0 ? images : [primaryImage];

  const rawFocals = Array.isArray(data.image_focal_points) ? data.image_focal_points : [];
  const focalPoints: ImageFocalPoint[] = finalImages.map((_, idx) =>
    normalizeFocalPoint((rawFocals[idx] as ImageFocalPoint | undefined) ?? (idx === 0 ? (data.image_focal_point as ImageFocalPoint | undefined) : DEFAULT_FOCAL_POINT))
  );

  const primaryCat = String(data.category || 'customization');
  const categories =
    Array.isArray(data.categories) && data.categories.length > 0
      ? data.categories.map((c) => String(c).trim()).filter(Boolean)
      : [primaryCat];

  return {
    id,
    name: String(data.name || ''),
    slug: String(data.slug || id),
    category: primaryCat,
    categories,
    subcategory: String(data.subcategory || ''),
    description: String(data.description || ''),
    price: Number(data.price || 0),
    compare_at_price:
      data.compare_at_price !== null && data.compare_at_price !== undefined
        ? Number(data.compare_at_price)
        : null,
    stock: Number(data.stock || 0),
    image_url: primaryImage,
    images: finalImages,
    image_focal_point: focalPoints[0] || { ...DEFAULT_FOCAL_POINT },
    image_focal_points: focalPoints,
    is_customizable: Boolean(data.is_customizable),
    customization_type:
      data.customization_type === 'embroidery' || data.customization_type === 'print'
        ? data.customization_type
        : 'none',
    available_sizes: Array.isArray(data.available_sizes)
      ? data.available_sizes.map((s) => String(s))
      : [],
    available_colors: Array.isArray(data.available_colors)
      ? data.available_colors.map((c) => String(c))
      : [],
    show_color: data.show_color !== false,
    show_size: data.show_size !== false,
    fabric_or_material: String(data.fabric_or_material || ''),
    is_featured: Boolean(data.is_featured),
    featured_order: Number(data.featured_order ?? 999),
    promo_badge: String(data.promo_badge || ''),
    promo_tone:
      data.promo_tone === 'teal' || data.promo_tone === 'peach' ? data.promo_tone : 'coral',
    active: data.active !== false,
    created_at: String(data.created_at || new Date().toISOString()),
  };
}

// ---------- Initial Seeding (Only when Firestore is empty!) ----------

export async function ensureFirestoreSeeded(
  sqliteOrders: OrderRecord[] = [],
  sqliteLogs: EmailNotificationLog[] = []
): Promise<void> {
  const customRef = doc(db, 'customization_settings', 'global');
  let customExists = false;
  try {
    const snap = await getDoc(customRef);
    customExists = snap.exists();
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, 'customization_settings/global');
  }

  if (!customExists) {
    const cleaned = sanitizeCustomizationConfig(DEFAULT_CUSTOMIZATION_CONFIG);
    try {
      await setDoc(customRef, {
        ...cleaned,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'customization_settings/global');
    }
  }

  const fpRef = doc(db, 'frontpage_settings', 'frontpage');
  try {
    const fpSnap = await getDoc(fpRef);
    if (!fpSnap.exists()) {
      const cleanedFp = sanitizeFrontpageConfig(
        DEFAULT_FRONTPAGE_CONFIG,
        DEFAULT_CUSTOMIZATION_CONFIG.categories
      );
      await setDoc(fpRef, {
        ...cleanedFp,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'frontpage_settings/frontpage');
  }

  try {
    const prodSnap = await getDocs(collection(db, 'products'));
    if (prodSnap.empty && !customExists) {
      const batch = writeBatch(db);
      for (const p of DEFAULT_SEED_PRODUCTS) {
        const ref = doc(db, 'products', p.id);
        batch.set(ref, {
          id: p.id,
          name: p.name,
          slug: p.slug,
          category: p.category,
          categories: p.categories || [p.category],
          subcategory: p.subcategory,
          description: p.description,
          price: p.price,
          compare_at_price: p.compare_at_price,
          stock: p.stock,
          image_url: p.image_url,
          images: p.images || [p.image_url],
          image_focal_point: p.image_focal_point || { ...DEFAULT_FOCAL_POINT },
          image_focal_points: p.image_focal_points || [{ ...DEFAULT_FOCAL_POINT }],
          is_customizable: p.is_customizable,
          customization_type: p.customization_type,
          available_sizes: p.available_sizes,
          available_colors: p.available_colors,
          show_color: p.show_color !== false,
          show_size: p.show_size !== false,
          fabric_or_material: p.fabric_or_material,
          is_featured: p.is_featured,
          featured_order: p.featured_order,
          promo_badge: p.promo_badge,
          promo_tone: p.promo_tone,
          active: p.active,
          created_at: p.created_at,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'products');
  }

  try {
    const ratesSnap = await getDocs(collection(db, 'city_rates'));
    if (ratesSnap.empty) {
      const batch = writeBatch(db);
      for (const r of DEFAULT_CITY_RATES) {
        batch.set(doc(db, 'city_rates', r.id), {
          id: r.id,
          city: r.city,
          state: r.state,
          delivery_fee: r.delivery_fee,
          free_above: r.free_above,
          eta_days: r.eta_days,
          active: r.active,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'city_rates');
  }

  if (sqliteOrders.length > 0) {
    await syncOrdersAndLogsWithFirestore(sqliteOrders, sqliteLogs).catch(() => {
      // Non-fatal background sync
    });
  }
}

// ---------- Customization Config ----------

export async function fetchCustomizationConfigFromFirestore(): Promise<CustomizationConfig> {
  const path = 'customization_settings/global';
  try {
    const snap = await getDoc(doc(db, 'customization_settings', 'global'));
    if (!snap.exists()) {
      return DEFAULT_CUSTOMIZATION_CONFIG;
    }
    const data = snap.data() as Record<string, unknown>;
    return {
      techniques: Array.isArray(data.techniques) ? data.techniques : DEFAULT_CUSTOMIZATION_CONFIG.techniques,
      placements: Array.isArray(data.placements) ? data.placements : DEFAULT_CUSTOMIZATION_CONFIG.placements,
      colors: Array.isArray(data.colors) ? data.colors : DEFAULT_CUSTOMIZATION_CONFIG.colors,
      fabrics: Array.isArray(data.fabrics) ? data.fabrics : DEFAULT_CUSTOMIZATION_CONFIG.fabrics,
      categories:
        Array.isArray(data.categories) && data.categories.length > 0
          ? data.categories
          : DEFAULT_CUSTOMIZATION_CONFIG.categories,
      subcategories: Array.isArray(data.subcategories)
        ? data.subcategories
        : DEFAULT_CUSTOMIZATION_CONFIG.subcategories,
      sizes: Array.isArray(data.sizes) ? data.sizes : DEFAULT_CUSTOMIZATION_CONFIG.sizes,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function saveCustomizationConfigToFirestore(
  config: CustomizationConfig,
  previousCategories?: CategoryDefinition[]
): Promise<{ config: CustomizationConfig; frontpageConfig: FrontpageConfig }> {
  const path = 'customization_settings/global';
  const cleaned = sanitizeCustomizationConfig(config);

  try {
    await setDoc(doc(db, 'customization_settings', 'global'), {
      techniques: cleaned.techniques,
      placements: cleaned.placements,
      colors: cleaned.colors,
      fabrics: cleaned.fabrics,
      categories: cleaned.categories,
      subcategories: cleaned.subcategories,
      sizes: cleaned.sizes,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }

  // Keep frontpage_settings/frontpage tabs synced cleanly with categories
  const currentFp = await fetchFrontpageConfigFromFirestore();
  const syncedTabs = buildSyncedCategoryTabs(
    cleaned.categories,
    currentFp.categoryTabs,
    previousCategories
  );
  const nextFp: FrontpageConfig = sanitizeFrontpageConfig(
    { ...currentFp, categoryTabs: syncedTabs },
    cleaned.categories
  );

  try {
    await setDoc(doc(db, 'frontpage_settings', 'frontpage'), {
      ...nextFp,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'frontpage_settings/frontpage');
  }

  return { config: cleaned, frontpageConfig: nextFp };
}

// ---------- Frontpage Config ----------

export async function fetchFrontpageConfigFromFirestore(): Promise<FrontpageConfig> {
  const path = 'frontpage_settings/frontpage';
  try {
    const snap = await getDoc(doc(db, 'frontpage_settings', 'frontpage'));
    if (!snap.exists()) {
      return DEFAULT_FRONTPAGE_CONFIG;
    }
    const data = snap.data() as Partial<FrontpageConfig>;
    return {
      heroImageUrl: isValidImageUrl(data.heroImageUrl)
        ? data.heroImageUrl.trim()
        : DEFAULT_HERO_IMAGE_URL,
      heroEyebrow:
        typeof data.heroEyebrow === 'string' && data.heroEyebrow.trim()
          ? data.heroEyebrow
          : DEFAULT_FRONTPAGE_CONFIG.heroEyebrow,
      heroTitle:
        typeof data.heroTitle === 'string' && data.heroTitle.trim()
          ? data.heroTitle
          : DEFAULT_FRONTPAGE_CONFIG.heroTitle,
      heroSubtitle:
        typeof data.heroSubtitle === 'string' && data.heroSubtitle.trim()
          ? data.heroSubtitle
          : DEFAULT_FRONTPAGE_CONFIG.heroSubtitle,
      heroBadgeText: typeof data.heroBadgeText === 'string' ? data.heroBadgeText : '',
      sectionTitle:
        typeof data.sectionTitle === 'string' && data.sectionTitle.trim()
          ? data.sectionTitle
          : DEFAULT_FRONTPAGE_CONFIG.sectionTitle,
      sectionSubtitle:
        typeof data.sectionSubtitle === 'string' && data.sectionSubtitle.trim()
          ? data.sectionSubtitle
          : DEFAULT_FRONTPAGE_CONFIG.sectionSubtitle,
      allTabMode: data.allTabMode === 'featured_only' ? 'featured_only' : 'featured_first',
      categoryTabs:
        Array.isArray(data.categoryTabs) && data.categoryTabs.length > 0
          ? data.categoryTabs
          : DEFAULT_CATEGORY_TABS,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function saveFrontpageConfigToFirestore(
  nextCfg: FrontpageConfig,
  categories?: CategoryDefinition[]
): Promise<FrontpageConfig> {
  const resolvedCats =
    categories && categories.length > 0
      ? categories
      : (await fetchCustomizationConfigFromFirestore()).categories;
  const cleaned = sanitizeFrontpageConfig(nextCfg, resolvedCats);
  try {
    await setDoc(doc(db, 'frontpage_settings', 'frontpage'), {
      ...cleaned,
      updatedAt: serverTimestamp(),
    });
    return cleaned;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'frontpage_settings/frontpage');
  }
}

// ---------- Products ----------

export async function fetchProductsFromFirestore(includeInactive = false): Promise<Product[]> {
  const path = 'products';
  try {
    const q = includeInactive
      ? collection(db, 'products')
      : query(collection(db, 'products'), where('active', '==', true));
    const snap = await getDocs(q);
    if (snap.empty) {
      // Only fall back to default seed list if store hasn't been initialized in Firestore yet
      const cfgSnap = await getDoc(doc(db, 'customization_settings', 'global'));
      if (!cfgSnap.exists()) {
        return DEFAULT_SEED_PRODUCTS;
      }
      return [];
    }
    const list = snap.docs.map((d) =>
      normalizeProductDoc(d.id, d.data() as Record<string, unknown>)
    );
    return list.sort((a, b) => {
      if (a.is_featured !== b.is_featured) return a.is_featured ? -1 : 1;
      if (a.featured_order !== b.featured_order) return a.featured_order - b.featured_order;
      return b.created_at.localeCompare(a.created_at);
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createProductInFirestore(payload: Record<string, unknown>): Promise<Product> {
  const parsedCategories = Array.isArray(payload.categories)
    ? payload.categories.map((c) => String(c).trim()).filter(Boolean).slice(0, 20)
    : [];
  const primaryCategory = String(payload.category || parsedCategories[0] || 'customization').trim().slice(0, 64);
  const finalCategories = parsedCategories.length > 0 ? parsedCategories : [primaryCategory];

  const defaultImages: Record<string, string> = {
    sarees: '/src/assets/images/product_banarasi_saree_1795444899339.jpg',
    customization: '/src/assets/images/product_mens_printable_1795444900163.jpg',
    jewellery: '/src/assets/images/product_heirloom_jewellery_1795444899445.jpg',
  };

  const rand = Math.random().toString(36).slice(2, 10);
  const id = `prod-${rand}${Date.now().toString(36).slice(-4)}`;
  const rawName = String(payload.name || '').trim().slice(0, 140);
  const slug = `${rawName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')}-${id.slice(-4)}`.slice(0, 180);
  const created_at = new Date().toISOString();

  const validImages = Array.isArray(payload.images)
    ? payload.images.filter((u): u is string => isValidImageUrl(u)).map((u) => u.trim()).slice(0, 8)
    : [];
  const fallbackImage = isValidImageUrl(payload.image_url)
    ? payload.image_url.trim()
    : defaultImages[primaryCategory] || defaultImages.sarees;
  const finalImages = validImages.length > 0 ? validImages : [fallbackImage];

  const rawFocals = Array.isArray(payload.image_focal_points) ? payload.image_focal_points : [];
  const finalFocals = finalImages.map((_, idx) =>
    normalizeFocalPoint(
      (rawFocals[idx] as ImageFocalPoint | undefined) ??
        (idx === 0 ? (payload.image_focal_point as ImageFocalPoint | undefined) : DEFAULT_FOCAL_POINT)
    )
  );

  const compareAt =
    payload.compare_at_price !== undefined &&
    payload.compare_at_price !== null &&
    Number(payload.compare_at_price) > 0
      ? Math.round(Number(payload.compare_at_price))
      : null;

  const tone: PromoTone =
    payload.promo_tone === 'teal' || payload.promo_tone === 'peach' ? payload.promo_tone : 'coral';
  const customizationType =
    payload.customization_type === 'embroidery'
      ? 'embroidery'
      : payload.is_customizable
        ? 'print'
        : 'none';

  const docData = {
    id,
    name: rawName,
    slug,
    category: primaryCategory,
    categories: finalCategories,
    subcategory: String(payload.subcategory || 'Curated').trim().slice(0, 160),
    description: String(payload.description || '').trim().slice(0, 800),
    price: Math.max(1, Math.round(Number(payload.price || 1))),
    compare_at_price: compareAt,
    stock: Math.max(0, Math.round(Number(payload.stock || 0))),
    image_url: finalImages[0],
    images: finalImages,
    image_focal_point: finalFocals[0] || { ...DEFAULT_FOCAL_POINT },
    image_focal_points: finalFocals,
    is_customizable: Boolean(payload.is_customizable),
    customization_type: customizationType,
    available_sizes:
      Array.isArray(payload.available_sizes) && payload.available_sizes.length > 0
        ? payload.available_sizes.map((s) => String(s).trim().slice(0, 60)).filter(Boolean).slice(0, 40)
        : ['Standard'],
    available_colors:
      Array.isArray(payload.available_colors) && payload.available_colors.length > 0
        ? payload.available_colors.map((c) => String(c).trim().slice(0, 60)).filter(Boolean).slice(0, 60)
        : ['Black', 'Cream', 'White'],
    show_color: payload.show_color !== false,
    show_size: payload.show_size !== false,
    fabric_or_material: String(payload.fabric_or_material || 'Artisanal Craft').trim().slice(0, 200),
    is_featured: Boolean(payload.is_featured),
    featured_order: Number.isFinite(Number(payload.featured_order))
      ? Math.max(1, Math.round(Number(payload.featured_order)))
      : 999,
    promo_badge: typeof payload.promo_badge === 'string' ? payload.promo_badge.trim().slice(0, 32) : '',
    promo_tone: tone,
    active: true,
    created_at,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'products', id), docData);
    return normalizeProductDoc(id, docData as unknown as Record<string, unknown>);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `products/${id}`);
  }
}

export async function updateProductInFirestore(
  id: string,
  payload: Record<string, unknown>,
  existingProduct?: Product
): Promise<Product> {
  const path = `products/${id}`;
  let current = existingProduct;
  if (!current) {
    try {
      const snap = await getDoc(doc(db, 'products', id));
      if (!snap.exists()) throw new Error('Product not found.');
      current = normalizeProductDoc(snap.id, snap.data() as Record<string, unknown>);
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, path);
    }
  }

  const incomingCategories = Array.isArray(payload.categories)
    ? payload.categories.map((c) => String(c).trim()).filter(Boolean).slice(0, 20)
    : null;
  const primaryCategory =
    typeof payload.category === 'string' && payload.category.trim()
      ? payload.category.trim().slice(0, 64)
      : incomingCategories && incomingCategories.length > 0
        ? incomingCategories[0]
        : current.category;
  const finalCategories =
    incomingCategories && incomingCategories.length > 0
      ? incomingCategories
      : payload.category
        ? [primaryCategory]
        : current.categories || [primaryCategory];

  const incomingImages = Array.isArray(payload.images)
    ? payload.images.filter((u): u is string => isValidImageUrl(u)).map((u) => u.trim()).slice(0, 8)
    : null;
  const currentImages =
    current.images && current.images.length > 0 ? current.images : [current.image_url];
  const finalImages =
    incomingImages && incomingImages.length > 0
      ? incomingImages
      : isValidImageUrl(payload.image_url)
        ? [payload.image_url.trim(), ...currentImages.slice(1)]
        : currentImages;

  const incomingFocals = Array.isArray(payload.image_focal_points)
    ? payload.image_focal_points
    : null;
  const finalFocals = finalImages.map((_, idx) =>
    normalizeFocalPoint(
      (incomingFocals?.[idx] as ImageFocalPoint | undefined) ??
        (idx === 0 && payload.image_focal_point
          ? (payload.image_focal_point as ImageFocalPoint)
          : current.image_focal_points?.[idx] ?? DEFAULT_FOCAL_POINT)
    )
  );

  const compareAt =
    payload.compare_at_price === null || payload.compare_at_price === ''
      ? null
      : payload.compare_at_price !== undefined
        ? Math.max(0, Math.round(Number(payload.compare_at_price)))
        : current.compare_at_price;

  const patchData = {
    name:
      typeof payload.name === 'string' && payload.name.trim()
        ? payload.name.trim().slice(0, 140)
        : current.name,
    slug: current.slug,
    category: primaryCategory,
    categories: finalCategories,
    subcategory:
      payload.subcategory !== undefined
        ? String(payload.subcategory).trim().slice(0, 160) || 'Curated'
        : current.subcategory,
    description:
      payload.description !== undefined
        ? String(payload.description).trim().slice(0, 800)
        : current.description,
    price:
      payload.price !== undefined
        ? Math.max(1, Math.round(Number(payload.price)))
        : current.price,
    compare_at_price: compareAt,
    stock:
      payload.stock !== undefined
        ? Math.max(0, Math.round(Number(payload.stock)))
        : current.stock,
    image_url: finalImages[0],
    images: finalImages,
    image_focal_point: finalFocals[0] || { ...DEFAULT_FOCAL_POINT },
    image_focal_points: finalFocals,
    is_customizable:
      payload.is_customizable !== undefined
        ? Boolean(payload.is_customizable)
        : current.is_customizable,
    customization_type:
      payload.is_customizable !== undefined
        ? payload.is_customizable
          ? current.customization_type === 'embroidery'
            ? 'embroidery'
            : 'print'
          : 'none'
        : current.customization_type,
    available_sizes:
      Array.isArray(payload.available_sizes) && payload.available_sizes.length > 0
        ? payload.available_sizes.map((s) => String(s).trim().slice(0, 60)).filter(Boolean).slice(0, 40)
        : current.available_sizes,
    available_colors:
      Array.isArray(payload.available_colors) && payload.available_colors.length > 0
        ? payload.available_colors.map((c) => String(c).trim().slice(0, 60)).filter(Boolean).slice(0, 60)
        : current.available_colors,
    show_color: payload.show_color !== undefined ? Boolean(payload.show_color) : current.show_color !== false,
    show_size: payload.show_size !== undefined ? Boolean(payload.show_size) : current.show_size !== false,
    fabric_or_material:
      payload.fabric_or_material !== undefined
        ? String(payload.fabric_or_material).trim().slice(0, 200)
        : current.fabric_or_material,
    is_featured:
      payload.is_featured !== undefined ? Boolean(payload.is_featured) : current.is_featured,
    featured_order:
      payload.featured_order !== undefined
        ? Math.max(1, Math.round(Number(payload.featured_order)))
        : current.featured_order,
    promo_badge:
      payload.promo_badge !== undefined
        ? String(payload.promo_badge).trim().slice(0, 32)
        : current.promo_badge,
    promo_tone:
      payload.promo_tone === 'coral' || payload.promo_tone === 'teal' || payload.promo_tone === 'peach'
        ? payload.promo_tone
        : current.promo_tone,
    active: payload.active !== undefined ? Boolean(payload.active) : current.active,
    updatedAt: serverTimestamp(),
  };

  try {
    await updateDoc(doc(db, 'products', id), patchData);
    return normalizeProductDoc(id, { ...current, ...patchData } as unknown as Record<string, unknown>);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteProductFromFirestore(id: string): Promise<void> {
  const path = `products/${id}`;
  try {
    await deleteDoc(doc(db, 'products', id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function saveFrontpageProductsInFirestore(
  items: Array<{
    id: string;
    is_featured: boolean;
    featured_order: number;
    promo_badge: string;
    promo_tone: PromoTone;
    compare_at_price: number | null;
  }>
): Promise<Product[]> {
  try {
    const batch = writeBatch(db);
    for (const item of items) {
      if (!item || typeof item.id !== 'string') continue;
      const compareAt =
        item.compare_at_price !== undefined &&
        item.compare_at_price !== null &&
        Number(item.compare_at_price) > 0
          ? Math.round(Number(item.compare_at_price))
          : null;
      const tone: PromoTone =
        item.promo_tone === 'teal' || item.promo_tone === 'peach' ? item.promo_tone : 'coral';

      batch.update(doc(db, 'products', item.id), {
        is_featured: Boolean(item.is_featured),
        featured_order: Number.isFinite(Number(item.featured_order))
          ? Math.max(1, Math.round(Number(item.featured_order)))
          : 999,
        promo_badge: typeof item.promo_badge === 'string' ? item.promo_badge.trim().slice(0, 32) : '',
        promo_tone: tone,
        compare_at_price: compareAt,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
    return await fetchProductsFromFirestore(true);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'products');
  }
}

// ---------- City Rates ----------

export async function fetchCityRatesFromFirestore(includeInactive = false): Promise<CityRate[]> {
  const path = 'city_rates';
  try {
    const q = includeInactive
      ? collection(db, 'city_rates')
      : query(collection(db, 'city_rates'), where('active', '==', true));
    const snap = await getDocs(q);
    if (snap.empty) {
      const cfgSnap = await getDoc(doc(db, 'customization_settings', 'global'));
      if (!cfgSnap.exists()) {
        return DEFAULT_CITY_RATES;
      }
      return [];
    }
    return snap.docs
      .map((d) => {
        const r = d.data() as Record<string, unknown>;
        return {
          id: d.id,
          city: String(r.city || ''),
          state: String(r.state || ''),
          delivery_fee: Number(r.delivery_fee || 0),
          free_above: Number(r.free_above || 0),
          eta_days: String(r.eta_days || '3–5 days'),
          active: r.active !== false,
        };
      })
      .sort((a, b) => a.delivery_fee - b.delivery_fee || a.city.localeCompare(b.city));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveCityRateInFirestore(payload: {
  city: string;
  state: string;
  delivery_fee: number;
  free_above: number;
  eta_days: string;
}): Promise<string> {
  const cleanCity = payload.city.trim().slice(0, 80);
  const existing = (await fetchCityRatesFromFirestore(true)).find(
    (r) => r.city.toLowerCase() === cleanCity.toLowerCase()
  );
  const id = existing
    ? existing.id
    : `city-${cleanCity.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 24)}-${Date.now().toString(36).slice(-4)}`;

  try {
    if (existing) {
      await updateDoc(doc(db, 'city_rates', id), {
        city: cleanCity,
        state: payload.state.trim().slice(0, 80),
        delivery_fee: Math.max(0, Math.round(Number(payload.delivery_fee))),
        free_above: Math.max(0, Math.round(Number(payload.free_above || 5999))),
        eta_days: (payload.eta_days || '3–5 days').trim().slice(0, 40),
        active: true,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, 'city_rates', id), {
        id,
        city: cleanCity,
        state: payload.state.trim().slice(0, 80),
        delivery_fee: Math.max(0, Math.round(Number(payload.delivery_fee))),
        free_above: Math.max(0, Math.round(Number(payload.free_above || 5999))),
        eta_days: (payload.eta_days || '3–5 days').trim().slice(0, 40),
        active: true,
        updatedAt: serverTimestamp(),
      });
    }
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `city_rates/${id}`);
  }
}

export async function updateCityRateInFirestore(
  id: string,
  payload: { delivery_fee: number; free_above: number; eta_days: string }
): Promise<void> {
  try {
    await updateDoc(doc(db, 'city_rates', id), {
      delivery_fee: Math.max(0, Math.round(Number(payload.delivery_fee))),
      free_above: Math.max(0, Math.round(Number(payload.free_above))),
      eta_days: payload.eta_days.trim().slice(0, 40),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `city_rates/${id}`);
  }
}

export async function deleteCityRateFromFirestore(id: string): Promise<void> {
  if (id === 'city-standard') {
    throw new Error('Default nationwide fallback rate cannot be deleted.');
  }
  try {
    await deleteDoc(doc(db, 'city_rates', id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `city_rates/${id}`);
  }
}

// ---------- Admin Order & WhatsApp Logs Sync ----------

export async function syncOrdersAndLogsWithFirestore(
  apiOrders: OrderRecord[],
  apiLogs: EmailNotificationLog[]
): Promise<{
  orders: OrderRecord[];
  logs: EmailNotificationLog[];
  restoredForServer: OrderRecord[];
}> {
  let fsOrders: OrderRecord[] = [];
  let fsLogs: EmailNotificationLog[] = [];

  try {
    const orderSnap = await getDocs(collection(db, 'orders'));
    fsOrders = orderSnap.docs.map((d) => d.data() as OrderRecord);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'orders');
  }

  try {
    const logSnap = await getDocs(collection(db, 'whatsapp_logs'));
    fsLogs = logSnap.docs.map((d) => d.data() as EmailNotificationLog);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'whatsapp_logs');
  }

  const fsOrderMap = new Map(fsOrders.map((o) => [o.id, o]));
  const apiOrderMap = new Map(apiOrders.map((o) => [o.id, o]));
  const missingInFsOrders = apiOrders.filter((o) => !fsOrderMap.has(o.id));
  const restoredForServer = fsOrders.filter((o) => !apiOrderMap.has(o.id));

  if (missingInFsOrders.length > 0) {
    try {
      const batch = writeBatch(db);
      for (const o of missingInFsOrders.slice(0, 50)) {
        batch.set(doc(db, 'orders', o.id), {
          id: o.id,
          user_id: o.user_id || null,
          customer_name: String(o.customer_name || '').slice(0, 100),
          customer_phone: String(o.customer_phone || '').slice(0, 32),
          shipping_address: o.shipping_address,
          city: String(o.city || '').slice(0, 80),
          items: (o.items || []).slice(0, 50),
          subtotal: Number(o.subtotal || 0),
          delivery_fee: Number(o.delivery_fee || 0),
          total_amount: Number(o.total_amount || 0),
          payment_method: o.payment_method,
          advance_paid: Number(o.advance_paid || 0),
          cod_balance: Number(o.cod_balance || 0),
          upi_ref: String(o.upi_ref || '').slice(0, 64),
          status: o.status,
          status_history: (o.status_history || []).slice(0, 40),
          created_at: String(o.created_at).slice(0, 40),
          updated_at: String(o.updated_at).slice(0, 40),
          updatedAt: serverTimestamp(),
        });
        fsOrderMap.set(o.id, o);
      }
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'orders');
    }
  }

  const fsLogMap = new Map(fsLogs.map((l) => [l.id, l]));
  const missingInFsLogs = apiLogs.filter((l) => !fsLogMap.has(l.id));
  if (missingInFsLogs.length > 0) {
    try {
      const batch = writeBatch(db);
      for (const l of missingInFsLogs.slice(0, 50)) {
        batch.set(doc(db, 'whatsapp_logs', l.id), {
          id: l.id,
          order_id: String(l.order_id || '').slice(0, 64),
          recipient_phone: String(l.recipient_phone || '').slice(0, 32),
          subject: String(l.subject || '').slice(0, 160),
          body_preview: String(l.body_preview || '').slice(0, 600),
          status_trigger: String(l.status_trigger || '').slice(0, 60),
          delivery_state: String(l.delivery_state || 'logged_whatsapp').slice(0, 40),
          created_at: String(l.created_at).slice(0, 40),
          createdAt: serverTimestamp(),
        });
        fsLogMap.set(l.id, l);
      }
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'whatsapp_logs');
    }
  }

  const mergedOrders = Array.from(fsOrderMap.values()).sort((a, b) =>
    b.created_at.localeCompare(a.created_at)
  );
  const mergedLogs = Array.from(fsLogMap.values()).sort((a, b) =>
    b.created_at.localeCompare(a.created_at)
  );

  return { orders: mergedOrders, logs: mergedLogs, restoredForServer };
}

export async function updateOrderStatusInFirestore(
  order: OrderRecord,
  newLog?: EmailNotificationLog
): Promise<void> {
  try {
    const orderRef = doc(db, 'orders', order.id);
    const snap = await getDoc(orderRef);
    if (snap.exists()) {
      await updateDoc(orderRef, {
        status: order.status,
        status_history: order.status_history.slice(0, 40),
        updated_at: order.updated_at.slice(0, 40),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(orderRef, {
        id: order.id,
        user_id: order.user_id || null,
        customer_name: order.customer_name.slice(0, 100),
        customer_phone: order.customer_phone.slice(0, 32),
        shipping_address: order.shipping_address,
        city: order.city.slice(0, 80),
        items: order.items.slice(0, 50),
        subtotal: order.subtotal,
        delivery_fee: order.delivery_fee,
        total_amount: order.total_amount,
        payment_method: order.payment_method,
        advance_paid: order.advance_paid,
        cod_balance: order.cod_balance,
        upi_ref: order.upi_ref.slice(0, 64),
        status: order.status,
        status_history: order.status_history.slice(0, 40),
        created_at: order.created_at.slice(0, 40),
        updated_at: order.updated_at.slice(0, 40),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `orders/${order.id}`);
  }

  if (newLog) {
    try {
      await setDoc(doc(db, 'whatsapp_logs', newLog.id), {
        id: newLog.id,
        order_id: newLog.order_id.slice(0, 64),
        recipient_phone: newLog.recipient_phone.slice(0, 32),
        subject: newLog.subject.slice(0, 160),
        body_preview: newLog.body_preview.slice(0, 600),
        status_trigger: newLog.status_trigger.slice(0, 60),
        delivery_state: newLog.delivery_state.slice(0, 40),
        created_at: newLog.created_at.slice(0, 40),
        createdAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `whatsapp_logs/${newLog.id}`);
    }
  }
}

export function computeAdminOverviewFromData(
  orders: OrderRecord[],
  products: Product[],
  categories: CategoryDefinition[]
): AdminAnalyticsOverview {
  const nonCancelled = orders.filter((o) => o.status !== 'Cancelled');
  const totalRevenue = nonCancelled.reduce((sum, o) => sum + o.total_amount, 0);
  const advanceCollected = nonCancelled.reduce((sum, o) => sum + o.advance_paid, 0);
  const pendingCodBalance = nonCancelled
    .filter((o) => o.status !== 'Delivered')
    .reduce((sum, o) => sum + o.cod_balance, 0);

  const categoryMap: Record<string, { category: string; label: string; revenue: number; units: number }> = {};
  for (const cat of categories) {
    categoryMap[cat.slug] = { category: cat.slug, label: cat.label, revenue: 0, units: 0 };
  }

  const cityMap = new Map<string, { city: string; orders: number; revenue: number }>();
  const statusMap = new Map<OrderStatus, number>();
  const customerMap = new Map<
    string,
    { name: string; phone: string; ordersCount: number; totalSpent: number; lastOrderAt: string }
  >();

  for (const order of orders) {
    statusMap.set(order.status, (statusMap.get(order.status) || 0) + 1);
    if (order.status === 'Cancelled') continue;

    const cEntry = cityMap.get(order.city) || { city: order.city, orders: 0, revenue: 0 };
    cEntry.orders += 1;
    cEntry.revenue += order.total_amount;
    cityMap.set(order.city, cEntry);

    for (const item of order.items) {
      const catKey =
        item.category === 'mens-printable' || item.category === 'embroidery'
          ? 'customization'
          : item.category;
      if (!categoryMap[catKey]) {
        categoryMap[catKey] = { category: catKey, label: catKey, revenue: 0, units: 0 };
      }
      categoryMap[catKey].revenue += item.unit_price * item.quantity;
      categoryMap[catKey].units += item.quantity;
    }

    const digits = String(order.customer_phone || '').replace(/\D/g, '');
    const phoneKey = (digits.length >= 10 ? digits.slice(-10) : digits) || order.customer_name.toLowerCase();
    const cust = customerMap.get(phoneKey) || {
      name: order.customer_name,
      phone: order.customer_phone,
      ordersCount: 0,
      totalSpent: 0,
      lastOrderAt: order.created_at,
    };
    cust.ordersCount += 1;
    cust.totalSpent += order.total_amount;
    if (order.created_at > cust.lastOrderAt) {
      cust.lastOrderAt = order.created_at;
    }
    customerMap.set(phoneKey, cust);
  }

  const totalCustomers = customerMap.size;
  const repeatCustomers = Array.from(customerMap.values()).filter((c) => c.ordersCount > 1).length;
  const repeatCustomerRate = totalCustomers > 0 ? Math.round((repeatCustomers / totalCustomers) * 100) : 0;

  return {
    totalRevenue,
    totalOrders: orders.length,
    averageOrderValue: nonCancelled.length > 0 ? Math.round(totalRevenue / nonCancelled.length) : 0,
    advanceCollected,
    pendingCodBalance,
    repeatCustomerRate,
    totalCustomers,
    lowStockCount: products.filter((p) => p.active && p.stock <= 12).length,
    revenueByCategory: Object.values(categoryMap),
    ordersByCity: Array.from(cityMap.values()).sort((a, b) => b.revenue - a.revenue),
    ordersByStatus: Array.from(statusMap.entries()).map(([status, count]) => ({ status, count })),
    topCustomers: Array.from(customerMap.values())
      .sort((a, b) => b.totalSpent - a.totalSpent)
      .slice(0, 8),
  };
}
