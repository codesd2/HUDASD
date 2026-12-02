export type ProductCategory = string;

export type CustomizationType = 'none' | 'print' | 'embroidery';

export type OrderStatus =
  | 'Order Placed'
  | 'Crafting & Quality Check'
  | 'Packed & Dispatched'
  | 'Out for Delivery'
  | 'Delivered'
  | 'Cancelled';

export type PaymentMethod = 'upi_full' | 'advance_cod';

export interface ColorSwatch {
  name: string;
  hex: string;
}

export interface CategoryDefinition {
  slug: string;
  label: string;
  image_url?: string;
}

export interface ImageFocalPoint {
  x: number;
  y: number;
  zoom?: number;
}

export interface PlacementCoords {
  xPct: number;
  yPct: number;
  wPct?: number;
  hPct?: number;
}

export interface TechniqueOption {
  id: string;
  name: string;
  surcharge: number;
  description: string;
  active: boolean;
}

export interface CustomizationConfig {
  techniques: TechniqueOption[];
  placements: string[];
  colors: ColorSwatch[];
  fabrics: string[];
  categories: CategoryDefinition[];
  subcategories: string[];
  sizes: string[];
}

export type PromoTone = 'coral' | 'teal' | 'peach';

export type CatalogTab = string;

export interface CategoryTabItem {
  id: CatalogTab;
  label: string;
  image_url: string;
}

export interface FrontpageConfig {
  heroImageUrl?: string;
  heroEyebrow?: string;
  heroTitle?: string;
  heroSubtitle?: string;
  heroBadgeText?: string;
  sectionTitle: string;
  sectionSubtitle: string;
  allTabMode: 'featured_first' | 'featured_only';
  categoryTabs: CategoryTabItem[];
}

export interface Product {
  id: string;
  name: string;
  slug: string;
  category: ProductCategory;
  categories?: ProductCategory[];
  subcategory: string;
  description: string;
  price: number;
  compare_at_price: number | null;
  stock: number;
  image_url: string;
  images?: string[];
  image_focal_point?: ImageFocalPoint;
  image_focal_points?: ImageFocalPoint[];
  is_customizable: boolean;
  customization_type: CustomizationType;
  available_sizes: string[];
  available_colors: string[];
  show_color?: boolean;
  show_size?: boolean;
  fabric_or_material: string;
  placement_coords?: Record<string, PlacementCoords>;
  is_featured: boolean;
  featured_order: number;
  promo_badge: string;
  promo_tone: PromoTone;
  active: boolean;
  created_at: string;
}

export interface ItemCustomization {
  technique: string;
  placement: string;
  placementCoords?: PlacementCoords;
  artworkName?: string;
  artworkPreviewUrl?: string;
  finishColor?: string;
  finishColorName?: string;
  surcharge: number;
}

export interface CartItem {
  cartItemId: string;
  product: Product;
  quantity: number;
  size: string;
  color: string;
  customization?: ItemCustomization;
}

export interface CityRate {
  id: string;
  city: string;
  state: string;
  delivery_fee: number;
  free_above: number;
  eta_days: string;
  active: boolean;
}

export interface SavedAddress {
  id: string;
  label: string;
  full_name: string;
  phone: string;
  street: string;
  city: string;
  state: string;
  postal_code: string;
  lat: number | null;
  lng: number | null;
  is_default: boolean;
  created_at: string;
}

export interface UserProfile {
  id: string;
  name: string;
  phone: string;
  role: 'customer' | 'admin';
}

export interface OrderStatusEntry {
  status: OrderStatus;
  timestamp: string;
  note: string;
}

export interface OrderItemRecord {
  product_id: string;
  name: string;
  category: string;
  image_url: string;
  quantity: number;
  size: string;
  color: string;
  unit_price: number;
  customization?: ItemCustomization & {
    kind?: string;
    motif?: string;
    audience?: string;
    threadColorName?: string;
  };
}

export interface OrderRecord {
  id: string;
  user_id: string | null;
  customer_name: string;
  customer_phone: string;
  shipping_address: {
    label?: string;
    full_name: string;
    phone: string;
    street: string;
    city: string;
    state: string;
    postal_code: string;
    lat?: number | null;
    lng?: number | null;
  };
  city: string;
  items: OrderItemRecord[];
  subtotal: number;
  delivery_fee: number;
  total_amount: number;
  payment_method: PaymentMethod;
  advance_paid: number;
  cod_balance: number;
  upi_ref: string;
  status: OrderStatus;
  status_history: OrderStatusEntry[];
  created_at: string;
  updated_at: string;
}

export interface EmailNotificationLog {
  id: string;
  order_id: string;
  recipient_phone: string;
  subject: string;
  body_preview: string;
  status_trigger: string;
  delivery_state: string;
  created_at: string;
}

export interface AdminAnalyticsOverview {
  totalRevenue: number;
  totalOrders: number;
  averageOrderValue: number;
  advanceCollected: number;
  pendingCodBalance: number;
  repeatCustomerRate: number;
  totalCustomers: number;
  lowStockCount: number;
  revenueByCategory: Array<{ category: ProductCategory; label: string; revenue: number; units: number }>;
  ordersByCity: Array<{ city: string; orders: number; revenue: number }>;
  ordersByStatus: Array<{ status: OrderStatus; count: number }>;
  topCustomers: Array<{
    name: string;
    phone: string;
    ordersCount: number;
    totalSpent: number;
    lastOrderAt: string;
  }>;
}
