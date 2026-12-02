import {
  AdminAnalyticsOverview,
  CityRate,
  CustomizationConfig,
  EmailNotificationLog,
  FrontpageConfig,
  OrderRecord,
  OrderStatus,
  PaymentMethod,
  Product,
  PromoTone,
  SavedAddress,
  UserProfile,
} from '../types';

let customerToken: string | null = null;
let adminToken: string | null = null;

// Non-sensitive anonymous cart/address correlation key kept in memory per session
const guestSessionId = `g-${Math.random().toString(36).slice(2, 10)}-${Date.now().toString(36)}`;

export function setCustomerToken(token: string | null) {
  customerToken = token;
}

export function getCustomerToken(): string | null {
  return customerToken;
}

export function setAdminToken(token: string | null) {
  adminToken = token;
}

export function getAdminToken(): string | null {
  return adminToken;
}

export function formatINR(amount: number): string {
  return `₹${Math.round(amount).toLocaleString('en-IN')}`;
}

async function request<T>(
  path: string,
  options: RequestInit & { useAdmin?: boolean } = {}
): Promise<T> {
  const { useAdmin, headers, ...rest } = options;
  const token = useAdmin ? adminToken : customerToken;
  const mergedHeaders: Record<string, string> = {
    'Content-Type': 'application/json',
    'x-guest-id': guestSessionId,
    ...(headers as Record<string, string> | undefined),
  };
  if (token) {
    mergedHeaders.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(path, { ...rest, headers: mergedHeaders });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export const api = {
  // Storefront
  getProducts: (category?: string, search?: string) => {
    const params = new URLSearchParams();
    if (category && category !== 'all') params.set('category', category);
    if (search) params.set('search', search);
    const qs = params.toString();
    return request<{ products: Product[] }>(`/api/products${qs ? `?${qs}` : ''}`);
  },
  getCityRates: () => request<{ rates: CityRate[] }>('/api/city-rates'),
  getCustomizationConfig: () => request<{ config: CustomizationConfig }>('/api/customization-config'),
  getFrontpageConfig: () => request<{ config: FrontpageConfig }>('/api/frontpage-config'),

  // Customer Auth (Phone / WhatsApp Number)
  register: (payload: { name: string; phone: string; password: string }) =>
    request<{ token: string; user: UserProfile }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  login: (payload: { phone: string; password: string }) =>
    request<{ token: string; user: UserProfile }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Addresses & GPS
  getAddresses: () => request<{ addresses: SavedAddress[] }>('/api/addresses'),
  addAddress: (payload: {
    label: string;
    full_name: string;
    phone: string;
    street: string;
    city: string;
    state: string;
    postal_code: string;
    lat?: number | null;
    lng?: number | null;
    is_default?: boolean;
  }) =>
    request<{ id: string }>('/api/addresses', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  setDefaultAddress: (id: string) =>
    request<{ ok: boolean }>(`/api/addresses/${encodeURIComponent(id)}/default`, {
      method: 'PATCH',
    }),
  deleteAddress: (id: string) =>
    request<{ ok: boolean }>(`/api/addresses/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  reverseGeocode: (lat: number, lng: number) =>
    request<{ street: string; city: string; state: string; postalCode: string; lat: number; lng: number }>(
      '/api/geocode/reverse',
      {
        method: 'POST',
        body: JSON.stringify({ lat, lng }),
      }
    ),

  // Checkout & Orders
  generateUpiQr: (amount: number, note: string) =>
    request<{ qrDataUrl: string; upiUri: string; merchantVpa: string; amount: number }>(
      '/api/checkout/upi-qr',
      {
        method: 'POST',
        body: JSON.stringify({ amount, note }),
      }
    ),
  createOrder: (payload: {
    customer_name: string;
    customer_phone: string;
    shipping_address: SavedAddress | {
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
    items: Array<{
      product_id: string;
      quantity: number;
      size: string;
      color: string;
      customization?: unknown;
    }>;
    payment_method: PaymentMethod;
    upi_ref: string;
  }) =>
    request<{ order: OrderRecord; emailLog: EmailNotificationLog }>('/api/orders', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getMyOrders: () => request<{ orders: OrderRecord[] }>('/api/orders/my'),
  trackOrder: (orderIdOrWhatsapp: string) =>
    request<{ order: OrderRecord; matchedOrders?: OrderRecord[]; emailNotifications: EmailNotificationLog[] }>(
      `/api/orders/track/${encodeURIComponent(orderIdOrWhatsapp)}`
    ),

  // Admin
  getAdminAuthStatus: () => request<{ envConfigured: boolean; configured: boolean }>('/api/admin/auth-status'),
  bootstrapAdmin: (passcode: string) =>
    request<{ token: string }>('/api/admin/bootstrap', {
      method: 'POST',
      body: JSON.stringify({ passcode }),
    }),
  loginAdmin: (passcode: string) =>
    request<{ token: string }>('/api/admin/login', {
      method: 'POST',
      body: JSON.stringify({ passcode }),
    }),
  getAdminOverview: () => request<AdminAnalyticsOverview>('/api/admin/overview', { useAdmin: true }),
  getAdminProducts: () => request<{ products: Product[] }>('/api/products?all=true', { useAdmin: true }),
  createProduct: (payload: Record<string, unknown>) =>
    request<{ product: Product }>('/api/admin/products', {
      method: 'POST',
      body: JSON.stringify(payload),
      useAdmin: true,
    }),
  updateProduct: (id: string, payload: Record<string, unknown>) =>
    request<{ product: Product }>(`/api/admin/products/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
      useAdmin: true,
    }),
  deleteProduct: (id: string) =>
    request<{ ok: boolean }>(`/api/admin/products/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      useAdmin: true,
    }),
  saveCustomizationConfig: (config: CustomizationConfig) =>
    request<{ config: CustomizationConfig }>('/api/admin/customization-config', {
      method: 'PUT',
      body: JSON.stringify(config),
      useAdmin: true,
    }),
  saveFrontpageConfig: (config: FrontpageConfig) =>
    request<{ config: FrontpageConfig }>('/api/admin/frontpage-config', {
      method: 'PUT',
      body: JSON.stringify(config),
      useAdmin: true,
    }),
  saveFrontpageProducts: (
    items: Array<{
      id: string;
      is_featured: boolean;
      featured_order: number;
      promo_badge: string;
      promo_tone: PromoTone;
      compare_at_price: number | null;
    }>
  ) =>
    request<{ products: Product[] }>('/api/admin/frontpage-products', {
      method: 'PUT',
      body: JSON.stringify({ items }),
      useAdmin: true,
    }),
  getAdminOrders: () => request<{ orders: OrderRecord[] }>('/api/admin/orders', { useAdmin: true }),
  restoreAdminOrders: (orders: OrderRecord[]) =>
    request<{ restored: number }>('/api/admin/restore-orders', {
      method: 'POST',
      body: JSON.stringify({ orders }),
      useAdmin: true,
    }),
  updateOrderStatus: (id: string, status: OrderStatus, note: string) =>
    request<{ order: OrderRecord; emailLog: EmailNotificationLog }>(
      `/api/admin/orders/${encodeURIComponent(id)}/status`,
      {
        method: 'PATCH',
        body: JSON.stringify({ status, note }),
        useAdmin: true,
      }
    ),
  saveCityRate: (payload: { city: string; state: string; delivery_fee: number; free_above: number; eta_days: string }) =>
    request<{ id: string }>('/api/admin/city-rates', {
      method: 'POST',
      body: JSON.stringify(payload),
      useAdmin: true,
    }),
  updateCityRate: (id: string, payload: { delivery_fee: number; free_above: number; eta_days: string }) =>
    request<{ ok: boolean }>(`/api/admin/city-rates/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
      useAdmin: true,
    }),
  deleteCityRate: (id: string) =>
    request<{ ok: boolean }>(`/api/admin/city-rates/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      useAdmin: true,
    }),
  getAdminEmails: () => request<{ emails: EmailNotificationLog[] }>('/api/admin/emails', { useAdmin: true }),
};
